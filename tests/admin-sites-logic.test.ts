import { describe, expect, it } from 'vitest'
import { ApiError } from '@/utils/request'
import {
  buildQuery,
  EMPTY_FILTERS,
  filtersFromQuery,
  filtersKey,
  filtersToQuery,
  hasFilters,
  siteErrorMessage,
  tenantFilterLabel,
  tenantLink,
  TODAY_COLUMNS,
  type SiteFilters,
} from '@/views/Admin/Sites/logic'
import { ERROR_MESSAGES } from '@/views/Admin/Tenants/logic'

const TENANT = '7b000000-0000-4000-8000-000000000002'
const filters = (overrides: Partial<SiteFilters> = {}): SiteFilters => ({
  ...EMPTY_FILTERS,
  ...overrides,
})

describe('筛选与 URL', () => {
  it('默认值不写进 URL；开关用 1 / 0；搜索词去首尾空白', () => {
    expect(filtersToQuery(EMPTY_FILTERS)).toEqual({})
    expect(hasFilters(EMPTY_FILTERS)).toBe(false)
    expect(
      filtersToQuery(
        filters({
          q: '  优联 ',
          tenantId: TENANT,
          status: 'archived',
          monitoring: 'no',
          failure: 'yes',
        }),
      ),
    ).toEqual({ q: '优联', tenantId: TENANT, status: 'archived', monitoring: '0', failure: '1' })
  })
  it('从 URL 还原时丢弃非 GUID 的租户、未知状态和非 0/1 的开关，搜索词按字符截到 200', () => {
    expect(
      filtersFromQuery({
        q: 'a',
        tenantId: 'tenant-a',
        status: 'deleted',
        monitoring: 'true',
        failure: 'yes',
      }),
    ).toEqual(filters({ q: 'a' }))
    expect(
      filtersFromQuery({ tenantId: TENANT, status: 'active', monitoring: '1', failure: '0' }),
    ).toEqual(filters({ tenantId: TENANT, status: 'active', monitoring: 'yes', failure: 'no' }))
    expect([...filtersFromQuery({ q: '牌'.repeat(250) }).q]).toHaveLength(200)
  })
  it('请求参数：两个开关为布尔值，空条件不发送', () => {
    expect(buildQuery(EMPTY_FILTERS)).toEqual({})
    expect(
      buildQuery(
        filters({ q: ' x ', tenantId: TENANT, status: 'active', monitoring: 'yes', failure: 'no' }),
      ),
    ).toEqual({
      q: 'x',
      tenantId: TENANT,
      status: 'active',
      monitoringEnabled: true,
      hasFailure24h: false,
    })
    expect(buildQuery(filters({ monitoring: 'no', failure: 'yes' }))).toEqual({
      monitoringEnabled: false,
      hasFailure24h: true,
    })
  })
  it('非 GUID 的租户条件只留在内存里：不写 URL，但照常发请求、算作筛选并改变列表键', () => {
    const memory = filters({ tenantId: 'tenant-a' })
    expect(filtersToQuery(memory)).toEqual({})
    expect(buildQuery(memory)).toEqual({ tenantId: 'tenant-a' })
    expect(hasFilters(memory)).toBe(true)
    expect(filtersKey(memory)).not.toBe(filtersKey(EMPTY_FILTERS))
  })
})

describe('展示', () => {
  it('租户条件显示名称：取自已加载的行，没有行时用记下的名称，再没有显示 ID', () => {
    const rows = [{ tenantId: TENANT, tenantName: '施罗德工业' }]
    expect(tenantFilterLabel(TENANT, rows)).toBe('施罗德工业')
    expect(tenantFilterLabel(TENANT, [])).toBe(TENANT)
    expect(tenantFilterLabel(TENANT, [], { tenantId: TENANT, name: '施罗德工业' })).toBe(
      '施罗德工业',
    )
    // 记下的是另一个租户的名称：不能套用。
    expect(tenantFilterLabel(TENANT, [], { tenantId: 'tenant-a', name: '优联' })).toBe(TENANT)
  })
  it('行内租户名称只对 GUID 给出深链', () => {
    expect(tenantLink(TENANT)).toEqual({ path: '/admin/tenants', query: { tenant: TENANT } })
    expect(tenantLink('tenant-a')).toBeNull()
  })
  it('今日 5 个数字的顺序，失败和未采集是警示项', () => {
    expect(TODAY_COLUMNS.map((column) => column.label)).toEqual([
      '完成',
      '排队中',
      '执行中',
      '失败',
      '未采集',
    ])
    expect(TODAY_COLUMNS.filter((column) => column.warn).map((column) => column.key)).toEqual([
      'failed',
      'notCollected',
    ])
  })
})

describe('错误提示', () => {
  it('查询类错误码与租户管理页共用同一张表', () => {
    for (const code of [
      'INVALID_LIMIT',
      'INVALID_CURSOR',
      'AUTHENTICATION_REQUIRED',
      'ADMIN_REQUIRED',
      'HTTP_400',
    ])
      expect(siteErrorMessage(new ApiError('server text', 400, code))).toBe(ERROR_MESSAGES[code])
    expect(siteErrorMessage(new ApiError('x', 400, 'HTTP_400'))).toBe('筛选条件格式不正确。')
  })
  it('INVALID_QUERY 用品牌目录自己的说明；未知错误码使用后端消息', () => {
    const text = siteErrorMessage(new ApiError('server text', 400, 'INVALID_QUERY'))
    expect(text).toContain('搜索词最多 200 字')
    expect(text).not.toContain('成员邮箱')
    expect(siteErrorMessage(new ApiError('后端说明', 500, 'SOMETHING_NEW'))).toBe('后端说明')
  })
})
