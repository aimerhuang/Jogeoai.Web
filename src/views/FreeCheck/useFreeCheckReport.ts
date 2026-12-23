import { nextTick, onScopeDispose, ref, shallowRef, watch } from 'vue'
import { freeCheckApi } from '@/api/freeCheck'
import { useUserStore } from '@/stores/user'
import type { Schema } from '@/types'
import { clearLastFreeCheck, rememberFreeCheck } from '@/utils/freeCheckStorage'
import { ApiError, errorMessage } from '@/utils/request'

export function useFreeCheckReport(token: () => string) {
  const user = useUserStore()
  const result = shallowRef<Schema<'FreeCheckResult'> | null>(null)
  const failure = ref<{ status: number; message: string } | null>(null)
  let timer: ReturnType<typeof setTimeout> | undefined
  let active: AbortController | undefined
  let claimed = false

  function stop() {
    active?.abort()
    clearTimeout(timer)
  }
  async function load() {
    stop()
    const current = token()
    if (document.hidden) return
    if (!/^[0-9a-f]{64}$/.test(current)) {
      failure.value = { status: 404, message: '请检查报告链接是否完整。' }
      return
    }
    const controller = new AbortController()
    active = controller
    // Pinia changes user, tenant and revision together. Invalidate synchronously, then send one request for their final values.
    await nextTick()
    if (controller.signal.aborted) return
    const wasGenerating = result.value?.status === 'generating'
    try {
      const value = await freeCheckApi.get(current, controller.signal)
      if (controller.signal.aborted) return
      // Public GET returns 200 for expired cookies, and can see a login from another tab.
      if (!value.unlocked && user.userInfo) {
        user.reset()
        return
      }
      if (value.unlocked && user.initialized && !user.userInfo) {
        await user.ensureSession(true)
        if (controller.signal.aborted) return
        if (!user.userInfo) throw new Error('登录状态已变化，请重新读取报告。')
      }
      if (value.status !== 'generating' && !(value.status === 'ready' && value.report))
        throw new Error('报告数据暂时无法读取，请重试。')
      failure.value = null
      result.value = value
      rememberFreeCheck(current, {
        brandName: value.brandName,
        category: value.category,
        competitorName: value.competitorName,
      })
      if (value.status === 'generating') timer = setTimeout(load, 10_000)
      if (value.unlocked && !claimed) {
        claimed = true
        const session = user.contextKey
        try {
          // 认领记录本次已发生的解锁，进入引导或隐藏标签页时仍需完成。
          await freeCheckApi.claim(current)
        } catch {
          if (token() === current && user.contextKey === session) claimed = false
        }
      }
    } catch (error) {
      if (controller.signal.aborted) return
      const status = error instanceof ApiError ? error.status : 0
      failure.value = { status, message: errorMessage(error) }
      if (status === 404 || status === 410) {
        result.value = null
        clearLastFreeCheck(current)
      } else if (wasGenerating) timer = setTimeout(load, 10_000)
    }
  }
  function visibilityChanged() {
    stop()
    // The cookie may have changed in another tab. Recheck access before showing a full report again.
    if (result.value?.unlocked) result.value = null
    if (!document.hidden) void load()
  }
  watch(
    [token, () => user.contextKey],
    () => {
      stop()
      result.value = null
      failure.value = null
      claimed = false
      void load()
    },
    { immediate: true, flush: 'sync' },
  )
  document.addEventListener('visibilitychange', visibilityChanged)
  onScopeDispose(() => {
    stop()
    document.removeEventListener('visibilitychange', visibilityChanged)
  })
  return { result, failure, load }
}
