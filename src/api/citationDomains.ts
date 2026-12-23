import { collectionScope, reportParams, type CollectionScope } from '@/utils/collectionScope'
import request from '@/utils/request'
import type { Schema } from '@/types'
import type { CitationOwnership, WebsiteCategory } from '@/utils/citationDomains'

export type CitationSummary = Schema<'CitationDomainSummaryView'>
/** 下钻（域名详情、文章排行、问题明细）只需要快照 meta；内容管理域名排行也可提供。 */
export type CitationSnapshot = Pick<CitationSummary, 'meta'>
export type CitationDomainPage = Schema<'CitationDomainSummaryPage'>
export type CitationEvidencePage = Schema<'CitationDomainEvidencePage'>
export type CitationDomain = Schema<'CitationDomainSummaryRow'>
export type CitationEvidence = Schema<'CitationDomainEvidenceItem'>
export type CitationMeta = Schema<'CitationDomainMeta'>
export type CitationUrlPage = Schema<'CitationUrlSummaryPage'>
export type CitationUrl = Schema<'CitationUrlSummaryRow'>
export type CitationDomainDetail = Schema<'CitationDomainDetailView'>
export type CitationDomainEngine = Schema<'CitationDomainEngineRow'>
export type CitationDomainTrendPoint = Schema<'CitationDomainTrendPoint'>
export type CitationUrlPromptBreakdown = Schema<'CitationUrlPromptBreakdown'>
export type CitationUrlPromptGroup = Schema<'CitationUrlPromptGroup'>
export type CitationUrlPromptRow = Schema<'CitationUrlPromptRow'>

/** 引用域名一族的下钻必须带与摘要快照相同的口径（否则 400 INVALID_FILTER）；前端签发的快照都是 all。 */
export function snapshotScope(meta: CitationMeta | undefined): CollectionScope | undefined {
  return collectionScope(meta?.filters?.collectionScope)
}

export interface CitationSummaryParams {
  collectionScope?: CollectionScope
  from: string
  to: string
  timeZone?: string
  engine?: string[]
  snapshotToken?: string
}
export interface CitationDomainParams {
  collectionScope?: CollectionScope
  snapshotToken: string
  q?: string
  websiteCategory?: WebsiteCategory
  ownership?: CitationOwnership
  cursor?: string
  limit?: number
}
export interface CitationEvidenceParams {
  collectionScope?: CollectionScope
  snapshotToken: string
  domain: string
  cursor?: string
  limit?: number
}
/** 引用文章（URL）榜的域名内筛选；engine / q / mine 必须与 domain 一起传，mine 只在开启时传 true。 */
export interface CitationUrlFilters {
  domain?: string
  engine?: string
  q?: string
  mine?: true
}
/** 引用文章（URL）榜：必须使用 summary 返回的快照；domain 为可选的完整规范化域名。 */
export interface CitationUrlParams extends CitationUrlFilters {
  collectionScope?: CollectionScope
  snapshotToken: string
  cursor?: string
  limit?: number
}
/** 单个域名详情：与域名榜同一快照；engine 只影响逐日趋势。 */
export interface CitationDomainDetailParams {
  collectionScope?: CollectionScope
  snapshotToken: string
  domain: string
  engine?: string
}
/** 单个 URL 的问题引用明细（数据详情）：与引用文章榜同一快照；engine 只统计该平台。 */
export interface CitationUrlPromptParams {
  collectionScope?: CollectionScope
  snapshotToken: string
  urlHash: string
  engine?: string
}
const path = (siteId: string) =>
  `/sites/${encodeURIComponent(siteId)}/analytics/citation-domain-summary`
export const citationDomainsApi = {
  summary: (siteId: string, params: CitationSummaryParams, signal?: AbortSignal) =>
    request.get<CitationSummary>(path(siteId), { params: reportParams(params), signal }),
  domains: (siteId: string, params: CitationDomainParams, signal?: AbortSignal) =>
    request.get<CitationDomainPage>(`${path(siteId)}/domains`, { params: reportParams(params), signal }),
  evidence: (siteId: string, params: CitationEvidenceParams, signal?: AbortSignal) =>
    request.get<CitationEvidencePage>(`${path(siteId)}/evidence`, { params: reportParams(params), signal }),
  urls: (siteId: string, params: CitationUrlParams, signal?: AbortSignal) =>
    request.get<CitationUrlPage>(`${path(siteId)}/urls`, { params: reportParams(params), signal }),
  domainDetail: (siteId: string, params: CitationDomainDetailParams, signal?: AbortSignal) =>
    request.get<CitationDomainDetail>(`${path(siteId)}/domain-detail`, { params: reportParams(params), signal }),
  urlPrompts: (siteId: string, params: CitationUrlPromptParams, signal?: AbortSignal) =>
    request.get<CitationUrlPromptBreakdown>(`${path(siteId)}/url-prompts`, { params: reportParams(params), signal }),
}
