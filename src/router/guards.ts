import type { Router } from 'vue-router'
import type { Pinia } from 'pinia'
import { useAppStore } from '@/stores/app'
import { useUserStore } from '@/stores/user'
import { useOnboardingStore } from '@/stores/onboarding'
import { safeRedirect } from '@/utils/format'
import { captureResetToken } from '@/views/ResetPassword/token'
import { captureAdminViewHandoff, isAdminViewRoute } from './adminView'

export function installGuards(router: Router, pinia: Pinia) {
  // 最先执行：重置令牌在其他守卫读到 to.fullPath 之前收进内存，并从地址栏清掉。
  router.beforeEach(captureResetToken)
  // 其次：只读视角的交接片段收进本标签页的 sessionStorage，从地址栏清掉并转到概览（会话守卫随后核对管理员身份）。
  router.beforeEach((to) => captureAdminViewHandoff(to, useUserStore(pinia).enterAdminView))
  router.beforeEach(async (to) => {
    if (to.meta.skipSession) return true
    const user = useUserStore(pinia)
    try {
      await user.ensureSession()
    } catch {
      return { name: 'SessionUnavailable', query: { redirect: to.fullPath } }
    }
    if (to.meta.requiresAuth && !user.userInfo)
      return { name: 'Login', query: { redirect: to.fullPath } }
    // The destination's own guard enforces onboarding. A signed-in visitor reopening a registration link can still reach the public report.
    if (to.meta.guestOnly && user.userInfo)
      return to.name === 'Home' ? '/overview' : safeRedirect(to.query.redirect)
    // 只读视角：清单外的路由回到概览；不读引导状态（GET /onboarding 不在放行清单内），不跳 /onboarding。
    // 可进入的路由里没有 requiresSystemAdmin 路由，后面的管理员判断不会命中。
    if (user.adminView && user.userInfo)
      return isAdminViewRoute(to) ? true : { name: 'Overview', replace: true }
    if (user.userInfo && user.tenantId && !to.meta.allowDuringOnboarding) {
      const onboarding = useOnboardingStore(pinia)
      try {
        await onboarding.load()
      } catch {
        if (!user.userInfo) return { name: 'Login', query: { redirect: to.fullPath } }
        return { name: 'SessionUnavailable', query: { redirect: to.fullPath } }
      }
      if (!user.userInfo) return { name: 'Login', query: { redirect: to.fullPath } }
      if (onboarding.required && to.name !== 'Onboarding') return { name: 'Onboarding' }
    }
    // 系统管理员页：非管理员渲染无权限视图（不跳转登录），保留原目标便于提示。
    if (to.meta.requiresSystemAdmin && !user.userInfo?.isSystemAdmin)
      return { name: 'Forbidden', query: { from: to.fullPath }, replace: true }
    return true
  })
  // 按二级侧栏记录进入来源，保留完整查询参数。来源只能是业务页：从另一个二级区进来时（包括对方返回项的回跳）
  // 沿用对方的来源，否则两个返回项会互相指向对方，来回跳而回不到业务页。
  router.beforeEach((to, from) => {
    const section = to.meta.sidebar
    if (!section || from.meta.sidebar === section || !from.name) return true
    const app = useAppStore(pinia)
    const origin = from.meta.sidebar ? app.sectionEntryFrom[from.meta.sidebar] : from.fullPath
    // 登录和会话恢复页带有回跳地址。从这些中转页进入时，返回项应使用默认概览。
    app.setSectionEntryFrom(section, from.meta.guestOnly || from.meta.skipSession ? null : origin)
    return true
  })
  router.afterEach((to) => {
    document.title = `${String(to.meta.title ?? '工作空间')} · ${import.meta.env.VITE_APP_TITLE || 'Jogeo AI'}`
  })
}
