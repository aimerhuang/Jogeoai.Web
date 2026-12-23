import { reportParams, type CollectionScope } from '@/utils/collectionScope'
import request from '@/utils/request'
import type { Schema } from '@/types'
export interface AnalyticsParams {
  collectionScope?: CollectionScope
  from?: string
  to?: string
  timeZone?: string
  snapshotToken?: string
  parentSnapshotToken?: string
  compareWindow?: 'previous'
  provider?: string[]
  engine?: string[]
  tag?: string[]
  competitorId?: string[]
  promptId?: string[]
  aggregationMode?: 'observed'
}

export interface DashboardBreakdownParams extends AnalyticsParams {
  cursor?: string
  limit?: number
}
export interface PromptPerformanceParams extends DashboardBreakdownParams {
  sort?: 'visibility' | 'checkCount' | 'recent'
}
export const analyticsApi = {
  dashboard: (siteId: string, params: AnalyticsParams = {}, signal?: AbortSignal) =>
    request.get<Schema<'BrandDashboardView'>>(`/sites/${siteId}/analytics/brand-dashboard`, {
      params: reportParams(params),
      signal,
    }),
  /** 可见度分析：监测问题 × 平台矩阵（范围内单条回答曝光分与名次的平均值，附逐日代表回答）。 */
  promptMatrix: (siteId: string, params: AnalyticsParams = {}, signal?: AbortSignal) =>
    request.get<Schema<'PromptMatrixView'>>(`/sites/${siteId}/analytics/prompt-matrix`, {
      params: reportParams(params),
      signal,
    }),
  dashboardBreakdowns: (
    siteId: string,
    params: DashboardBreakdownParams = {},
    signal?: AbortSignal,
  ) =>
    request.get<Schema<'AnalyticsPageOfBrandDashboardGroup'>>(
      `/sites/${siteId}/analytics/brand-dashboard/breakdowns`,
      { params: reportParams(params), signal },
    ),
  /** 按提问的提及率与自有引用率；分页沿用同一 snapshotToken。 */
  prompts: (siteId: string, params: PromptPerformanceParams = {}, signal?: AbortSignal) =>
    request.get<Schema<'AnalyticsPageOfPromptPerformanceView'>>(
      `/sites/${siteId}/analytics/prompts`,
      { params: reportParams(params), signal },
    ),
  overview: (siteId: string, params: AnalyticsParams = {}) =>
    request.get<Schema<'OverviewView'>>(`/sites/${siteId}/analytics/overview`, { params: reportParams(params) }),
  visibility: (siteId: string, params: AnalyticsParams = {}) =>
    request.get<Schema<'VisibilityView'>>(`/sites/${siteId}/analytics/visibility`, { params: reportParams(params) }),
  shareOfVoice: (siteId: string, params: AnalyticsParams = {}) =>
    request.get<Schema<'ShareOfVoiceView'>>(`/sites/${siteId}/analytics/share-of-voice`, {
      params: reportParams(params),
    }),
}
