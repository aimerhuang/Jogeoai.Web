// 系统管理员跨租户只读视角浏览器冒烟夹具（内存），由 tests/dashboard-smoke-server.mjs 在登录校验之后、冻结拦截之前挂载。
// 契约按 Jogeoai.Api 已实现的代码复刻（2026-12-12 抄录）：
//   - src/Jogeoai.Api/Controllers/AdminViewSessionsController.cs、src/Jogeoai.Domain/AdminViewModels.cs（接口、字段、错误码与文案）
//   - src/Jogeoai.Infrastructure/AdminViewSessionStore.cs（创建：原因 → 租户标识 → 表未迁移 → 租户存在 → 品牌归属；
//     同一管理员对同一租户未结束的会话先关闭，未到期记为续期、审计带 renewedFrom；结束：不存在或不是自己的 404，
//     已结束或已到期 200 changed=false 且不写审计）
//   - src/Jogeoai.Api/Authorization/AdminViewContext.cs、AdminViewGate.cs（带只读头的请求自上而下：非管理员 403 ADMIN_REQUIRED →
//     同时带非空白 X-Tenant-Id 400 TENANT_HEADER_CONFLICT → 只读头不是恰好一个有效值 400 INVALID_ADMIN_VIEW_TENANT →
//     表未迁移 503 → 租户不存在 404 TENANT_NOT_FOUND → 没有有效会话 403 ADMIN_VIEW_SESSION_REQUIRED →
//     非 GET/HEAD/OPTIONS 403 ADMIN_VIEW_READ_ONLY → 不在放行清单 403 ADMIN_VIEW_NOT_AVAILABLE。未登录 401 由冒烟服务器先处理）
//   - 放行清单：后端 [AdminViewReadable] 登记的 59 个 action（Trellis 12-12-admin-view-backend 波次 5，含 2026-12-12 补登记的
//     analytics/prompt-matrix、2026-12-16 新增的回答长截图与监控轮次时刻），见 ADMIN_VIEW_ALLOWED_ROUTES。
//     两个视图会话接口带 [AdminViewSessionEndpoint]，只读头被忽略。
// 数据为测试夹具，不连接业务库。租户与品牌取自 tests/admin-tenants-fixture.mjs，审计追加到 tests/subscription-fixture.mjs。
//
// 环境变量（在冒烟服务器进程上设置）：
//   SUBSCRIPTION_FIXTURE_ADMIN=1          必需：夹具账号是系统管理员
//   ADMIN_VIEW_FIXTURE_TTL_SECONDS=90     视图会话时长（默认 3600）；走查到期与续期时设为 90
//   ADMIN_VIEW_FIXTURE_UNMIGRATED=1       两个接口与带只读头的请求返回 503 ADMIN_VIEW_SCHEMA_NOT_MIGRATED
//
// 有意偏差：
//   1. 夹具只有一套租户侧数据：只读视角下不论进入哪个租户，后续读到的都是 tenant-a 的夹具数据；租户名和状态来自视图会话响应，
//      所以横幅、切换器显示的是目标租户。
//   2. 夹具的 tenant-a、user-qa 和品牌 brand-a 不是 GUID，请求头与请求体照常接受；后端以 400 INVALID_ADMIN_VIEW_TENANT 拒绝非 GUID，
//      本夹具只拒绝空白值、多个值与全零 GUID。结束接口的 {viewSessionId:guid} 路由约束照常保留（不是 GUID 返回 null，由冒烟服务器 404）。
//   3. 不模拟「对 viewer 隐藏的字段」（Billing、预估积分等）。需要时另加 TEAM_FIXTURE_ROLE=viewer SUBSCRIPTION_FIXTURE_ROLE=viewer 启动。
//   4. 品牌归属：除租户夹具里的品牌外，冒烟服务器自己的品牌（brand-a、brand-b…，见偏差 1）对任何租户都算属于该租户，
//      这样在只读标签页里切换品牌后续期不会得到 404 RESOURCE_NOT_FOUND。
import { randomUUID } from 'node:crypto'
import { adminViewSiteBelongs, adminViewTenant } from './admin-tenants-fixture.mjs'
import { appendAuditRecord } from './subscription-fixture.mjs'

export const ADMIN_VIEW_HEADER = 'x-admin-view-tenant-id'
const EMPTY_GUID = '00000000-0000-0000-0000-000000000000'
const GUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const REASON_MAX = 500
/** 冒烟服务器自己的品牌 ID（有意偏差 4）。 */
const SMOKE_BRAND_RE = /^brand-[a-z0-9]+$/

/** 后端 AdminViewSessionRules.Errors（错误码 → 状态码与文案）。 */
const ERRORS = {
  ADMIN_REQUIRED: [403, '需要系统管理员权限。'],
  TENANT_HEADER_CONFLICT: [400, '只读视角的请求不能同时携带 X-Tenant-Id。'],
  INVALID_ADMIN_VIEW_TENANT: [400, '请提供有效的租户标识。'],
  ADMIN_VIEW_SCHEMA_NOT_MIGRATED: [503, '只读视角所需迁移 077 尚未部署。'],
  TENANT_NOT_FOUND: [404, '租户不存在。'],
  RESOURCE_NOT_FOUND: [404, '品牌不存在或不属于该租户。'],
  ADMIN_VIEW_SESSION_REQUIRED: [403, '没有有效的只读视角会话，请先进入或续期。'],
  ADMIN_VIEW_SESSION_NOT_FOUND: [404, '视图会话不存在。'],
  ADMIN_VIEW_READ_ONLY: [403, '只读视角下不能执行写操作。'],
  ADMIN_VIEW_NOT_AVAILABLE: [403, '该接口在只读视角下不可用。'],
  INVALID_REASON: [400, `请填写操作原因（1–${REASON_MAX} 字符）。`],
}
const fail = (code) => ({
  status: ERRORS[code][0],
  body: { error: { code, message: ERRORS[code][1] } },
})
const ok = (body) => ({ status: 200, body })

/**
 * 放行清单：后端 59 个带 [AdminViewReadable] 的 GET（路径相对 /api/v1，{x} 为一个路径段）。
 * 抄录自 Jogeoai.Api 的 Controller 源码（2026-12-12）；后端清单变化时同步这里和 tests/admin-view-fixture.test.ts。
 */
export const ADMIN_VIEW_ALLOWED_ROUTES = Object.freeze([
  // ManagementController（10）
  '/sites',
  '/sites/{siteId}',
  '/sites/{siteId}/competitors',
  '/sites/{siteId}/tags',
  '/sites/{siteId}/prompts',
  '/sites/{siteId}/prompt-groups',
  '/sites/{siteId}/prompts/summary',
  '/sites/{siteId}/prompts/{promptId}',
  '/collection-targets',
  '/sites/{siteId}/targets',
  // CollectionSchedulesController、PromptMonitoringController（各 1）
  '/sites/{siteId}/collection-schedules',
  '/sites/{siteId}/prompt-monitoring',
  // TeamController、SubscriptionController（各 2）
  '/team/summary',
  '/team/monitoring-config',
  '/plans',
  '/subscription',
  // AnalyticsController 监控（6）
  '/sites/{siteId}/monitoring/summary',
  '/sites/{siteId}/monitoring/models',
  '/sites/{siteId}/monitoring/records',
  '/sites/{siteId}/monitoring/task-status',
  '/sites/{siteId}/monitoring/records/{checkId}',
  // 回答长截图原图（迁移 086，2026-12-16 登记）
  '/sites/{siteId}/monitoring/records/{checkId}/screenshot',
  // AnalyticsController 分析（23；prompt-matrix 为 2026-12-12 补登记）
  '/sites/{siteId}/analytics/reputation',
  '/sites/{siteId}/analytics/brand-dashboard',
  '/sites/{siteId}/analytics/brand-dashboard/breakdowns',
  '/sites/{siteId}/analytics/prompt-matrix',
  '/sites/{siteId}/analytics/overview',
  '/sites/{siteId}/analytics/visibility',
  '/sites/{siteId}/analytics/share-of-voice',
  '/sites/{siteId}/analytics/share-of-voice/leaderboard',
  '/sites/{siteId}/analytics/prompts',
  '/sites/{siteId}/analytics/query-fanout',
  '/sites/{siteId}/analytics/query-fanout/queries',
  '/sites/{siteId}/analytics/query-fanout/queries/{queryHash}',
  '/sites/{siteId}/analytics/query-fanout/terms',
  '/sites/{siteId}/analytics/query-fanout/evidence',
  '/sites/{siteId}/analytics/citations',
  '/sites/{siteId}/analytics/citations/urls',
  '/sites/{siteId}/analytics/citations/domains',
  '/sites/{siteId}/analytics/citations/urls/{urlHash}',
  '/sites/{siteId}/analytics/citations/domains/{domain}',
  '/sites/{siteId}/analytics/citations/changes',
  '/sites/{siteId}/analytics/citations/gaps',
  '/sites/{siteId}/analytics/citations/google-internal',
  '/sites/{siteId}/analytics/citations/evidence',
  // AnalyticsController.CitationDomains.cs（6）
  '/sites/{siteId}/analytics/citation-domain-summary',
  '/sites/{siteId}/analytics/citation-domain-summary/domains',
  '/sites/{siteId}/analytics/citation-domain-summary/evidence',
  '/sites/{siteId}/analytics/citation-domain-summary/urls',
  '/sites/{siteId}/analytics/citation-domain-summary/domain-detail',
  '/sites/{siteId}/analytics/citation-domain-summary/url-prompts',
  // VisibilityRunsController（3）、VisibilityChecksController（1）
  '/visibility-runs/{runId}',
  '/sites/{siteId}/visibility-runs',
  '/visibility-runs/{runId}/checks',
  '/visibility-checks/{checkId}',
  // CollectionCoverageController、AppCollectionStatusController（各 1）
  '/sites/{siteId}/collection-coverage',
  '/sites/{siteId}/app-collection/status',
  // AuthController（1）：只返回管理员自己的资料
  '/auth/me',
  // MonitoringRoundTimesController（1，迁移 087，2026-12-16 登记）：系统级轮次时刻，不读租户数据
  '/monitoring/round-times',
])
const ALLOWED_PATTERNS = ADMIN_VIEW_ALLOWED_ROUTES.map(
  (template) => new RegExp(`^${template.replace(/\{[^}]+\}/g, '[^/]+')}$`),
)
/** 路径（不带 /api/v1）是否在放行清单内。 */
export function isAdminViewAllowed(path) {
  return ALLOWED_PATTERNS.some((pattern) => pattern.test(path))
}

/** Node 的 rawHeaders（[名, 值, 名, 值, …]）里某个头的全部取值；不存在时为空数组。 */
function headerValues(rawHeaders, name) {
  const values = []
  for (let i = 0; i + 1 < rawHeaders.length; i += 2)
    if (rawHeaders[i].toLowerCase() === name) values.push(rawHeaders[i + 1])
  return values
}

/**
 * 创建一个夹具实例。测试注入时钟、开关和依赖；冒烟服务器用文件末尾按环境变量创建的默认实例。
 * options：{ ttlSeconds, unmigrated, now, tenant, siteBelongs, audit }。
 */
export function createAdminViewFixture(options = {}) {
  const ttlMs = (options.ttlSeconds ?? 3600) * 1000
  const unmigrated = options.unmigrated ?? false
  const now = options.now ?? (() => Date.now())
  const tenantOf = options.tenant ?? adminViewTenant
  const siteBelongs =
    options.siteBelongs ??
    ((tenantId, siteId) => SMOKE_BRAND_RE.test(siteId) || adminViewSiteBelongs(tenantId, siteId))
  const audit = options.audit ?? appendAuditRecord
  /** viewSessionId → { id, adminUserId, tenantId, siteId, reason, createdAt, expiresAt, endedAt, endReason } */
  const sessions = new Map()
  const iso = (ms) => new Date(ms).toISOString()
  const auditTenant = (tenant) => ({ tenantId: tenant.tenantId, tenantName: tenant.name })

  function openSession(adminUserId, tenantId) {
    return [...sessions.values()].find(
      (item) =>
        item.adminUserId === adminUserId && item.tenantId === tenantId && item.endedAt === null,
    )
  }
  function validSession(adminUserId, tenantId) {
    const open = openSession(adminUserId, tenantId)
    return open && open.expiresAt > now() ? open : null
  }

  function start(body, userId) {
    const reason = typeof body?.reason === 'string' ? body.reason.trim() : ''
    if (!reason || reason.length > REASON_MAX) return fail('INVALID_REASON')
    const tenantId = typeof body?.tenantId === 'string' ? body.tenantId.trim() : ''
    if (!tenantId || tenantId === EMPTY_GUID) return fail('INVALID_ADMIN_VIEW_TENANT')
    if (unmigrated) return fail('ADMIN_VIEW_SCHEMA_NOT_MIGRATED')
    const tenant = tenantOf(tenantId)
    if (!tenant) return fail('TENANT_NOT_FOUND')
    const siteId = typeof body?.siteId === 'string' && body.siteId ? body.siteId : null
    if (siteId && !siteBelongs(tenantId, siteId)) return fail('RESOURCE_NOT_FOUND')
    const at = now()
    let renewedFrom = null
    const open = openSession(userId, tenantId)
    if (open) {
      const stillValid = open.expiresAt > at
      open.endedAt = at
      open.endReason = stillValid ? 'renewed' : 'expired'
      if (stillValid) renewedFrom = open.id
    }
    const session = {
      id: randomUUID(),
      adminUserId: userId,
      tenantId,
      siteId,
      reason,
      createdAt: at,
      expiresAt: at + ttlMs,
      endedAt: null,
      endReason: null,
    }
    sessions.set(session.id, session)
    audit({
      action: 'impersonation.view_start',
      targetType: 'impersonation',
      targetId: session.id,
      tenant: auditTenant(tenant),
      reason,
      after: {
        tenantId,
        siteId,
        expiresAt: iso(session.expiresAt),
        ...(renewedFrom ? { renewedFrom } : {}),
      },
    })
    return ok({
      viewSessionId: session.id,
      tenant: {
        tenantId: tenant.tenantId,
        name: tenant.name,
        status: tenant.status,
        isSystemTenant: tenant.isSystemTenant,
      },
      siteId,
      expiresAt: iso(session.expiresAt),
    })
  }

  function end(viewSessionId, userId) {
    if (unmigrated) return fail('ADMIN_VIEW_SCHEMA_NOT_MIGRATED')
    const session = sessions.get(viewSessionId.toLowerCase())
    // 别人的会话与不存在的会话回答相同。
    if (!session || session.adminUserId !== userId) return fail('ADMIN_VIEW_SESSION_NOT_FOUND')
    const at = now()
    if (session.endedAt !== null || session.expiresAt <= at)
      return ok({
        viewSessionId: session.id,
        changed: false,
        endedAt: iso(session.endedAt ?? session.expiresAt),
      })
    session.endedAt = at
    session.endReason = 'ended'
    const tenant = tenantOf(session.tenantId)
    audit({
      action: 'impersonation.view_end',
      targetType: 'impersonation',
      targetId: session.id,
      tenant: tenant ? auditTenant(tenant) : { tenantId: session.tenantId, tenantName: null },
      reason: null,
      after: { endedAt: iso(at) },
    })
    return ok({ viewSessionId: session.id, changed: true, endedAt: iso(at) })
  }

  /** 带只读头的请求按判定表处理：拒绝时返回 { status, body }，放行返回 null（交给后面的夹具按 tenant-a 的数据回答）。 */
  function gate(method, path, rawHeaders, context) {
    if (!context.isAdmin) return fail('ADMIN_REQUIRED')
    if (headerValues(rawHeaders, 'x-tenant-id').some((value) => value.trim()))
      return fail('TENANT_HEADER_CONFLICT')
    const values = headerValues(rawHeaders, ADMIN_VIEW_HEADER)
    const tenantId = values.length === 1 ? values[0].trim() : ''
    // 后端还要求是 GUID（有意偏差 2）。
    if (!tenantId || tenantId === EMPTY_GUID || tenantId.includes(','))
      return fail('INVALID_ADMIN_VIEW_TENANT')
    if (unmigrated) return fail('ADMIN_VIEW_SCHEMA_NOT_MIGRATED')
    if (!tenantOf(tenantId)) return fail('TENANT_NOT_FOUND')
    if (!validSession(context.userId, tenantId)) return fail('ADMIN_VIEW_SESSION_REQUIRED')
    if (method !== 'GET' && method !== 'HEAD' && method !== 'OPTIONS')
      return fail('ADMIN_VIEW_READ_ONLY')
    if (!isAdminViewAllowed(path)) return fail('ADMIN_VIEW_NOT_AVAILABLE')
    return null
  }

  /**
   * 返回 { status, body }，或 null（不属于本夹具：没有只读头的请求、放行的只读请求）。path 不带 /api/v1。
   * context：{ isAdmin, userId }；rawHeaders 为 Node 的 request.rawHeaders。
   */
  function handle(method, path, rawHeaders, body, context) {
    if (path === '/admin/view-sessions' || path.startsWith('/admin/view-sessions/')) {
      const match = /^\/admin\/view-sessions(?:\/([^/]+)\/end)?$/.exec(path)
      if (!match) return null
      const [, id] = match
      if (id === undefined ? method !== 'POST' : method !== 'POST' || !GUID_RE.test(id)) return null
      // 只读头在这两个接口上被忽略。
      if (!context.isAdmin) return fail('ADMIN_REQUIRED')
      return id === undefined ? start(body, context.userId) : end(id, context.userId)
    }
    if (!rawHeaders.some((value, i) => i % 2 === 0 && value.toLowerCase() === ADMIN_VIEW_HEADER))
      return null
    return gate(method, path, rawHeaders, context)
  }

  return { handle, sessions }
}

const defaultFixture = createAdminViewFixture({
  ttlSeconds: Number(process.env.ADMIN_VIEW_FIXTURE_TTL_SECONDS) || 3600,
  unmigrated: process.env.ADMIN_VIEW_FIXTURE_UNMIGRATED === '1',
})
/** 冒烟服务器入口：见 createAdminViewFixture 的 handle。 */
export function handleAdminView(method, path, rawHeaders, body, context) {
  return defaultFixture.handle(method, path, rawHeaders, body, context)
}
