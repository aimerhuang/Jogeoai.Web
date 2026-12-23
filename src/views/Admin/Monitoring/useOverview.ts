// 任务大盘：实时部分 15 秒轮询（overview?part=live），窗口部分只在进入页面、切换窗口、切换系统租户开关和手动刷新时请求（part=all）。
// 写法照 src/views/ModelAnswer/useTaskStatus.ts：setTimeout 链 + AbortController + 代数号丢弃迟到响应，不用 setInterval。
// - 页面隐藏时定时器到点既不请求也不排下一次；重新可见时立即请求一次。
// - 失败按 15 → 30 → 60 秒退避，成功后恢复 15 秒；401 / 403 停止轮询（需要手动刷新才会再请求）。
// - 卸载时取消在途请求、清掉定时器。
import { onScopeDispose, ref, shallowRef, watch } from 'vue'
import {
  adminMonitoringApi,
  type AdminMonitoringLive,
  type AdminMonitoringOverview,
  type AdminMonitoringOverviewQuery,
  type AdminMonitoringWindowSummary,
  type MonitoringWindow,
} from '@/api/adminMonitoring'
import { isAuthStop, liveDelay, monitoringErrorMessage } from './logic'

export type OverviewFetcher = (
  params: AdminMonitoringOverviewQuery,
  signal: AbortSignal,
) => Promise<AdminMonitoringOverview>

export interface OverviewDeps {
  window: () => MonitoringWindow
  includeSystemTenants: () => boolean
  api?: OverviewFetcher
  isVisible?: () => boolean
  subscribeVisibility?: (handler: () => void) => () => void
  setTimer?: (fn: () => void, ms: number) => unknown
  clearTimer?: (handle: unknown) => void
}

const defaultVisible = () =>
  typeof document === 'undefined' || document.visibilityState !== 'hidden'
function defaultSubscribe(handler: () => void): () => void {
  if (typeof document === 'undefined') return () => {}
  document.addEventListener('visibilitychange', handler)
  return () => document.removeEventListener('visibilitychange', handler)
}

export function useOverview(deps: OverviewDeps) {
  const api = deps.api ?? ((params, signal) => adminMonitoringApi.overview(params, signal))
  const isVisible = deps.isVisible ?? defaultVisible
  const setTimer = deps.setTimer ?? ((fn: () => void, ms: number) => setTimeout(fn, ms))
  const clearTimer =
    deps.clearTimer ?? ((handle: unknown) => clearTimeout(handle as ReturnType<typeof setTimeout>))

  /** 实时部分；首次加载前或切换系统租户开关后为 null。 */
  const live = shallowRef<AdminMonitoringLive | null>(null)
  /** 窗口部分；首次加载前或切换窗口 / 开关后为 null。 */
  const window = shallowRef<AdminMonitoringWindowSummary | null>(null)
  const loadingWindow = ref(false)
  const loadingLive = ref(false)
  /** 窗口部分（连同实时部分）加载失败的提示。 */
  const windowError = ref('')
  /** 最近一次实时轮询失败的提示（保留上一份数字）。 */
  const liveError = ref('')
  /** 401 / 403 后停止轮询。 */
  const stopped = ref(false)
  /** 当前的失败对象，供页面判断无权限。 */
  const failure = shallowRef<unknown>()

  let generation = 0
  let controller: AbortController | undefined
  let timer: unknown
  let failures = 0
  let disposed = false

  function stopTimer() {
    if (timer !== undefined) clearTimer(timer)
    timer = undefined
  }
  function abort() {
    generation++
    controller?.abort()
    controller = undefined
    loadingLive.value = false
    loadingWindow.value = false
  }
  function schedule() {
    stopTimer()
    if (disposed || stopped.value) return
    timer = setTimer(() => {
      timer = undefined
      // 隐藏时不请求也不排下一次；回到可见时由可见性回调立即请求。
      if (isVisible()) void poll()
    }, liveDelay(failures))
  }
  function params(part: 'all' | 'live'): AdminMonitoringOverviewQuery {
    const query: AdminMonitoringOverviewQuery = { window: deps.window() }
    if (deps.includeSystemTenants()) query.includeSystemTenants = true
    if (part === 'live') query.part = 'live'
    return query
  }
  function stopOn(reason: unknown) {
    if (!isAuthStop(reason)) return false
    stopped.value = true
    stopTimer()
    return true
  }

  /** 实时部分轮询一次。 */
  async function poll(): Promise<void> {
    if (disposed || stopped.value || loadingWindow.value) return
    stopTimer()
    controller?.abort()
    const id = ++generation
    const current = new AbortController()
    controller = current
    loadingLive.value = true
    try {
      const view = await api(params('live'), current.signal)
      if (disposed || id !== generation) return
      live.value = view.live
      liveError.value = ''
      failures = 0
      schedule()
    } catch (reason) {
      if (disposed || id !== generation || current.signal.aborted) return
      failure.value = reason
      liveError.value = monitoringErrorMessage(reason)
      failures++
      if (!stopOn(reason)) schedule()
    } finally {
      if (id === generation) {
        loadingLive.value = false
        if (controller === current) controller = undefined
      }
    }
  }

  /** 实时与窗口一起加载（进入页面、切换窗口或开关、手动刷新）；会恢复已停止的轮询。 */
  async function load(): Promise<void> {
    if (disposed) return
    stopTimer()
    abort()
    stopped.value = false
    failures = 0
    const id = generation
    const current = new AbortController()
    controller = current
    loadingWindow.value = true
    windowError.value = ''
    failure.value = undefined
    try {
      const view = await api(params('all'), current.signal)
      if (disposed || id !== generation) return
      live.value = view.live
      window.value = view.window
      liveError.value = ''
    } catch (reason) {
      if (disposed || id !== generation || current.signal.aborted) return
      failure.value = reason
      windowError.value = monitoringErrorMessage(reason)
      if (stopOn(reason)) return
    } finally {
      if (id === generation) {
        loadingWindow.value = false
        if (controller === current) controller = undefined
      }
    }
    if (!disposed && id === generation) schedule()
  }

  // 系统租户开关变化：两部分都清空；只换窗口：清空窗口部分，实时数字保留到新响应到达。
  watch(
    () => [deps.window(), deps.includeSystemTenants()] as const,
    (next, previous) => {
      if (!previous || next[1] !== previous[1]) live.value = null
      window.value = null
      void load()
    },
    { immediate: true },
  )

  const unsubscribe = (deps.subscribeVisibility ?? defaultSubscribe)(() => {
    if (isVisible() && !stopped.value && !loadingWindow.value) void poll()
  })

  onScopeDispose(() => {
    disposed = true
    stopTimer()
    abort()
    unsubscribe()
  })

  return {
    live,
    window,
    loadingLive,
    loadingWindow,
    liveError,
    windowError,
    stopped,
    failure,
    refresh: load,
  }
}
