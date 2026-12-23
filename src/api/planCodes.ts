import request from '@/utils/request'
import type { CursorPage, CursorParams, Schema } from '@/types'

export type PlanCode = Schema<'PlanCodeView'>
export type PlanCodeStatus = Schema<'PlanCodeStatus'>
export type PlanCodeBatchRequest = Schema<'PlanCodeBatchRequest'>
export type PlanCodeBatchResult = Schema<'PlanCodeBatchResult'>

export interface PlanCodeListParams extends CursorParams {
  batchId?: string
  status?: PlanCodeStatus
  planCode?: string
}

/** 系统管理员的卡密接口；非管理员返回 401 / 403（ADMIN_REQUIRED）。 */
export const planCodesApi = {
  /** 批量生成卡密；响应一次性返回明文 codes[]，只能在内存中展示。 */
  createBatch: (body: PlanCodeBatchRequest) =>
    request.post<PlanCodeBatchResult>('/admin/plan-codes/batches', body),
  list: (params: PlanCodeListParams = {}, signal?: AbortSignal) =>
    request.get<CursorPage<PlanCode>>('/admin/plan-codes', { params, signal }),
  /** 作废卡密；有原因时发送 `{ reason }`（写入后台审计），没有原因时不带请求体，与旧调用一致。 */
  revoke: (codeId: string, reason?: string) =>
    reason
      ? request.post<PlanCode>(`/admin/plan-codes/${codeId}/revoke`, { reason })
      : request.post<PlanCode>(`/admin/plan-codes/${codeId}/revoke`),
}
