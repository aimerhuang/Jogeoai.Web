import { ref } from 'vue'
import { adminViewApi } from '@/api/adminView'
import { useUserStore } from '@/stores/user'
import { ApiError } from '@/utils/request'
import {
  adminViewHandoffUrl,
  adminViewStartErrorMessage,
  stateFromSession,
  validateViewReason,
} from '@/utils/adminView'

/** 后台「只读查看」的目标：租户，必要时带入口品牌（品牌目录里有效的品牌）。 */
export interface AdminViewTarget {
  tenantId: string
  tenantName: string
  siteId?: string | null
  siteName?: string | null
}

/** 浏览器窗口的最小接口，便于测试注入。 */
export interface AdminViewWindowHost {
  open: (url: string, target: string) => Window | null
  origin: string
}

function defaultHost(): AdminViewWindowHost {
  return {
    open: (url, target) => window.open(url, target),
    origin: window.location.origin,
  }
}

/**
 * 后台「只读查看」的提交流程（design.md 4.3、9.3）：校验原因 → **同步**预开一个空白标签页（等接口返回后再开会被浏览器拦截）
 * → POST /admin/view-sessions → 成功：断开 opener 并把空白页跳到交接地址，原标签页停在后台；失败：关掉空白页，错误留在对话框。
 * 空白页没开出来（被拦截）时，成功后给出「在新标签页打开」的链接。只读状态只经交接地址进入新标签页，不写本标签页的任何存储。
 */
export function useAdminViewEntry(host: () => AdminViewWindowHost = defaultHost) {
  const user = useUserStore()
  const target = ref<AdminViewTarget | null>(null)
  const reason = ref('')
  const reasonError = ref('')
  const error = ref('')
  const submitting = ref(false)
  /** 标签页被拦截时的交接地址（显示为链接）。 */
  const blockedUrl = ref<string | null>(null)

  function open(next: AdminViewTarget) {
    target.value = next
    reason.value = ''
    reasonError.value = ''
    error.value = ''
    blockedUrl.value = null
  }
  function close() {
    if (submitting.value) return
    target.value = null
    blockedUrl.value = null
  }

  /** 返回是否已在新标签页进入（被拦截时返回 false，对话框改为显示链接）。 */
  async function submit(): Promise<boolean> {
    const current = target.value
    if (!current || submitting.value) return false
    reasonError.value = ''
    error.value = ''
    const checked = validateViewReason(reason.value)
    if (checked.error) {
      reasonError.value = checked.error
      return false
    }
    const adminUserId = user.userInfo?.userId
    if (!adminUserId) {
      error.value = '登录状态已失效，请刷新后重试。'
      return false
    }
    const windows = host()
    // 必须在任何 await 之前：点击事件里同步打开才不会被拦截。
    let tab: Window | null = null
    try {
      tab = windows.open('', '_blank')
    } catch {
      tab = null
    }
    submitting.value = true
    try {
      const session = await adminViewApi.start({
        tenantId: current.tenantId,
        siteId: current.siteId || null,
        reason: checked.value,
      })
      const url = new URL(
        adminViewHandoffUrl(
          stateFromSession(session, { adminUserId, reason: checked.value, siteId: current.siteId }),
        ),
        windows.origin,
      ).href
      if (tab && !tab.closed) {
        tab.opener = null
        tab.location.href = url
        target.value = null
        return true
      }
      blockedUrl.value = url
      return false
    } catch (failure) {
      tab?.close()
      if (failure instanceof ApiError && failure.code === 'INVALID_REASON')
        reasonError.value = adminViewStartErrorMessage(failure)
      else error.value = adminViewStartErrorMessage(failure)
      return false
    } finally {
      submitting.value = false
    }
  }

  return { target, reason, reasonError, error, submitting, blockedUrl, open, close, submit }
}
