import { computed, onScopeDispose, ref, shallowRef, watch } from 'vue'
import { contentApi, type ArticleMonitoringBilling } from '@/api/content'
import { ApiError, errorMessage } from '@/utils/request'

export interface MonitoringBillingOptions {
  contextKey: () => string
  siteId: () => string
  /** viewer 不请求（后端 403）。 */
  enabled: () => boolean
  api?: Pick<typeof contentApi, 'monitoringBilling'>
}

/** 卡片状态：ok（有数据）/ loading / forbidden（viewer 或 403，不渲染）/ legacy（旧 API 404）/ error。 */
export type MonitoringBillingState = 'idle' | 'loading' | 'ok' | 'forbidden' | 'legacy' | 'error'

/**
 * 右栏「追踪计费」卡片：品牌或用户切换时重取；403 隐藏、404 视为旧 API（「API 未更新」）、其他错误可重试。
 * 迟到响应按代次丢弃。
 */
export function useMonitoringBilling(options: MonitoringBillingOptions) {
  const api = options.api ?? contentApi
  const data = shallowRef<ArticleMonitoringBilling>()
  const state = ref<MonitoringBillingState>('idle')
  const error = ref('')
  let generation = 0
  let controller: AbortController | undefined

  async function reload() {
    controller?.abort()
    const id = ++generation
    data.value = undefined
    error.value = ''
    if (!options.contextKey() || !options.enabled()) {
      state.value = options.enabled() ? 'idle' : 'forbidden'
      return
    }
    controller = new AbortController()
    const signal = controller.signal
    state.value = 'loading'
    try {
      const result = await api.monitoringBilling(options.siteId(), signal)
      if (id !== generation) return
      data.value = result
      state.value = 'ok'
    } catch (failure) {
      if (id !== generation || signal.aborted) return
      if (failure instanceof ApiError && failure.status === 403) state.value = 'forbidden'
      else if (failure instanceof ApiError && failure.status === 404) state.value = 'legacy'
      else {
        state.value = 'error'
        error.value = errorMessage(failure)
      }
    }
  }

  watch(
    () => `${options.contextKey()}|${options.enabled() ? 1 : 0}`,
    () => {
      void reload()
    },
    { immediate: true, flush: 'sync' },
  )
  onScopeDispose(() => {
    generation++
    controller?.abort()
  })

  const today = computed(() => data.value?.today ?? null)
  const todayStatus = computed(() => data.value?.todayStatus ?? 'none')
  const visible = computed(() => state.value !== 'forbidden' && state.value !== 'idle')

  return { data, state, error, today, todayStatus, visible, reload }
}
