// 任务监控页「全局补采」：确认 → 结果弹窗（请求中不可关闭）→ 失败可重试。
// 每次确认是一次新的点击，生成新的 Idempotency-Key；结果弹窗里的「重试」沿用同一个键，
// 超时或网络失败后服务端可能已经下发，同键重试只返回已下发的结果，不会重复下发。
import { onScopeDispose, ref, shallowRef } from 'vue'
import { adminMonitoringApi, type GlobalBackfillToday } from '@/api/adminMonitoring'
import { globalBackfillError, newBackfillKey } from '@/views/Admin/backfill/logic'

export interface GlobalBackfillDeps {
  run?: (idempotencyKey: string, signal: AbortSignal) => Promise<GlobalBackfillToday>
  newKey?: () => string
}

export function useGlobalBackfill(deps: GlobalBackfillDeps = {}) {
  const run =
    deps.run ??
    ((key: string, signal: AbortSignal) => adminMonitoringApi.backfillToday(key, undefined, signal))
  const newKey = deps.newKey ?? (() => newBackfillKey('global'))

  /** 确认框是否打开。 */
  const confirming = ref(false)
  /** 结果弹窗是否打开。 */
  const open = ref(false)
  const loading = ref(false)
  const error = ref('')
  const result = shallowRef<GlobalBackfillToday | null>(null)
  let key: string | null = null
  let controller: AbortController | null = null

  function request() {
    if (loading.value) return
    confirming.value = true
  }
  function cancel() {
    confirming.value = false
  }
  async function send(): Promise<boolean> {
    if (!key) return false
    controller?.abort()
    const current = (controller = new AbortController())
    open.value = true
    loading.value = true
    error.value = ''
    result.value = null
    try {
      const view = await run(key, current.signal)
      if (current.signal.aborted) return false
      result.value = view
      return true
    } catch (failure) {
      if (current.signal.aborted) return false
      error.value = globalBackfillError(failure)
      return false
    } finally {
      if (controller === current) {
        controller = null
        loading.value = false
      }
    }
  }
  /** 确认后发起：一次新的点击，生成新的幂等键。 */
  function start() {
    if (loading.value) return Promise.resolve(false)
    confirming.value = false
    key = newKey()
    return send()
  }
  /** 结果弹窗里的「重试」：沿用这次点击的幂等键。 */
  function retry() {
    if (loading.value) return Promise.resolve(false)
    return send()
  }
  /** 关闭结果弹窗；请求中不可关闭。 */
  function close() {
    if (loading.value) return
    open.value = false
    error.value = ''
    result.value = null
    key = null
  }

  onScopeDispose(() => {
    controller?.abort()
    controller = null
  })

  return { confirming, open, loading, error, result, request, cancel, start, retry, close }
}
