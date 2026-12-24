// 任务监控顶部状态条：Cloro key 池（GET /providers/cloro/pool）与采集容量（GET /admin/collector-app/capacity）。
// 两个接口互不影响：任何一个失败只在各自的位置显示「暂时无法获取」，不挡页面其余部分。
// 进入页面、手动刷新、每 60 秒各请求一次；页面隐藏时定时器到点不请求也不排下一次，重新可见时立即请求。
import { onScopeDispose, ref, shallowRef } from 'vue'
import { adminMonitoringApi, type CloroPool, type CollectionCapacity } from '@/api/adminMonitoring'
import { isAuthStop, STATUS_POLL_MS } from './logic'

export interface StatusSource<T> {
  data: T | null
  loading: boolean
  /** 失败时为 true，界面显示「暂时无法获取」。 */
  error: boolean
}

export interface MonitoringStatusDeps {
  pool?: (signal: AbortSignal) => Promise<CloroPool>
  capacity?: (signal: AbortSignal) => Promise<CollectionCapacity[]>
  isVisible?: () => boolean
  subscribeVisibility?: (handler: () => void) => () => void
}

const defaultVisible = () =>
  typeof document === 'undefined' || document.visibilityState !== 'hidden'
function defaultSubscribe(handler: () => void): () => void {
  if (typeof document === 'undefined') return () => {}
  document.addEventListener('visibilitychange', handler)
  return () => document.removeEventListener('visibilitychange', handler)
}

export function useMonitoringStatus(deps: MonitoringStatusDeps = {}) {
  const isVisible = deps.isVisible ?? defaultVisible
  const pool = shallowRef<StatusSource<CloroPool>>({ data: null, loading: false, error: false })
  const capacity = shallowRef<StatusSource<CollectionCapacity[]>>({
    data: null,
    loading: false,
    error: false,
  })
  /** 两个接口都返回 401 / 403 时停止定时刷新。 */
  const stopped = ref(false)

  let disposed = false
  let timer: ReturnType<typeof setTimeout> | undefined
  const controllers = new Map<string, AbortController>()

  async function fetchOne<T>(
    name: string,
    target: typeof pool | typeof capacity,
    fetcher: (signal: AbortSignal) => Promise<T>,
  ): Promise<boolean> {
    controllers.get(name)?.abort()
    const controller = new AbortController()
    controllers.set(name, controller)
    const source = target as unknown as { value: StatusSource<T> }
    source.value = { ...source.value, loading: true }
    try {
      const data = await fetcher(controller.signal)
      if (disposed || controller.signal.aborted) return false
      source.value = { data, loading: false, error: false }
      return false
    } catch (reason) {
      if (disposed || controller.signal.aborted) return false
      source.value = { ...source.value, loading: false, error: true }
      return isAuthStop(reason)
    } finally {
      if (controllers.get(name) === controller) controllers.delete(name)
    }
  }

  function schedule() {
    clearTimeout(timer)
    if (disposed || stopped.value) return
    timer = setTimeout(() => {
      timer = undefined
      if (isVisible()) void refresh()
    }, STATUS_POLL_MS)
  }

  async function refresh(): Promise<void> {
    if (disposed) return
    clearTimeout(timer)
    stopped.value = false
    const [poolStop, capacityStop] = await Promise.all([
      fetchOne('pool', pool, deps.pool ?? ((signal) => adminMonitoringApi.cloroPool(signal))),
      fetchOne(
        'capacity',
        capacity,
        deps.capacity ?? ((signal) => adminMonitoringApi.capacity(signal)),
      ),
    ])
    if (disposed) return
    stopped.value = poolStop && capacityStop
    schedule()
  }

  const unsubscribe = (deps.subscribeVisibility ?? defaultSubscribe)(() => {
    if (isVisible() && !stopped.value) void refresh()
  })
  void refresh()

  onScopeDispose(() => {
    disposed = true
    clearTimeout(timer)
    for (const controller of controllers.values()) controller.abort()
    controllers.clear()
    unsubscribe()
  })

  return { pool, capacity, stopped, refresh }
}
