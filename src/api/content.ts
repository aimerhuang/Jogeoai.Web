import { reportParams, type CollectionScope } from '@/utils/collectionScope'
import request from '@/utils/request'
import type { CursorParams, Schema } from '@/types'

export type ArticleListPage = Schema<'ArticleListPage'>
export type Article = Schema<'ArticleView'>
export type ArticleDetail = Schema<'ArticleDetailView'>
export type ArticleStage = Schema<'ArticleStage'>
export type ArticlePublicationLink = Schema<'ArticlePublicationLinkView'>
export type ArticleGenerationOptions = Schema<'ArticleGenerationOptionsView'>
export type ArticleDomainRankingPage = Schema<'ArticleDomainRankingPage'>
export type ArticleDomainRankingRow = Schema<'ArticleDomainRankingRow'>
export type ArticleRecommendedChannel = Schema<'ArticleRecommendedChannel'>
export type ArticleRecommendedChannelList = Schema<'ArticleRecommendedChannelList'>
export type ArticleMonitorStatus = Schema<'ArticleMonitorStatus'>
export type ArticleStatus = Schema<'ArticleStatus'>
export type ArticleSourceKind = Schema<'ArticleSourceKind'>
export type ArticleMonitoringBilling = Schema<'ArticleMonitoringBillingView'>
export type ArticleMonitoringRound = Schema<'ArticleMonitoringRoundView'>
export type ArticleDiscovery = Schema<'ArticleDiscoverySummary'>
export type ArticleStudioPrepare = Schema<'ArticleStudioPrepareView'>
export type ArticleStudioGenerationRequest = Schema<'ArticleStudioGenerationRequest'>
export type ArticleStudioGenerationAccepted = Schema<'ArticleStudioGenerationAccepted'>
export type ArticleStudioGeneration = Schema<'ArticleStudioGenerationView'>
export type OwnedUrlMarkRequest = Schema<'OwnedUrlMarkRequest'>
export type OwnedUrlMarkResult = Schema<'OwnedUrlMarkResult'>

/** 文章列表查询参数（与 ContentController.List 一致）。 */
export interface ArticleListParams extends CursorParams {
  collectionScope?: CollectionScope
  q?: string
  status?: ArticleStatus
  stage?: ArticleStage
  sourceKind?: ArticleSourceKind
  ownedOnly?: boolean
  /** 后端只接受 zh-CN / en-US，其他值返回 400 INVALID_FILTER。 */
  language?: 'zh-CN' | 'en-US'
  monitorStatus?: ArticleMonitorStatus
  createdBy?: string
  onlyMine?: boolean
  promptId?: string
  targetId?: string
  tagId?: string
  from?: string
  to?: string
  /** 引用统计区间（站点时区近 N 个自然日），默认 30；其他值返回 400 INVALID_FILTER。 */
  citationDays?: 7 | 30 | 90
  /** true = 区间内被引用 ≥ 1 次；false = 0 次（含无发布链接的文章）。 */
  cited?: boolean
  /** 单个引擎键：不删行，只把引用统计与被引计数收窄到该引擎。 */
  citationEngine?: string
  /** owned = 有自有域名有效链接；external = 有有效链接且都不是自有域名。 */
  ownership?: Schema<'ArticleOwnershipFilter'>
  sort?: 'created_desc' | 'updated_desc' | 'citation_desc' | 'last_cited_desc' | 'first_cited_desc'
}

/** 文章引用域名排行参数；首屏不带 snapshotToken，翻页与证据沿用响应 meta 中的 token。 */
export interface DomainRankingParams {
  collectionScope?: CollectionScope
  from?: string
  to?: string
  timeZone?: string
  engine?: string[]
  snapshotToken?: string
  q?: string
  cursor?: string
  limit?: number
}

export interface ArticleMonitoringParams {
  collectionScope?: CollectionScope
  articleId?: string
  from?: string
  to?: string
  snapshotToken?: string
}

const site = (siteId: string) => `/sites/${encodeURIComponent(siteId)}`
const article = (siteId: string, articleId: string) =>
  `${site(siteId)}/articles/${encodeURIComponent(articleId)}`

export const contentApi = {
  list: (siteId: string, params: ArticleListParams = {}, signal?: AbortSignal) =>
    request.get<ArticleListPage>(`${site(siteId)}/articles`, { params: reportParams(params), signal }),
  detail: (siteId: string, articleId: string, signal?: AbortSignal) =>
    request.get<ArticleDetail>(article(siteId, articleId), { signal }),
  update: (siteId: string, articleId: string, body: Schema<'ArticleEditRequest'>) =>
    request.patch<ArticleDetail>(article(siteId, articleId), body),
  archive: (siteId: string, articleId: string) =>
    request.post<Article>(`${article(siteId, articleId)}/archive`),
  restore: (siteId: string, articleId: string) =>
    request.post<Article>(`${article(siteId, articleId)}/restore`),
  /** 请求体是裸 JSON 字符串（"active" / "paused" / "inactive"），必须显式声明 JSON。 */
  setMonitor: (siteId: string, articleId: string, status: ArticleMonitorStatus) =>
    request.patch<Article>(`${article(siteId, articleId)}/monitor`, JSON.stringify(status), {
      headers: { 'Content-Type': 'application/json' },
    }),
  addPublicationLink: (
    siteId: string,
    articleId: string,
    body: Schema<'ArticlePublicationLinkWrite'>,
  ) =>
    request.post<ArticlePublicationLink>(`${article(siteId, articleId)}/publication-links`, body),
  disablePublicationLink: (siteId: string, articleId: string, linkId: string) =>
    request.patch<ArticlePublicationLink>(
      `${article(siteId, articleId)}/publication-links/${encodeURIComponent(linkId)}`,
      {},
    ),
  /** 当前版本标题 + Markdown 正文（text/markdown 文件）。 */
  exportMarkdown: (siteId: string, articleId: string) =>
    request.get<Blob>(`${article(siteId, articleId)}/export`, { responseType: 'blob' }),

  generationOptions: (siteId: string, signal?: AbortSignal) =>
    request.get<ArticleGenerationOptions>(`${site(siteId)}/article-generation/options`, {
      signal,
    }),
  materials: (siteId: string, signal?: AbortSignal) =>
    request.get<Schema<'ArticleMaterialCatalogView'>>(
      `${site(siteId)}/article-generation/materials`,
      { signal },
    ),
  materialPreview: (
    siteId: string,
    body: Schema<'ArticleMaterialPreviewRequest'>,
    signal?: AbortSignal,
  ) =>
    request.post<Schema<'ArticleMaterialPreviewView'>>(
      `${site(siteId)}/article-generation/material-preview`,
      body,
      { signal },
    ),
  generationPreview: (
    siteId: string,
    body: Schema<'ArticleGenerationPreviewRequest'>,
    signal?: AbortSignal,
  ) =>
    request.post<Schema<'ArticleGenerationPreviewView'>>(
      `${site(siteId)}/article-generation/preview`,
      body,
      { signal },
    ),
  generate: (
    siteId: string,
    body: Schema<'ArticleGenerationSubmitRequest'>,
    idempotencyKey: string,
  ) =>
    request.post<Schema<'ArticleGenerationAccepted'>>(`${site(siteId)}/article-generation`, body, {
      headers: { 'Idempotency-Key': idempotencyKey },
    }),
  batch: (siteId: string, batchId: string, signal?: AbortSignal) =>
    request.get<Schema<'ArticleGenerationBatchView'>>(
      `${site(siteId)}/article-generation/${encodeURIComponent(batchId)}`,
      { signal },
    ),
  /** 只取消尚未开始的任务并释放其积分预占。 */
  cancelBatch: (siteId: string, batchId: string) =>
    request.post<Schema<'ArticleGenerationBatchView'>>(
      `${site(siteId)}/article-generation/${encodeURIComponent(batchId)}/cancel`,
    ),

  /**
   * 文章创作第 1 步「创作准备」。传 promptId 时服务端会创建一次素材预览（写一行预览与分析快照），
   * 只在选中问题、显式刷新或 KNOWLEDGE_CONTEXT_STALE 恢复时调用，不要随渲染反复请求。
   */
  studioPrepare: (siteId: string, promptId?: string, signal?: AbortSignal) =>
    request.get<ArticleStudioPrepare>(`${site(siteId)}/article-studio/prepare`, {
      params: promptId ? { promptId } : undefined,
      signal,
    }),
  /** 提交文章创作生成（预占 100 积分）；Idempotency-Key 必填，结果未知时用同一键重放。 */
  studioGenerate: (siteId: string, body: ArticleStudioGenerationRequest, idempotencyKey: string) =>
    request.post<ArticleStudioGenerationAccepted>(
      `${site(siteId)}/article-studio/generations`,
      body,
      { headers: { 'Idempotency-Key': idempotencyKey } },
    ),
  /** 轮询文章创作任务：六阶段、引用源、版本与错误。 */
  studioGeneration: (siteId: string, taskId: string, signal?: AbortSignal) =>
    request.get<ArticleStudioGeneration>(
      `${site(siteId)}/article-studio/generations/${encodeURIComponent(taskId)}`,
      { signal },
    ),

  /** 链接追踪计费摘要（单价、可计费链接数、今日轮次、最近 7 轮）；viewer 返回 403。 */
  monitoringBilling: (siteId: string, signal?: AbortSignal) =>
    request.get<ArticleMonitoringBilling>(`${site(siteId)}/article-monitoring/billing`, { signal }),
  importPreview: (siteId: string, urls: string[]) =>
    request.post<Schema<'ArticleImportPreviewView'>>(
      `${site(siteId)}/article-imports/preview`,
      urls,
    ),
  importConfirm: (
    siteId: string,
    body: Schema<'ArticleImportConfirmRequest'>,
    idempotencyKey: string,
  ) =>
    request.post<Article[]>(`${site(siteId)}/article-imports/confirm`, body, {
      headers: { 'Idempotency-Key': idempotencyKey },
    }),

  monitoringSummary: (siteId: string, params: ArticleMonitoringParams, signal?: AbortSignal) =>
    request.get<Schema<'ArticleMonitoringSummaryView'>>(
      `${site(siteId)}/article-monitoring/summary`,
      { params: reportParams(params), signal },
    ),
  monitoringEvidence: (
    siteId: string,
    params: ArticleMonitoringParams & CursorParams,
    signal?: AbortSignal,
  ) =>
    request.get<Schema<'CursorPageOfArticleMonitoringEvidenceView'>>(
      `${site(siteId)}/article-monitoring/evidence`,
      { params: reportParams(params), signal },
    ),
  domainRankings: (siteId: string, params: DomainRankingParams, signal?: AbortSignal) =>
    request.get<ArticleDomainRankingPage>(`${site(siteId)}/article-monitoring/domain-rankings`, {
      params: reportParams(params),
      signal,
    }),
  recommendedChannels: (
    siteId: string,
    params: { collectionScope?: CollectionScope; engine?: string[]; limit?: number },
    signal?: AbortSignal,
  ) =>
    request.get<ArticleRecommendedChannelList>(
      `${site(siteId)}/article-monitoring/recommended-channels`,
      { params: reportParams(params), signal },
    ),
  /** 把引用 URL 标记为自有：登记为有效发布链接（必要时新建导入文章）；只读成员 403。 */
  markOwnedUrl: (siteId: string, body: OwnedUrlMarkRequest) =>
    request.post<OwnedUrlMarkResult>(`${site(siteId)}/content/owned-urls`, body),
  /** 移除自有标记：停用该 URL 摘要在本品牌下的全部有效发布链接；只读成员 403。 */
  unmarkOwnedUrl: (siteId: string, urlHash: string) =>
    request.delete<OwnedUrlMarkResult>(
      `${site(siteId)}/content/owned-urls/${encodeURIComponent(urlHash)}`,
    ),
}
