import { reportParams, type CollectionScope } from '@/utils/collectionScope'
import request from '@/utils/request'
import type { Schema } from '@/types'

export type TeamSummary = Schema<'TeamSummaryView'>
export type TeamBrandRow = Schema<'TeamBrandRow'>
export type PeriodMetric = Schema<'PeriodMetric'>
export type TeamBrandTarget = Schema<'TeamBrandTarget'>
export type TeamMonitoringConfig = Schema<'TeamMonitoringConfigView'>
export type TeamMonitoringBrand = Schema<'TeamMonitoringBrandView'>
export type TeamMonitoringCell = Schema<'TeamMonitoringCellView'>
export type TeamMonitoringCellWrite = Schema<'TeamMonitoringCellWrite'>
export type TeamMonitoringEstimate = Schema<'TeamMonitoringEstimateView'>

/** `GET /team/summary` 查询参数：时间为带时区的 ISO 字符串，provider / engine 单值。 */
export interface TeamSummaryParams {
  collectionScope?: CollectionScope
  from?: string
  to?: string
  timeZone?: string
  provider?: string
  engine?: string
  siteId?: string
}

export const teamApi = {
  /** 团队级跨品牌汇总：每个启用品牌的四项指标及环比、计数与启用目标；所有角色可读。 */
  summary: (params: TeamSummaryParams = {}, signal?: AbortSignal) =>
    request.get<TeamSummary>('/team/summary', { params: reportParams(params), signal }),
  /** 团队默认监控配置与各启用品牌的跟随状态；所有角色可读（048 未迁移时 503）。 */
  monitoringConfig: (signal?: AbortSignal) =>
    request.get<TeamMonitoringConfig>('/team/monitoring-config', { signal }),
  /** 保存团队默认监控配置并同步到跟随的品牌；仅 owner / admin，版本不符 409。 */
  updateMonitoringConfig: (body: Schema<'TeamMonitoringConfigWrite'>) =>
    request.put<TeamMonitoringConfig>('/team/monitoring-config', body),
  /** 团队默认配置草稿对跟随品牌的积分影响预估（只计算，不保存）；仅 owner / admin。 */
  estimateMonitoringConfig: (body: Schema<'TeamMonitoringEstimateRequest'>, signal?: AbortSignal) =>
    request.post<TeamMonitoringEstimate>('/team/monitoring-config/estimate', body, { signal }),
}
