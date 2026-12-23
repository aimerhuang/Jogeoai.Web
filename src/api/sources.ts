import { reportParams, type CollectionScope } from '@/utils/collectionScope'
import request from '@/utils/request'
import type { CursorParams, Schema } from '@/types'

// 信源管理（Trellis 12-18-source-management）：信源清单、信源导入、自有域名。
// 响应与请求体类型来自 OpenAPI（npm run api:generate）；查询参数在生成类型里只是 string，这里按后端取值收紧。

export type SourceListPage = Schema<'SourceListPage'>
export type SourceItem = Schema<'SourceView'>
export type SourceCounts = Schema<'SourceListCounts'>
export type SourceEngineCount = Schema<'SourceEngineCount'>
/** 信源来源类型（所属文章的 sourceKind）：平台生成 / 手动导入 / 大模型引用自动发现。 */
export type SourceKind = Schema<'ArticleSourceKind'>

export type SourceImportRow = Schema<'SourceImportRow'>
export type SourceImportStatus = Schema<'SourceImportRowStatus'>
export type SourceImportPreview = Schema<'SourceImportPreview'>
export type SourceImportPreviewItem = Schema<'SourceImportPreviewItem'>
export type SourceImportConfirmRequest = Schema<'SourceImportConfirmRequest'>
export type SourceImportConfirmResult = Schema<'SourceImportConfirmResult'>
export type SourceImportConfirmItem = Schema<'SourceImportConfirmItem'>
export type SourceImportOutcome = Schema<'SourceImportOutcome'>
export type SourceExcelParseResult = Schema<'SourceExcelParseResult'>

export type OwnedDomainKind = Schema<'OwnedDomainKind'>
export type OwnedDomain = Schema<'OwnedDomainView'>
export type OwnedDomainSummary = Schema<'OwnedDomainSummary'>
export type OwnedDomainList = Schema<'OwnedDomainListView'>
export type OwnedDomainCreateRequest = Schema<'OwnedDomainCreateRequest'>
export type OwnedDomainNoteView = Schema<'OwnedDomainNoteView'>

/** 信源清单排序；默认 last_cited_desc。 */
export type SourceSort =
  | 'last_cited_desc'
  | 'last_cited_asc'
  | 'first_cited_desc'
  | 'first_cited_asc'
  | 'citation_desc'
  | 'citation_asc'
  | 'published_desc'
  | 'published_asc'

/** GET /sites/{siteId}/sources 的查询参数（与 SourcesController.List 一致）。 */
export interface SourceListParams extends CursorParams {
  collectionScope?: CollectionScope
  /** 标题或链接；为 YYYY-MM-DD 时还匹配发布日期 / 最早 / 最近被引，1–200 字。 */
  q?: string
  /** true 已被引用 / false 未被引用 / 不传为全部。 */
  cited?: boolean
  /** 单个引擎键：只保留被该引擎引用过的行，行内统计与分段计数都只计该引擎。 */
  engine?: string
  /** 最近被引落在近 N 个自然日（站点时区）；不传为不限，其他取值 400 INVALID_FILTER。 */
  lastCitedDays?: 7 | 30 | 90
  ownership?: 'owned' | 'external'
  sourceKind?: SourceKind
  sort?: SourceSort
}

const site = (siteId: string) => `/sites/${encodeURIComponent(siteId)}`

export const sourcesApi = {
  /** 信源清单（品牌成员可读，含 viewer）。400 INVALID_FILTER / INVALID_CURSOR，422 SOURCE_LIST_TOO_LARGE。 */
  list: (siteId: string, params: SourceListParams = {}, signal?: AbortSignal) =>
    request.get<SourceListPage>(`${site(siteId)}/sources`, {
      params: reportParams(params),
      signal,
    }),

  /** 导入预览：只校验、规范化与去重，不写库、不抓网页；1–200 行（400 IMPORT_LIMIT）。 */
  importPreview: (siteId: string, rows: SourceImportRow[], signal?: AbortSignal) =>
    request.post<SourceImportPreview>(
      `${site(siteId)}/source-imports/preview`,
      { rows },
      { signal },
    ),
  /**
   * 确认导入：只写入 ok / reactivate 行；Idempotency-Key 必填，结果未知时用同一键重放。
   * 409 IMPORT_PREVIEW_STALE / IDEMPOTENCY_CONFLICT 需要重新预览。
   */
  importConfirm: (siteId: string, body: SourceImportConfirmRequest, idempotencyKey: string) =>
    request.post<SourceImportConfirmResult>(`${site(siteId)}/source-imports/confirm`, body, {
      headers: { 'Idempotency-Key': idempotencyKey },
    }),
  /** Excel 模板（xlsx，文件名「信源导入模板.xlsx」）；只读成员 403。 */
  template: (siteId: string) =>
    request.get<Blob>(`${site(siteId)}/source-imports/template`, { responseType: 'blob' }),
  /**
   * 上传 xlsx（字段 file，≤ 2 MiB，第一个工作表、最多 200 个数据行），解析为导入行；之后仍需预览。
   * 400 INVALID_EXCEL / IMPORT_LIMIT，413 IMPORT_FILE_TOO_LARGE；只读成员 403。
   */
  parseExcel: (siteId: string, file: File) => {
    const form = new FormData()
    form.append('file', file)
    return request.post<SourceExcelParseResult>(`${site(siteId)}/source-imports/parse-excel`, form)
  },

  /** 自有域名列表与汇总（品牌成员可读）。 */
  ownedDomains: (siteId: string, signal?: AbortSignal) =>
    request.get<OwnedDomainList>(`${site(siteId)}/owned-domains`, {
      params: { collectionScope: 'all' },
      signal,
    }),
  /** 添加附加域名；成功返回刷新后的列表。409 CONFIG_VERSION_CONFLICT 表示品牌配置已变化。 */
  addOwnedDomain: (siteId: string, body: OwnedDomainCreateRequest) =>
    request.post<OwnedDomainList>(`${site(siteId)}/owned-domains`, body),
  /** 修改备注（主域名也可以）；不改变配置版本。 */
  setOwnedDomainNote: (siteId: string, domain: string, note: string | null) =>
    request.patch<OwnedDomainNoteView>(
      `${site(siteId)}/owned-domains/${encodeURIComponent(domain)}`,
      { note },
    ),
  /** 删除附加域名；主域名返回 400 PRIMARY_DOMAIN_LOCKED。成功返回刷新后的列表。 */
  removeOwnedDomain: (siteId: string, domain: string, expectedVersion: number | string) =>
    request.delete<OwnedDomainList>(`${site(siteId)}/owned-domains/${encodeURIComponent(domain)}`, {
      params: { expectedVersion },
    }),
}
