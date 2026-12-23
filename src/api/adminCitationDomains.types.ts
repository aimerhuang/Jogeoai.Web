// 临时手写，集成时按 OpenAPI 重新生成后改为引用生成类型（Schema<'CitationDomainCandidate…'>）。
// 来源：Jogeoai.Api 的 src/Jogeoai.Domain/CitationDomainCandidateModels.cs 与 AdminCitationDomainCandidatesController.cs（2026-12-12，迁移 078）。
// 本机 API 暂未重建（源码混有其他会话未完成的改动），生成文件 src/types/generated/api.ts 暂不重新生成。
// 整数与生成类型的写法一致（int32 可能以字符串返回）：页面一律经 Number() 转成数字再用。

/** int32 / double：后端可能以字符串返回。 */
export type CandidateNumber = number | string

export type CandidateStatus =
  'queued' | 'pending_review' | 'unresolved' | 'approved' | 'rejected' | 'superseded'

/** 字典站点粗类：推荐渠道只取 media_platform。 */
export type CandidateSiteType = 'brand_site' | 'media_platform' | 'ecommerce_b2b' | 'other'

/** 11 个具体网站类别（不含 unclassified）。 */
export type CandidateCategory =
  | 'corporate'
  | 'news_media'
  | 'community_forum'
  | 'reference'
  | 'government_nonprofit'
  | 'blog_personal'
  | 'education'
  | 'video'
  | 'social_media'
  | 'ecommerce'
  | 'other'

export interface CitationDomainSuggestion {
  ruleDomain: string
  includeSubdomains: boolean
  siteType: CandidateSiteType
  websiteCategory: CandidateCategory
  /** 0–1。 */
  confidence: CandidateNumber
  reason?: string | null
  model?: string | null
  classifiedAt: string
}

export interface CitationDomainEvidence {
  pageTitle?: string | null
  pageExcerpt?: string | null
  fetchErrorCode?: string | null
  citedTitles: string[]
}

export interface CitationDomainReview {
  reviewedAt: string
  reviewerUserId?: string | null
  reviewerName?: string | null
  note?: string | null
  ruleDomain?: string | null
  websiteCategory?: CandidateCategory | null
  supersededBy?: string | null
}

export interface CitationDomainCandidate {
  domain: string
  status: CandidateStatus
  /** 近 30 天引用该域名的不同回答数（全平台）。 */
  citationAnswers: CandidateNumber
  firstSeenAt: string
  lastSeenAt: string
  attempts: CandidateNumber
  lastErrorCode?: string | null
  /** 命中的无类别字典行；审核通过只补类别。 */
  existingRuleDomain?: string | null
  suggestion?: CitationDomainSuggestion | null
  evidence: CitationDomainEvidence
  review?: CitationDomainReview | null
  version: CandidateNumber
  updatedAt: string
}

export interface CitationDomainCandidatePage {
  items: CitationDomainCandidate[]
  nextCursor: string | null
}

export interface CitationDomainStatusCount {
  status: CandidateStatus
  count: CandidateNumber
}

export interface CitationDomainClassifierRun {
  runDate: string
  status: 'running' | 'completed' | 'failed' | string
  startedAt: string
  finishedAt?: string | null
  providerConfigured: boolean
  discovered: CandidateNumber
  newlyQueued: CandidateNumber
  superseded: CandidateNumber
  classified: CandidateNumber
  failed: CandidateNumber
  unresolved: CandidateNumber
  errorCode?: string | null
}

export interface CitationDomainOverview {
  counts: CitationDomainStatusCount[]
  lastRun?: CitationDomainClassifierRun | null
}

/** 审核通过：省略的字段采用模型建议。 */
export interface ApproveCandidateChange {
  ruleDomain?: string
  includeSubdomains?: boolean
  websiteCategory?: CandidateCategory
  siteType?: CandidateSiteType
}

export interface CitationDomainBatchResult {
  items: CitationDomainCandidate[]
}
