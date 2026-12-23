// 回答记录页右上角的采集状态（接口名「任务透视」）：轮询 monitoring/task-status。
// setTimeout 链 + AbortController + generation 丢弃过期响应；有活跃任务时 15 秒、空闲 60 秒；
// 页面隐藏时只续期不请求，重新可见时立即请求；失败按指数退避（上限 60 秒）重试并保留上一份数字。
// 品牌、团队或筛选变化时取消在途请求、清空旧数字并立即重新请求。
import { onScopeDispose, ref, shallowRef, watch } from 'vue'
import { monitoringApi, type MonitoringTaskStatusParams } from '@/api/answer'
import type { Schema } from '@/types'
import type { CitationWindow } from '@/utils/window'
import { buildRecordsParams, toCount, type AnswerFilters } from './logic'

type TaskStatusView = Schema<'MonitoringTaskStatusView'>

/** 有排队、执行或解析中的任务时的轮询间隔。 */
export const TASK_STATUS_ACTIVE_MS = 15_000
/** 实时三项全为 0 时的轮询间隔。 */
export const TASK_STATUS_IDLE_MS = 60_000
/** 失败退避的起点与上限。 */
export const TASK_STATUS_BACKOFF_BASE_MS = 15_000
export const TASK_STATUS_BACKOFF_MAX_MS = 60_000

/** 状态条使用的计数（接口的 int64 可能以字符串返回，这里统一成数字，缺失按 0）。 */
export interface TaskStatusCounts {
  active: boolean
  queued: number
  running: number
  analyzing: number
  analyzingMentions: number
  analyzingReputation: number
  completed: number
  failed: number
  notCollected: number
}

const count = (value: unknown) => toCount(value) ?? 0

export function normalizeTaskStatus(view: TaskStatusView): TaskStatusCounts {
  const live = view.live ?? ({} as Partial<TaskStatusView['live']>)
  const window = view.window ?? ({} as Partial<TaskStatusView['window']>)
  const counts = {
    queued: count(live.queued),
    running: count(live.running),
    analyzing: count(live.analyzing),
    analyzingMentions: count(live.analyzingMentions),
    analyzingReputation: count(live.analyzingReputation),
    completed: count(window.completed),
    failed: count(window.failed),
    notCollected: count(window.notCollected),
  }
  const active =
    typeof view.active === 'boolean'
      ? view.active
      : counts.queued + counts.running + counts.analyzing > 0
  return { active, ...counts }
}

/** 下一次轮询的间隔：失败时按 15s、30s、60s… 退避（上限 60s），否则按是否有活跃任务。 */
export function taskStatusDelay(active: boolean, failures: number): number {
  if (failures > 0)
    return Math.min(TASK_STATUS_BACKOFF_BASE_MS * 2 ** (failures - 1), TASK_STATUS_BACKOFF_MAX_MS)
  return active ? TASK_STATUS_ACTIVE_MS : TASK_STATUS_IDLE_MS
}

/** 新回答数：状态条的已完成数比列表加载时的基线多出的部分；基线或数字未知时为 0。 */
export function newAnswerCount(
  completed: number | null | undefined,
  baseline: number | null | undefined,
): number {
  if (completed === null || completed === undefined || baseline === null || baseline === undefined)
    return 0
  return Math.max(0, completed - baseline)
}

/** 一份任务透视结果及其请求发出时刻（与列表加载开始时刻比较，判断能否作为「新回答」基线）。 */
export interface TaskStatusSample {
  counts: TaskStatusCounts
  requestedAt: number
}

/**
 * 列表首页按新快照加载成功后如何取得「新回答」基线：
 * - use：当前筛选下已有一份在列表请求发出之后才发出的结果（与列表并发测得），直接作为基线；
 * - wait：这样一份请求仍在途，等它的响应（onData）建立基线；
 * - refresh：只有列表请求之前的结果（如 reloadFresh、快照重建、仅列表筛选变化），需立即补请求一次。
 * 筛选或品牌变化时任务透视已随列表同时重新请求，因此不会为同一次切换重复请求。
 */
export function baselineAction(
  since: number,
  latest: TaskStatusSample | null,
  pendingSince: number | null,
): 'use' | 'wait' | 'refresh' {
  if (latest && latest.requestedAt >= since) return 'use'
  if (pendingSince !== null && pendingSince >= since) return 'wait'
  return 'refresh'
}

/** 「更新于 HH:mm:ss」（浏览器本地时间）。 */
export function formatClock(ms: number): string {
  const date = new Date(ms)
  const pad = (value: number) => String(value).padStart(2, '0')
  return `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
}

/**
 * 任务透视的请求参数：与回答记录列表首页同一组来源筛选与时间窗口（模型、口碑下钻的平台、全渠道口径、from/to/timeZone），
 * 不带快照、搜索、提及、标签、提问、口碑等列表专属条件（后端会以 400 INVALID_FILTER 拒绝）。
 * 与列表一样按 all 查询。
 */
export function buildTaskStatusParams(
  filters: AnswerFilters,
  window: CitationWindow,
): MonitoringTaskStatusParams {
  const records = buildRecordsParams(filters, window)
  const params: MonitoringTaskStatusParams = {
    from: records.from,
    to: records.to,
    collectionScope: records.collectionScope ?? 'all',
  }
  if (records.timeZone) params.timeZone = records.timeZone
  if (records.engine?.length) params.engine = [...records.engine]
  if (records.provider?.length) params.provider = [...records.provider]
  if (records.captureMode?.length) params.captureMode = [...records.captureMode]
  return params
}

/**
 * 决定何时重新请求的筛选键：只含影响计数的筛选，不含随时间推进的预设窗口终点
 * （预设窗口在每次请求时按当时时刻重新计算，已完成数因此能随新回答增长）。
 */
export function taskStatusScopeKey(filters: AnswerFilters, timeZone?: string): string {
  return JSON.stringify([
    filters.engines,
    filters.reportEngines ?? [],
    filters.range,
    filters.windowStart ?? '',
    filters.windowEnd ?? '',
    filters.collectionScope ?? 'all',
    filters.provider,
    filters.captureMode,
    timeZone ?? '',
  ])
}

export type TaskStatusFetcher = (
  siteId: string,
  params: MonitoringTaskStatusParams,
  signal: AbortSignal,
) => Promise<TaskStatusView>

export interface TaskStatusDeps {
  /** 页面作用域（团队:品牌）；空串表示未选品牌，不请求。 */
  contextKey: () => string
  siteId: () => string
  /** 筛选键（见 taskStatusScopeKey）；变化时立即重新请求。 */
  scopeKey: () => string
  /** 每次请求时构造参数。 */
  params: () => MonitoringTaskStatusParams
  /** 每次成功响应后回调（列表据此记录已完成数基线）；requestedAt 为该请求发出时刻（now()）。 */
  onData?: (counts: TaskStatusCounts, requestedAt: number) => void
  api?: TaskStatusFetcher
  /** 页面不可见时只续期不请求；默认读 document.visibilityState。 */
  isVisible?: () => boolean
  /** 订阅可见性变化，返回取消订阅；默认监听 document 的 visibilitychange。 */
  subscribeVisibility?: (handler: () => void) => () => void
  setTimer?: (fn: () => void, ms: number) => unknown
  clearTimer?: (handle: unknown) => void
  now?: () => number
}

const defaultFetcher: TaskStatusFetcher = (siteId, params, signal) =>
  monitoringApi.taskStatus(siteId, params, signal)

const defaultVisible = () =>
  typeof document === 'undefined' || document.visibilityState !== 'hidden'

function defaultSubscribe(handler: () => void): () => void {
  if (typeof document === 'undefined') return () => {}
  document.addEventListener('visibilitychange', handler)
  return () => document.removeEventListener('visibilitychange', handler)
}

export function useTaskStatus(deps: TaskStatusDeps) {
  const api = deps.api ?? defaultFetcher
  const isVisible = deps.isVisible ?? defaultVisible
  const setTimer = deps.setTimer ?? ((fn: () => void, ms: number) => setTimeout(fn, ms))
  const clearTimer =
    deps.clearTimer ?? ((handle: unknown) => clearTimeout(handle as ReturnType<typeof setTimeout>))
  const now = deps.now ?? Date.now

  /** 最近一次成功的计数；首次加载前或切换品牌/筛选后为 null（显示「–」）。 */
  const data = shallowRef<TaskStatusCounts | null>(null)
  /** 最近一次请求失败（保留上一份数字，显示「状态暂不可用」）。 */
  const error = ref(false)
  const loading = ref(false)
  /** 最近一次成功的服务端时间（毫秒）；无效时取本地时间。 */
  const updatedAt = ref<number | null>(null)

  let generation = 0
  let controller: AbortController | undefined
  let timer: unknown
  let failures = 0
  let disposed = false
  /** 当前筛选下最近一份成功结果及其请求时刻；筛选或品牌变化时清空。 */
  let latest: TaskStatusSample | null = null
  /** 在途请求的发出时刻；无在途请求时为 null。 */
  let pendingSince: number | null = null

  function stopTimer() {
    if (timer !== undefined) clearTimer(timer)
    timer = undefined
  }

  function schedule(ms: number) {
    stopTimer()
    timer = setTimer(() => {
      timer = undefined
      void fetchNow()
    }, ms)
  }

  async function fetchNow(): Promise<void> {
    if (disposed) return
    const siteId = deps.siteId()
    if (!deps.contextKey() || !siteId) return
    if (!isVisible()) {
      schedule(taskStatusDelay(data.value?.active ?? false, failures))
      return
    }
    stopTimer()
    controller?.abort()
    const id = ++generation
    const current = new AbortController()
    controller = current
    const requestedAt = now()
    pendingSince = requestedAt
    loading.value = true
    try {
      const view = await api(siteId, deps.params(), current.signal)
      if (disposed || id !== generation || current.signal.aborted) return
      const counts = normalizeTaskStatus(view)
      const asOf = Date.parse(view.asOf)
      failures = 0
      error.value = false
      data.value = counts
      latest = { counts, requestedAt }
      updatedAt.value = Number.isFinite(asOf) ? asOf : now()
      pendingSince = null
      deps.onData?.(counts, requestedAt)
      schedule(taskStatusDelay(counts.active, 0))
    } catch {
      if (disposed || id !== generation || current.signal.aborted) return
      failures++
      error.value = true
      schedule(taskStatusDelay(data.value?.active ?? false, failures))
    } finally {
      if (id === generation) {
        loading.value = false
        pendingSince = null
        if (controller === current) controller = undefined
      }
    }
  }

  /** 立即请求一次（页面重新可见、列表刷新后）；页面隐藏时只续期。 */
  function refresh() {
    void fetchNow()
  }

  function cancel() {
    generation++
    controller?.abort()
    controller = undefined
    pendingSince = null
    stopTimer()
    loading.value = false
  }

  // 字符串键：内容不变的重新赋值（如筛选对象被整体替换）不触发重新请求。
  watch(
    () => {
      const context = deps.contextKey()
      return context ? JSON.stringify([context, deps.scopeKey()]) : ''
    },
    (key) => {
      cancel()
      failures = 0
      error.value = false
      data.value = null
      latest = null
      updatedAt.value = null
      if (key) void fetchNow()
    },
    { immediate: true },
  )

  const unsubscribe = (deps.subscribeVisibility ?? defaultSubscribe)(() => {
    if (isVisible()) refresh()
  })

  onScopeDispose(() => {
    disposed = true
    cancel()
    unsubscribe()
  })

  /**
   * 列表首页按新快照加载成功后调用（since 为列表请求发出时刻，与 now() 同一时钟）：
   * 已有并发测得的结果时直接交给 apply 作基线，有并发请求在途时等待其 onData，否则立即补请求一次。
   */
  function settleBaseline(since: number, apply: (sample: TaskStatusSample) => void) {
    const action = baselineAction(since, latest, pendingSince)
    if (action === 'use' && latest) apply(latest)
    else if (action === 'refresh') refresh()
  }

  return { data, error, loading, updatedAt, refresh, settleBaseline }
}
