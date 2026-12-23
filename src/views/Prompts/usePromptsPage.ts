import { computed, onScopeDispose, ref, shallowRef, watch } from 'vue'
import { useDocumentVisibility } from '@vueuse/core'
import { toast } from 'vue-sonner'
import { analyticsApi, type PromptPerformanceParams } from '@/api/visibility'
import { loadEngineOptions } from '@/composables/analyticsOptions'
import { collectionApi } from '@/api/collection'
import { promptGroupsApi, type PromptGroup, type PromptGroupCounts } from '@/api/promptGroups'
import {
  promptsApi,
  type PromptPatchInput,
  type PromptViewWithGroup,
  type PromptWriteInput,
} from '@/api/prompts'
import { promptMonitoringApi } from '@/api/prompt-monitoring'
import { tagsApi, type Tag } from '@/api/tags'
import { usePlanLimit } from '@/composables/usePlanLimit'
import { useResource } from '@/composables/useResource'
import { useBrandStore } from '@/stores/brand'
import { useUserStore } from '@/stores/user'
import { resolveModelName } from '@/utils/modelName'
import { isCollecting } from '@/utils/monitoring'
import { errorMessage } from '@/utils/request'
import type { Schema } from '@/types'
import { scopeTargetsFrom } from './create/logic'
import type { ScopeTarget } from './create/types'
import {
  aggregateMention,
  buildPerformanceParams,
  buildPromptWindow,
  canDisable,
  canWritePrompts,
  EMPTY_FILTERS,
  initialMonitoringMethod,
  instantCollectionMessage,
  mentionDelta,
  mentionRate,
  mergePerformance,
  sortByRate,
  UNGROUPED_KEY,
  type Aggregate,
  type Delta,
  type PerformanceMap,
  type InstantCollection,
  type PromptFilters,
  type ScopePatch,
  type SortDirection,
} from './logic'

/** 采集进行中时刷新监控状态的间隔。 */
export const MONITORING_POLL_MS = 5000

/** 写接口返回的立即采集结果 → 提示；未触发时不提示。 */
function notifyInstant(view?: InstantCollection | null) {
  const notice = instantCollectionMessage(view)
  if (notice) toast[notice.kind](notice.text)
}

export interface EngineOption {
  rowKey?: string
  channel?: ScopeTarget['channel']
  engine: string
  label: string
}
export interface MonitoringTarget extends EngineOption {
  targetKey: string
}
export interface GroupPrompts {
  items: PromptViewWithGroup[]
  nextCursor: string | null
  loading: boolean
  error: string
}
export interface GroupRowModel {
  key: string
  groupId: string | null
  name: string
  version: number | string
  promptCount: number
  enabledCount: number
  createdAt: string
  prompts: PromptViewWithGroup[]
  state: GroupPrompts
  complete: boolean
  mention: Aggregate
  delta: Delta | null
}
type Performance = Schema<'PromptPerformanceView'>

const emptyState = (): GroupPrompts => ({ items: [], nextCursor: null, loading: false, error: '' })

/**
 * 提问管理页数据流：筛选 → 分组列表（全量翻页）→ 每个分组的提问（并行加载）→
 * 当前/上期两次 analytics/prompts 得到提及率与环比。写操作完成后整体重载分组与摘要。
 */
export function usePromptsPage() {
  const planLimit = usePlanLimit()
  const user = useUserStore(),
    brand = useBrandStore()
  const contextKey = () =>
    brand.currentBrandId ? `${user.contextKey}:${brand.currentBrandId}` : ''
  const siteId = () => brand.currentBrandId
  /**
   * 提问页唯一的可写判断（owner / admin / member）。模板里的写入口和下面的写操作都以它为准；
   * viewer 成员与系统管理员只读视角（合成 viewer）表现相同。
   */
  const canWrite = computed(() => canWritePrompts(user.currentTenant?.role))

  const filters = ref<PromptFilters>({ ...EMPTY_FILTERS })
  const sortDirection = ref<SortDirection>('desc')
  const expanded = ref<Set<string>>(new Set())
  const collapsedByUser = ref<Set<string>>(new Set())
  const reloadStamp = ref(0)

  // ---------- 基础资源 ----------
  const summary = useResource(contextKey, (signal) => promptsApi.summary(siteId(), signal))
  const enabledCount = computed(() => {
    const value = summary.data.value?.enabledCount
    const count = Number(value)
    return value === undefined || value === null || !Number.isFinite(count) ? null : count
  })
  const totalCount = computed(() => {
    const value = summary.data.value?.totalCount
    const count = Number(value)
    return value === undefined || value === null || !Number.isFinite(count) ? null : count
  })

  const tags = useResource(contextKey, async (signal) => {
    const items: Tag[] = []
    let cursor: string | undefined
    do {
      const page = await tagsApi.list(siteId(), { limit: 100, cursor }, signal)
      items.push(...page.items.filter((item) => item.status !== 'archived'))
      cursor = page.nextCursor ?? undefined
    } while (cursor)
    return items
  })
  const tagName = computed(
    () => tags.data.value?.find((item) => item.tagId === filters.value.tagId)?.name ?? '',
  )

  // 可参与每日监测的已启用目标（带 targetKey），列表按每条提问的平台范围显示头像；
  // scopeTargets 是行内选择模型弹层的选项（「模型 × 回答模式」单元格，与新增弹窗同一来源）。
  const monitoringTargets = shallowRef<MonitoringTarget[]>([])
  const scopeTargets = shallowRef<ScopeTarget[]>([])
  const engines = useResource(contextKey, async (signal) => {
    monitoringTargets.value = []
    scopeTargets.value = []
    const targets = await collectionApi.targets(siteId(), signal)
    if (signal.aborted) return []
    scopeTargets.value = scopeTargetsFrom(targets.items)
    monitoringTargets.value = scopeTargets.value.map(
      ({ targetKey, engine, displayName, rowKey, channel }) => ({
        targetKey,
        engine,
        label: displayName,
        rowKey,
        channel,
      }),
    )
    const seen = new Map<string, EngineOption>()
    for (const item of targets.items)
      if (item.enabled && !seen.has(item.engine))
        seen.set(item.engine, {
          engine: item.engine,
          label: resolveModelName(item.engine, item.displayName),
        })
    return [...seen.values()]
  })

  const reportEngines = useResource(
    () => contextKey() ? `${contextKey()}:${filters.value.preset}` : '',
    async (signal) => {
      const window = buildPromptWindow(filters.value.preset, brand.currentBrand?.timeZone)
      return loadEngineOptions(siteId(), signal, window)
    },
  )

  // 监控状态：有写权限时首次 POST（幂等启动），之后只 GET；没有写权限时从第一次起只 GET。
  const monitoring = shallowRef<Schema<'PromptMonitoringView'>>()
  const monitoringError = ref('')
  const readOnlyStart = () => initialMonitoringMethod(canWrite.value) === 'GET'
  let monitoringStarted = readOnlyStart()
  let monitoringGeneration = 0
  async function refreshMonitoring() {
    const id = ++monitoringGeneration
    const site = siteId()
    if (!site) return
    try {
      const next = monitoringStarted
        ? await promptMonitoringApi.get(site)
        : await promptMonitoringApi.start(site)
      if (id !== monitoringGeneration) return
      monitoringStarted = true
      monitoring.value = next
      monitoringError.value = ''
    } catch (failure) {
      if (id === monitoringGeneration) monitoringError.value = errorMessage(failure)
    }
  }
  watch(
    contextKey,
    () => {
      monitoringGeneration++
      monitoringStarted = readOnlyStart()
      monitoring.value = undefined
      monitoringError.value = ''
      void refreshMonitoring()
    },
    { immediate: true, flush: 'sync' },
  )

  // 采集进行中（含新增提问 / 模型后的立即采集）每 5 秒刷新一次状态，页面不可见时暂停；
  // 一轮结束后只重取提及率，不重置分组展开与已加载的提问（R5.4 / R5.5）。
  const visibility = useDocumentVisibility()
  let pollTimer: ReturnType<typeof setTimeout> | undefined
  let pollDisposed = false
  let wasCollecting = false
  function schedulePoll() {
    clearTimeout(pollTimer)
    if (pollDisposed || !isCollecting(monitoring.value?.run?.status) || visibility.value === 'hidden')
      return
    pollTimer = setTimeout(async () => {
      const before = monitoring.value
      await refreshMonitoring()
      // 请求失败时监控状态不变、下面的 watch 不会再触发：继续轮询，直到状态更新、切换品牌或卸载。
      if (monitoring.value === before) schedulePoll()
    }, MONITORING_POLL_MS)
  }
  watch([monitoring, visibility], ([view]) => {
    const collecting = isCollecting(view?.run?.status)
    if (wasCollecting && !collecting && view) performance.reload()
    wasCollecting = collecting
    schedulePoll()
  })
  onScopeDispose(() => {
    pollDisposed = true
    clearTimeout(pollTimer)
  })

  // ---------- 分组与提问 ----------
  const groupsKey = () =>
    contextKey()
      ? `${contextKey()}:${filters.value.search}:${filters.value.tagId}:${reloadStamp.value}`
      : ''
  const groupStates = ref<Record<string, GroupPrompts>>({})
  let promptsGeneration = 0
  const promptControllers = new Map<string, AbortController>()
  function abortPrompts() {
    promptsGeneration++
    for (const controller of promptControllers.values()) controller.abort()
    promptControllers.clear()
  }
  onScopeDispose(abortPrompts)

  const groups = useResource(groupsKey, async (signal) => {
    abortPrompts()
    groupStates.value = {}
    const items: PromptGroup[] = []
    let ungrouped: PromptGroupCounts | undefined
    let cursor: string | undefined
    const visited = new Set<string>()
    do {
      const page = await promptGroupsApi.list(
        siteId(),
        {
          limit: 100,
          cursor,
          search: filters.value.search || undefined,
          tagId: filters.value.tagId || undefined,
        },
        signal,
      )
      items.push(...page.items)
      ungrouped ??= page.ungrouped
      cursor = page.nextCursor ?? undefined
      if (cursor && visited.has(cursor)) throw new Error('分组分页异常，请重试。')
      if (cursor) visited.add(cursor)
    } while (cursor)
    return { items, ungrouped }
  })

  async function loadGroupPrompts(groupId: string | null, more = false) {
    const key = groupId ?? UNGROUPED_KEY
    const site = siteId()
    if (!site) return
    const previous = groupStates.value[key] ?? emptyState()
    if (more && (!previous.nextCursor || previous.loading)) return
    promptControllers.get(key)?.abort()
    const id = promptsGeneration
    const controller = new AbortController()
    promptControllers.set(key, controller)
    groupStates.value = { ...groupStates.value, [key]: { ...previous, loading: true, error: '' } }
    try {
      const page = await promptsApi.list(
        site,
        {
          limit: 100,
          cursor: more ? (previous.nextCursor ?? undefined) : undefined,
          search: filters.value.search || undefined,
          tagId: filters.value.tagId || undefined,
          ...(groupId ? { groupId } : { ungrouped: true }),
        },
        controller.signal,
      )
      if (id !== promptsGeneration || controller.signal.aborted) return
      const base = more ? previous.items : []
      const seen = new Set(base.map((item) => item.promptId))
      groupStates.value = {
        ...groupStates.value,
        [key]: {
          items: [...base, ...page.items.filter((item) => !seen.has(item.promptId))],
          nextCursor: page.nextCursor,
          loading: false,
          error: '',
        },
      }
    } catch (failure) {
      if (id === promptsGeneration && !controller.signal.aborted)
        groupStates.value = {
          ...groupStates.value,
          [key]: { ...previous, loading: false, error: errorMessage(failure) },
        }
    } finally {
      if (promptControllers.get(key) === controller) promptControllers.delete(key)
    }
  }

  // 分组列表就绪后并行加载每个分组的提问；默认全部展开，用户收起的分组在重载后保持收起。
  // 只监听分组键集合：计数静默刷新（同一批分组）不重新拉取提问，整体重载会经过 undefined 再触发。
  const groupKeys = computed(() => {
    const data = groups.data.value
    if (!data) return ''
    const keys = data.items.map((item) => item.groupId)
    if (Number(data.ungrouped?.promptCount ?? 0) > 0) keys.push(UNGROUPED_KEY)
    return keys.join('\n')
  })
  watch(groupKeys, (signature) => {
    if (!signature) return
    const keys = signature.split('\n')
    expanded.value = new Set(keys.filter((key) => !collapsedByUser.value.has(key)))
    for (const key of keys) void loadGroupPrompts(key === UNGROUPED_KEY ? null : key)
  })
  function toggleGroup(key: string) {
    const next = new Set(expanded.value)
    const collapsed = new Set(collapsedByUser.value)
    if (next.has(key)) {
      next.delete(key)
      collapsed.add(key)
    } else {
      next.add(key)
      collapsed.delete(key)
    }
    expanded.value = next
    collapsedByUser.value = collapsed
  }

  // ---------- 提及率（当前窗口 + 上期窗口） ----------
  const performanceKey = () =>
    contextKey()
      ? `${contextKey()}:${filters.value.preset}:${filters.value.engines.join(',')}:${tagName.value}:${reloadStamp.value}`
      : ''
  async function fetchPerformance(
    params: PromptPerformanceParams,
    signal: AbortSignal,
  ) {
    const map: PerformanceMap = new Map()
    let cursor: string | undefined
    let snapshotToken: string | undefined
    do {
      const page = await analyticsApi.prompts(
        siteId(),
        snapshotToken ? { snapshotToken, cursor, sort: params.sort, limit: params.limit } : params,
        signal,
      )
      for (const item of page.items)
        map.set(item.promptId, mergePerformance(map.get(item.promptId), item))
      snapshotToken = page.meta?.snapshotToken
      cursor = page.nextCursor ?? undefined
    } while (cursor)
    return { map, snapshotToken }
  }
  const performance = useResource(performanceKey, async (signal) => {
    const current = buildPromptWindow(filters.value.preset, brand.currentBrand?.timeZone)
    const params = {
      ...buildPerformanceParams(current, filters.value.engines, tagName.value),
      collectionScope: 'all' as const,
    }
    const now = await fetchPerformance(params, signal)
    const snapshotToken = now.snapshotToken
    try {
      if (!snapshotToken) throw new Error('当前报表未返回快照')
      const before = await fetchPerformance({
        collectionScope: params.collectionScope, parentSnapshotToken: snapshotToken,
        compareWindow: 'previous', limit: params.limit, sort: params.sort,
      }, signal)
      return { current: now.map, snapshotToken, previous: before.map, previousError: '' }
    } catch (failure) {
      return { current: now.map, snapshotToken, previous: null, previousError: errorMessage(failure) }
    }
  })
  const currentPerformance = computed<PerformanceMap>(
    () => performance.data.value?.current ?? new Map<string, Performance>(),
  )
  const previousPerformance = computed<PerformanceMap | null>(
    () => performance.data.value?.previous ?? null,
  )
  function promptRate(promptId: string): number | null {
    return mentionRate(currentPerformance.value.get(promptId))
  }
  function promptDelta(promptId: string): Delta | null {
    if (!previousPerformance.value) return null
    return mentionDelta(promptRate(promptId), mentionRate(previousPerformance.value.get(promptId)))
  }

  // ---------- 行模型 ----------
  const rows = computed<GroupRowModel[]>(() => {
    const data = groups.data.value
    if (!data) return []
    const list: GroupRowModel[] = data.items.map((group) => ({
      key: group.groupId,
      groupId: group.groupId,
      name: group.name,
      version: group.version,
      promptCount: Number(group.promptCount),
      enabledCount: Number(group.enabledCount),
      createdAt: group.createdAt,
      prompts: [],
      state: emptyState(),
      complete: false,
      mention: { rate: null, numerator: 0, denominator: 0 },
      delta: null,
    }))
    if (Number(data.ungrouped?.promptCount ?? 0) > 0)
      list.push({
        key: UNGROUPED_KEY,
        groupId: null,
        name: '未分组',
        version: 0,
        promptCount: Number(data.ungrouped?.promptCount ?? 0),
        enabledCount: Number(data.ungrouped?.enabledCount ?? 0),
        createdAt: '',
        prompts: [],
        state: emptyState(),
        complete: false,
        mention: { rate: null, numerator: 0, denominator: 0 },
        delta: null,
      })
    const filled = list
      .filter((row) => !hasFilters.value || row.promptCount > 0)
      .map((row) => {
        const state = groupStates.value[row.key] ?? emptyState()
        const prompts = sortByRate(
          state.items.filter((item) => !item.archivedAt),
          (item) => promptRate(item.promptId),
          sortDirection.value,
        )
        const complete = !state.loading && !state.error && state.nextCursor === null
        const mention = complete
          ? aggregateMention(prompts, currentPerformance.value)
          : { rate: null, numerator: 0, denominator: 0 }
        const delta =
          complete && previousPerformance.value
            ? mentionDelta(mention.rate, aggregateMention(prompts, previousPerformance.value).rate)
            : null
        return { ...row, prompts, state, complete, mention, delta }
      })
    return sortByRate(filled, (row) => row.mention.rate, sortDirection.value)
  })
  const hasFilters = computed(() => Boolean(filters.value.search || filters.value.tagId))
  const groupCount = computed(() => groups.data.value?.items.length ?? null)

  // ---------- 写操作 ----------
  const saving = ref(false)
  function reloadAll() {
    reloadStamp.value++
    summary.reload()
    void refreshMonitoring()
  }
  function patchPromptInPlace(updated: PromptViewWithGroup) {
    const next: Record<string, GroupPrompts> = {}
    for (const [key, state] of Object.entries(groupStates.value))
      next[key] = {
        ...state,
        items: state.items.map((item) => (item.promptId === updated.promptId ? updated : item)),
      }
    groupStates.value = next
  }

  async function savePrompt(
    data: PromptWriteInput | PromptPatchInput,
    editing?: PromptViewWithGroup | null,
  ): Promise<boolean> {
    const site = siteId()
    if (!canWrite.value || !site) return false
    saving.value = true
    try {
      const saved = editing
        ? await promptsApi.update(site, editing.promptId, {
            ...(data as PromptPatchInput),
            expectedVersion: editing.configVersion,
          })
        : await promptsApi.create(site, data as PromptWriteInput)
      toast.success(editing ? '提问已更新' : '提问已创建')
      notifyInstant(saved.instantCollection)
      reloadAll()
      return true
    } catch (failure) {
      // 套餐提问上限（创建启用中的提问）：提示并提供升级入口。
      if (!planLimit.notify(failure)) toast.error(errorMessage(failure))
      return false
    } finally {
      saving.value = false
    }
  }

  async function toggleEnabled(prompt: PromptViewWithGroup, enabled: boolean): Promise<void> {
    const site = siteId()
    if (!canWrite.value || !site || prompt.enabled === enabled) return
    if (!enabled && !canDisable(prompt, enabledCount.value)) {
      toast.warning(
        enabledCount.value === null
          ? '正在确认提问数量，请稍后重试。'
          : '至少保留 1 个启用提问；如需暂停采集，请暂停监控计划。',
      )
      return
    }
    try {
      const updated = await promptsApi.update(site, prompt.promptId, {
        expectedVersion: Number(prompt.configVersion) || 0,
        enabled,
      })
      patchPromptInPlace(updated)
      summary.reload()
      void refreshMonitoring()
      // 分组的启用计数来自后端，静默刷新分组列表（不打断已加载的提问）。
      void refreshGroupCounts()
    } catch (failure) {
      // 启用提问同样受套餐提问上限校验。
      if (!planLimit.notify(failure)) toast.error(errorMessage(failure))
    }
  }

  /**
   * 行内选择模型：保存提问的平台范围（R1.6）。成功后就地更新该行并按服务端的立即采集结果提示；
   * 失败（含配置版本冲突）时提示错误并重新读取该分组，使弹层与服务端状态一致。
   */
  async function savePromptScope(prompt: PromptViewWithGroup, patch: ScopePatch): Promise<boolean> {
    const site = siteId()
    if (!canWrite.value || !site) return false
    try {
      const updated = await promptsApi.update(site, prompt.promptId, {
        ...patch,
        expectedVersion: Number(prompt.configVersion) || 0,
      })
      patchPromptInPlace(updated)
      if (updated.instantCollection) notifyInstant(updated.instantCollection)
      else toast.success('已更新监测平台')
      void refreshMonitoring()
      return true
    } catch (failure) {
      toast.error(errorMessage(failure))
      void loadGroupPrompts(prompt.groupId ?? null)
      return false
    }
  }

  async function refreshGroupCounts() {
    const site = siteId()
    if (!site || !groups.data.value) return
    try {
      const items: PromptGroup[] = []
      let ungrouped: PromptGroupCounts | undefined
      let cursor: string | undefined
      do {
        const page = await promptGroupsApi.list(site, {
          limit: 100,
          cursor,
          search: filters.value.search || undefined,
          tagId: filters.value.tagId || undefined,
        })
        items.push(...page.items)
        ungrouped ??= page.ungrouped
        cursor = page.nextCursor ?? undefined
      } while (cursor)
      const sameShape =
        items.length === groups.data.value.items.length &&
        items.every((item, index) => item.groupId === groups.data.value!.items[index]?.groupId)
      if (sameShape) groups.data.value = { items, ungrouped }
    } catch {
      // 计数刷新失败不影响已完成的切换；下次整体刷新时会修正。
    }
  }

  async function archivePrompt(prompt: PromptViewWithGroup): Promise<boolean> {
    const site = siteId()
    if (!canWrite.value || !site) return false
    if (prompt.enabled && !canDisable(prompt, enabledCount.value)) {
      toast.warning('至少保留 1 个启用提问；请先启用其他提问再删除。')
      return false
    }
    try {
      await promptsApi.archive(site, prompt.promptId, Number(prompt.configVersion) || 0)
      toast.success('提问已删除')
      reloadAll()
      return true
    } catch (failure) {
      toast.error(errorMessage(failure))
      return false
    }
  }

  async function movePrompt(prompt: PromptViewWithGroup, groupId: string | null): Promise<void> {
    const site = siteId()
    if (!canWrite.value || !site || (prompt.groupId ?? null) === groupId) return
    try {
      await promptsApi.update(site, prompt.promptId, {
        expectedVersion: Number(prompt.configVersion) || 0,
        ...(groupId ? { groupId } : { clearGroup: true }),
      })
      toast.success('已移动到新分组')
      reloadAll()
    } catch (failure) {
      toast.error(errorMessage(failure))
    }
  }

  async function saveGroup(name: string, group?: GroupRowModel | null): Promise<boolean> {
    const site = siteId()
    if (!canWrite.value || !site) return false
    const normalized = name.trim()
    if (!normalized || normalized.length > 100) {
      toast.warning('分组名称须为 1-100 个字符。')
      return false
    }
    saving.value = true
    try {
      if (group?.groupId)
        await promptGroupsApi.update(site, group.groupId, {
          name: normalized,
          expectedVersion: group.version,
        })
      else await promptGroupsApi.create(site, { name: normalized })
      toast.success(group ? '分组已重命名' : '分组已创建')
      reloadAll()
      return true
    } catch (failure) {
      toast.error(errorMessage(failure))
      return false
    } finally {
      saving.value = false
    }
  }

  // ---------- 批量选择 ----------
  const selecting = ref(false)
  const selected = ref<Set<string>>(new Set())
  const allPrompts = computed(() => rows.value.flatMap((row) => row.prompts))
  function toggleSelecting() {
    // 批量模式里只有写操作：没有写权限时不进入（退出照常）。
    if (!canWrite.value && !selecting.value) return
    selecting.value = !selecting.value
    selected.value = new Set()
  }
  function toggleSelected(promptId: string, checked: boolean) {
    const next = new Set(selected.value)
    if (checked) next.add(promptId)
    else next.delete(promptId)
    selected.value = next
  }
  function selectGroup(row: GroupRowModel, checked: boolean) {
    const next = new Set(selected.value)
    for (const prompt of row.prompts)
      if (checked) next.add(prompt.promptId)
      else next.delete(prompt.promptId)
    selected.value = next
  }
  async function runBulk(
    action: (prompt: PromptViewWithGroup) => Promise<unknown>,
    label: string,
  ): Promise<void> {
    const site = siteId()
    const targets = allPrompts.value.filter((item) => selected.value.has(item.promptId))
    if (!site || !targets.length) return
    saving.value = true
    let failed = 0
    let lastError = ''
    let limitError: unknown
    for (const prompt of targets) {
      try {
        await action(prompt)
      } catch (failure) {
        failed++
        lastError = errorMessage(failure)
        if (planLimit.message(failure)) limitError = failure
      }
    }
    saving.value = false
    // 批量启用命中套餐上限：只弹一次限额提示（带升级入口），失败计数仍以普通提示汇总。
    if (limitError) planLimit.notify(limitError)
    if (failed) toast.error(`${label}：${failed}/${targets.length} 条失败，${lastError}`)
    else toast.success(`${label}：已处理 ${targets.length} 条`)
    selected.value = new Set()
    reloadAll()
  }
  function bulkEnable(enabled: boolean) {
    const site = siteId()
    if (!canWrite.value) return Promise.resolve()
    if (!enabled) {
      const remaining =
        (enabledCount.value ?? 0) -
        allPrompts.value.filter((item) => selected.value.has(item.promptId) && item.enabled).length
      if (enabledCount.value === null || remaining < 1) {
        toast.warning('至少保留 1 个启用提问，请减少选择。')
        return Promise.resolve()
      }
    }
    return runBulk(
      (prompt) =>
        prompt.enabled === enabled
          ? Promise.resolve()
          : promptsApi.update(site, prompt.promptId, {
              expectedVersion: Number(prompt.configVersion) || 0,
              enabled,
            }),
      enabled ? '批量启用' : '批量停用',
    )
  }
  function bulkMove(groupId: string | null) {
    const site = siteId()
    if (!canWrite.value) return Promise.resolve()
    return runBulk(
      (prompt) =>
        (prompt.groupId ?? null) === groupId
          ? Promise.resolve()
          : promptsApi.update(site, prompt.promptId, {
              expectedVersion: Number(prompt.configVersion) || 0,
              ...(groupId ? { groupId } : { clearGroup: true }),
            }),
      '批量移动',
    )
  }
  function bulkArchive() {
    const site = siteId()
    if (!canWrite.value) return Promise.resolve()
    const remaining =
      (enabledCount.value ?? 0) -
      allPrompts.value.filter((item) => selected.value.has(item.promptId) && item.enabled).length
    if (enabledCount.value === null || remaining < 1) {
      toast.warning('至少保留 1 个启用提问，请减少选择。')
      return Promise.resolve()
    }
    return runBulk(
      (prompt) => promptsApi.archive(site, prompt.promptId, Number(prompt.configVersion) || 0),
      '批量删除',
    )
  }

  watch(contextKey, () => {
    filters.value = { ...EMPTY_FILTERS }
    expanded.value = new Set()
    collapsedByUser.value = new Set()
    selected.value = new Set()
    selecting.value = false
  })

  return {
    canWrite,
    filters,
    sortDirection,
    expanded,
    toggleGroup,
    summary,
    enabledCount,
    totalCount,
    tags,
    engines,
    monitoringTargets,
    reportEngines,
    scopeTargets,
    monitoring,
    monitoringError,
    groups,
    groupCount,
    rows,
    hasFilters,
    performance,
    promptRate,
    promptDelta,
    loadGroupPrompts,
    saving,
    savePrompt,
    toggleEnabled,
    savePromptScope,
    archivePrompt,
    movePrompt,
    saveGroup,
    selecting,
    selected,
    toggleSelecting,
    toggleSelected,
    selectGroup,
    bulkEnable,
    bulkMove,
    bulkArchive,
    reload: reloadAll,
  }
}
