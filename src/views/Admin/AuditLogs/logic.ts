import { parseDate } from '@internationalized/date'
import type { AuditLog, AuditLogActor, AuditLogQuery } from '@/api/auditLogs'
import { ApiError, errorMessage } from '@/utils/request'
import { PRESETS, type Preset } from '@/views/Overview/logic'
import {
  customRangeError,
  isCustomRange,
  rangeDates,
  type RangeSelection,
} from '@/views/Insights/logic'

/** 审计页时间一律按北京时间显示和选择（不跟随浏览器时区）；上海无夏令时，偏移固定 +08:00。 */
export const AUDIT_TIME_ZONE = 'Asia/Shanghai'
export const AUDIT_UTC_OFFSET = '+08:00'
export const PAGE_SIZE = 50
/** 打开时间筛选时的默认区间。 */
export const DEFAULT_AUDIT_PRESET: Preset = '7d'

// ---------- 中文名对照（未知值显示原文） ----------

export const ACTION_LABELS: Readonly<Record<string, string>> = {
  'plan_code.batch_create': '生成卡密批次',
  'plan_code.revoke': '作废卡密',
  'subscription.assign': '指派订阅',
  'plan.update': '修改套餐',
  'credit.grant': '发放积分',
  'feature_flag.model_visibility.set': '模型显示开关',
  'feature_flag.collection_channel.set': '采集渠道开关',
  // 国内平台的主备渠道与切换时刻（迁移 093）；before / after 为改动前后的设置，按通用字段对比展示。
  'collection_route.set': '主备渠道修改',
  'collection_route_settings.set': '切换时刻修改',
  // 只有实际发起、排入或重新下发补采时才记一条；after 只有计数，历史记录按渠道分列（apiStarted / appQueued 等），按通用字段原样展示。
  'collection.model_backfill_today': '模型补采今日',
  // 任务监控页「全局补采」（2026-12-17）：目标 feature_flag / all；after 只有计数。
  'collection.global_backfill_today': '全局补采',
  'citation_domain.approve': '通过来源域名',
  'citation_domain.reject': '驳回来源域名',
  'citation_domain.requeue': '重新识别来源域名',
  // 跨租户只读视角（迁移 077）：续期也记 view_start（after 多一个 renewedFrom），不另起名称。
  'impersonation.view_start': '进入只读视角',
  'impersonation.view_end': '退出只读视角',
  // 后台「登录方式」（迁移 085）：目标沿用 feature_flag，目标 ID auth_provider.google；摘要不含密钥。
  'auth_provider.google.update': '谷歌登录配置',
  // 后台「系统设置」的每日监控时刻（迁移 087）：目标 feature_flag / monitoring_round_times；before 旧 mainLocalTime，after 新 mainLocalTime 加对齐计数。
  'monitoring_round_times.update': '每日监控时刻',
  // 后台「系统告警」（迁移 095）：处理说明记在原因里；before / after 为状态、错误码与次数。
  'system_alert.resolve': '处理系统告警',
  'system_alert.reopen': '重新打开系统告警',
}
export const TARGET_TYPE_LABELS: Readonly<Record<string, string>> = {
  user: '用户',
  tenant: '团队',
  site: '品牌',
  credit: '积分',
  subscription: '订阅',
  feature_flag: '功能开关',
  impersonation: '只读视角',
  plan: '套餐',
  plan_code: '卡密',
  collector: '采集',
  citation_domain: '来源域名',
  system_alert: '系统告警',
}
export const ACTION_OPTIONS = Object.entries(ACTION_LABELS).map(([value, label]) => ({
  value,
  label,
}))
export const TARGET_TYPE_OPTIONS = Object.entries(TARGET_TYPE_LABELS).map(([value, label]) => ({
  value,
  label,
}))

export function actionLabel(code: string): string {
  return ACTION_LABELS[code] ?? code
}
export function targetTypeLabel(code: string): string {
  return TARGET_TYPE_LABELS[code] ?? code
}

/** ID 缩写：前 8 位加省略号。 */
export function shortId(id: string): string {
  return id.length > 8 ? `${id.slice(0, 8)}…` : id
}

/** 操作人显示：名称 → 邮箱 → 已删除用户（名称与邮箱都为空）。 */
export function actorDisplay(actor: AuditLogActor): { label: string; deleted: boolean } {
  const name = actor.displayName?.trim() || actor.email?.trim()
  return name ? { label: name, deleted: false } : { label: '已删除用户', deleted: true }
}
/** 租户显示：有名称显示名称，否则缩短的 ID；全局操作为 null。 */
export function tenantDisplay(row: Pick<AuditLog, 'tenantId' | 'tenantName'>): string | null {
  if (!row.tenantId) return null
  return row.tenantName?.trim() || shortId(row.tenantId)
}

// ---------- 时间 ----------

const timeFormat = new Intl.DateTimeFormat('zh-CN', {
  timeZone: AUDIT_TIME_ZONE,
  dateStyle: 'medium',
  timeStyle: 'medium',
})
/** 北京时间，精确到秒；无法解析时原样返回。 */
export function formatAuditTime(value: string): string {
  const time = Date.parse(value)
  return Number.isNaN(time) ? value : timeFormat.format(time)
}

/**
 * 北京时间自然日区间 → 查询参数：from 为起始日 00:00（含），to 为结束日次日 00:00（不含），均带 +08:00。
 * 快捷项按 now 计算当地起止日期（与日期选择器显示一致）。
 */
export function rangeToQuery(
  range: RangeSelection | null,
  now = new Date(),
): { from?: string; to?: string } {
  if (!range) return {}
  const { from, to } = rangeDates(range, AUDIT_TIME_ZONE, now)
  const next = parseDate(to).add({ days: 1 }).toString()
  return { from: `${from}T00:00:00${AUDIT_UTC_OFFSET}`, to: `${next}T00:00:00${AUDIT_UTC_OFFSET}` }
}

// ---------- 筛选 ----------

export interface AuditFilters {
  action: string | null
  targetType: string | null
  /** targetType 为空时强制为空串。 */
  targetId: string
  /** 只看我的：与 actorUserId 互斥。 */
  mine: boolean
  actorUserId: string | null
  /** 只用于标签显示，不写进 URL。 */
  actorLabel: string | null
  tenantId: string | null
  tenantLabel: string | null
  /** null = 全部时间。 */
  range: RangeSelection | null
}
export const EMPTY_FILTERS: AuditFilters = {
  action: null,
  targetType: null,
  targetId: '',
  mine: false,
  actorUserId: null,
  actorLabel: null,
  tenantId: null,
  tenantLabel: null,
  range: null,
}

const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
/** 动作码与目标类型：小写字母开头，允许字母、数字、下划线和点；未知值保留（后端以后可能新增）。 */
const CODE = /^[a-z][a-z0-9_.]{0,63}$/
const TARGET_ID_MAX = 200

export function isGuid(value: unknown): value is string {
  return typeof value === 'string' && GUID.test(value)
}
function code(value: unknown): string | null {
  return typeof value === 'string' && CODE.test(value) ? value : null
}

/** 统一约束：targetType 为空时清空 targetId；只看我的与点选操作人互斥（只看我的优先）。 */
export function normalizeFilters(filters: AuditFilters): AuditFilters {
  const next = { ...filters }
  next.targetId = next.targetType ? next.targetId.trim().slice(0, TARGET_ID_MAX) : ''
  if (next.mine || !next.actorUserId) {
    next.actorUserId = null
    next.actorLabel = null
  }
  if (!next.tenantId) next.tenantLabel = null
  return next
}

/** 路由 query：action、targetType、targetId、mine=1、actor、tenant、preset 或 from&to（YYYY-MM-DD）。默认值不写。 */
export function filtersToQuery(input: AuditFilters): Record<string, string> {
  const filters = normalizeFilters(input)
  const query: Record<string, string> = {}
  if (filters.action) query.action = filters.action
  if (filters.targetType) query.targetType = filters.targetType
  if (filters.targetId) query.targetId = filters.targetId
  if (filters.mine) query.mine = '1'
  if (filters.actorUserId) query.actor = filters.actorUserId
  if (filters.tenantId) query.tenant = filters.tenantId
  if (filters.range) {
    if (isCustomRange(filters.range)) {
      query.from = filters.range.from
      query.to = filters.range.to
    } else query.preset = filters.range.preset
  }
  return query
}

/** 从 URL 还原；GUID 格式不对、未知 preset、非法日期一律丢弃该项，不报错。 */
export function filtersFromQuery(query: Record<string, unknown>): AuditFilters {
  const text = (value: unknown) => (typeof value === 'string' ? value : '')
  let range: RangeSelection | null = null
  const from = text(query.from),
    to = text(query.to)
  if (from && to && customRangeError(from, to) === null) range = { from, to }
  else if (PRESETS.some((item) => item.value === query.preset))
    range = { preset: query.preset as Preset }
  return normalizeFilters({
    action: code(query.action),
    targetType: code(query.targetType),
    targetId: text(query.targetId),
    mine: query.mine === '1',
    actorUserId: isGuid(query.actor) ? query.actor : null,
    actorLabel: null,
    tenantId: isGuid(query.tenant) ? query.tenant : null,
    tenantLabel: null,
    range,
  })
}

/** 列表 key：与 URL 同口径（标签名称不参与）。 */
export function filtersKey(filters: AuditFilters): string {
  return JSON.stringify(filtersToQuery(filters))
}

export function hasFilters(filters: AuditFilters): boolean {
  return Object.keys(filtersToQuery(filters)).length > 0
}

/** 请求参数：只看我的换成当前用户 ID；空条件不发送。cursor / limit 由调用方补充。 */
export function buildQuery(
  input: AuditFilters,
  myUserId: string | null | undefined,
  now = new Date(),
): AuditLogQuery {
  const filters = normalizeFilters(input)
  const query: AuditLogQuery = {}
  const actor = filters.mine ? myUserId || null : filters.actorUserId
  if (actor) query.actorUserId = actor
  if (filters.action) query.action = filters.action
  if (filters.tenantId) query.tenantId = filters.tenantId
  if (filters.targetType) query.targetType = filters.targetType
  if (filters.targetId) query.targetId = filters.targetId
  return { ...query, ...rangeToQuery(filters.range, now) }
}

/** 点选某行的操作人：是自己时切到「只看我的」，否则按该用户筛选（并关闭只看我的）。 */
export function withActor(
  filters: AuditFilters,
  actor: AuditLogActor,
  myUserId: string | null | undefined,
): AuditFilters {
  if (myUserId && actor.userId === myUserId)
    return normalizeFilters({ ...filters, mine: true, actorUserId: null })
  const { label, deleted } = actorDisplay(actor)
  return normalizeFilters({
    ...filters,
    mine: false,
    actorUserId: actor.userId,
    actorLabel: deleted ? null : label,
  })
}
export function withTenant(filters: AuditFilters, row: AuditLog): AuditFilters {
  if (!row.tenantId) return filters
  return normalizeFilters({
    ...filters,
    tenantId: row.tenantId,
    tenantLabel: row.tenantName?.trim() || null,
  })
}

export type FilterTagKey = 'action' | 'target' | 'mine' | 'actor' | 'tenant' | 'range'
export interface FilterTag {
  key: FilterTagKey
  label: string
}

/**
 * 已生效筛选的标签。操作人 / 租户的名称：点选时记下的名称 → 当前已加载行中的匹配项 → 缩短的 ID（URL 恢复时）。
 */
export function filterTags(
  input: AuditFilters,
  items: readonly AuditLog[] = [],
  rangeLabel?: string,
): FilterTag[] {
  const filters = normalizeFilters(input)
  const tags: FilterTag[] = []
  if (filters.action) tags.push({ key: 'action', label: `动作：${actionLabel(filters.action)}` })
  if (filters.targetType)
    tags.push({
      key: 'target',
      label: `目标：${targetTypeLabel(filters.targetType)}${filters.targetId ? ` ${filters.targetId}` : ''}`,
    })
  if (filters.mine) tags.push({ key: 'mine', label: '只看我的操作' })
  if (filters.actorUserId) {
    const id = filters.actorUserId
    const row = items.find((item) => item.actor.userId === id)
    const found = row && !actorDisplay(row.actor).deleted ? actorDisplay(row.actor).label : null
    tags.push({ key: 'actor', label: `操作人：${filters.actorLabel ?? found ?? shortId(id)}` })
  }
  if (filters.tenantId) {
    const id = filters.tenantId
    const found = items.find((item) => item.tenantId === id && item.tenantName?.trim())?.tenantName
    tags.push({
      key: 'tenant',
      label: `团队：${filters.tenantLabel ?? found?.trim() ?? shortId(id)}`,
    })
  }
  if (filters.range && rangeLabel) tags.push({ key: 'range', label: `时间：${rangeLabel}` })
  return tags
}

export function removeFilter(filters: AuditFilters, key: FilterTagKey): AuditFilters {
  switch (key) {
    case 'action':
      return normalizeFilters({ ...filters, action: null })
    case 'target':
      return normalizeFilters({ ...filters, targetType: null, targetId: '' })
    case 'mine':
      return normalizeFilters({ ...filters, mine: false })
    case 'actor':
      return normalizeFilters({ ...filters, actorUserId: null })
    case 'tenant':
      return normalizeFilters({ ...filters, tenantId: null })
    case 'range':
      return normalizeFilters({ ...filters, range: null })
  }
}

// ---------- before / after 对比 ----------

/**
 * added / removed：某一侧整体为空（如生成批次只有 after）。
 * afterOnly / beforeOnly：两侧都有摘要，但该字段只记录在其中一侧（如作废只在 before 记批次与套餐）——
 * 这不代表字段被新增或删除，只是摘要没有记录，展示时不能标成“新增 / 移除”。
 */
export type DiffKind = 'changed' | 'unchanged' | 'added' | 'removed' | 'afterOnly' | 'beforeOnly'
export interface DiffRow {
  key: string
  before: unknown
  after: unknown
  kind: DiffKind
}
export type AuditDiff =
  | { mode: 'fields'; rows: DiffRow[] }
  | { mode: 'raw'; before: unknown; after: unknown }
  | { mode: 'empty' }

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}
const missing = (value: unknown) => value === null || value === undefined
const has = (object: Record<string, unknown>, key: string) =>
  Object.prototype.hasOwnProperty.call(object, key)

/**
 * 按字段对比：两边都是普通对象时取 key 并集（after 的 key 在前，before 独有的追加在后），用 JSON.stringify 比较；
 * 两侧都有摘要时，只出现在一侧的字段标为 afterOnly / beforeOnly；只有 after 时整体视为新增，只有 before 时视为移除；
 * 有一边不是普通对象时不拆字段，返回 raw 并排展示原始 JSON。
 */
export function diffFields(before: unknown, after: unknown): AuditDiff {
  if (missing(before) && missing(after)) return { mode: 'empty' }
  const beforeObject = missing(before) ? {} : before
  const afterObject = missing(after) ? {} : after
  if (!isPlainObject(beforeObject) || !isPlainObject(afterObject))
    return { mode: 'raw', before: before ?? null, after: after ?? null }
  const keys = [
    ...Object.keys(afterObject),
    ...Object.keys(beforeObject).filter((key) => !has(afterObject, key)),
  ]
  const rows = keys.map((key): DiffRow => {
    const inBefore = !missing(before) && has(beforeObject, key)
    const inAfter = !missing(after) && has(afterObject, key)
    const b = inBefore ? beforeObject[key] : undefined
    const a = inAfter ? afterObject[key] : undefined
    const kind: DiffKind = !inBefore
      ? missing(before)
        ? 'added'
        : 'afterOnly'
      : !inAfter
        ? missing(after)
          ? 'removed'
          : 'beforeOnly'
        : JSON.stringify(b) === JSON.stringify(a)
          ? 'unchanged'
          : 'changed'
    return { key, before: b, after: a, kind }
  })
  return { mode: 'fields', rows }
}

/** 值的展示：字符串、数字、布尔原样；null 显示 null；对象和数组按 JSON 缩进；缺失为空串。 */
export function formatValue(value: unknown): string {
  if (value === undefined) return ''
  if (value === null) return 'null'
  if (typeof value === 'string') return value
  if (typeof value === 'number' || typeof value === 'boolean') return String(value)
  return JSON.stringify(value, null, 2)
}
export function isStructured(value: unknown): boolean {
  return typeof value === 'object' && value !== null
}

// ---------- 错误 ----------

export const SCHEMA_NOT_MIGRATED = 'ADMIN_AUDIT_SCHEMA_NOT_MIGRATED'
const ERROR_MESSAGES: Readonly<Record<string, string>> = {
  [SCHEMA_NOT_MIGRATED]: '后台审计尚未启用：服务端缺少迁移 072。',
  INVALID_TIME_RANGE: '时间区间无效，请重新选择。',
  INVALID_TARGET_TYPE: '目标类型无效，或填写目标 ID 前需要先选择目标类型。',
  INVALID_CURSOR: '翻页位置已失效，已从第一页重新加载。',
}
export function auditErrorCode(failure: unknown): string | null {
  return failure instanceof ApiError ? failure.code : null
}
export function auditErrorMessage(failure: unknown): string {
  const code = auditErrorCode(failure)
  return (code && ERROR_MESSAGES[code]) || errorMessage(failure)
}
