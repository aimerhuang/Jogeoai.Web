import request from '@/utils/request'
import type { Schema } from '@/types'

export type BrandKnowledgeDimension = Schema<'BrandKnowledgeDimension'>
export type BrandKnowledgeItem = Schema<'BrandKnowledgeItemView'>
export type BrandKnowledgeItemList = Schema<'BrandKnowledgeItemList'>
export type BrandKnowledgeItemWrite = Schema<'BrandKnowledgeItemWrite'>
export type BrandKnowledgeItemUpdate = Schema<'BrandKnowledgeItemUpdate'>
export type KnowledgeExtractRequest = Schema<'KnowledgeExtractRequest'>
export type KnowledgeExtractCandidate = Schema<'KnowledgeExtractCandidate'>
export type KnowledgeExtractJob = Schema<'KnowledgeExtractJobView'>
export type KnowledgeExtractSaveItem = Schema<'KnowledgeExtractSaveItem'>
export type KnowledgeExtractSaveRequest = Schema<'KnowledgeExtractSaveRequest'>

/** 品牌知识条目列表查询参数（BrandKnowledgeController.List）。 */
export interface BrandKnowledgeItemListParams {
  /** 维度筛选；为空表示全部。计数与筛选无关。 */
  dimension?: BrandKnowledgeDimension
}

const root = (siteId: string) => `/sites/${encodeURIComponent(siteId)}/knowledge`
const item = (siteId: string, itemId: string) =>
  `${root(siteId)}/items/${encodeURIComponent(itemId)}`
const job = (siteId: string, jobId: string) =>
  `${root(siteId)}/extract-jobs/${encodeURIComponent(jobId)}`

export const knowledgeItemsApi = {
  /** 列出条目与 6 个维度的计数（计数不受筛选影响）。 */
  list: (siteId: string, params: BrandKnowledgeItemListParams = {}, signal?: AbortSignal) =>
    request.get<BrandKnowledgeItemList>(`${root(siteId)}/items`, { params, signal }),
  /** 手动新增一条（201）；超过上限 409 `KNOWLEDGE_ITEM_LIMIT`，重名 409 `KNOWLEDGE_ITEM_TITLE_CONFLICT`。 */
  create: (siteId: string, body: BrandKnowledgeItemWrite, signal?: AbortSignal) =>
    request.post<BrandKnowledgeItem>(`${root(siteId)}/items`, body, { signal }),
  /** 编辑条目，需带读取时的 `expectedVersion`；版本不一致 409 `KNOWLEDGE_ITEM_STALE`。 */
  update: (siteId: string, itemId: string, body: BrandKnowledgeItemUpdate, signal?: AbortSignal) =>
    request.patch<BrandKnowledgeItem>(item(siteId, itemId), body, { signal }),
  /** 删除条目（204）。 */
  remove: (siteId: string, itemId: string, signal?: AbortSignal) =>
    request.delete<void>(item(siteId, itemId), { signal }),

  /** 发起网址识别（202）；同品牌已有任务 409 `KNOWLEDGE_EXTRACT_IN_PROGRESS`。 */
  startExtract: (siteId: string, body: KnowledgeExtractRequest, signal?: AbortSignal) =>
    request.post<KnowledgeExtractJob>(`${root(siteId)}/extract-jobs`, body, { signal }),
  /** 当前未处理的识别任务；没有时后端返回 204，这里规范化为 null。 */
  currentExtract: async (siteId: string, signal?: AbortSignal) =>
    (await request.get<KnowledgeExtractJob | ''>(`${root(siteId)}/extract-jobs/current`, {
      signal,
    })) || null,
  getExtract: (siteId: string, jobId: string, signal?: AbortSignal) =>
    request.get<KnowledgeExtractJob>(job(siteId, jobId), { signal }),
  cancelExtract: (siteId: string, jobId: string, signal?: AbortSignal) =>
    request.post<KnowledgeExtractJob>(`${job(siteId, jobId)}/cancel`, undefined, { signal }),
  /** 保存勾选的候选（201）；全部成功才写入。 */
  saveExtract: (
    siteId: string,
    jobId: string,
    body: KnowledgeExtractSaveRequest,
    signal?: AbortSignal,
  ) => request.post<BrandKnowledgeItem[]>(`${job(siteId, jobId)}/save`, body, { signal }),
  discardExtract: (siteId: string, jobId: string, signal?: AbortSignal) =>
    request.post<KnowledgeExtractJob>(`${job(siteId, jobId)}/discard`, undefined, { signal }),
}
