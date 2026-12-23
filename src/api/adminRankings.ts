import request from '@/utils/request'
import type { Schema } from '@/types'

export type RankingListItem = Schema<'PublicRankingListItem'>
export type RankingListView = Schema<'PublicRankingListView'>
export type RankingConfiguration = Schema<'PublicRankingConfiguration'>
export type RankingDefinition = Schema<'PublicRanking'>
export type RankingBrand = Schema<'PublicRankingBrandView'>
export type RankingQuestion = Schema<'PublicRankingQuestion'>
export type RankingEditionListItem = Schema<'PublicRankingEditionListItem'>
export type RankingEditionListView = Schema<'PublicRankingEditionListView'>
export type RankingEdition = Schema<'PublicRankingEdition'>
export type RankingResult = Schema<'PublicRankingResult'>
export type RankingResultBrand = Schema<'PublicRankingResultBrand'>
export type RankingScope = Schema<'PublicRankingScope'>
export type RankingRow = Schema<'PublicRankingRow'>
export type RankingRatio = Schema<'PublicRankingRatio'>
export type RankingAverage = Schema<'PublicRankingAverage'>
export type RankingQuality = Schema<'PublicRankingQuality'>
export type RankingErrorCount = Schema<'PublicRankingErrorCount'>
export type RankingRankShift = Schema<'PublicRankingRankShift'>
export type RankingMentionPage = Schema<'PublicRankingMentionPage'>
export type RankingMentionSnippet = Schema<'PublicRankingMentionSnippet'>

/** 修改品牌：省略的字段保持不变；aliases 为整体替换（空数组表示清空）。 */
export interface RankingBrandChange {
  displayName?: string
  aliases?: string[]
  status?: 'active' | 'removed'
}
/** 修改问题：省略的字段保持不变。 */
export interface RankingQuestionChange {
  content?: string
  category?: string
  isExample?: boolean
  status?: 'active' | 'disabled'
}
/** 一期的四个无参操作（下线另有原因，见 withdraw）。 */
export type EditionAction = 'recompute' | 'publish' | 'recollect' | 'discard'

const basePath = '/admin/public-rankings'
const ranking = (rankingId: string) => `${basePath}/${encodeURIComponent(rankingId)}`
const edition = (editionId: string) => `${basePath}/editions/${encodeURIComponent(editionId)}`

/**
 * 后台「榜单管理」（系统管理员）：未登录 401，非系统管理员 403 ADMIN_REQUIRED；未执行迁移 076 时全部 503
 * PUBLIC_RANKING_SCHEMA_NOT_MIGRATED。写操作都带 expectedVersion（不一致时 409 PUBLIC_RANKING_VERSION_CONFLICT），
 * 返回最新的完整配置（或这一期），调用方用返回值刷新版本号。
 * 启用 / 暂停、新增品牌、替换排除词、新增问题带榜单的版本；修改品牌、修改问题带各自行的版本；各期的操作带这一期的版本。
 */
export const adminRankingsApi = {
  /** 榜单列表（返回 { items }）。 */
  list: (signal?: AbortSignal) => request.get<RankingListView>(basePath, { signal }),
  /** 一张榜单的完整配置：品牌与别名（含已移出）、排除词、问题集（含已停用）、下一次采集时间。 */
  get: (rankingId: string, signal?: AbortSignal) =>
    request.get<RankingConfiguration>(ranking(rankingId), { signal }),
  /** 启用（active）或暂停（paused）；启用时没有启用的问题或品牌少于 2 个返回 409 PUBLIC_RANKING_NOT_READY。 */
  setStatus: (rankingId: string, status: 'active' | 'paused', expectedVersion: number) =>
    request.put<RankingConfiguration>(`${ranking(rankingId)}/status`, { status, expectedVersion }),
  /** 新增品牌；名称或别名冲突时 409 PUBLIC_RANKING_TERM_CONFLICT。 */
  createBrand: (
    rankingId: string,
    displayName: string,
    aliases: string[],
    expectedVersion: number,
  ) =>
    request.post<RankingConfiguration>(`${ranking(rankingId)}/brands`, {
      displayName,
      aliases,
      expectedVersion,
    }),
  /** 修改品牌（显示名、别名、移出 / 恢复），expectedVersion 为这个品牌的版本。 */
  updateBrand: (
    rankingId: string,
    brandId: string,
    change: RankingBrandChange,
    expectedVersion: number,
  ) =>
    request.patch<RankingConfiguration>(
      `${ranking(rankingId)}/brands/${encodeURIComponent(brandId)}`,
      { ...change, expectedVersion },
    ),
  /** 整体替换排除词（空数组表示清空）。 */
  setExclusions: (rankingId: string, exclusions: string[], expectedVersion: number) =>
    request.put<RankingConfiguration>(`${ranking(rankingId)}/exclusions`, {
      exclusions,
      expectedVersion,
    }),
  /** 新增问题；文本重复 409 PUBLIC_RANKING_QUESTION_DUPLICATE，启用数已达 200 时 409 PUBLIC_RANKING_QUESTION_LIMIT。 */
  createQuestion: (
    rankingId: string,
    content: string,
    category: string,
    isExample: boolean,
    expectedVersion: number,
  ) =>
    request.post<RankingConfiguration>(`${ranking(rankingId)}/questions`, {
      content,
      category,
      isExample,
      expectedVersion,
    }),
  /** 修改问题（文本、分类、示例标记、停用 / 恢复），expectedVersion 为这个问题的版本。 */
  updateQuestion: (
    rankingId: string,
    questionId: string,
    change: RankingQuestionChange,
    expectedVersion: number,
  ) =>
    request.patch<RankingConfiguration>(
      `${ranking(rankingId)}/questions/${encodeURIComponent(questionId)}`,
      { ...change, expectedVersion },
    ),
  /** 各期列表（返回 { items }，按统计周倒序）。 */
  editions: (rankingId: string, signal?: AbortSignal) =>
    request.get<RankingEditionListView>(`${ranking(rankingId)}/editions`, { signal }),
  /** 一期的详情：结果快照（7 个范围的排名表）与质量提示；还没计算时两者为空。 */
  edition: (editionId: string, signal?: AbortSignal) =>
    request.get<RankingEdition>(edition(editionId), { signal }),
  /** 某个品牌在这一期的命中片段；limit 1–100（默认 20）。 */
  mentions: (
    editionId: string,
    brandId: string,
    params: { offset?: number; limit?: number } = {},
    signal?: AbortSignal,
  ) =>
    request.get<RankingMentionPage>(
      `${edition(editionId)}/brands/${encodeURIComponent(brandId)}/mentions`,
      { params, signal },
    ),
  /**
   * 重新计算（ready / withdrawn）、发布（ready / withdrawn）、重新采集（failed / ready / discarded，会预留积分并调用真实平台）、
   * 放弃（ready / failed / 还没建出轮次的 collecting）。状态不允许时 409 PUBLIC_RANKING_INVALID_STATE。
   */
  act: (editionId: string, action: EditionAction, expectedVersion: number) =>
    request.post<RankingEdition>(`${edition(editionId)}/${action}`, { expectedVersion }),
  /** 下线（只允许 published），原因必填 1–500 字，缺失或超长时 400 INVALID_REASON。 */
  withdraw: (editionId: string, reason: string, expectedVersion: number) =>
    request.post<RankingEdition>(`${edition(editionId)}/withdraw`, { expectedVersion, reason }),
}
