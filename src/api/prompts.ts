import request from '@/utils/request'
import type { Schema, CursorParams, CursorPage } from '@/types'
import type { ImportRowPayload } from '@/views/Prompts/create/logic'
import type { KeywordExpansion } from '@/views/Prompts/create/types'
import type {
  PromptImportResult,
  PromptMonitoringEstimate,
  PromptMonitoringEstimateRequest,
  PromptPatch,
  PromptView,
  PromptWrite,
} from './platformContract'

export type {
  DomesticEligibility,
  DomesticIneligibleReason,
  PromptImportResult,
  PromptMonitoringEstimate,
  PromptMonitoringEstimateRequest,
} from './platformContract'

export type PromptViewWithGroup = PromptView
export type PromptWriteInput = PromptWrite
export type PromptPatchInput = PromptPatch
export interface PromptListParams extends CursorParams {
  search?: string
  tagId?: string
  /** null explicitly selects ungrouped prompts; omitted selects all groups. */
  groupId?: string | null
  ungrouped?: boolean
}

export const promptsApi = {
  // 获取提问列表
  list: (siteId: string, params?: PromptListParams, signal?: AbortSignal) =>
    request.get<CursorPage<PromptViewWithGroup>>(`/sites/${siteId}/prompts`, {
      params,
      signal,
    }),

  // 权威数量摘要，不受列表筛选和分页影响
  summary: (siteId: string, signal?: AbortSignal) =>
    request.get<Schema<'PromptSummaryView'>>('/sites/' + siteId + '/prompts/summary', { signal }),

  // 创建提问
  create: (siteId: string, data: PromptWriteInput, signal?: AbortSignal) =>
    request.post<PromptViewWithGroup>(`/sites/${siteId}/prompts`, data, { signal }),

  // 获取单个提问详情
  get: (siteId: string, promptId: string, signal?: AbortSignal) =>
    request.get<PromptViewWithGroup>(`/sites/${siteId}/prompts/${promptId}`, { signal }),

  // 更新提问
  update: (siteId: string, promptId: string, data: PromptPatchInput, signal?: AbortSignal) =>
    request.patch<PromptViewWithGroup>(`/sites/${siteId}/prompts/${promptId}`, data, { signal }),

  // 归档提问
  archive: (siteId: string, promptId: string, expectedVersion: number, signal?: AbortSignal) =>
    request.patch<PromptViewWithGroup>(
      `/sites/${siteId}/prompts/${promptId}`,
      { expectedVersion, archive: true },
      { signal },
    ),

  // 批量导入预览
  importPreview: (siteId: string, rows: Schema<'PromptImportRow'>[], signal?: AbortSignal) =>
    request.post<Schema<'PromptImportPreviewView'>>(
      `/sites/${siteId}/prompts/import-preview`,
      rows,
      { signal },
    ),

  // 批量导入
  import: (
    siteId: string,
    data: { rows: Schema<'PromptImportRow'>[]; idempotencyKey: string },
    signal?: AbortSignal,
  ) =>
    request.post<PromptImportResult>(`/sites/${siteId}/prompts/import`, data, {
      signal,
    }),

  // 新增监测问题：批量创建（含分组按名称新建、平台范围、来源），幂等
  createBatch: (
    siteId: string,
    data: { rows: ImportRowPayload[]; idempotencyKey: string; platformKeys?: string[] },
    signal?: AbortSignal,
  ) =>
    request.post<PromptImportResult>(
      `/sites/${siteId}/prompts/batch`,
      { rows: data.rows, platformKeys: data.platformKeys },
      { signal, headers: { 'Idempotency-Key': data.idempotencyKey } },
    ),

  // 预估本次新增带来的每轮检测与积分（与每日监控预留同一口径）
  estimate: (siteId: string, data: PromptMonitoringEstimateRequest, signal?: AbortSignal) =>
    request.post<PromptMonitoringEstimate>(`/sites/${siteId}/prompt-monitoring/estimate`, data, {
      signal,
    }),

  // 核心词拓展：5 个行业词 + 5 个品牌口碑问题，不扣积分
  expandKeyword: (
    siteId: string,
    data: { keyword: string; excludedQuestions?: string[]; locale?: string },
    signal?: AbortSignal,
  ) =>
    // 服务端最多两轮模型调用（各 ≤45 秒），超过默认 30 秒超时。
    request.post<KeywordExpansion>(`/sites/${siteId}/prompt-suggestions/keyword`, data, {
      signal,
      timeout: 100000,
    }),
}
