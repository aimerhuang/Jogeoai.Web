import { reportParams, type CollectionScope } from '@/utils/collectionScope'
import request from '@/utils/request'
import type { Schema } from '@/types'

/**
 * 品牌口碑聚合请求参数：沿用统一分析筛选（时间、模型、监测问题），另加 view。
 * 页面筛选只发 engine；provider、captureMode 保留给按平台（接入方 + 模型 + 采集方式）收窄的场景。
 */
export interface ReputationParams {
  collectionScope?: CollectionScope
  from: string
  to: string
  timeZone?: string
  /** range 范围数据；day 当日数据（时间范围必须恰好是一个当地自然日）。 */
  view: 'range' | 'day'
  promptId?: string[]
  provider?: string[]
  engine?: string[]
  captureMode?: string[]
  tag?: string[]
  snapshotToken?: string
}

export const reputationApi = {
  /** 口碑页全部区块：KPI、环比、趋势、平台、问题、热力图、印象词与质量来自同一快照。 */
  summary: (siteId: string, params: ReputationParams, signal?: AbortSignal) =>
    request.get<Schema<'ReputationSummaryView'>>(
      `/sites/${encodeURIComponent(siteId)}/analytics/reputation`,
      { params: reportParams(params), signal },
    ),
}
