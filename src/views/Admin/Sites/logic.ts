import type { AdminSite, AdminSiteQuery } from '@/api/adminSites'
import { isGuid } from '@/views/Admin/AuditLogs/logic'
import { tenantErrorCode, tenantErrorMessage } from '@/views/Admin/Tenants/logic'
import { QUERY_MAX } from '@/views/Admin/Users/logic'

// ---------- 筛选（与 URL 同步） ----------

export type SiteStatus = 'active' | 'archived'
export const STATUS_OPTIONS: readonly { value: SiteStatus; label: string }[] = [
  { value: 'active', label: '正常' },
  { value: 'archived', label: '已归档' },
]
const isStatus = (value: unknown): value is SiteStatus => value === 'active' || value === 'archived'

export type YesNo = 'yes' | 'no' | null
export interface SiteFilters {
  /** 品牌名或主域名包含匹配。 */
  q: string
  /** 所属租户；只来自行内「只看该租户的品牌」或租户抽屉的跳转，没有输入框。 */
  tenantId: string | null
  status: SiteStatus | null
  /** 每日监控：yes = 已开启，no = 未开启（已暂停或未建立）。 */
  monitoring: YesNo
  /** 近 24 小时：yes = 有失败，no = 无失败。 */
  failure: YesNo
}
export const EMPTY_FILTERS: SiteFilters = {
  q: '',
  tenantId: null,
  status: null,
  monitoring: null,
  failure: null,
}

export function normalizeFilters(filters: SiteFilters): SiteFilters {
  return {
    ...filters,
    q: [...filters.q.trim()].slice(0, QUERY_MAX).join(''),
    tenantId: filters.tenantId?.trim() || null,
  }
}

const flag = (value: YesNo) => (value === 'yes' ? '1' : '0')
const fromFlag = (value: unknown): YesNo => (value === '1' ? 'yes' : value === '0' ? 'no' : null)

/**
 * 路由 query：q、tenantId、status、monitoring=1|0、failure=1|0；默认值不写。
 * tenantId 只写 GUID：夹具会话团队的非 GUID ID 只留在内存里（刷新后丢失）。
 */
export function filtersToQuery(input: SiteFilters): Record<string, string> {
  const filters = normalizeFilters(input)
  const query: Record<string, string> = {}
  if (filters.q) query.q = filters.q
  if (isGuid(filters.tenantId)) query.tenantId = filters.tenantId
  if (filters.status) query.status = filters.status
  if (filters.monitoring) query.monitoring = flag(filters.monitoring)
  if (filters.failure) query.failure = flag(filters.failure)
  return query
}
/** 从 URL 还原；非 GUID 的 tenantId、未知状态、非 0/1 的开关一律丢弃。 */
export function filtersFromQuery(query: Record<string, unknown>): SiteFilters {
  return normalizeFilters({
    q: typeof query.q === 'string' ? query.q : '',
    tenantId: isGuid(query.tenantId) ? query.tenantId : null,
    status: isStatus(query.status) ? query.status : null,
    monitoring: fromFlag(query.monitoring),
    failure: fromFlag(query.failure),
  })
}
/** 请求参数；cursor / limit 由调用方补充。 */
export function buildQuery(input: SiteFilters): AdminSiteQuery {
  const filters = normalizeFilters(input)
  const query: AdminSiteQuery = {}
  if (filters.q) query.q = filters.q
  if (filters.tenantId) query.tenantId = filters.tenantId
  if (filters.status) query.status = filters.status
  if (filters.monitoring) query.monitoringEnabled = filters.monitoring === 'yes'
  if (filters.failure) query.hasFailure24h = filters.failure === 'yes'
  return query
}
/** 列表键与「是否有筛选」按请求参数算：只留在内存里的非 GUID 租户条件同样算数。 */
export function filtersKey(filters: SiteFilters): string {
  return JSON.stringify(buildQuery(filters))
}
export function hasFilters(filters: SiteFilters): boolean {
  return Object.keys(buildQuery(filters)).length > 0
}

// ---------- 展示 ----------

/**
 * 租户条件的显示：租户名称取自已加载的行；没有行时用上一次记下的名称（同一个租户），再没有就显示 ID。
 */
export function tenantFilterLabel(
  tenantId: string,
  rows: readonly Pick<AdminSite, 'tenantId' | 'tenantName'>[],
  remembered?: { tenantId: string; name: string } | null,
): string {
  const name = rows.find((row) => row.tenantId === tenantId)?.tenantName?.trim()
  if (name) return name
  return remembered?.tenantId === tenantId && remembered.name ? remembered.name : tenantId
}
/** 行内租户名称 → 租户管理页并打开抽屉；非 GUID 的租户 ID 无法深链，返回 null（显示为纯文本）。 */
export function tenantLink(tenantId: string) {
  return isGuid(tenantId) ? { path: '/admin/tenants', query: { tenant: tenantId } } : null
}

/** 今日 5 个检测数字，顺序即显示顺序；warn 的两项大于 0 时用警示色。 */
export const TODAY_COLUMNS = [
  { key: 'completed', label: '完成', warn: false },
  { key: 'queued', label: '排队中', warn: false },
  { key: 'running', label: '执行中', warn: false },
  { key: 'failed', label: '失败', warn: true },
  { key: 'notCollected', label: '未采集', warn: true },
] as const

// ---------- 错误 ----------

const SITE_INVALID_QUERY = `筛选条件不合法：搜索词最多 ${QUERY_MAX} 字，品牌状态只能是正常或已归档。`
export const siteErrorCode = tenantErrorCode
/** 与租户管理页共用同一张错误码表；INVALID_QUERY 换成品牌目录自己的说明。 */
export function siteErrorMessage(failure: unknown): string {
  return siteErrorCode(failure) === 'INVALID_QUERY'
    ? SITE_INVALID_QUERY
    : tenantErrorMessage(failure)
}
