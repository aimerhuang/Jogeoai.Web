import request from '@/utils/request'
import type { Schema } from '@/types'
import { modelConfigApi, type CloroPool } from './modelConfig'
import { MODEL_BACKFILL_TIMEOUT_MS } from './modelVisibility'
import type {
  AdminMonitoringOverdueQuery,
  AdminMonitoringOverduePage,
  AdminMonitoringOverview,
  AdminMonitoringOverviewQuery,
  AdminMonitoringRunPage,
  AdminMonitoringRunsQuery,
  AdminMonitoringSlotPage,
  AdminMonitoringSlotsQuery,
} from './adminMonitoring.types'

// 响应类型在 adminMonitoring.types.ts 里引用生成类型；查询参数类型为前端收窄的手写类型。
export type * from './adminMonitoring.types'

/** App 队列容量（GET /admin/collector-app/capacity 的一行）。 */
export type AppCapacityQueue = Schema<'AppPlatformCapacityQueueView'>
/** 「全局补采」的结果：汇总 + 逐品牌两个渠道（items 与按模型「补采今日」同一结构）。 */
export type GlobalBackfillToday = Schema<'GlobalBackfillTodayView'>
export type GlobalBackfillTodayRequest = Schema<'GlobalBackfillTodayRequest'>
/** 全局补采逐个品牌同步处理，与按模型「补采今日」用同一个长超时。 */
export const GLOBAL_BACKFILL_TIMEOUT_MS = MODEL_BACKFILL_TIMEOUT_MS
export type { CloroPool }

/**
 * 后台全平台任务监控（仅系统管理员；除「全局补采」外只读）。非管理员 403 ADMIN_REQUIRED，未登录 401。
 * 参数错误：INVALID_QUERY / INVALID_LIMIT / INVALID_CURSOR（400）；tenantId、siteId 查不到时返回空结果。
 */
export const adminMonitoringApi = {
  /** 概览；part=live 只返回实时部分（window 为 null），供 15 秒轮询。 */
  overview: (params: AdminMonitoringOverviewQuery = {}, signal?: AbortSignal) =>
    request.get<AdminMonitoringOverview>('/admin/monitoring/overview', { params, signal }),
  /** 轮次列表：创建时间倒序游标分页。 */
  runs: (params: AdminMonitoringRunsQuery = {}, signal?: AbortSignal) =>
    request.get<AdminMonitoringRunPage>('/admin/monitoring/runs', { params, signal }),
  /** 某一天的计划时隙与当天汇总（summary 只受 date 与 includeSystemTenants 影响）。 */
  scheduleSlots: (params: AdminMonitoringSlotsQuery = {}, signal?: AbortSignal) =>
    request.get<AdminMonitoringSlotPage>('/admin/monitoring/schedule-slots', { params, signal }),
  /** 逾期未生成时隙的计划，逾期最久的在前。 */
  overdueSchedules: (params: AdminMonitoringOverdueQuery = {}, signal?: AbortSignal) =>
    request.get<AdminMonitoringOverduePage>('/admin/monitoring/overdue-schedules', {
      params,
      signal,
    }),
  /** 各 App 平台的周容量与当前队列（现有接口，053 未迁移等情况可能返回 503）。 */
  capacity: (signal?: AbortSignal) =>
    request.get<AppCapacityQueue[]>('/admin/collector-app/capacity', { signal }),
  /** Cloro key 池概览：复用模型配置页的封装。 */
  cloroPool: (signal?: AbortSignal) => modelConfigApi.getPool(signal),
  /**
   * 全局补采：全部品牌、全部启用平台，当前周期还没采到结果的组合重新下发（设备正在采的跳过，暂停平台照常排队）。
   * idempotencyKey 必填（8–191 个字符），每次点击生成一个；超时 / 网络失败后的重试沿用同一个键，服务端不会重复下发。
   * 缺键 400 IDEMPOTENCY_KEY_REQUIRED、键长度不符 400 INVALID_IDEMPOTENCY_KEY、原因超长 400 INVALID_REASON。
   * 请求体可省略，这里总是发送 JSON 对象，避免空请求体没有 Content-Type。
   */
  backfillToday: (idempotencyKey: string, reason?: string, signal?: AbortSignal) =>
    request.post<GlobalBackfillToday>(
      '/admin/monitoring/backfill-today',
      reason ? ({ reason } satisfies GlobalBackfillTodayRequest) : {},
      {
        signal,
        timeout: GLOBAL_BACKFILL_TIMEOUT_MS,
        headers: { 'Idempotency-Key': idempotencyKey },
      },
    ),
}
