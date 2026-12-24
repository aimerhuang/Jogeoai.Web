import type {
  SystemAlert,
  SystemAlertQuery,
  SystemAlertSeverity,
  SystemAlertSource,
  SystemAlertStatus,
} from '@/api/systemAlerts'
import type { TagTone } from '@/components/common/tag'
import { ApiError, errorMessage } from '@/utils/request'
import { shortId } from '@/views/Admin/AuditLogs/logic'
import { tenantLink } from '@/views/Admin/Sites/logic'

export const PAGE_SIZE = 50
/** 处理说明上限，与后端一致。 */
export const NOTE_MAX = 500

// ---------- 中文名对照（未知值显示原文） ----------

export const STATUS_LABELS: Readonly<Record<SystemAlertStatus, string>> = {
  open: '未处理',
  resolved: '已处理',
}
export const SEVERITY_LABELS: Readonly<Record<SystemAlertSeverity, string>> = {
  error: '错误',
  warning: '警告',
}
export const SOURCE_LABELS: Readonly<Record<SystemAlertSource, string>> = {
  api: '接口请求',
  analysis: '回答分析',
}
const lookup = (labels: Readonly<Record<string, string>>, value: string) => labels[value] ?? value
export const statusLabel = (value: string) => lookup(STATUS_LABELS, value)
export const severityLabel = (value: string) => lookup(SEVERITY_LABELS, value)
export const sourceLabel = (value: string) => lookup(SOURCE_LABELS, value)
export const severityTone = (value: string): TagTone => (value === 'error' ? 'bad' : 'warn')
export const statusTone = (value: string): TagTone => (value === 'resolved' ? 'good' : 'neutral')

/** 告警标题：按来源、异常与状态码归成几句固定中文，具体说明与错误码另行显示。 */
export function alertTitle(
  row: Pick<SystemAlert, 'source' | 'severity' | 'httpStatus' | 'exceptionType'>,
): string {
  if (row.source === 'analysis') return '回答分析失败'
  if (row.severity === 'warning') return '报表请求被拒绝'
  if (row.exceptionType) return '接口异常'
  return Number(row.httpStatus) === 503 ? '接口暂不可用' : '接口出错'
}
/** 发生位置：请求方法 + 路由模板（去掉参数的类型约束）；回答分析没有路由。 */
export function alertLocation(row: Pick<SystemAlert, 'source' | 'httpMethod' | 'route'>): string {
  if (row.source === 'analysis') return '回答分析'
  if (!row.route) return row.httpMethod || '—'
  const route = `/${row.route.replace(/^\/+/, '')}`.replace(/\{(\*{0,2}\w+)(?::\w+)*\??\}/g, '{$1}')
  return row.httpMethod ? `${row.httpMethod} ${route}` : route
}

type Affected = Pick<SystemAlert, 'lastTenantId' | 'lastTenantName' | 'lastSiteId' | 'lastSiteName'>
/** 最近受影响的团队 / 品牌名称；没有名称（已删除）时用缩短的 ID，未知时为 null。 */
export function tenantText(row: Affected): string | null {
  return row.lastTenantName?.trim() || (row.lastTenantId ? shortId(row.lastTenantId) : null)
}
export function siteText(row: Affected): string | null {
  return row.lastSiteName?.trim() || (row.lastSiteId ? shortId(row.lastSiteId) : null)
}
/** 团队链接：租户管理页并打开详情；团队已删除（没有名称）时不链接。 */
export function tenantTarget(row: Affected) {
  return row.lastTenantId && row.lastTenantName?.trim() ? tenantLink(row.lastTenantId) : null
}
/** 品牌没有单独的后台详情页：链接到品牌目录并按团队与品牌名筛选；缺任一项时不链接。 */
export function siteTarget(row: Affected) {
  const name = row.lastSiteName?.trim()
  const tenant = tenantTarget(row)
  return name && tenant
    ? { path: '/admin/sites', query: { tenantId: tenant.query.tenant, q: name } }
    : null
}

// ---------- 筛选（与 URL 同步） ----------

export interface AlertFilters {
  /** null = 全部状态；默认只看未处理。 */
  status: SystemAlertStatus | null
  severity: SystemAlertSeverity | null
  source: SystemAlertSource | null
}
export const DEFAULT_FILTERS: AlertFilters = { status: 'open', severity: null, source: null }

const known = <T extends string>(labels: Readonly<Record<T, string>>, value: unknown): T | null =>
  typeof value === 'string' && Object.hasOwn(labels, value) ? (value as T) : null

/** 路由 query：status=resolved|all、severity、source；默认值不写。 */
export function filtersToQuery(filters: AlertFilters): Record<string, string> {
  const query: Record<string, string> = {}
  if (filters.status !== DEFAULT_FILTERS.status) query.status = filters.status ?? 'all'
  if (filters.severity) query.severity = filters.severity
  if (filters.source) query.source = filters.source
  return query
}
/** 从 URL 还原；未知值丢弃，状态缺省或未知时为未处理。 */
export function filtersFromQuery(query: Record<string, unknown>): AlertFilters {
  return {
    status:
      query.status === 'all'
        ? null
        : (known(STATUS_LABELS, query.status) ?? DEFAULT_FILTERS.status),
    severity: known(SEVERITY_LABELS, query.severity),
    source: known(SOURCE_LABELS, query.source),
  }
}
export function filtersKey(filters: AlertFilters): string {
  return JSON.stringify(filtersToQuery(filters))
}
/** 是否改过默认筛选。 */
export function hasFilters(filters: AlertFilters): boolean {
  return Object.keys(filtersToQuery(filters)).length > 0
}
/** 请求参数；cursor / limit 由调用方补充。 */
export function buildQuery(filters: AlertFilters): SystemAlertQuery {
  const query: SystemAlertQuery = {}
  if (filters.status) query.status = filters.status
  if (filters.severity) query.severity = filters.severity
  if (filters.source) query.source = filters.source
  return query
}

/** 处理后原位更新列表：不再符合状态筛选的行移除，其余替换；不在列表里时原样返回。 */
export function applyUpdate(
  items: readonly SystemAlert[],
  updated: SystemAlert,
  filters: AlertFilters,
): SystemAlert[] {
  return items.flatMap((item) => {
    if (item.id !== updated.id) return [item]
    return filters.status && updated.status !== filters.status ? [] : [updated]
  })
}

/** 修改后符合筛选、但当前列表里没有（如刚处理完又重新打开）：需要重新加载才能回到正确位置。 */
export function needsReload(
  items: readonly SystemAlert[],
  updated: SystemAlert,
  filters: AlertFilters,
): boolean {
  return (
    (!filters.status || updated.status === filters.status) &&
    !items.some((item) => item.id === updated.id)
  )
}

// ---------- 错误 ----------

const ERROR_MESSAGES: Readonly<Record<string, string>> = {
  SYSTEM_ALERT_SCHEMA_NOT_MIGRATED: '系统告警尚未启用：服务端缺少迁移 095。',
  INVALID_CURSOR: '翻页位置已失效，已从第一页重新加载。',
  SYSTEM_ALERT_NOT_FOUND: '这条告警已不存在，请刷新列表。',
  INVALID_REASON: `处理说明最多 ${NOTE_MAX} 字。`,
}
export function alertErrorCode(failure: unknown): string | null {
  return failure instanceof ApiError ? failure.code : null
}
export function alertErrorMessage(failure: unknown): string {
  const code = alertErrorCode(failure)
  return (code && ERROR_MESSAGES[code]) || errorMessage(failure)
}
