import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  ADMIN_VIEW_ALLOWED_ROUTES,
  createAdminViewFixture,
  isAdminViewAllowed,
} from './admin-view-fixture.mjs'

// 只读视角夹具的契约测试：判定表顺序、错误码、会话与审计按 Jogeoai.Api 已实现的
// AdminViewContextMiddleware / AdminViewHandler / AdminViewSessionStore 钉住，避免夹具与后端漂移。

interface Reply {
  status: number
  body: any
}
const TENANT = '11111111-2222-4333-8444-555555555555'
const FROZEN = '22222222-2222-4333-8444-555555555555'
const ADMIN = 'user-qa'
const tenants: Record<
  string,
  { tenantId: string; name: string; status: string; isSystemTenant: boolean }
> = {
  [TENANT]: { tenantId: TENANT, name: '优联', status: 'active', isSystemTenant: false },
  [FROZEN]: { tenantId: FROZEN, name: '北辰传媒', status: 'frozen', isSystemTenant: false },
}

function setup(options: { ttlSeconds?: number; unmigrated?: boolean } = {}) {
  let clock = Date.parse('2026-12-12T08:00:00Z')
  const audit = vi.fn()
  const fixture = createAdminViewFixture({
    ...options,
    now: () => clock,
    tenant: (id: string) => tenants[id] ?? null,
    siteBelongs: (tenantId: string, siteId: string) => tenantId === TENANT && siteId === 'brand-a',
    audit,
  })
  const call = (
    method: string,
    path: string,
    headers: Record<string, string | string[]> = {},
    body: unknown = {},
    context = { isAdmin: true, userId: ADMIN },
  ) => {
    const raw: string[] = []
    for (const [name, value] of Object.entries(headers))
      for (const item of Array.isArray(value) ? value : [value]) raw.push(name, item)
    return fixture.handle(method, path, raw, body, context) as Reply | null
  }
  const start = (
    body: Record<string, unknown> = {},
    context?: { isAdmin: boolean; userId: string },
  ) =>
    call(
      'POST',
      '/admin/view-sessions',
      {},
      { tenantId: TENANT, reason: '例行巡检', ...body },
      context,
    )!
  return {
    call,
    start,
    audit,
    advance: (ms: number) => {
      clock += ms
    },
  }
}
const code = (reply: Reply | null) => reply && [reply.status, reply.body?.error?.code]

afterEach(() => {
  vi.restoreAllMocks()
})

describe('只读视角夹具：带只读头的判定表（顺序照后端）', () => {
  const view = { 'X-Admin-View-Tenant-Id': TENANT }
  it('非管理员 403 ADMIN_REQUIRED，先于请求头冲突与格式', () => {
    const { call } = setup()
    expect(
      code(
        call(
          'GET',
          '/sites',
          { ...view, 'X-Tenant-Id': 'tenant-a' },
          {},
          { isAdmin: false, userId: 'u' },
        ),
      ),
    ).toEqual([403, 'ADMIN_REQUIRED'])
  })
  it('同时带非空白 X-Tenant-Id：400 TENANT_HEADER_CONFLICT；空白的 X-Tenant-Id 不算冲突', () => {
    const { call, start } = setup()
    expect(code(call('GET', '/sites', { ...view, 'X-Tenant-Id': 'tenant-a' }))).toEqual([
      400,
      'TENANT_HEADER_CONFLICT',
    ])
    start()
    expect(call('GET', '/sites', { ...view, 'X-Tenant-Id': '  ' })).toBeNull()
  })
  it.each([
    ['空白值', ''],
    ['全零 GUID', '00000000-0000-0000-0000-000000000000'],
    ['多个值', [TENANT, TENANT]],
  ])('只读头%s：400 INVALID_ADMIN_VIEW_TENANT', (_name, value) => {
    const { call } = setup()
    expect(code(call('GET', '/sites', { 'X-Admin-View-Tenant-Id': value }))).toEqual([
      400,
      'INVALID_ADMIN_VIEW_TENANT',
    ])
  })
  it('表未迁移 503 排在 401 / 403 / 400 之后', () => {
    const { call } = setup({ unmigrated: true })
    expect(code(call('GET', '/sites', view, {}, { isAdmin: false, userId: 'u' }))).toEqual([
      403,
      'ADMIN_REQUIRED',
    ])
    expect(code(call('GET', '/sites', { ...view, 'X-Tenant-Id': 'a' }))).toEqual([
      400,
      'TENANT_HEADER_CONFLICT',
    ])
    expect(code(call('GET', '/sites', { 'X-Admin-View-Tenant-Id': '' }))).toEqual([
      400,
      'INVALID_ADMIN_VIEW_TENANT',
    ])
    expect(code(call('GET', '/sites', view))).toEqual([503, 'ADMIN_VIEW_SCHEMA_NOT_MIGRATED'])
    expect(code(call('GET', '/sites', { 'X-Admin-View-Tenant-Id': 'no-such-tenant' }))).toEqual([
      503,
      'ADMIN_VIEW_SCHEMA_NOT_MIGRATED',
    ])
  })
  it('租户不存在 404，先于会话检查；没有有效会话 403 ADMIN_VIEW_SESSION_REQUIRED', () => {
    const { call } = setup()
    expect(code(call('GET', '/sites', { 'X-Admin-View-Tenant-Id': 'no-such-tenant' }))).toEqual([
      404,
      'TENANT_NOT_FOUND',
    ])
    expect(code(call('GET', '/sites', view))).toEqual([403, 'ADMIN_VIEW_SESSION_REQUIRED'])
    expect(code(call('POST', '/sites/brand-a/prompts', view))).toEqual([
      403,
      'ADMIN_VIEW_SESSION_REQUIRED',
    ])
  })
  it('有效会话：写请求 403 ADMIN_VIEW_READ_ONLY（先于清单）；清单外 GET 403 ADMIN_VIEW_NOT_AVAILABLE；清单内放行', () => {
    const { call, start } = setup()
    start()
    for (const method of ['POST', 'PUT', 'PATCH', 'DELETE'])
      expect(code(call(method, '/sites/brand-a/prompt-monitoring', view)), method).toEqual([
        403,
        'ADMIN_VIEW_READ_ONLY',
      ])
    expect(code(call('POST', '/credits/not-a-route', view))).toEqual([403, 'ADMIN_VIEW_READ_ONLY'])
    for (const path of [
      '/credits',
      '/credits/ledger',
      '/credits/usage',
      '/onboarding',
      '/admin/tenants',
      '/sites/brand-a/analytics/prompts/p-1',
      '/sites/brand-a/analytics/evidence',
      '/sites/brand-a/prompts/p-1/checks',
      '/sites/brand-a/knowledge/items',
      '/site-icons/example.com',
    ])
      expect(code(call('GET', path, view)), path).toEqual([403, 'ADMIN_VIEW_NOT_AVAILABLE'])
    expect(call('GET', '/sites/brand-a/prompt-monitoring', view)).toBeNull()
    expect(call('HEAD', '/sites', view)).toBeNull()
    expect(call('GET', '/auth/me', view)).toBeNull()
  })
  it('不带只读头的请求不归本夹具处理', () => {
    const { call } = setup()
    expect(call('GET', '/credits')).toBeNull()
    expect(call('POST', '/sites/brand-a/prompts', { 'X-Tenant-Id': 'tenant-a' })).toBeNull()
  })
  it('目标租户冻结：读照常，写是 ADMIN_VIEW_READ_ONLY 而不是 TENANT_FROZEN', () => {
    const { call, start } = setup()
    expect(start({ tenantId: FROZEN }).status).toBe(200)
    const frozen = { 'X-Admin-View-Tenant-Id': FROZEN }
    expect(call('GET', '/sites', frozen)).toBeNull()
    expect(code(call('PATCH', '/sites/brand-a', frozen))).toEqual([403, 'ADMIN_VIEW_READ_ONLY'])
  })
})

describe('只读视角夹具：视图会话接口', () => {
  it('创建：响应字段、60 分钟、审计 view_start（带租户与原因）', () => {
    const { start, audit } = setup()
    const reply = start({ siteId: 'brand-a', reason: '  排查采集异常  ' })
    expect(reply.status).toBe(200)
    expect(reply.body).toEqual({
      viewSessionId: expect.stringMatching(/^[0-9a-f-]{36}$/),
      tenant: { tenantId: TENANT, name: '优联', status: 'active', isSystemTenant: false },
      siteId: 'brand-a',
      expiresAt: '2026-12-12T09:00:00.000Z',
    })
    expect(audit.mock.calls).toEqual([
      [
        {
          action: 'impersonation.view_start',
          targetType: 'impersonation',
          targetId: reply.body.viewSessionId,
          tenant: { tenantId: TENANT, tenantName: '优联' },
          reason: '排查采集异常',
          after: { tenantId: TENANT, siteId: 'brand-a', expiresAt: '2026-12-12T09:00:00.000Z' },
        },
      ],
    ])
  })
  it('校验顺序：非管理员 → 原因 → 租户标识 → 未迁移 → 租户存在 → 品牌归属', () => {
    const { start } = setup()
    expect(code(start({ reason: '' }, { isAdmin: false, userId: 'u' }))).toEqual([
      403,
      'ADMIN_REQUIRED',
    ])
    expect(code(start({ reason: '   ', tenantId: '' }))).toEqual([400, 'INVALID_REASON'])
    expect(code(start({ reason: 'x'.repeat(501) }))).toEqual([400, 'INVALID_REASON'])
    expect(start({ reason: 'x'.repeat(500) }).status).toBe(200)
    expect(code(start({ tenantId: '' }))).toEqual([400, 'INVALID_ADMIN_VIEW_TENANT'])
    expect(code(start({ tenantId: '00000000-0000-0000-0000-000000000000' }))).toEqual([
      400,
      'INVALID_ADMIN_VIEW_TENANT',
    ])
    expect(code(start({ tenantId: 'no-such-tenant' }))).toEqual([404, 'TENANT_NOT_FOUND'])
    expect(code(start({ siteId: 'brand-of-someone-else' }))).toEqual([404, 'RESOURCE_NOT_FOUND'])
    const unmigrated = setup({ unmigrated: true })
    expect(code(unmigrated.start({ reason: '' }))).toEqual([400, 'INVALID_REASON'])
    expect(code(unmigrated.start({ tenantId: '' }))).toEqual([400, 'INVALID_ADMIN_VIEW_TENANT'])
    expect(code(unmigrated.start())).toEqual([503, 'ADMIN_VIEW_SCHEMA_NOT_MIGRATED'])
    expect(unmigrated.audit).not.toHaveBeenCalled()
  })
  it('有效期内再次创建即续期：旧会话失效，审计带 renewedFrom；到期后再创建不带', () => {
    const { start, call, audit, advance } = setup()
    const first = start().body.viewSessionId
    advance(10 * 60 * 1000)
    const second = start().body.viewSessionId
    expect(second).not.toBe(first)
    expect(audit.mock.calls[1][0].after).toMatchObject({ renewedFrom: first })
    // 旧会话已被取代：结束它是 changed=false。
    expect(call('POST', `/admin/view-sessions/${first}/end`)!.body).toMatchObject({
      changed: false,
    })
    advance(61 * 60 * 1000)
    start()
    expect(audit.mock.calls[2][0].after).not.toHaveProperty('renewedFrom')
  })
  it('结束：changed=true 并写 view_end（不带原因）；重复结束 changed=false、不写审计', () => {
    const { start, call, audit, advance } = setup()
    const id = start().body.viewSessionId
    advance(5000)
    const ended = call('POST', `/admin/view-sessions/${id}/end`, {
      'X-Admin-View-Tenant-Id': TENANT,
    })!
    expect(ended).toEqual({
      status: 200,
      body: { viewSessionId: id, changed: true, endedAt: '2026-12-12T08:00:05.000Z' },
    })
    expect(audit.mock.calls[1][0]).toEqual({
      action: 'impersonation.view_end',
      targetType: 'impersonation',
      targetId: id,
      tenant: { tenantId: TENANT, tenantName: '优联' },
      reason: null,
      after: { endedAt: '2026-12-12T08:00:05.000Z' },
    })
    advance(5000)
    expect(call('POST', `/admin/view-sessions/${id}/end`)!.body).toEqual({
      viewSessionId: id,
      changed: false,
      endedAt: '2026-12-12T08:00:05.000Z',
    })
    expect(audit).toHaveBeenCalledTimes(2)
    // 结束后带只读头的请求需要续期。
    expect(code(call('GET', '/sites', { 'X-Admin-View-Tenant-Id': TENANT }))).toEqual([
      403,
      'ADMIN_VIEW_SESSION_REQUIRED',
    ])
  })
  it('结束不存在或别人的会话 404 ADMIN_VIEW_SESSION_NOT_FOUND；路径不是 GUID 不匹配接口', () => {
    const { start, call } = setup()
    const id = start().body.viewSessionId
    expect(
      code(call('POST', '/admin/view-sessions/7b000000-0000-4000-8000-000000009999/end')),
    ).toEqual([404, 'ADMIN_VIEW_SESSION_NOT_FOUND'])
    expect(
      code(
        call('POST', `/admin/view-sessions/${id}/end`, {}, {}, { isAdmin: true, userId: 'other' }),
      ),
    ).toEqual([404, 'ADMIN_VIEW_SESSION_NOT_FOUND'])
    expect(call('POST', '/admin/view-sessions/not-a-guid/end')).toBeNull()
    expect(call('GET', '/admin/view-sessions')).toBeNull()
  })
  it('到期：带只读头的请求 403 ADMIN_VIEW_SESSION_REQUIRED；结束已到期的会话 changed=false，endedAt 为到期时间', () => {
    const { start, call, advance, audit } = setup({ ttlSeconds: 90 })
    const reply = start()
    expect(reply.body.expiresAt).toBe('2026-12-12T08:01:30.000Z')
    const view = { 'X-Admin-View-Tenant-Id': TENANT }
    advance(89_000)
    expect(call('GET', '/sites', view)).toBeNull()
    advance(1000)
    expect(code(call('GET', '/sites', view))).toEqual([403, 'ADMIN_VIEW_SESSION_REQUIRED'])
    expect(
      call('POST', `/admin/view-sessions/${reply.body.viewSessionId}/end`)!.body,
    ).toMatchObject({
      changed: false,
      endedAt: '2026-12-12T08:01:30.000Z',
    })
    expect(audit).toHaveBeenCalledTimes(1)
  })
  it('两个接口忽略只读头（会话到期后可以带着只读头续期）；未迁移时都是 503', () => {
    const { start, call, advance } = setup({ ttlSeconds: 90 })
    start()
    advance(120_000)
    const view = { 'X-Admin-View-Tenant-Id': 'garbage', 'X-Tenant-Id': 'tenant-a' }
    expect(
      call('POST', '/admin/view-sessions', view, { tenantId: TENANT, reason: '续期' })!.status,
    ).toBe(200)
    const unmigrated = setup({ unmigrated: true })
    expect(
      code(
        unmigrated.call('POST', '/admin/view-sessions/7b000000-0000-4000-8000-000000009999/end'),
      ),
    ).toEqual([503, 'ADMIN_VIEW_SCHEMA_NOT_MIGRATED'])
  })
})

describe('只读视角夹具：放行清单', () => {
  it('与后端登记的 58 个 action 一一对应，不含一期不放行的三个接口', () => {
    expect(ADMIN_VIEW_ALLOWED_ROUTES).toHaveLength(58)
    expect(new Set(ADMIN_VIEW_ALLOWED_ROUTES).size).toBe(58)
    for (const route of [
      '/sites/{siteId}',
      '/sites/{siteId}/prompts/summary',
      '/sites/{siteId}/prompts/{promptId}',
      '/sites/{siteId}/analytics/prompts',
      '/sites/{siteId}/analytics/prompt-matrix',
      '/auth/me',
      '/monitoring/round-times',
    ])
      expect(ADMIN_VIEW_ALLOWED_ROUTES).toContain(route)
    expect(isAdminViewAllowed('/sites/s/analytics/prompts/p')).toBe(false)
    expect(isAdminViewAllowed('/sites/s/analytics/evidence')).toBe(false)
    expect(isAdminViewAllowed('/sites/s/prompts/p/checks')).toBe(false)
    // 已由平台级采集完成度取代并删除。
    expect(isAdminViewAllowed('/sites/s/app-collection/status')).toBe(false)
  })
  // design.md 7.4 的表：保留页面发出的接口（均为 GET）。新增调用时在这里补一行；不在清单内的会让断言失败。
  const RETAINED_PAGE_CALLS = [
    // 壳层
    '/sites',
    '/subscription',
    '/plans',
    '/sites/brand-a/prompts/summary',
    '/auth/me',
    // 概览、引用来源
    '/sites/brand-a/analytics/brand-dashboard',
    '/sites/brand-a/analytics/brand-dashboard/breakdowns',
    '/sites/brand-a/analytics/reputation',
    '/sites/brand-a/analytics/citation-domain-summary',
    '/sites/brand-a/analytics/citation-domain-summary/domains',
    '/sites/brand-a/analytics/citation-domain-summary/evidence',
    '/sites/brand-a/analytics/citation-domain-summary/urls',
    '/sites/brand-a/analytics/citation-domain-summary/domain-detail',
    '/sites/brand-a/analytics/citation-domain-summary/url-prompts',
    '/sites/brand-a/competitors',
    // 洞察分析（prompt-matrix 于 2026-12-12 由后端补登记，design.md 7.4 / 15.2 B12）
    '/sites/brand-a/analytics/prompt-matrix',
    // 筛选项
    '/collection-targets',
    '/sites/brand-a/targets',
    '/sites/brand-a/monitoring/models',
    '/sites/brand-a/prompt-groups',
    '/sites/brand-a/prompts',
    '/sites/brand-a/tags',
    // 提问管理
    '/sites/brand-a/prompt-monitoring',
    '/sites/brand-a/analytics/prompts',
    // 回答记录
    '/sites/brand-a/monitoring/records',
    '/sites/brand-a/monitoring/records/check-1',
    '/sites/brand-a/monitoring/records/check-1/screenshot',
    '/sites/brand-a/monitoring/task-status',
    '/sites/brand-a/collection-coverage',
    // 团队视图、团队设置、计量中心、监控配置
    '/team/summary',
    '/team/monitoring-config',
    // 品牌管理
    '/sites/brand-a',
  ]
  it('保留页面发出的接口都在放行清单内', () => {
    for (const path of RETAINED_PAGE_CALLS) expect(isAdminViewAllowed(path), path).toBe(true)
  })
})

describe('只读视角夹具：默认实例与租户夹具', () => {
  afterEach(() => {
    vi.unstubAllEnvs()
    vi.resetModules()
  })
  it('租户与品牌取自租户夹具：冻结与系统租户可进入，已删除租户 404，品牌归属照常校验；审计进审计夹具', async () => {
    vi.stubEnv('SUBSCRIPTION_FIXTURE_ADMIN', '1')
    vi.resetModules()
    const view = await import('./admin-view-fixture.mjs')
    const subscription = await import('./subscription-fixture.mjs')
    const context = { isAdmin: true, userId: ADMIN }
    const start = (body: Record<string, unknown>) =>
      view.handleAdminView(
        'POST',
        '/admin/view-sessions',
        [],
        { reason: '例行巡检', ...body },
        context,
      ) as Reply
    expect(start({ tenantId: 'tenant-a' }).body.tenant).toEqual({
      tenantId: 'tenant-a',
      name: '优联',
      status: 'active',
      isSystemTenant: false,
    })
    expect(start({ tenantId: 'e01a0710-0000-4000-8000-000000000071' }).body.tenant).toMatchObject({
      isSystemTenant: true,
    })
    expect(code(start({ tenantId: '7b000000-0000-4000-8000-000000000004' }))).toEqual([
      404,
      'TENANT_NOT_FOUND',
    ])
    expect(
      code(start({ tenantId: 'tenant-a', siteId: 'e01a0710-0000-4000-8000-000000000072' })),
    ).toEqual([404, 'RESOURCE_NOT_FOUND'])
    // 有意偏差 4：冒烟服务器自己的品牌对任何租户都算属于该租户（续期时带的是切换器里的 brand-a）。
    expect(
      start({ tenantId: 'e01a0710-0000-4000-8000-000000000071', siteId: 'brand-a' }).status,
    ).toBe(200)
    const audit = subscription.handleSubscription(
      'GET',
      '/admin/audit-logs',
      new URL('http://x/api/v1/admin/audit-logs?targetType=impersonation'),
      {},
    ) as Reply
    expect(audit.body.items.map((item: { action: string }) => item.action)).toEqual([
      'impersonation.view_start',
      'impersonation.view_start',
      'impersonation.view_start',
    ])
    expect(audit.body.items[2]).toMatchObject({
      tenantId: 'tenant-a',
      tenantName: '优联',
      reason: '例行巡检',
      targetType: 'impersonation',
    })
  })
})
