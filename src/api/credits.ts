import request from '@/utils/request'
import type { CursorParams, Schema } from '@/types'

export type CreditUsage = Schema<'CreditUsageView'>

/** `GET /credits/usage` 查询参数：自然日 `yyyy-MM-dd`（含两端），时区为 IANA。 */
export interface CreditUsageParams {
  from?: string
  to?: string
  timeZone?: string
}

export const creditsApi = {
  account: (signal?: AbortSignal) =>
    request.get<Schema<'CreditAccountView'>>('/credits', { signal }),
  ledger: (params: CursorParams = {}, signal?: AbortSignal) =>
    request.get<Schema<'CreditLedgerPage'>>('/credits/ledger', { params, signal }),
  /** 按团队时区自然日 × 操作类型汇总的 capture 用量；viewer 403，member 只含本人发起的消费。 */
  usage: (params: CreditUsageParams = {}, signal?: AbortSignal) =>
    request.get<CreditUsage>('/credits/usage', { params, signal }),
}
