// 响应类型引用 OpenAPI 生成类型（2026-12-12 按本机 5260 重新生成，Schema<'AdminMonitoring…'>）。
// 来源：Jogeoai.Api 的 src/Jogeoai.Domain/AdminMonitoringModels.cs 与 AdminMonitoringController.cs。
// 整数与比例在生成类型里是 number | string（int64 / double 可能以字符串返回）：页面一律经 count() 转成数字再用。
// 查询参数在生成类型里只是 string / number | string；下面的查询类型与字面量联合是前端对后端取值的收窄，仍为手写。
import type { Schema } from '@/types'

/** int32 / int64：后端可能以字符串返回。 */
export type MonitoringCount = number | string
/** double：0–1 的比例，可能以字符串返回。 */
export type MonitoringRatio = number | string

export type MonitoringWindow = 'today' | '24h' | '7d'
export type MonitoringPart = 'all' | 'live'
export type MonitoringChannel = 'api' | 'app' | 'web'
export type MonitoringRunState = 'active' | 'finished' | 'all'
export type MonitoringRunStatus =
  'queued' | 'running' | 'succeeded' | 'partial_failed' | 'failed' | 'cancelled'
export type MonitoringSlotOutcome =
  | 'pending'
  | 'overdue'
  | 'skipped'
  | 'running'
  | 'succeeded'
  | 'partial_failed'
  | 'failed'
  | 'not_collected'
  | 'completed'
/** 计划类型：web 为网页端计划（12-21-web-channel-monitoring）。 */
export type MonitoringScheduleKind = 'daily' | 'app' | 'web' | 'custom'
/**
 * 计划变体（后端 AdminMonitoringScheduleRef.variant 是 string，这里是前端收窄）：night（凌晨计划）与 app_evening（App 晚间计划）
 * 随「每天只有一轮监控」退役，只出现在历史时隙里。
 */
export type MonitoringScheduleVariant = 'main' | 'night' | 'app' | 'app_evening' | 'web' | 'custom'
export type MonitoringFailureCategory = 'failed' | 'not_collected'

/** 任务监控里的租户。status：active / frozen，历史数据可能出现其他值。 */
export type AdminMonitoringTenantRef = Schema<'AdminMonitoringTenantRef'>
export type AdminMonitoringSiteRef = Schema<'AdminMonitoringSiteRef'>

// ---------- 概览 ----------

/** part=live 时 window 为 null。 */
export type AdminMonitoringOverview = Schema<'AdminMonitoringOverview'>
/** analyzingReputation：口碑表未迁移时为 0。 */
export type AdminMonitoringLive = Schema<'AdminMonitoringLive'>
export type AdminMonitoringLiveGroup = Schema<'AdminMonitoringLiveGroup'>
/** successRate 分母为 0 时为 null；collectorFailedTasks 不计入失败与成功率。 */
export type AdminMonitoringWindowSummary = Schema<'AdminMonitoringWindowSummary'>
/** collectorFailedTasks 只有 web 渠道的分组有值，其余为 null。 */
export type AdminMonitoringWindowGroup = Schema<'AdminMonitoringWindowGroup'>
/** 没有错误码时 code 为 UNKNOWN。 */
export type AdminMonitoringFailureReason = Schema<'AdminMonitoringFailureReason'>
export interface AdminMonitoringOverviewQuery {
  window?: MonitoringWindow
  includeSystemTenants?: boolean
  part?: MonitoringPart
}

// ---------- 轮次 ----------

export type AdminMonitoringRunChecks = Schema<'AdminMonitoringRunChecks'>
/** failureRate 只有已结束且检测总数大于 0 时有值。 */
export type AdminMonitoringRunItem = Schema<'AdminMonitoringRunItem'>
export type AdminMonitoringRunPage = Schema<'AdminMonitoringRunPage'>
/** 省略的条件不过滤；status 是重复键（request.ts 的 paramsSerializer 为 indexes: null）。 */
export interface AdminMonitoringRunsQuery {
  state?: MonitoringRunState
  status?: MonitoringRunStatus[]
  tenantId?: string
  siteId?: string
  provider?: string
  /** 0–1；与 state=active 同传 400 INVALID_QUERY。 */
  minFailureRate?: number
  /** 1–14400；与 state=finished 同传 400 INVALID_QUERY。 */
  stuckMinutes?: number
  from?: string
  to?: string
  includeSystemTenants?: boolean
  cursor?: string
  limit?: number
}

// ---------- 计划时隙 ----------

export type AdminMonitoringSlotOutcomeCounts = Schema<'AdminMonitoringSlotOutcomeCounts'>
export type AdminMonitoringSlotKindSummary = Schema<'AdminMonitoringSlotKindSummary'>
/** code 为空时为 UNKNOWN；normal 表示是否在「正常跳过」名单内。 */
export type AdminMonitoringSkipReason = Schema<'AdminMonitoringSkipReason'>
/** topReason：被跳过的用原因码，其余用执行结果（overdue、failed、partial_failed、not_collected）。 */
export type AdminMonitoringProblemTenant = Schema<'AdminMonitoringProblemTenant'>
/** overdueSchedules 是此刻逾期的计划数，与日期无关。 */
export type AdminMonitoringSlotSummary = Schema<'AdminMonitoringSlotSummary'>
export type AdminMonitoringScheduleRef = Schema<'AdminMonitoringScheduleRef'>
export type AdminMonitoringSlotRunChecks = Schema<'AdminMonitoringSlotRunChecks'>
export type AdminMonitoringSlotRun = Schema<'AdminMonitoringSlotRun'>
/** status 是时隙原始状态：pending、completed、skipped。 */
export type AdminMonitoringSlotItem = Schema<'AdminMonitoringSlotItem'>
export type AdminMonitoringSlotPage = Schema<'AdminMonitoringSlotPage'>
export interface AdminMonitoringSlotsQuery {
  date?: string
  kind?: MonitoringScheduleKind
  outcome?: MonitoringSlotOutcome[]
  skipCode?: string
  problemOnly?: boolean
  tenantId?: string
  siteId?: string
  includeSystemTenants?: boolean
  cursor?: string
  limit?: number
}

// ---------- 逾期计划 ----------

export type AdminMonitoringOverdueSchedule = Schema<'AdminMonitoringOverdueSchedule'>
export type AdminMonitoringOverduePage = Schema<'AdminMonitoringOverduePage'>
export interface AdminMonitoringOverdueQuery {
  kind?: MonitoringScheduleKind
  tenantId?: string
  siteId?: string
  includeSystemTenants?: boolean
  cursor?: string
  limit?: number
}
