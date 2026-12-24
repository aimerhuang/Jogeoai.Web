import { computed, onScopeDispose, reactive, ref, shallowReactive } from 'vue'
import { toast } from 'vue-sonner'
import {
  modelConfigApi as api,
  type AnswerId,
  type AnswerSettings,
  type ArticleModel,
  type CloroModel,
  type CollectionId,
  type ResearchId,
} from '@/api/modelConfig'
import { collectionChannelsApi, type CollectionChannel } from '@/api/collectionChannels'
import {
  modelVisibilityApi,
  type ModelBackfillToday,
  type ModelVisibility,
} from '@/api/modelVisibility'
import {
  platformRoutesApi,
  type PlatformRoute,
  type PlatformRouteMetricsView,
  type PlatformRouteSettings,
} from '@/api/platformRoutes'
import { ApiError } from '@/utils/request'
import { newBackfillKey } from '@/views/Admin/backfill/logic'
import {
  ARTICLE_MODEL_LIMIT,
  BACKFILL_TIMEOUT_CODE as backfillTimeout,
  answerIds,
  articleModelDraft,
  buildAnswerBody,
  buildArticleModelBody,
  buildCloroBody,
  buildResearchBody,
  channelNames,
  modelConfigError,
  researchIds,
  sortArticleModels,
  validateArticleModel,
  validateDraft,
  validateKey,
  type ArticleModelDraft,
  type ModelDraft,
  type ShownChannel,
} from './logic'
import {
  buildRouteBody,
  buildSettingsBody,
  parseSwitchHours,
  routeName,
  SWITCH_HOURS_ERROR,
  type RouteDraft,
} from './routes'

const notMigrated = 'MODEL_VISIBILITY_SCHEMA_NOT_MIGRATED'
const articleNotMigrated = 'ARTICLE_MODEL_SCHEMA_NOT_MIGRATED'
const channelsNotMigrated = 'COLLECTION_CHANNEL_SCHEMA_NOT_MIGRATED'
// 未执行 091 时列表不返回 web 行，写入 web 503；读回服务端状态后该行消失。
const webChannelNotMigrated = 'WEB_CHANNEL_SCHEMA_NOT_MIGRATED'
const routesNotMigrated = 'PLATFORM_ROUTE_SCHEMA_NOT_MIGRATED'
const backfillDisabled = new ApiError('', 400, 'MODEL_DISABLED')
const isTimeout = (failure: unknown): failure is ApiError =>
  failure instanceof ApiError &&
  failure.status === 0 &&
  failure.message === '请求超时，请稍后重试。'
type ActionId =
  | CollectionId
  | ResearchId
  | 'keys'
  | 'visibility'
  | 'backfill'
  | 'channels'
  | 'routes'
  | 'article-models'
/** 主备设置的读取结果；未执行 093 时 migrated 为 false。 */
export interface RoutesData {
  migrated: boolean
  settings: PlatformRouteSettings | null
  platforms: PlatformRoute[]
}
/**
 * 主备设置的保存结果：conflict 表示已读回最新值，表单换成新值后由管理员确认；
 * closed 表示设置已不存在或读不回来，弹窗应关闭；failed 保留表单与错误提示。
 */
export type RouteSaveOutcome = 'saved' | 'conflict' | 'closed' | 'failed'
type Reader = { reload: () => Promise<boolean>; clear: () => void }
/** 连通测试结果（只在本次会话内保留，后端不记录）；at 为测试完成时间。 */
export interface TestResult {
  ok: boolean
  summary: string
  at: string
}

export function useModelConfigPage() {
  const forbidden = ref(false)
  let disposed = false
  const readers: Reader[] = []
  const operations = shallowReactive(new Map<string, AbortController>())
  const errors = reactive<Partial<Record<ActionId, string>>>({})
  const testResults = reactive<Partial<Record<CollectionId, TestResult>>>({})
  // Cloro 共用一个测试入口，国外大模型 Tab 按模型分别展示最近一次结果。
  const cloroTests = reactive<Partial<Record<CloroModel, TestResult>>>({})
  function clearCloroTests() {
    delete testResults.cloro
    for (const model of Object.keys(cloroTests) as CloroModel[]) delete cloroTests[model]
  }

  // 「补采今日」最近一次的模型与结果；同一时间只跑一个补采，结果在弹窗关闭时清空。
  // backfillKey：最近一次点击的幂等键，只给这次点击的「重试」沿用（超时 / 网络失败时服务端可能已经下发）。
  let backfillKey: { engine: string; key: string } | null = null
  const backfill = shallowReactive({
    engine: null as string | null,
    result: null as ModelBackfillToday | null,
  })
  function clearBackfill() {
    backfill.engine = null
    backfill.result = null
    delete errors.backfill
  }

  function reset() {
    for (const reader of readers) reader.clear()
    for (const controller of operations.values()) controller.abort()
    operations.clear()
    for (const id of Object.keys(errors) as ActionId[]) delete errors[id]
    for (const id of Object.keys(testResults) as CollectionId[]) delete testResults[id]
    clearCloroTests()
    backfill.engine = null
    backfill.result = null
    backfillKey = null
  }

  function rejectForbidden(error: unknown) {
    if (!(error instanceof ApiError) || error.status !== 403) return false
    forbidden.value = true
    reset()
    return true
  }

  function resource<T>(fetcher: (signal: AbortSignal) => Promise<T>) {
    let request: AbortController | undefined
    const state = shallowReactive({ data: null as T | null, loading: false, error: '' })
    function clear() {
      request?.abort()
      state.data = null
      state.loading = false
      state.error = ''
    }
    async function reload() {
      if (disposed || forbidden.value) return false
      request?.abort()
      const controller = (request = new AbortController())
      state.loading = true
      state.error = ''
      try {
        const value = await fetcher(controller.signal)
        if (controller.signal.aborted) return false
        state.data = value
        return true
      } catch (failure) {
        if (!controller.signal.aborted && !rejectForbidden(failure)) {
          state.data = null
          state.error = modelConfigError(failure)
        }
        return false
      } finally {
        if (!controller.signal.aborted) state.loading = false
      }
    }
    readers.push({ clear, reload })
    return Object.assign(state, { reload })
  }

  const cloro = resource(api.getCloro)
  const keys = resource(api.getKeys)
  const pool = resource(api.getPool)
  const research = resource(async (signal) => {
    const rows = await api.getResearch(signal)
    return rows.filter((row) => researchIds.some((id) => row.provider === id))
  })
  const answers = Object.fromEntries(
    answerIds.map((id) => [id, resource((signal) => api.getAnswer(id, signal))]),
  ) as Record<AnswerId, ReturnType<typeof resource<AnswerSettings>>>
  // 未迁移 057 不是读取失败：页面按全部启用展示连接配置，只隐藏开关并提示迁移。
  const visibility = resource(async (signal) => {
    try {
      return { migrated: true, items: (await modelVisibilityApi.list(signal)).items }
    } catch (failure) {
      if (failure instanceof ApiError && failure.code === notMigrated)
        return { migrated: false, items: [] as ModelVisibility[] }
      throw failure
    }
  })
  // 未迁移 060 同样不算读取失败：后端视同两个渠道都开启，页面只提示迁移、不显示开关。
  const channels = resource(async (signal) => {
    try {
      return { migrated: true, items: (await collectionChannelsApi.list(signal)).items }
    } catch (failure) {
      if (failure instanceof ApiError && failure.code === channelsNotMigrated)
        return { migrated: false, items: [] as CollectionChannel[] }
      throw failure
    }
  })
  // 未迁移 058 同样不算读取失败：写作仍退回 deepseek-article 配置，页面只提示迁移。
  const articleModels = resource(async (signal) => {
    try {
      return { migrated: true, items: sortArticleModels(await api.listArticleModels(signal)) }
    } catch (failure) {
      if (failure instanceof ApiError && failure.code === articleNotMigrated)
        return { migrated: false, items: [] as ArticleModel[] }
      throw failure
    }
  })

  // 未迁移 093 同样不算读取失败：页面只提示迁移。指标单独读取，失败不影响查看与修改设置。
  const routes = resource<RoutesData>(async (signal) => {
    try {
      return { migrated: true, ...(await platformRoutesApi.list(signal)) }
    } catch (failure) {
      if (failure instanceof ApiError && failure.code === routesNotMigrated)
        return { migrated: false, settings: null, platforms: [] }
      throw failure
    }
  })
  const routeMetrics = resource<PlatformRouteMetricsView>(async (signal) => {
    try {
      return await platformRoutesApi.metrics(signal)
    } catch (failure) {
      if (failure instanceof ApiError && failure.code === routesNotMigrated)
        return { windowDays: 7, platforms: [] }
      throw failure
    }
  })

  const working = computed(() => operations.size > 0)
  async function refresh() {
    if (disposed || working.value) return
    forbidden.value = false
    await Promise.all(readers.map((reader) => reader.reload()))
  }
  void refresh()
  onScopeDispose(() => {
    disposed = true
    reset()
  })

  // Cloro 设置和密钥共用可用性计数，两个功能模型共用一次列表读回。
  function group(id: ActionId) {
    if (id === 'keys') return 'cloro'
    // 补采与显示开关互斥：补采期间不能停用该模型，开关写入期间也不能发起补采。
    if (id === 'backfill') return 'visibility'
    if (id === 'openai-compatible' || id === 'deepseek-article') return 'research'
    return id
  }
  const busy = (id: ActionId) => operations.has(group(id))
  const feedback = (id: ActionId) => errors[id] || ''
  const clearFeedback = (id: ActionId) => {
    delete errors[id]
  }

  async function run(
    id: ActionId,
    work: (signal: AbortSignal) => Promise<void>,
    testing?: CollectionId,
  ) {
    if (disposed || forbidden.value || busy(id)) return false
    clearFeedback(id)
    const controller = new AbortController()
    const actionGroup = group(id)
    operations.set(actionGroup, controller)
    try {
      await work(controller.signal)
      return !controller.signal.aborted
    } catch (failure) {
      if (!controller.signal.aborted && !rejectForbidden(failure)) {
        const summary = modelConfigError(failure, testing !== undefined, testing)
        if (testing) testResults[testing] = { ok: false, summary, at: new Date().toISOString() }
        else errors[id] = summary
      }
      return false
    } finally {
      if (operations.get(actionGroup) === controller) operations.delete(actionGroup)
    }
  }

  type Reloadable = Pick<Reader, 'reload'>
  const cloroResources = [cloro, keys, pool]
  async function readBack(
    signal: AbortSignal,
    changed: Reloadable[],
    success: string,
    warning?: string,
  ) {
    if (signal.aborted) return
    const results = await Promise.all(changed.map((source) => source.reload()))
    if (signal.aborted) return
    if (results.some((loaded) => !loaded))
      toast.warning(`${warning || success}。部分数据读取失败，请刷新页面。`)
    else if (warning) toast.warning(warning)
    else toast.success(success)
  }
  function write(
    id: ActionId,
    send: (signal: AbortSignal) => Promise<unknown>,
    changed: Reloadable[],
    success: string,
  ) {
    return run(id, async (signal) => {
      await send(signal)
      if (signal.aborted) return
      if (id === 'keys' || id === 'cloro') clearCloroTests()
      else if (
        id !== 'openai-compatible' &&
        id !== 'deepseek-article' &&
        id !== 'visibility' &&
        id !== 'backfill' &&
        id !== 'channels' &&
        id !== 'routes' &&
        id !== 'article-models'
      )
        delete testResults[id]
      await readBack(signal, changed, success)
    })
  }
  function invalid(id: ActionId, message: string) {
    errors[id] = message
    return Promise.resolve(false)
  }
  const unavailable = '请先重新加载当前配置。'

  function saveCloro(draft: ModelDraft) {
    if (!cloro.data || cloro.loading) return invalid('cloro', unavailable)
    const error = validateDraft('cloro', draft)
    if (error) return invalid('cloro', error)
    return write(
      'cloro',
      (signal) => api.saveCloro(buildCloroBody(draft), signal),
      cloroResources,
      'Cloro 设置已保存',
    )
  }
  function saveAnswer(id: AnswerId, draft: ModelDraft) {
    const settings = answers[id].data
    if (!settings || answers[id].loading) return invalid(id, unavailable)
    const error = validateDraft(id, draft, settings.options)
    if (error) return invalid(id, error)
    return write(
      id,
      (signal) => api.saveAnswer(id, buildAnswerBody(settings, draft), signal),
      [answers[id]],
      '采集模型配置已保存',
    )
  }
  function saveResearch(id: ResearchId, draft: ModelDraft) {
    if (!research.data || research.loading) return invalid(id, unavailable)
    const row = research.data.find((settings) => settings.provider === id) ?? null
    const error = validateDraft(id, draft)
    if (error) return invalid(id, error)
    return write(
      id,
      (signal) => api.saveResearch(id, buildResearchBody(id, row, draft), signal),
      [research],
      '功能模型配置已保存',
    )
  }
  /** 全系统显示开关；带上读取时的修改时间，被他人改动（409）、模型不在目录（404）或未迁移时读回服务端状态。 */
  function setVisibility(engine: string, enabled: boolean) {
    const current = visibility.data?.items.find((item) => item.engine === engine)
    if (!current || visibility.loading) return invalid('visibility', unavailable)
    return run('visibility', async (signal) => {
      let updated: ModelVisibility
      try {
        updated = await modelVisibilityApi.update(
          engine,
          { enabled, expectedUpdatedAt: current.updatedAt },
          signal,
        )
      } catch (failure) {
        if (
          failure instanceof ApiError &&
          (failure.status === 409 || failure.status === 404 || failure.code === notMigrated)
        )
          void visibility.reload()
        throw failure
      }
      if (signal.aborted || !visibility.data) return
      visibility.data = {
        ...visibility.data,
        items: visibility.data.items.map((item) => (item.engine === engine ? updated : item)),
      }
      toast.success(`已在全系统${enabled ? '恢复显示' : '隐藏'}${current.displayName}`)
    })
  }
  /**
   * 补采今日：服务端逐个品牌同步处理，可能耗时数分钟；与显示开关共用占用状态，防止重复提交。
   * 每次点击生成一个幂等键（不限次数，每次按当时状态重新检查）；retry 为 true 时沿用同一模型上一次点击的键，
   * 服务端返回那次已下发的结果而不重复下发。
   * 模型已被停用（400）、不在目录（404）或未迁移时读回服务端开关状态；请求超时单独提示（服务端可能仍在执行）。
   */
  function backfillToday(engine: string, retry = false) {
    const current = visibility.data?.items.find((item) => item.engine === engine)
    if (busy('backfill')) return Promise.resolve(false)
    clearBackfill()
    if (!current || visibility.loading) return invalid('backfill', unavailable)
    if (!current.enabled) return invalid('backfill', modelConfigError(backfillDisabled))
    const key = retry && backfillKey?.engine === engine ? backfillKey.key : newBackfillKey('model')
    backfillKey = { engine, key }
    return run('backfill', async (signal) => {
      backfill.engine = engine
      let view: ModelBackfillToday
      try {
        view = await modelVisibilityApi.backfillToday(engine, key, undefined, signal)
      } catch (failure) {
        if (
          failure instanceof ApiError &&
          (failure.code === 'MODEL_DISABLED' ||
            failure.status === 404 ||
            failure.code === notMigrated)
        )
          void visibility.reload()
        if (isTimeout(failure)) throw new ApiError(failure.message, 0, backfillTimeout)
        throw failure
      }
      if (signal.aborted) return
      backfill.result = view
    })
  }
  /** 采集渠道全局开关；与模型开关同样带上读取时的修改时间，409 / 404 / 未迁移时读回服务端状态。 */
  function setChannel(channel: ShownChannel, enabled: boolean) {
    const current = channels.data?.items.find((item) => item.channel === channel)
    if (!current || channels.loading) return invalid('channels', unavailable)
    return run('channels', async (signal) => {
      let updated: CollectionChannel
      try {
        updated = await collectionChannelsApi.update(
          channel,
          { enabled, expectedUpdatedAt: current.updatedAt },
          signal,
        )
      } catch (failure) {
        if (
          failure instanceof ApiError &&
          (failure.status === 409 ||
            failure.status === 404 ||
            failure.code === channelsNotMigrated ||
            failure.code === webChannelNotMigrated)
        )
          void channels.reload()
        throw failure
      }
      if (signal.aborted || !channels.data) return
      channels.data = {
        ...channels.data,
        items: channels.data.items.map((item) => (item.channel === channel ? updated : item)),
      }
      toast.success(`已${enabled ? '开启' : '关闭'}${channelNames[channel]}`)
      // 渠道是否可用随开关变化。
      void routes.reload()
    })
  }
  /** 写入主备设置或切换时刻；冲突、不存在、未迁移时先读回服务端设置，不自动重试。 */
  async function writeRoutes(
    send: (signal: AbortSignal) => Promise<unknown>,
  ): Promise<RouteSaveOutcome> {
    let outcome: RouteSaveOutcome = 'failed'
    const done = await run('routes', async (signal) => {
      try {
        await send(signal)
      } catch (failure) {
        const code = failure instanceof ApiError ? failure.code : ''
        const conflict = code === 'PLATFORM_ROUTE_CONFLICT'
        if (conflict || code === 'PLATFORM_NOT_FOUND' || code === routesNotMigrated) {
          const loaded = await routes.reload()
          outcome = conflict && loaded && routes.data?.migrated ? 'conflict' : 'closed'
          if (outcome === 'closed' && !signal.aborted)
            toast.warning(
              conflict
                ? '已被其他管理员修改，最新设置读取失败，请重试。'
                : modelConfigError(failure),
            )
        }
        throw failure
      }
      if (!signal.aborted) void routeMetrics.reload()
    })
    return done ? 'saved' : outcome
  }
  /** 修改一个平台的主备渠道；没有任何达标门槛，下一轮起生效。 */
  async function saveRoute(platformKey: string, draft: RouteDraft): Promise<RouteSaveOutcome> {
    const current = routes.data?.platforms.find((item) => item.platformKey === platformKey)
    if (!current || routes.loading) {
      await invalid('routes', unavailable)
      return 'failed'
    }
    return writeRoutes(async (signal) => {
      const updated = await platformRoutesApi.update(
        platformKey,
        buildRouteBody(current, draft),
        signal,
      )
      if (signal.aborted || !routes.data) return
      routes.data = {
        ...routes.data,
        platforms: routes.data.platforms.map((item) =>
          item.platformKey === platformKey ? updated : item,
        ),
      }
      toast.success(`${routeName(updated)}的采集方式已保存，下一轮开始生效`)
    })
  }
  /** 修改全部平台共用的切换时刻（1–12 的整数小时）。 */
  async function saveSwitchHours(value: number | string): Promise<RouteSaveOutcome> {
    const current = routes.data?.settings
    if (!current || routes.loading) {
      await invalid('routes', unavailable)
      return 'failed'
    }
    const hours = parseSwitchHours(value)
    if (hours === null) {
      await invalid('routes', SWITCH_HOURS_ERROR)
      return 'failed'
    }
    return writeRoutes(async (signal) => {
      const settings = await platformRoutesApi.updateSettings(
        buildSettingsBody(current, hours),
        signal,
      )
      if (signal.aborted || !routes.data) return
      routes.data = { ...routes.data, settings }
      toast.success('切换时刻已保存，下一轮开始生效')
    })
  }
  /** 新增（id 为空）或整行修改文章写作模型；启停也走这里。Key 留空时保留原 Key。 */
  function saveArticleModel(id: string | null, draft: ArticleModelDraft) {
    const list = articleModels.data
    if (!list?.migrated || articleModels.loading) return invalid('article-models', unavailable)
    if (!id && list.items.length >= ARTICLE_MODEL_LIMIT)
      return invalid(
        'article-models',
        `文章写作模型最多配置 ${ARTICLE_MODEL_LIMIT} 个，请先删除不用的模型。`,
      )
    const error = validateArticleModel(draft, !id)
    if (error) return invalid('article-models', error)
    const body = buildArticleModelBody(draft)
    return writeArticleModels(
      (signal) =>
        id ? api.updateArticleModel(id, body, signal) : api.createArticleModel(body, signal),
      id ? '文章写作模型已保存' : '文章写作模型已添加',
    )
  }
  /**
   * 调整调用顺序：交换相邻两行的优先级（相同时把移动的一行错开 1），逐行整行写入。
   * 后端没有批量排序接口；任一次失败都读回列表，以服务端顺序为准。
   */
  function moveArticleModel(id: string, direction: -1 | 1) {
    const list = articleModels.data
    if (!list?.migrated || articleModels.loading) return invalid('article-models', unavailable)
    const index = list.items.findIndex((model) => model.id === id)
    const moving = list.items[index]
    const other = list.items[index + direction]
    if (!moving || !other) return Promise.resolve(false)
    const [from, to] = [Number(moving.priority), Number(other.priority)]
    let next: [number, number] = [to, from]
    if (from === to)
      next =
        direction < 0
          ? from > 1
            ? [from - 1, to]
            : [from, to + 1]
          : from < 999
            ? [from + 1, to]
            : [from, to - 1]
    const pairs: [ArticleModel, number][] = [
      [moving, next[0]],
      [other, next[1]],
    ]
    const writes = pairs.filter(([model, priority]) => Number(model.priority) !== priority)
    return writeArticleModels(
      async (signal) => {
        for (const [model, priority] of writes) {
          const body = buildArticleModelBody({ ...articleModelDraft(model), priority })
          await api.updateArticleModel(model.id, body, signal)
        }
      },
      '调用顺序已更新',
      true,
    )
  }
  function deleteArticleModel(id: string) {
    if (!articleModels.data?.migrated || articleModels.loading)
      return invalid('article-models', unavailable)
    return writeArticleModels((signal) => api.deleteArticleModel(id, signal), '文章写作模型已删除')
  }
  // 不存在、已满或未迁移说明本页列表已过期：保留错误提示，同时读回服务端列表。
  function writeArticleModels(
    send: (signal: AbortSignal) => Promise<unknown>,
    success: string,
    reloadOnAnyFailure = false,
  ) {
    return write(
      'article-models',
      async (signal) => {
        try {
          await send(signal)
        } catch (failure) {
          if (
            reloadOnAnyFailure ||
            (failure instanceof ApiError &&
              [
                'ARTICLE_MODEL_NOT_FOUND',
                'ARTICLE_MODEL_LIMIT_REACHED',
                articleNotMigrated,
              ].includes(failure.code))
          )
            void articleModels.reload()
          throw failure
        }
      },
      [articleModels],
      success,
    )
  }
  function addKey(accountLabel: string, apiKey: string) {
    const error = validateKey(accountLabel, apiKey)
    if (error) return invalid('keys', error)
    return write(
      'keys',
      (signal) => api.addKey({ accountLabel: accountLabel.trim(), apiKey }, signal),
      cloroResources,
      '密钥已添加',
    )
  }
  function setKeyEnabled(id: string, enabled: boolean) {
    return write(
      'keys',
      (signal) => api.setKeyEnabled(id, enabled, signal),
      cloroResources,
      enabled ? '密钥已启用' : '密钥已停用',
    )
  }
  function archiveKey(id: string) {
    return write('keys', (signal) => api.archiveKey(id, signal), cloroResources, '密钥已归档')
  }
  function refreshCredits(id?: string) {
    return run('keys', async (signal) => {
      const previous = new Map(keys.data?.map((key) => [key.id, key.creditsCheckedAt]))
      const rows = id ? [await api.refreshKey(id, signal)] : await api.refreshKeys(signal)
      // 查询失败时后端同样返回 200，并同时设置本次检查与错误时间；成功刷新保留历史错误。
      const failed = rows.filter(
        (row) =>
          (id || (row.enabled && row.creditsCheckedAt !== previous.get(row.id))) &&
          row.lastErrorCode &&
          row.lastErrorAt &&
          row.lastErrorAt === row.creditsCheckedAt,
      ).length
      await readBack(
        signal,
        cloroResources,
        id ? '额度查询已完成' : '本批额度查询已完成',
        failed ? `${failed} 个密钥的额度查询失败，请稍后重试` : undefined,
      )
    })
  }
  async function testModel(id: CollectionId, model?: CloroModel) {
    const source = id === 'cloro' ? cloro : answers[id]
    if (source.loading || !source.data) return invalid(id, unavailable)
    const timeout = id === 'cloro' ? null : answers[id].data!.timeoutSeconds
    const previous = testResults[id]
    const done = await run(
      id,
      async (signal) => {
        delete testResults[id]
        const { elapsedMs, answerLength, answerPresent } = await api.test(
          id,
          timeout,
          signal,
          model,
        )
        if (signal.aborted) return
        const elapsed = `耗时 ${(elapsedMs / 1000).toFixed(1)} 秒`
        testResults[id] = {
          at: new Date().toISOString(),
          ok: answerPresent,
          summary: answerPresent
            ? `${elapsed}，回答 ${answerLength} 字。`
            : `接口已响应，但未返回有效回答。${elapsed}。`,
        }
      },
      id,
    )
    // 只记录本次产生的结果（被占用而未执行时 testResults 不变）。
    if (id === 'cloro' && model && testResults.cloro && testResults.cloro !== previous)
      cloroTests[model] = testResults.cloro
    return done
  }
  return {
    cloro,
    keys,
    pool,
    research,
    answers,
    visibility,
    channels,
    routes,
    routeMetrics,
    articleModels,
    forbidden,
    working,
    refresh,
    busy,
    feedback,
    clearFeedback,
    saveCloro,
    saveAnswer,
    saveResearch,
    addKey,
    setKeyEnabled,
    archiveKey,
    refreshCredits,
    testModel,
    testResults,
    cloroTests,
    setVisibility,
    backfill,
    backfillToday,
    clearBackfill,
    setChannel,
    saveRoute,
    saveSwitchHours,
    saveArticleModel,
    moveArticleModel,
    deleteArticleModel,
  }
}
