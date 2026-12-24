import { computed, ref, watch } from 'vue'
import { defineStore } from 'pinia'
import { systemAlertsApi } from '@/api/systemAlerts'
import { ApiError } from '@/utils/request'
import { useUserStore } from './user'

/** 角标更新间隔。 */
export const ALERT_BADGE_POLL_MS = 60_000

const pageVisible = () => typeof document === 'undefined' || document.visibilityState !== 'hidden'

/**
 * 未处理系统告警的数量（后台侧栏与主导航的角标）。放在 store 里，桌面侧栏、窄屏抽屉和告警页共用一条轮询。
 * - 只有系统管理员且不在只读视角时请求；退出登录、换账号、进入只读视角时停止并清零。
 * - setTimeout 链：页面隐藏时到点不请求也不排下一次，重新可见时立即请求。
 * - 失败时不显示角标、不提示，下一轮再试；401 / 403 停止轮询（401 是否退出登录由请求层处理）。
 */
export const useSystemAlertsStore = defineStore('systemAlerts', () => {
  const user = useUserStore()
  /** 未加载或最近一次请求失败时为 undefined。 */
  const openCount = ref<number>()
  /** 角标数字：没有未处理告警时不显示。 */
  const badge = computed(() => openCount.value || undefined)

  let generation = 0
  let controller: AbortController | undefined
  let timer: ReturnType<typeof setTimeout> | undefined
  let stopped = false

  const sessionKey = () =>
    user.userInfo?.isSystemAdmin === true && !user.adminView
      ? `${user.sessionRevision}:${user.userInfo.userId}`
      : ''

  function cancel() {
    generation++
    controller?.abort()
    controller = undefined
    clearTimeout(timer)
    timer = undefined
  }
  function schedule() {
    timer = setTimeout(() => {
      timer = undefined
      if (pageVisible()) void refresh()
    }, ALERT_BADGE_POLL_MS)
  }

  /** 立即更新一次并重新计时；处理告警后调用。 */
  async function refresh(): Promise<void> {
    cancel()
    if (!sessionKey()) return
    stopped = false
    const id = generation
    const current = new AbortController()
    controller = current
    try {
      const summary = await systemAlertsApi.summary(current.signal)
      if (id !== generation) return
      const count = Number(summary.openCount)
      openCount.value = Number.isFinite(count) ? count : undefined
    } catch (failure) {
      if (id !== generation) return
      openCount.value = undefined
      stopped = failure instanceof ApiError && (failure.status === 401 || failure.status === 403)
    }
    controller = undefined
    if (!stopped) schedule()
  }

  // 用默认的批量触发：登录时用户与会话序号先后变化，只请求一次。
  watch(
    sessionKey,
    () => {
      cancel()
      openCount.value = undefined
      void refresh()
    },
    { immediate: true },
  )
  if (typeof document !== 'undefined')
    document.addEventListener('visibilitychange', () => {
      if (pageVisible() && !stopped) void refresh()
    })

  return { openCount, badge, refresh }
})
