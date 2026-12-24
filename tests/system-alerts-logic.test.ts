import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { SystemAlert } from '@/api/systemAlerts'
import { ApiError } from '@/utils/request'
import {
  alertErrorMessage,
  alertLocation,
  alertTitle,
  applyUpdate,
  buildQuery,
  DEFAULT_FILTERS,
  filtersFromQuery,
  filtersToQuery,
  hasFilters,
  needsReload,
  severityLabel,
  siteTarget,
  siteText,
  sourceLabel,
  statusLabel,
  tenantTarget,
  tenantText,
  type AlertFilters,
} from '@/views/Admin/SystemAlerts/logic'

const TENANT = '7b000000-0000-4000-8000-000000000002'
const SITE = '8c000000-0000-4000-8000-000000000901'
const row = (overrides: Partial<SystemAlert> = {}): SystemAlert => ({
  id: 'a1',
  source: 'api',
  severity: 'error',
  status: 'open',
  code: 'HTTP_500',
  message: null,
  httpMethod: 'GET',
  route: 'api/v1/sites/{siteId:guid}/prompts',
  httpStatus: 500,
  exceptionType: null,
  occurrences: 1,
  firstSeenAt: '2026-12-24T01:00:00Z',
  lastSeenAt: '2026-12-24T02:00:00Z',
  lastTenantId: null,
  lastTenantName: null,
  lastSiteId: null,
  lastSiteName: null,
  resolvedAt: null,
  resolvedBy: null,
  resolutionNote: null,
  ...overrides,
})

describe('筛选与 URL', () => {
  it('默认只看未处理且不写 URL；全部状态写 status=all，请求时不带状态', () => {
    expect(filtersFromQuery({})).toEqual(DEFAULT_FILTERS)
    expect(filtersToQuery(DEFAULT_FILTERS)).toEqual({})
    expect(hasFilters(DEFAULT_FILTERS)).toBe(false)
    expect(buildQuery(DEFAULT_FILTERS)).toEqual({ status: 'open' })
    const all: AlertFilters = { ...DEFAULT_FILTERS, status: null }
    expect(filtersToQuery(all)).toEqual({ status: 'all' })
    expect(hasFilters(all)).toBe(true)
    expect(buildQuery(all)).toEqual({})
  })
  it('往返一致，未知值丢弃', () => {
    const filters: AlertFilters = { status: 'resolved', severity: 'warning', source: 'analysis' }
    expect(filtersToQuery(filters)).toEqual({ ...filters })
    expect(filtersFromQuery(filtersToQuery(filters))).toEqual(filters)
    expect(buildQuery(filters)).toEqual(filters)
    expect(filtersFromQuery({ status: 'closed', severity: ['error'], source: 'toString' })).toEqual(
      DEFAULT_FILTERS,
    )
  })
})

describe('显示', () => {
  it('状态、级别、来源有中文名，未知值显示原文', () => {
    expect([statusLabel('open'), statusLabel('resolved')]).toEqual(['未处理', '已处理'])
    expect([severityLabel('error'), severityLabel('warning')]).toEqual(['错误', '警告'])
    expect([sourceLabel('api'), sourceLabel('analysis')]).toEqual(['接口请求', '回答分析'])
    expect(statusLabel('muted')).toBe('muted')
  })
  it('标题按来源、级别、异常与状态码区分', () => {
    expect(alertTitle(row())).toBe('接口出错')
    expect(alertTitle(row({ httpStatus: '503' }))).toBe('接口暂不可用')
    expect(alertTitle(row({ exceptionType: 'MySqlException' }))).toBe('接口异常')
    expect(alertTitle(row({ severity: 'warning', httpStatus: 400 }))).toBe('报表请求被拒绝')
    expect(alertTitle(row({ source: 'analysis' }))).toBe('回答分析失败')
  })
  it('位置为方法加路由模板，去掉参数的类型约束；分析类写「回答分析」', () => {
    expect(alertLocation(row())).toBe('GET /api/v1/sites/{siteId}/prompts')
    expect(alertLocation(row({ route: '/api/v1/a/{id:int:min(1)}' }))).toBe(
      'GET /api/v1/a/{id:int:min(1)}',
    )
    expect(alertLocation(row({ source: 'analysis', httpMethod: null, route: null }))).toBe(
      '回答分析',
    )
    expect(alertLocation(row({ route: null }))).toBe('GET')
  })
  it('团队与品牌：有名称时链接到后台页面，已删除时只显示缩短的 ID', () => {
    const known = row({
      lastTenantId: TENANT,
      lastTenantName: '施罗德工业',
      lastSiteId: SITE,
      lastSiteName: '施罗德',
    })
    expect([tenantText(known), siteText(known)]).toEqual(['施罗德工业', '施罗德'])
    expect(tenantTarget(known)).toEqual({ path: '/admin/tenants', query: { tenant: TENANT } })
    expect(siteTarget(known)).toEqual({
      path: '/admin/sites',
      query: { tenantId: TENANT, q: '施罗德' },
    })
    const deleted = row({ lastTenantId: TENANT, lastSiteId: SITE })
    expect([tenantText(deleted), siteText(deleted)]).toEqual(['7b000000…', '8c000000…'])
    expect([tenantTarget(deleted), siteTarget(deleted)]).toEqual([null, null])
    expect([tenantText(row()), siteText(row())]).toEqual([null, null])
  })
  it('处理后：不符合状态筛选的行移除，看全部时原位替换', () => {
    const items = [row(), row({ id: 'a2' })]
    const updated = row({ status: 'resolved' })
    expect(applyUpdate(items, updated, DEFAULT_FILTERS).map((item) => item.id)).toEqual(['a2'])
    expect(applyUpdate(items, updated, { ...DEFAULT_FILTERS, status: null })[0]).toBe(updated)
    expect(applyUpdate(items, row({ id: 'x' }), DEFAULT_FILTERS)).toEqual(items)
    // 处理后已从「未处理」列表移除，再重新打开：要重新加载；仍在列表里或不符合筛选时不用。
    expect(needsReload(items, row({ id: 'x', status: 'open' }), DEFAULT_FILTERS)).toBe(true)
    expect(needsReload(items, updated, DEFAULT_FILTERS)).toBe(false)
    expect(needsReload(items, row({ id: 'x', status: 'resolved' }), DEFAULT_FILTERS)).toBe(false)
  })
  it('错误码有中文提示，其余沿用后端消息', () => {
    const message = (status: number, code: string) =>
      alertErrorMessage(new ApiError('后端原文', status, code))
    expect(message(503, 'SYSTEM_ALERT_SCHEMA_NOT_MIGRATED')).toContain('迁移 095')
    expect(message(400, 'INVALID_CURSOR')).toContain('翻页位置已失效')
    expect(message(404, 'SYSTEM_ALERT_NOT_FOUND')).toContain('已不存在')
    expect(message(400, 'INVALID_REASON')).toContain('500')
    expect(message(500, 'HTTP_500')).toBe('后端原文')
  })
})

describe('夹具与后端一致', () => {
  beforeEach(() => {
    vi.unstubAllEnvs()
    vi.resetModules()
  })
  async function fixture() {
    const { handleSystemAlerts } = await import('./system-alerts-fixture.mjs')
    return (method: string, target: string, body: unknown = null, isAdmin = true) => {
      const url = new URL(`http://fixture.test/admin/system-alerts${target}`)
      const reply = handleSystemAlerts<any>(method, url.pathname, url, body, { isAdmin })
      if (!reply) throw new Error(`夹具没有处理 ${method} ${target}`)
      return reply
    }
  }

  it('示例齐全；按最近发生时间倒序翻页，不重不漏', async () => {
    const call = await fixture()
    const open = call('GET', '?status=open').body.items as SystemAlert[]
    expect(open.some((item) => item.code === 'INVALID_FILTER' && item.severity === 'warning')).toBe(
      true,
    )
    expect(open.some((item) => item.source === 'analysis')).toBe(true)
    expect(open.some((item) => item.source === 'api' && item.severity === 'error')).toBe(true)
    const seen: SystemAlert[] = []
    let cursor = ''
    do {
      const page = call('GET', `?limit=20${cursor && `&cursor=${cursor}`}`).body
      seen.push(...page.items)
      cursor = page.nextCursor ?? ''
    } while (cursor)
    expect(new Set(seen.map((item) => item.id)).size).toBe(seen.length)
    expect(seen.some((item) => item.status === 'resolved')).toBe(true)
    const times = seen.map((item) => item.lastSeenAt)
    expect(times).toEqual([...times].sort().reverse())
    expect(call('GET', '?cursor=bad').body.error.code).toBe('INVALID_CURSOR')
    expect(call('GET', '?status=closed').body.error.code).toBe('INVALID_FILTER')
  })
  it('处理与重新打开：数量随之变化，重新打开保留上次处理信息', async () => {
    const call = await fixture()
    const before = call('GET', '/summary').body
    const target = call('GET', '?status=open').body.items[0] as SystemAlert
    const resolved = call('PATCH', `/${target.id}`, { status: 'resolved', note: ' 已修复 ' }).body
    expect(resolved).toMatchObject({ status: 'resolved', resolutionNote: '已修复' })
    expect(call('GET', '/summary').body.openCount).toBe(before.openCount - 1)
    expect(call('PATCH', `/${target.id}`, { status: 'open' }).body).toMatchObject({
      status: 'open',
      resolutionNote: '已修复',
      resolvedAt: resolved.resolvedAt,
    })
    expect(call('GET', '/summary').body).toEqual(before)
  })
  it('错误：非管理员 403、说明超长 400、不存在 404、未迁移 503', async () => {
    const call = await fixture()
    const id = '9a000000-0000-4000-8000-000000009999'
    expect(call('GET', '/summary', null, false).status).toBe(403)
    expect(call('PATCH', `/${id}`, { status: 'done' }).body.error.code).toBe('INVALID_ALERT_STATUS')
    expect(
      call('PATCH', `/${id}`, { status: 'resolved', note: 'x'.repeat(501) }).body.error.code,
    ).toBe('INVALID_REASON')
    expect(call('PATCH', `/${id}`, { status: 'resolved' }).status).toBe(404)
    vi.stubEnv('SYSTEM_ALERTS_FIXTURE_UNMIGRATED', '1')
    expect(call('GET', '').body.error.code).toBe('SYSTEM_ALERT_SCHEMA_NOT_MIGRATED')
  })
})
