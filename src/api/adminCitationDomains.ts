import request from '@/utils/request'
import type {
  ApproveCandidateChange,
  CandidateStatus,
  CitationDomainBatchResult,
  CitationDomainCandidate,
  CitationDomainCandidatePage,
  CitationDomainOverview,
} from './adminCitationDomains.types'

export type * from './adminCitationDomains.types'

export interface CandidateListQuery {
  status?: CandidateStatus
  q?: string
  cursor?: string
  limit?: number
}

const basePath = '/admin/citation-domain-candidates'
const candidate = (domain: string) => `${basePath}/${encodeURIComponent(domain)}`

/**
 * 后台「来源域名审核」（系统管理员）：Worker 每天识别一次未分类的引用域名，审核通过后才写入全局来源域名字典。
 * 未登录 401，非系统管理员 403 ADMIN_REQUIRED；未执行迁移 078 时全部 503 CITATION_DOMAIN_CANDIDATE_SCHEMA_NOT_MIGRATED。
 * 写操作都带 expectedVersion（不一致时 409 CITATION_DOMAIN_VERSION_CONFLICT），返回最新的候选，调用方用返回值刷新版本号。
 */
export const adminCitationDomainsApi = {
  /** 各状态数量与最近一次每日运行。 */
  overview: (signal?: AbortSignal) =>
    request.get<CitationDomainOverview>(`${basePath}/overview`, { signal }),
  /** 候选列表：近 30 天引用回答数降序、域名升序，游标翻页（limit 1–100）。 */
  list: (params: CandidateListQuery, signal?: AbortSignal) =>
    request.get<CitationDomainCandidatePage>(basePath, { params, signal }),
  /** 审核通过；省略的字段采用模型建议。 */
  approve: (domain: string, expectedVersion: number, change: ApproveCandidateChange = {}) =>
    request.post<CitationDomainCandidate>(`${candidate(domain)}/approve`, {
      ...change,
      expectedVersion,
    }),
  /** 按模型建议批量通过（1–100 条），整批在一个事务内。 */
  batchApprove: (items: { domain: string; expectedVersion: number }[]) =>
    request.post<CitationDomainBatchResult>(`${basePath}/batch-approve`, { items }),
  /** 驳回（可填原因），冷却期内不再入队。 */
  reject: (domain: string, expectedVersion: number, reason?: string) =>
    request.post<CitationDomainCandidate>(`${candidate(domain)}/reject`, {
      expectedVersion,
      reason: reason || undefined,
    }),
  /** 退回待识别，下一次每日运行重新识别。 */
  requeue: (domain: string, expectedVersion: number) =>
    request.post<CitationDomainCandidate>(`${candidate(domain)}/requeue`, { expectedVersion }),
}
