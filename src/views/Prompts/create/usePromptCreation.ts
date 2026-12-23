import { computed, onScopeDispose, ref, watch, type Ref } from 'vue'
import { collectionApi } from '@/api/collection'
import { promptsApi } from '@/api/prompts'
import { subscriptionApi } from '@/api/subscription'
import { usePlanLimit } from '@/composables/usePlanLimit'
import { ApiError, errorMessage } from '@/utils/request'
import type { Brand } from '@/types'
import {
  METHOD_SOURCE,
  MONITORING_PROMPT_MAX,
  TAG_MAX,
  brandTerms,
  buildImportRows,
  contentKey,
  detectBranded,
  dominantLocale,
  existingKeySet,
  mergeSelected,
  quotaState,
  scopeTargetsFrom,
  selectedIssues,
  selectedKey,
  type CreationMethod,
  type GroupRef,
  type ImportRowDraft,
  type SelectedPrompt,
} from './logic'
import type { CandidatePick, MonitoringEstimate, ScopeTarget } from './types'
import type { InstantCollection } from '../logic'

const ESTIMATE_DELAY = 300

/** 「新增监测问题」弹窗状态：三种方式共享已选清单、平台范围、服务端预估与幂等提交。 */
export function usePromptCreation(options: {
  open: Ref<boolean>
  brand: Ref<Brand | null>
  groups: Ref<readonly GroupRef[]>
  /** 创建成功；instant 为服务端立即采集结果（没有新建提问或未触发时为空）。 */
  onCreated: (createdCount: number, instant: InstantCollection | null) => void
}) {
  const planLimit = usePlanLimit()
  const method = ref<CreationMethod>('ai')
  const selected = ref<SelectedPrompt[]>([])
  const tagIds = ref<string[]>([])
  const locale = ref('zh-CN')
  const targetKeys = ref<string[]>([])
  const targets = ref<ScopeTarget[]>([])
  const targetsError = ref('')
  const existingPrompts = ref<{ content: string; locale: string }[]>([])
  const usage = ref<{ current: number; limit: number | null } | null>(null)
  const availableCredits = ref<number | null>(null)
  const loading = ref(false)
  const loadError = ref('')
  const estimate = ref<MonitoringEstimate | null>(null)
  const estimateLoading = ref(false)
  const estimateError = ref('')
  const submitting = ref(false)
  const submitError = ref('')
  let idempotencyKey = ''
  let idempotencyPayload = ''
  let loadVersion = 0
  let estimateTimer: ReturnType<typeof setTimeout> | undefined
  let estimateController: AbortController | undefined

  const siteId = computed(() => options.brand.value?.siteId ?? '')
  const terms = computed(() => brandTerms(options.brand.value))
  const existingKeys = computed(() => existingKeySet(existingPrompts.value))
  const selectedKeys = computed(() => new Set(selected.value.map((item) => contentKey(item.content, locale.value))))
  const issues = computed(() => selectedIssues(selected.value, locale.value, existingKeys.value))
  const quota = computed(() =>
    usage.value ? quotaState(usage.value.current, usage.value.limit, selected.value.length) : null,
  )
  const localBlockers = computed(() => {
    const list: string[] = []
    if (!selected.value.length) list.push('请先添加至少一个监测问题')
    if (issues.value.size) list.push(`已选清单中有 ${issues.value.size} 条需要修改`)
    if (!targetKeys.value.length) list.push('请至少选择一个 AI 平台')
    if (quota.value?.over) list.push(`超出套餐提问额度 ${quota.value.over} 条，请减少问题或升级套餐`)
    if (selected.value.length > MONITORING_PROMPT_MAX) list.push(`单次最多创建 ${MONITORING_PROMPT_MAX} 条`)
    if (tagIds.value.length > TAG_MAX) list.push(`标签最多 ${TAG_MAX} 个`)
    return list
  })
  const canSubmit = computed(
    () =>
      !submitting.value &&
      !loading.value &&
      !localBlockers.value.length &&
      !estimateLoading.value &&
      !(estimate.value?.blockers.length ?? 0),
  )
  const dirty = computed(() => selected.value.length > 0)

  /** 打开时加载额度、余额、平台与品牌已有提问；切换品牌时清空。 */
  async function load() {
    const site = siteId.value
    if (!site) return
    const version = ++loadVersion
    loading.value = true
    loadError.value = ''
    targetsError.value = ''
    locale.value = options.brand.value?.defaultLocale || 'zh-CN'
    try {
      const [subscription, siteTargets, contents] = await Promise.all([
        subscriptionApi.current().catch(() => null),
        collectionApi.targets(site).catch((failure) => {
          targetsError.value = `读取 AI 平台失败：${errorMessage(failure)}`
          return null
        }),
        loadExistingPrompts(site),
      ])
      if (version !== loadVersion) return
      if (subscription) {
        const toNumber = (value: number | string | null | undefined) =>
          value === null || value === undefined ? null : Number(value)
        usage.value = {
          current: toNumber(subscription.usage.prompts.current) ?? 0,
          limit: toNumber(subscription.usage.prompts.limit),
        }
        availableCredits.value = toNumber(subscription.usage.availableCredits)
      }
      targets.value = scopeTargetsFrom(siteTargets?.items ?? [])
      targetKeys.value = targets.value.filter((t) => t.availability === 'available').map((t) => t.targetKey)
      existingPrompts.value = contents
      // 默认语言取品牌已有提问中最常用的语言（品牌默认语言可能与实际监测语言不同），没有提问时用品牌默认语言。
      locale.value = dominantLocale(contents, locale.value)
    } catch (failure) {
      if (version === loadVersion) loadError.value = errorMessage(failure)
    } finally {
      if (version === loadVersion) loading.value = false
    }
  }

  async function loadExistingPrompts(site: string) {
    const contents: { content: string; locale: string }[] = []
    let cursor: string | undefined
    do {
      const page = await promptsApi.list(site, { limit: 100, cursor })
      contents.push(
        ...page.items.filter((item) => !item.archivedAt).map((item) => ({ content: item.content, locale: item.locale })),
      )
      cursor = page.nextCursor ?? undefined
    } while (cursor)
    return contents
  }

  /** 平台在弹窗打开期间被停用（PROMPT_TARGET_INVALID）时只刷新平台列表，并去掉已不可用的选择。 */
  async function refreshTargets() {
    const site = siteId.value
    const version = loadVersion
    try {
      const view = await collectionApi.targets(site)
      if (version !== loadVersion || site !== siteId.value) return
      targets.value = scopeTargetsFrom(view.items)
      const usable = new Set(targets.value.filter((t) => t.availability === 'available').map((t) => t.targetKey))
      targetKeys.value = targetKeys.value.filter((key) => usable.has(key))
    } catch (failure) {
      if (version === loadVersion) targetsError.value = `读取 AI 平台失败：${errorMessage(failure)}`
    }
  }

  function reset() {
    loadVersion++
    clearTimeout(estimateTimer)
    estimateController?.abort()
    method.value = 'ai'
    selected.value = []
    tagIds.value = []
    targetKeys.value = []
    estimate.value = null
    estimateError.value = ''
    submitError.value = ''
    idempotencyKey = ''
    idempotencyPayload = ''
  }

  function addPicks(items: readonly CandidatePick[], source = METHOD_SOURCE[method.value]) {
    const additions = items.map((item) => ({
      key: selectedKey(),
      content: item.content.trim(),
      groupName: item.groupName,
      branded: item.branded ? ('branded' as const) : ('unbranded' as const),
      brandedManual: false,
      source,
    }))
    const merged = mergeSelected(selected.value, additions, locale.value, existingKeys.value)
    selected.value = merged.items
    return merged.skipped
  }
  function addImportRows(rows: readonly ImportRowDraft[]) {
    return addPicks(
      rows.map((row) => ({
        content: row.content,
        groupName: row.groupName,
        branded: detectBranded(row.content, terms.value) === 'branded',
      })),
      'batch_import',
    )
  }
  const isAdded = (content: string) => selectedKeys.value.has(contentKey(content, locale.value))
  /** 排除来源（已有 → 已选，越靠后越新）；调用方追加已展示候选后用 capExclusions 截断。 */
  const excludedQuestions = () => [
    ...existingPrompts.value.map((item) => item.content),
    ...selected.value.map((item) => item.content),
  ]

  function scheduleEstimate() {
    clearTimeout(estimateTimer)
    estimateController?.abort()
    const site = siteId.value
    // 预估接口只接受 0–200 条；超出时由本地阻止原因说明，不发请求。
    if (!options.open.value || !site || !targetKeys.value.length || selected.value.length > MONITORING_PROMPT_MAX) {
      estimate.value = null
      estimateLoading.value = false
      return
    }
    estimateLoading.value = true
    estimateTimer = setTimeout(async () => {
      estimateController = new AbortController()
      const controller = estimateController
      try {
        estimate.value = await promptsApi.estimate(
          site,
          { newPromptCount: selected.value.length, targetKeys: [...targetKeys.value] },
          controller.signal,
        )
        estimateError.value = ''
      } catch (failure) {
        if (controller.signal.aborted) return
        estimate.value = null
        estimateError.value = `预估暂不可用：${errorMessage(failure)}`
      } finally {
        if (!controller.signal.aborted) estimateLoading.value = false
      }
    }, ESTIMATE_DELAY)
  }
  watch([() => selected.value.length, () => targetKeys.value.join('|'), options.open], scheduleEstimate)

  async function submit() {
    const site = siteId.value
    if (!site || !canSubmit.value) return
    const rows = buildImportRows(selected.value, { locale: locale.value, tagIds: tagIds.value, groups: options.groups.value })
    const payload = JSON.stringify({ rows, targetKeys: targetKeys.value })
    // 同一份清单的重试复用幂等键；清单或平台变化后换新键。
    if (payload !== idempotencyPayload) {
      idempotencyPayload = payload
      idempotencyKey = `prompt-create:${crypto.randomUUID()}`
    }
    submitting.value = true
    submitError.value = ''
    try {
      const result = await promptsApi.createBatch(site, { rows, idempotencyKey, targetKeys: [...targetKeys.value] })
      options.onCreated(Number(result.createdCount), result.instantCollection ?? null)
      reset()
    } catch (failure) {
      if (planLimit.notify(failure)) submitError.value = planLimit.message(failure) ?? '超出套餐提问额度'
      else if (failure instanceof ApiError && failure.code === 'MONITORING_TOO_LARGE')
        submitError.value = `${failure.message}（每个品牌最多监测 ${MONITORING_PROMPT_MAX} 个问题，每轮最多 1000 次检测）`
      else if (failure instanceof ApiError && failure.code === 'PROMPT_TARGET_INVALID') {
        submitError.value = `${failure.message} 已刷新 AI 平台列表，请重新确认后再创建。`
        void refreshTargets()
      } else submitError.value = errorMessage(failure)
    } finally {
      submitting.value = false
    }
  }

  watch(
    options.open,
    (open) => {
      if (open) void load()
    },
    { immediate: true },
  )
  watch(siteId, () => {
    reset()
    if (options.open.value) void load()
  })
  onScopeDispose(() => {
    loadVersion++
    clearTimeout(estimateTimer)
    estimateController?.abort()
  })

  return {
    method,
    selected,
    tagIds,
    locale,
    targetKeys,
    targets,
    targetsError,
    existingKeys,
    selectedKeys,
    usage,
    availableCredits,
    quota,
    loading,
    loadError,
    estimate,
    estimateLoading,
    estimateError,
    localBlockers,
    canSubmit,
    dirty,
    submitting,
    submitError,
    addPicks,
    addImportRows,
    isAdded,
    excludedQuestions,
    submit,
    reset,
  }
}
