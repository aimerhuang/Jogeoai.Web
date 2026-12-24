// 文章详情页的纯函数：编辑请求、标签映射、展示文案、引用结果状态、链接校验与编辑器插入辅助。
// 不访问网络与 DOM，供 useArticleDetail 与组件复用，并由 tests/content-detail.test.ts 覆盖。
import type { SitePlatform } from '@/api/collection'
import type {
  ArticleDetail,
  ArticleGenerationBasis,
  ArticleMonitoringEvidence,
  ArticleMonitoringSummary,
  ArticleMonitorStatus,
  ArticlePublicationLink,
  ArticleStage,
} from '@/api/content'
import type { Tag } from '@/api/tags'
import type { Schema } from '@/types'
import { safeHttpUrl } from '@/utils/answer'
import { formatDay } from '@/utils/format'
import { resolveModelName } from '@/utils/modelName'
import { ApiError, errorMessage } from '@/utils/request'
import {
  LENGTH_CHOICES,
  lengthRangeLabel,
  STRATEGY_CHOICES,
  STYLE_CHOICES,
} from '../writingCatalog'

export type ArticleVersion = Schema<'ArticleVersionView'>
export type ArticleEditRequest = Schema<'ArticleEditRequest'>
export type ArticleLinkWrite = Schema<'ArticlePublicationLinkWrite'>
export type MonitoringSummary = ArticleMonitoringSummary
export type MonitoringEvidence = ArticleMonitoringEvidence
export type GenerationBasis = ArticleGenerationBasis

/** 后端 ValidateEdit 的限制（ContentStore.Helpers.cs）。 */
export const TITLE_MAX = 200
export const BODY_MAX = 100_000
export const TAG_MAX = 10
export const KEYWORD_MAX = 10
export const KEYWORD_LENGTH_MAX = 50
export const LINK_ACTIVE_MAX = 20
const EDITABLE_LANGUAGES = new Set(['zh-CN', 'en-US'])

/** int32/int64 字段在生成类型里是 number | string；无法解析时为 null。 */
export function toNumber(value: number | string | null | undefined): number | null {
  if (value == null || value === '') return null
  const number = Number(value)
  return Number.isFinite(number) ? number : null
}

export function isUuid(value: string | null | undefined): boolean {
  return !!value && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)
}

/** 只接受后端可保存的语言；导入文章的 und 等返回 null。 */
export function validLanguage(value: string | null | undefined): string | null {
  const language = value?.trim() ?? ''
  return EDITABLE_LANGUAGES.has(language) ? language : null
}

/** 当前版本（或文章）可直接沿用的语言；null 表示编辑时必须让用户选择。 */
export function editLanguage(
  detail: Pick<ArticleDetail, 'article' | 'currentVersion'>,
): string | null {
  return validLanguage(detail.currentVersion?.language) ?? validLanguage(detail.article.language)
}

/** 编辑时沿用的关键词按后端限制清洗（与生成稿同口径：最多 10 个、每个 ≤50 字、去重）。 */
export function sanitizeKeywords(keywords: readonly string[] | null | undefined): string[] {
  const seen = new Set<string>()
  const result: string[] = []
  for (const raw of keywords ?? []) {
    const keyword = raw.trim()
    const normalized = keyword.toLowerCase()
    if (!keyword || keyword.length > KEYWORD_LENGTH_MAX || seen.has(normalized)) continue
    seen.add(normalized)
    result.push(keyword)
    if (result.length === KEYWORD_MAX) break
  }
  return result
}

export interface EditDraft {
  title: string
  bodyMarkdown: string
  /** 用户为 und 文章选择的语言；null 表示沿用当前语言。 */
  language: string | null
}

/**
 * PATCH /articles/{id} 总是新建版本并以 tagIds 覆盖标签：标题、正文、标签任何一项修改都必须带上
 * 完整标签 ID 列表与当前版本的摘要/SEO/关键词，expectedVersionNo 取文章当前版本号。
 */
export function buildEditRequest(
  detail: Pick<ArticleDetail, 'article' | 'currentVersion'>,
  draft: EditDraft,
  tagIds: readonly string[],
): ArticleEditRequest {
  const version = detail.currentVersion
  return {
    title: draft.title.trim(),
    bodyMarkdown: draft.bodyMarkdown,
    summary: version?.summary ?? null,
    seoTitle: version?.seoTitle ?? null,
    seoDescription: version?.seoDescription ?? null,
    keywords: sanitizeKeywords(version?.keywords),
    language: validLanguage(draft.language) ?? editLanguage(detail) ?? 'zh-CN',
    expectedVersionNo: toNumber(detail.article.currentVersionNo),
    tagIds: [...new Set(tagIds)],
  }
}

/** 与后端 ValidateEdit 同口径的前置校验；通过返回 null。 */
export function validateEditRequest(request: ArticleEditRequest): string | null {
  if (!request.title.trim()) return '标题不能为空'
  if (request.title.trim().length > TITLE_MAX) return `标题不能超过 ${TITLE_MAX} 字`
  if (!request.bodyMarkdown.trim()) return '正文不能为空'
  if (request.bodyMarkdown.length > BODY_MAX) return `正文不能超过 ${BODY_MAX} 字符`
  if (!validLanguage(request.language)) return '请选择文章语言（简体中文或 English）'
  if ((request.tagIds?.length ?? 0) > TAG_MAX) return `文章标签最多 ${TAG_MAX} 个`
  return null
}

export interface TagMapping {
  /** 可随编辑请求提交的有效标签 ID（保持文章标签顺序、去重）。 */
  ids: string[]
  /** 已归档的标签名：后端拒绝归档标签，保存后会从文章移除。 */
  archived: string[]
  /** 标签目录中找不到的名称（已删除或改名），保存后会从文章移除。 */
  missing: string[]
}

const normalizeTagName = (value: string) => value.trim().toLowerCase()

/** ArticleView.tags 是名称；按品牌标签目录（含已归档）映射为 ID，先精确匹配再按规范化名称匹配。 */
export function mapTagNames(names: readonly string[], catalog: readonly Tag[]): TagMapping {
  const exact = new Map<string, Tag>()
  const normalized = new Map<string, Tag>()
  for (const tag of catalog) {
    // 同名时优先保留有效标签。
    const existing = exact.get(tag.name)
    if (!existing || (existing.status !== 'active' && tag.status === 'active'))
      exact.set(tag.name, tag)
    const key = normalizeTagName(tag.name)
    const loose = normalized.get(key)
    if (!loose || (loose.status !== 'active' && tag.status === 'active')) normalized.set(key, tag)
  }
  const result: TagMapping = { ids: [], archived: [], missing: [] }
  for (const name of names) {
    const tag = exact.get(name) ?? normalized.get(normalizeTagName(name))
    if (!tag) result.missing.push(name)
    else if (tag.status !== 'active') result.archived.push(name)
    else if (!result.ids.includes(tag.tagId)) result.ids.push(tag.tagId)
  }
  return result
}

// 策略、篇幅、风格文案以写作模板目录（writingCatalog.ts）为唯一来源，详情只做反查。
const labelsOf = (choices: readonly { value: string; label: string }[]): Record<string, string> =>
  Object.fromEntries(choices.map((choice) => [choice.value, choice.label]))
const STRATEGIES = labelsOf(STRATEGY_CHOICES)
const LENGTHS = labelsOf(LENGTH_CHOICES)
const STYLES = labelsOf(STYLE_CHOICES)
const VERSION_KINDS: Record<string, string> = {
  generated: '生成',
  manual_edit: '手工编辑',
  imported: '导入',
}
const REFERENCE_STATUSES: Record<string, string> = {
  ready: '已读取',
  pending: '待读取',
  unreadable: '无法读取',
  blocked: '网页拒绝读取',
}

const label = (map: Record<string, string>, value: string | null | undefined) =>
  value ? (map[value.trim().toLowerCase()] ?? value) : '—'

export const strategyLabel = (value: string | null | undefined) => label(STRATEGIES, value)
export function lengthLabel(
  value: string | null | undefined,
  language?: string | null,
  strategy?: string | null,
): string {
  const name = label(LENGTHS, value)
  return value === 'medium' && language === 'zh-CN' && strategy === 'product_selection'
    ? `${name}（${lengthRangeLabel('medium', 'zh-CN', strategy)}）`
    : name
}
export const styleLabel = (value: string | null | undefined) => label(STYLES, value)
export const versionKindLabel = (value: string | null | undefined) => label(VERSION_KINDS, value)
export const referenceStatusLabel = (value: string | null | undefined) =>
  label(REFERENCE_STATUSES, value)

/** 版本菜单项：v{n} · 生成/手工编辑/导入 · 时间。 */
export function versionOptionLabel(
  version: Pick<ArticleVersion, 'versionNo' | 'versionKind'>,
  time: string,
): string {
  return `v${toNumber(version.versionNo) ?? '?'} · ${versionKindLabel(version.versionKind)} · ${time}`
}

/** 生成失败面板的标题（失败 / 取消 / 超时）。 */
export function generationFailureTitle(status: string | null | undefined): string {
  if (status === 'cancelled') return '生成已取消'
  if (status === 'stale') return '生成超时未完成'
  return '文章生成失败'
}

export interface CitationResult {
  kind: 'pending' | 'no_sample' | 'none' | 'cited'
  label: string
  count: number | null
  notice: string | null
}

/**
 * 引用结果：无合格样本（NO_ELIGIBLE_CHECKS 或计数为 null）显示「暂无样本」，0 显示「本期未观测到引用」，
 * >0 显示次数；分析积压（ANALYSIS_PENDING）时无计数显示「分析处理中」，有计数则附说明。
 */
export function citationResult(
  summary: Pick<MonitoringSummary, 'quality' | 'articleCitationCount'>,
): CitationResult {
  const count = toNumber(summary.articleCitationCount)
  const pending = summary.quality === 'ANALYSIS_PENDING'
  if (summary.quality === 'NO_ELIGIBLE_CHECKS' || count == null) {
    return pending
      ? { kind: 'pending', label: '分析处理中', count: null, notice: '回答仍在分析，稍后刷新查看' }
      : { kind: 'no_sample', label: '暂无样本', count: null, notice: null }
  }
  const notice = pending
    ? '分析处理中，部分回答尚未计入'
    : summary.quality === 'MISSING_CAPTURED_AT'
      ? '部分回答缺少采集时间，未计入趋势'
      : null
  if (count === 0) return { kind: 'none', label: '本期未观测到引用', count: 0, notice }
  return { kind: 'cited', label: `${count} 次引用`, count, notice }
}

/** 引用窗口标签：默认近 30 天，附实际起止日期。 */
export function citationWindowLabel(
  summary: Pick<MonitoringSummary, 'from' | 'to'> | undefined,
): string {
  if (!summary) return '近 30 天'
  const from = formatDay(summary.from)
  const to = formatDay(summary.to)
  return from === '—' || to === '—' ? '近 30 天' : `近 30 天（${from} 至 ${to}）`
}

export interface TrendSlot {
  date: string
  /** 当天观测到的引用次数；null 表示当天没有引用记录（不等于观测为 0）。 */
  count: number | null
  heightPct: number
}

const DAY_MS = 86_400_000

/** 把趋势点铺到窗口内的逐日槽位（最多 31 个），没有记录的日期留空而不是画成 0。 */
export function trendSlots(
  trend: readonly { date: string; citationCount: number | string }[],
  from: string,
  to: string,
): TrendSlot[] {
  const start = Date.parse(`${formatDay(from)}T00:00:00Z`)
  const end = Date.parse(`${formatDay(to)}T00:00:00Z`)
  if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) return []
  const counts = new Map(trend.map((point) => [point.date, toNumber(point.citationCount) ?? 0]))
  const max = Math.max(1, ...counts.values())
  const days = Math.min(31, Math.round((end - start) / DAY_MS) + 1)
  const first = end - (days - 1) * DAY_MS
  return Array.from({ length: days }, (_, index) => {
    const date = new Date(first + index * DAY_MS).toISOString().slice(0, 10)
    const count = counts.get(date) ?? null
    return {
      date,
      count,
      heightPct: count == null ? 0 : Math.max(8, Math.round((count / max) * 100)),
    }
  })
}

/** 发布链接归属徽标：服务端按品牌域名计算，true 官网 / false 第三方 / null 未知。 */
export function ownershipBadge(match: boolean | null | undefined): {
  label: string
  className: string
} {
  if (match === true)
    return { label: '官网', className: 'bg-primary-soft text-primary ring-1 ring-primary/20' }
  if (match === false)
    return { label: '第三方', className: 'bg-muted text-foreground/70 ring-1 ring-border' }
  return { label: '未知', className: 'bg-muted text-muted-foreground ring-1 ring-border' }
}

/** 导出文件名：去掉路径与控制字符、压缩空白、限制长度；空标题回退 article。 */
export function exportFileName(
  title: string | null | undefined,
  extension: 'md' | 'docx' = 'md',
): string {
  const cleaned = (title ?? '')
    // 先把空白（含制表符、换行）压成空格，再去掉其余控制字符，避免词语被粘连。
    .replace(/\s+/g, ' ')
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .replace(/[\\/:*?"<>|#%]/g, '_')
    .trim()
    .replace(/^[.\s_]+|[.\s]+$/g, '')
  const base = Array.from(cleaned).slice(0, 80).join('').trim()
  return `${base || 'article'}.${extension}`
}

export const DOCX_MIME = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'

/** 旧 API 会忽略 format 参数并返回 Markdown：不能把它存成打不开的 .docx。 */
export function requireDocx(blob: Blob): Blob {
  if (!blob.type.startsWith(DOCX_MIME)) throw new Error('API 未更新，暂不能导出 Word 文档')
  return blob
}

export interface TrackingState {
  kind: 'tracking' | 'paused' | 'not_started' | 'pending_publish' | 'unavailable'
  label: string
  hint: string
  tone: 'success' | 'warning' | 'muted'
  action: { label: string; status: ArticleMonitorStatus } | null
}

/** 发布与追踪面板的状态行；阶段来自后端，发布中再按监控状态区分「尚未开启」与「已暂停」。 */
export function trackingState(
  stage: ArticleStage | null | undefined,
  monitorStatus: ArticleMonitorStatus | null | undefined,
): TrackingState {
  switch (stage) {
    case 'tracking':
      return {
        kind: 'tracking',
        label: '已追踪',
        hint: '已追踪不等于已被引用，引用结果见下方',
        tone: 'success',
        action: { label: '暂停追踪', status: 'paused' },
      }
    case 'publishing':
      return monitorStatus === 'paused'
        ? {
            kind: 'paused',
            label: '发布中 · 追踪已暂停',
            hint: '恢复后继续基于每日监控追踪引用',
            tone: 'warning',
            action: { label: '恢复追踪', status: 'active' },
          }
        : {
            kind: 'not_started',
            label: '发布中 · 尚未开启追踪',
            hint: '已登记发布链接，开启追踪后统计引用',
            tone: 'warning',
            action: { label: '开启追踪', status: 'active' },
          }
    case 'pending_publish':
      return {
        kind: 'pending_publish',
        label: '待发布',
        hint: '登记发布链接后自动开启追踪',
        tone: 'muted',
        action: null,
      }
    case 'archived':
      return {
        kind: 'unavailable',
        label: '已归档',
        hint: '恢复文章后才能管理追踪',
        tone: 'muted',
        action: null,
      }
    case 'generation_failed':
      return {
        kind: 'unavailable',
        label: '生成失败',
        hint: '没有可发布的正文',
        tone: 'muted',
        action: null,
      }
    case 'generating':
      return {
        kind: 'unavailable',
        label: '生成中',
        hint: '生成完成后可登记发布链接',
        tone: 'muted',
        action: null,
      }
    default:
      return { kind: 'unavailable', label: '—', hint: '', tone: 'muted', action: null }
  }
}

/**
 * 列表「管理发布链接」弹框的追踪提示：弹框不显示引用结果（withCitation: false），
 * 「已追踪」去掉详情页的「引用结果见下方」；其余状态与详情页同文案。
 */
export function linkDialogTrackingHint(state: Pick<TrackingState, 'kind' | 'hint'>): string {
  return state.kind === 'tracking' ? '已追踪不等于已被引用，引用次数见文章列表' : state.hint
}

/** 发布平台按域名识别（含子域名），名称与后端引用域名库一致；更具体的域名写在前面。 */
const PUBLICATION_PLATFORMS: readonly (readonly [domain: string, name: string])[] = [
  ['mp.weixin.qq.com', '微信公众号'],
  ['zhihu.com', '知乎'],
  ['toutiao.com', '今日头条'],
  ['baijiahao.baidu.com', '百家号'],
  ['baike.baidu.com', '百度百科'],
  ['sohu.com', '搜狐号'],
  ['163.com', '网易号'],
  ['csdn.net', 'CSDN'],
  ['cnblogs.com', '博客园'],
  ['smzdm.com', '什么值得买'],
  ['xiaohongshu.com', '小红书'],
  ['bilibili.com', '哔哩哔哩'],
  ['douyin.com', '抖音'],
  ['weibo.com', '微博'],
  ['jianshu.com', '简书'],
  ['reddit.com', 'Reddit'],
]

/** 识别不出平台时为 null，不猜测；官网 / 第三方归属由服务端按品牌域名判断。 */
export function publicationPlatform(url: string): string | null {
  const href = safeHttpUrl(url)
  if (!href) return null
  const host = new URL(href).hostname.replace(/\.$/, '')
  return (
    PUBLICATION_PLATFORMS.find(([domain]) => host === domain || host.endsWith(`.${domain}`))?.[1] ??
    null
  )
}

/** 一条没有登记成功的链接及原因。 */
export interface LinkFailure {
  url: string
  message: string
}

export function validateLinkUrl(url: string): string | null {
  if (!url.trim()) return '请输入发布链接'
  if (!safeHttpUrl(url)) return '请输入以 http:// 或 https:// 开头的公开链接'
  return null
}

/** 提交前逐行检查：空行忽略；格式不对或与前面重复的行给出原因。 */
export function checkLinkRows(rows: readonly string[]): { urls: string[]; errors: string[] } {
  const seen = new Set<string>()
  const urls: string[] = []
  const errors = rows.map((row) => {
    const url = row.trim()
    if (!url) return ''
    const invalid = validateLinkUrl(url)
    if (invalid) return invalid
    const href = safeHttpUrl(url)!
    if (seen.has(href)) return '与前面的链接重复'
    seen.add(href)
    urls.push(url)
    return ''
  })
  return { urls, errors }
}

/** 粘贴内容含多个以空白分隔的链接时拆成多行；单个链接或其他文本返回空数组，走默认粘贴。 */
export function splitPastedLinks(text: string): string[] {
  const parts = text.split(/\s+/).filter(Boolean)
  return parts.length > 1 && parts.every((part) => safeHttpUrl(part)) ? parts : []
}

/** 平台按域名识别；归属（ownershipMatch）由服务端计算，不随请求发送。 */
export function buildLinkRequest(url: string, articleVersionId: string | null): ArticleLinkWrite {
  return { url: url.trim(), channel: publicationPlatform(url), articleVersionId }
}

const codeOf = (error: unknown) => (error instanceof ApiError ? error.code : '')

export function isVersionConflict(error: unknown): boolean {
  return codeOf(error) === 'ARTICLE_VERSION_CONFLICT'
}

export function isNotFound(error: unknown): boolean {
  return error instanceof ApiError && error.status === 404
}

export function linkErrorText(error: unknown): string {
  switch (codeOf(error)) {
    case 'DUPLICATE_PUBLICATION_URL':
      return '该链接已登记在其他文章'
    case 'PUBLICATION_LINK_LIMIT':
      return `每篇文章最多登记 ${LINK_ACTIVE_MAX} 个有效链接，请先停用不再使用的链接`
    case 'INVALID_PUBLICATION_LINK':
      return error instanceof ApiError && error.message
        ? error.message
        : '链接无效，请输入可公开访问的 http(s) 地址'
    case 'ARTICLE_ARCHIVED':
      return '文章已归档，恢复后才能登记链接'
    case 'CONTENT_FORBIDDEN':
      return '成员只能修改自己创建的文章'
    default:
      return errorMessage(error)
  }
}

export function editErrorText(error: unknown): string {
  switch (codeOf(error)) {
    case 'ARTICLE_ARCHIVED':
      return '文章已归档，恢复后才能编辑'
    case 'INVALID_LANGUAGE':
      return '请选择文章语言（简体中文或 English）'
    case 'INVALID_TAGS':
      return `文章标签最多 ${TAG_MAX} 个且不能重复`
    case 'CONTENT_FORBIDDEN':
      return '成员只能修改自己创建的文章'
    default:
      return errorMessage(error)
  }
}

export function actionErrorText(error: unknown): string {
  switch (codeOf(error)) {
    case 'ARTICLE_TASK_IN_PROGRESS':
      return '文章仍在生成中，完成后才能归档'
    case 'CONTENT_FORBIDDEN':
      return '成员只能修改自己创建的文章'
    default:
      return error instanceof ApiError && error.status === 404
        ? '文章不存在或已归档，请刷新后重试'
        : errorMessage(error)
  }
}

/** 发布记录：有效在前，其次按登记时间倒序。 */
export function sortedLinks(links: readonly ArticlePublicationLink[]): ArticlePublicationLink[] {
  return [...links].sort((a, b) => {
    if (a.status !== b.status) return a.status === 'active' ? -1 : 1
    return Date.parse(b.createdAt) - Date.parse(a.createdAt)
  })
}

export function activeLinkCount(links: readonly ArticlePublicationLink[]): number {
  return links.filter((link) => link.status === 'active').length
}

/** 草稿复制内容：与导出同形（标题 + 正文）。 */
export function draftClipboardText(draft: { title: string; bodyMarkdown: string }): string {
  return `# ${draft.title.trim()}\n\n${draft.bodyMarkdown}`
}

// ---------- 推荐渠道 ----------

export const RECOMMENDED_CHANNEL_LIMIT = 5

/** 推荐渠道的模型筛选：首项「全部模型」，其余每个平台一项。 */
export function channelEngineOptions(
  platforms: readonly Pick<SitePlatform, 'platformKey' | 'displayName'>[] | undefined,
): { value: string; label: string }[] {
  return [
    { value: '', label: '全部模型' },
    ...(platforms ?? []).map(({ platformKey, displayName }) => ({
      value: platformKey,
      label: resolveModelName(platformKey, displayName),
    })),
  ]
}

/** 引用次数悬停说明，口径为当前品牌全站近 30 天。 */
export function channelCitationHint(count: number | string): string {
  return `近 30 天全站引用 ${toNumber(count) ?? 0} 次`
}

/** 名次角标：前三名主色，其余灰色。 */
export function channelRankClass(rank: number | string): string {
  const value = toNumber(rank) ?? 0
  return value >= 1 && value <= 3
    ? 'bg-primary text-primary-foreground'
    : 'bg-muted text-muted-foreground'
}
