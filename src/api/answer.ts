import { reportParams, type CollectionScope } from '@/utils/collectionScope'
import request from '@/utils/request'
import type { CursorParams, Schema } from '@/types'
import type { AnalyticsParams } from './visibility'

export type MonitoringMentionFilter = 'mentioned' | 'not_mentioned' | 'unknown'

export interface MonitoringRecordsParams extends AnalyticsParams, CursorParams {
  search?: string
  status?: string[]
  mention?: MonitoringMentionFilter
  /** 被引域名（规范化主机，取自引用域名榜 domain）：只保留引用了该域名的回答。 */
  citedDomain?: string
  /** 采集模式（与 provider、engine 共同确定平台）。 */
  captureMode?: string[]
  /** 口碑判定状态（分页前筛选，参与 totalCount 与游标）；口碑迁移未部署时 503。 */
  sentiment?: string
  /** 印象词规范化词键。 */
  term?: string
  /** 词在回答中的极性（positive / neutral / negative）；只能与 term 一起传，否则 400 INVALID_FILTER。 */
  termPolarity?: string
}
export interface MonitoringDetailParams {
  snapshotToken: string
  search?: string
  mention?: MonitoringMentionFilter
  /** 列表的被引域名筛选，详情只校验格式，不改变内容。 */
  citedDomain?: string
  /** 列表的口碑状态 / 印象词 / 词极性筛选，详情只校验格式。 */
  sentiment?: string
  term?: string
  termPolarity?: string
  citationProjection?: 'domain-summary-v1'
}

/** 任务透视（monitoring/task-status）只接受来源维度与时间窗口；其他键（快照、search、mention、tag …）后端返回 400 INVALID_FILTER。 */
export interface MonitoringTaskStatusParams {
  engine?: string[]
  provider?: string[]
  captureMode?: string[]
  evidenceClass?: string[]
  collectionScope?: CollectionScope
  /** 只作用于区间计数（已完成、失败、App 未采集），不影响实时计数。 */
  from?: string
  to?: string
  timeZone?: string
}
const TASK_STATUS_KEYS = [
  'engine',
  'provider',
  'captureMode',
  'evidenceClass',
  'collectionScope',
  'from',
  'to',
  'timeZone',
] as const satisfies readonly (keyof MonitoringTaskStatusParams)[]

/**
 * 只保留白名单键（空值与空数组去掉），未指定采集范围时与回答记录列表首页一样按 collectionScope=all 查询，
 * 保证状态条与列表统计同一批来源。
 */
export function taskStatusParams(params: MonitoringTaskStatusParams): MonitoringTaskStatusParams {
  const source = params as Record<string, unknown>
  const picked: Record<string, unknown> = {}
  for (const key of TASK_STATUS_KEYS) {
    const value = source[key]
    if (value === undefined || value === null || value === '') continue
    if (Array.isArray(value) && !value.length) continue
    picked[key] = Array.isArray(value) ? [...value] : value
  }
  return reportParams(picked as MonitoringTaskStatusParams)
}

/** 原图可达 20 MiB，超时放宽到 2 分钟（其他请求 30 秒）。 */
export const SCREENSHOT_TIMEOUT_MS = 120_000

export const monitoringApi = {
  models: (siteId: string, params: AnalyticsParams, signal?: AbortSignal) =>
    request.get<Schema<'MonitoringModelView'>[]>(`/sites/${encodeURIComponent(siteId)}/monitoring/models`, {
      params: reportParams(params), signal,
    }),
  /** 回答记录列表：同一快照与筛选下的 totalCount 翻页不变；每行带 brandMetrics（单条排名/曝光分数）。 */
  records: (siteId: string, params: MonitoringRecordsParams = {}, signal?: AbortSignal) =>
    request.get<Schema<'MonitoringRecordPage'>>(`/sites/${siteId}/monitoring/records`, {
      params: reportParams(params),
      signal,
    }),
  /** 任务透视：实时排队 / 执行 / 解析计数与所选日期的已完成 / 失败 / 未采集计数；不使用分析快照。 */
  taskStatus: (siteId: string, params: MonitoringTaskStatusParams = {}, signal?: AbortSignal) =>
    request.get<Schema<'MonitoringTaskStatusView'>>(
      `/sites/${encodeURIComponent(siteId)}/monitoring/task-status`,
      { params: taskStatusParams(params), signal },
    ),
  summary: (siteId: string, params: AnalyticsParams = {}) =>
    request.get<Schema<'MonitoringSummaryView'>>(`/sites/${siteId}/monitoring/summary`, { params: reportParams(params) }),
  recordDetail: (
    siteId: string,
    checkId: string,
    params: MonitoringDetailParams,
    signal?: AbortSignal,
  ) =>
    request.get<Schema<'MonitoringAnswerDetailView'>>(
      `/sites/${encodeURIComponent(siteId)}/monitoring/records/${encodeURIComponent(checkId)}`,
      { params, signal },
    ),
  /**
   * App 回答长截图原图（迁移 086；最大 20 MiB）。经请求库以 Blob 读取，带与详情相同的租户请求头（含管理员只读视角）；
   * 路径用 siteId + checkId 拼，不使用详情 screenshot.url（它带 /api/v1 前缀）。不需要列表快照。
   */
  recordScreenshot: (siteId: string, checkId: string, signal?: AbortSignal) =>
    request.get<Blob>(
      `/sites/${encodeURIComponent(siteId)}/monitoring/records/${encodeURIComponent(checkId)}/screenshot`,
      { responseType: 'blob', signal, timeout: SCREENSHOT_TIMEOUT_MS },
    ),
}
