import { ref } from 'vue'
import { defineStore } from 'pinia'
import { adminViewApi } from '@/api/adminView'
import { useUserStore } from './user'
import { ApiError } from '@/utils/request'
import {
  ADMIN_VIEW_SESSION_NOT_FOUND_CODE,
  adminViewExitUrl,
  adminViewStartErrorMessage,
  clearAdminViewState,
  stateFromSession,
  validateViewReason,
} from '@/utils/adminView'

export type AdminViewBlock = 'expired' | 'unavailable'

/** 续期时收到这些码说明续期也不会成功：转为只能退出的「无法继续」。 */
const UNRECOVERABLE: ReadonlyArray<readonly [number, string]> = [
  [403, 'ADMIN_REQUIRED'],
  [404, 'TENANT_NOT_FOUND'],
]

function defaultNavigate(url: string) {
  if (typeof window !== 'undefined') window.location.replace(url)
}

/**
 * 只读视角壳层的会话状态：「续期 / 退出」对话框与「无法继续」对话框（design.md 6.4、9.2）。
 * 请求层只调用 requireSession / markUnavailable（由 main.ts 接线），不弹提示、不跳转。
 */
export const useAdminViewStore = defineStore('adminView', () => {
  const user = useUserStore()
  /** null：没有阻断；expired：需要续期；unavailable：只能退出。 */
  const blocked = ref<AdminViewBlock | null>(null)
  const unavailableCode = ref<string | null>(null)
  const renewing = ref(false)
  const exiting = ref(false)
  /** 原因下方的错误（校验失败、INVALID_REASON）。 */
  const reasonError = ref('')
  /** 对话框底部的错误（503 未迁移、网络错误等，可重试）。 */
  const renewError = ref('')
  let navigate: (url: string) => void = defaultNavigate

  /** 测试注入跳转函数；生产环境是整页 `location.replace`。 */
  function setNavigator(next: (url: string) => void) {
    navigate = next
  }
  /** 带只读头的请求返回 ADMIN_VIEW_SESSION_REQUIRED，或横幅上点了「续期」。已经是 unavailable 时不被覆盖。 */
  function requireSession() {
    if (!user.adminView || blocked.value === 'unavailable') return
    if (blocked.value !== 'expired') {
      reasonError.value = ''
      renewError.value = ''
    }
    blocked.value = 'expired'
  }
  /** 带只读头的请求返回 ADMIN_REQUIRED、TENANT_NOT_FOUND 或 ADMIN_VIEW_SCHEMA_NOT_MIGRATED。 */
  function markUnavailable(code: string) {
    if (!user.adminView) return
    blocked.value = 'unavailable'
    unavailableCode.value = code
  }

  /** 续期：沿用当前品牌与（可能改过的）原因新开一条视图会话；成功后页面按新的 contextKey 重建。返回是否成功。 */
  async function renew(input: string): Promise<boolean> {
    const view = user.adminView
    if (!view || renewing.value) return false
    reasonError.value = ''
    renewError.value = ''
    const reason = validateViewReason(input)
    if (reason.error) {
      reasonError.value = reason.error
      return false
    }
    renewing.value = true
    try {
      const start = (siteId: string) =>
        adminViewApi.start({
          tenantId: view.tenantId,
          siteId: siteId || null,
          reason: reason.value,
        })
      let siteId = view.siteId
      let session
      try {
        session = await start(siteId)
      } catch (error) {
        // 当前品牌已不在这个团队下（被归档或移走）：不带品牌再试一次，切换器会回到第一个品牌。
        if (!(siteId && error instanceof ApiError && error.code === 'RESOURCE_NOT_FOUND'))
          throw error
        siteId = ''
        session = await start('')
      }
      user.updateAdminView(
        stateFromSession(session, { adminUserId: view.adminUserId, reason: reason.value, siteId }),
      )
      blocked.value = null
      unavailableCode.value = null
      return true
    } catch (error) {
      if (
        error instanceof ApiError &&
        UNRECOVERABLE.some(([status, code]) => error.status === status && error.code === code)
      ) {
        markUnavailable(error.code)
        return false
      }
      // 503 ADMIN_VIEW_SCHEMA_NOT_MIGRATED 与网络错误留在续期对话框里：可重试，也可以退出。
      if (error instanceof ApiError && error.code === 'INVALID_REASON')
        reasonError.value = adminViewStartErrorMessage(error)
      else renewError.value = adminViewStartErrorMessage(error)
      return false
    } finally {
      renewing.value = false
    }
  }

  /**
   * 退出：结束视图会话 → 不论成败都清掉本标签页的只读状态 → 整页跳回后台。
   * 200 changed=false（已结束或已过期）与 404 ADMIN_VIEW_SESSION_NOT_FOUND 都按已结束处理，不提示；其他失败只记一条警告。
   */
  async function exit() {
    if (exiting.value) return
    exiting.value = true
    const view = user.adminView
    const target = adminViewExitUrl(view?.tenantId ?? '')
    if (view) {
      try {
        await adminViewApi.end(view.viewSessionId)
      } catch (error) {
        if (!(
          error instanceof ApiError &&
          error.status === 404 &&
          error.code === ADMIN_VIEW_SESSION_NOT_FOUND_CODE
        ))
          console.warn(
            `[admin-view] 结束视图会话失败（${error instanceof ApiError ? error.code : 'NETWORK'}），会话将在到期后自动失效。`,
          )
      }
    }
    // 只清存储、不清内存：清内存会让当前页面先按管理员自己的团队重建并发一轮请求，再被整页跳转打断。
    // 整页跳转后新页面从空的 sessionStorage 启动，就是普通标签页。
    clearAdminViewState()
    navigate(target)
  }

  return {
    blocked,
    unavailableCode,
    renewing,
    exiting,
    reasonError,
    renewError,
    setNavigator,
    requireSession,
    markUnavailable,
    renew,
    exit,
  }
})
