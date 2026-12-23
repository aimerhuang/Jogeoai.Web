import type { RouteLocationNormalized, RouteLocationRaw } from 'vue-router'
import { isAdminViewHandoffExpired, parseAdminViewHandoff } from '@/utils/adminView'

/** 交接落地页的路由名（`/admin-view/enter`）。 */
export const ADMIN_VIEW_ENTER_ROUTE = 'AdminViewEnter'

/**
 * 只读视角下可以进入的路由名，守卫和导航共用这一份（design.md 8.1）。
 * 文章、知识库（二期）、引导、免费体检、添加品牌和全部后台路由不在其中；直接输入地址时守卫转回概览。
 * 这里不能出现任何 requiresSystemAdmin 路由（有测试保证）。
 */
export const ADMIN_VIEW_ROUTES: ReadonlySet<string> = new Set([
  'Overview',
  'OverviewCitations',
  'Prompts',
  'Insights',
  'Reputation',
  'ModelAnswer',
  'Team',
  'TeamOverview',
  'TeamMetering',
  'Credits',
  'TeamSettings',
  'TeamBrands',
  'TeamBrandDetail',
  'TeamMonitoring',
  'TeamApiKeys',
  'TeamMembers',
  'TeamLogs',
  'Subscription',
  'SubscriptionRedeem',
  'Forbidden',
  'NotFound',
])

export function isAdminViewRoute(to: Pick<RouteLocationNormalized, 'name'>): boolean {
  return typeof to.name === 'string' && ADMIN_VIEW_ROUTES.has(to.name)
}

/**
 * 交接守卫：排在 captureResetToken 之后、会话守卫之前。目标是交接落地页且片段解析成功时，
 * 交给 `enter` 写入状态，再以 replace 转到概览（片段不进历史记录、不留在地址栏）。
 * 片段无效（或 `enter` 当场核对不通过）时不改状态，去掉片段后放行到落地页（它只显示「链接无效」）：片段里有原因原文，不留在地址栏。
 * 片段里的会话已过期（超过 30 秒误差）时同样不调用 `enter`、不写 sessionStorage，落地页带 `?expired=1` 显示「链接已失效」。
 */
export function captureAdminViewHandoff(
  to: RouteLocationNormalized,
  enter: (state: NonNullable<ReturnType<typeof parseAdminViewHandoff>>) => boolean,
  now: number = Date.now(),
): true | RouteLocationRaw {
  if (to.name !== ADMIN_VIEW_ENTER_ROUTE || !to.hash) return true
  const state = parseAdminViewHandoff(to.hash)
  if (state && isAdminViewHandoffExpired(state, now))
    return { path: to.path, query: { expired: '1' }, hash: '', replace: true }
  if (!state || !enter(state)) return { path: to.path, hash: '', replace: true }
  return { path: '/overview', replace: true }
}
