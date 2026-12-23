import { collectionScope, type CollectionScope } from '@/utils/collectionScope'
import { TAG_BASE, tagClass } from '@/components/common/tag'
import type { LocationQuery, LocationQueryRaw } from 'vue-router'
import type { MonitoringDetailParams, MonitoringRecordsParams } from '@/api/answer'
import type { Schema } from '@/types'
import { safeHttpUrl } from '@/utils/answer'
import { canonicalHostInput } from '@/utils/citationDomains'
import { collectionMethodLabel } from '@/utils/modelGroup'
import { resolveModelName } from '@/utils/modelName'
import type { CitationWindow } from '@/utils/window'
import {
  isSentimentState,
  isTermPolarity,
  POLARITY_META,
  SENTIMENT_META,
  type SentimentState,
  type TermPolarity,
} from '@/views/Reputation/logic'
import {
  EMPTY_FILTERS as INSIGHTS_EMPTY_FILTERS,
  filtersFromQuery as insightsFiltersFromQuery,
  filtersToQuery as insightsFiltersToQuery,
  localDay,
  type RangeSelection,
} from '@/views/Insights/logic'

type RecordView = Schema<'MonitoringRecordView'>
type DetailView = Schema<'MonitoringAnswerDetailView'>
type BrandMetrics = Schema<'CheckBrandMetrics'>
type Mention = Schema<'MentionEvidenceView'>

export const PAGE_SIZE = 20
export const SEARCH_MAX_LENGTH = 200

// ---------- 筛选与 URL ----------

export type MentionFilter = '' | 'mentioned' | 'not_mentioned'
export const MENTION_OPTIONS: { value: MentionFilter; label: string }[] = [
  { value: '', label: '全部' },
  { value: 'mentioned', label: '已提及' },
  { value: 'not_mentioned', label: '未提及' },
]

export interface AnswerFilters {
  /** 只来自报表下钻链接（与父快照同口径，只会是 all）；旧链接的其他渠道取值与 device 被忽略。 */
  collectionScope?: CollectionScope
  /** 所选模型（engine 代码，可多个）；空数组表示全部模型。 */
  engines: string[]
  range: RangeSelection
  mention: MentionFilter
  /** 已去空白、不超过 200 字。 */
  search: string
  tags: string[]
  /** 被引域名（规范化主机，来自域名详情抽屉的「查看回答记录」）；空串表示不按域名筛选。 */
  citedDomain: string
  // ---------- 来自品牌口碑页的下钻（均可为空；清除「来自」标签时一起清掉） ----------
  /** 监测问题 ID（promptId，可多个）。 */
  promptIds: string[]
  /** 口碑平台卡片的接入方 / 采集方式（engine 沿用上方所选模型），作为隐藏条件保证条数与卡片一致；空串表示不限。 */
  provider: string
  captureMode: string
  /** 口碑判定状态；空串表示全部。 */
  sentiment: SentimentState | ''
  /** 印象词规范化词键。 */
  term: string
  /** 词在回答中的极性（情感因子所在栏）；只与 term 一起生效，空串表示不限。 */
  termPolarity: TermPolarity | ''
  /** 「来自：」标签文案。 */
  origin: string
  /** 口碑页快照令牌：只在下钻只收窄 sentiment / term / termPolarity 时携带，首页请求复用；任一筛选变化即丢弃。 */
  snapshotToken: string
  parentSnapshotToken?: string
  windowStart?: string
  windowEnd?: string
  reportEngines?: string[]
}
export const EMPTY_FILTERS: AnswerFilters = {
  engines: [],
  range: INSIGHTS_EMPTY_FILTERS.range,
  mention: '',
  search: '',
  tags: [],
  citedDomain: '',
  promptIds: [],
  provider: '',
  captureMode: '',
  sentiment: '',
  term: '',
  termPolarity: '',
  origin: '',
  snapshotToken: '',
}

/** 是否带有口碑下钻条件（显示「来自：」标签）。 */
export function hasReputationScope(filters: AnswerFilters): boolean {
  return (
    !!filters.origin ||
    !!filters.sentiment ||
    !!filters.term ||
    !!filters.provider ||
    !!filters.captureMode ||
    filters.promptIds.length > 0
  )
}

/** 「来自」标签的悬停说明：列出实际生效的口碑下钻条件。 */
export function reputationScopeDetail(filters: AnswerFilters): string {
  const parts: string[] = []
  if (filters.sentiment)
    parts.push(`情感：${SENTIMENT_META[filters.sentiment]?.label ?? filters.sentiment}`)
  if (filters.term)
    parts.push(
      filters.termPolarity
        ? `印象词：${filters.term}（以${POLARITY_META[filters.termPolarity].label}出现）`
        : `印象词：${filters.term}`,
    )
  if (filters.provider || filters.captureMode)
    parts.push(
      `平台：${resolveModelName(filters.engines[0] ?? null)}（${collectionMethodLabel(filters.provider, filters.captureMode)}）`,
    )
  if (filters.promptIds.length) parts.push(`监测问题 ${filters.promptIds.length} 个`)
  if (filters.snapshotToken) parts.push('沿用口碑页快照')
  return parts.join(' · ')
}

/** 清除口碑下钻条件；所选模型、日期与其他筛选保留。 */
export function clearReputationScope(filters: AnswerFilters): AnswerFilters {
  return {
    ...filters,
    promptIds: [],
    provider: '',
    captureMode: '',
    sentiment: '',
    term: '',
    termPolarity: '',
    origin: '',
    snapshotToken: '',
    parentSnapshotToken: undefined,
    windowStart: undefined, windowEnd: undefined, reportEngines: undefined,
  }
}

/** 搜索词：去首尾空白并截断到 200 字。 */
export function normalizeSearch(value: unknown): string {
  return typeof value === 'string' ? value.trim().slice(0, SEARCH_MAX_LENGTH) : ''
}

function queryList(value: unknown): string[] {
  const raw = Array.isArray(value) ? value : [value]
  return [
    ...new Set(raw.filter((item): item is string => typeof item === 'string' && item.length > 0)),
  ]
}

/**
 * 路由 query：engine（可重复；只选一个时写成单值，与旧链接一致）、range（编码同洞察：预设 range= 或 from=&to=）、
 * mention、q、tag 可重复、citedDomain、checkId；默认值不写入，页码不写入（游标绑定快照，刷新后失效）。
 */
export function filtersToQuery(filters: AnswerFilters, checkId = ''): LocationQueryRaw {
  const query: LocationQueryRaw = {}
  if (filters.engines.length)
    query.engine = filters.engines.length === 1 ? filters.engines[0] : [...filters.engines]
  const range = insightsFiltersToQuery({ ...INSIGHTS_EMPTY_FILTERS, range: filters.range })
  if (range.from && range.to) {
    query.from = range.from
    query.to = range.to
  } else if (range.range) query.range = range.range
  if (filters.mention) query.mention = filters.mention
  if (filters.search) query.q = filters.search
  if (filters.tags.length) query.tag = [...filters.tags]
  if (filters.citedDomain) query.citedDomain = filters.citedDomain
  if (filters.collectionScope) query.collectionScope = filters.collectionScope
  if (filters.provider) query.provider = filters.provider
  if (filters.captureMode) query.captureMode = filters.captureMode
  if (filters.promptIds.length) query.promptId = [...filters.promptIds]
  if (filters.sentiment) query.sentiment = filters.sentiment
  if (filters.term) query.term = filters.term
  if (filters.term && filters.termPolarity) query.termPolarity = filters.termPolarity
  if (filters.origin) query.origin = filters.origin
  if (filters.windowStart && filters.windowEnd) {
    query.windowStart = filters.windowStart
    query.windowEnd = filters.windowEnd
  }
  if (filters.reportEngines?.length) query.reportEngine = filters.reportEngines
  if (filters.parentSnapshotToken) query.parentSnapshotToken = filters.parentSnapshotToken
  if (filters.snapshotToken) query.snapshotToken = filters.snapshotToken
  if (checkId) query.checkId = checkId
  return query
}

const queryText = (value: unknown, max: number): string => {
  const text = typeof value === 'string' ? value.trim() : ''
  return text.length <= max ? text : ''
}

export function filtersFromQuery(query: LocationQuery | Record<string, unknown>): {
  filters: AnswerFilters
  checkId: string
} {
  const mention = query.mention
  const checkId = typeof query.checkId === 'string' ? query.checkId.trim() : ''
  // 后端按规范化后 1–64 字符校验；超长视为没有筛选。词极性只在 term 有效时保留（单独传后端返回 400）。
  const term = queryText(query.term, 64)
  const reportEngines = queryList(query.reportEngine)
  return {
    filters: {
      engines: [...new Set(queryList(query.engine).map((value) => value.trim()))].filter(Boolean),
      range: insightsFiltersFromQuery(query).range,
      mention: mention === 'mentioned' || mention === 'not_mentioned' ? mention : '',
      search: normalizeSearch(query.q),
      tags: queryList(query.tag),
      // 非规范化主机（含大小写以外的异常值）视为没有筛选，不发给后端。
      citedDomain: canonicalHostInput(query.citedDomain),
      promptIds: queryList(query.promptId)
        .flatMap((value) => value.split(','))
        .filter(Boolean),
      collectionScope: collectionScope(query.collectionScope),
      ...(typeof query.windowStart === 'string' && typeof query.windowEnd === 'string' &&
        Date.parse(query.windowEnd) > Date.parse(query.windowStart) &&
        { windowStart: query.windowStart, windowEnd: query.windowEnd }),
      ...(reportEngines.length > 0 && { reportEngines }),
      provider: queryText(query.provider, 64),
      captureMode: queryText(query.captureMode, 32),
      sentiment: isSentimentState(query.sentiment) ? query.sentiment : '',
      term,
      termPolarity: term && isTermPolarity(query.termPolarity) ? query.termPolarity : '',
      origin: queryText(query.origin, 80),
      snapshotToken: queryText(query.snapshotToken, 200),
      parentSnapshotToken: queryText(query.parentSnapshotToken, 200) || undefined,
    },
    checkId,
  }
}

export function sameQuery(a: LocationQueryRaw, b: LocationQueryRaw): boolean {
  return JSON.stringify(a) === JSON.stringify(b)
}

// ---------- 请求参数 ----------

/** 列表参数：首页不带 snapshotToken；翻页沿用同一快照、同一时间窗口与游标。 */
export function buildRecordsParams(
  filters: AnswerFilters,
  window: CitationWindow,
  page: { snapshotToken?: string | null; cursor?: string } = {},
): MonitoringRecordsParams {
  const params: MonitoringRecordsParams = {
    from: filters.windowStart ?? window.from,
    to: filters.windowEnd ?? window.to,
    timeZone: window.timeZone,
    limit: PAGE_SIZE,
  }
  if (filters.engines.length) params.engine = [...filters.engines]
  else if (filters.reportEngines?.length) params.engine = [...filters.reportEngines]
  if (filters.mention) params.mention = filters.mention
  if (filters.search) params.search = filters.search
  if (filters.tags.length) params.tag = [...filters.tags]
  if (filters.citedDomain) params.citedDomain = filters.citedDomain
  if (filters.collectionScope) params.collectionScope = filters.collectionScope
  if (filters.provider) params.provider = [filters.provider]
  if (filters.captureMode) params.captureMode = [filters.captureMode]
  if (filters.promptIds.length) params.promptId = [...filters.promptIds]
  if (filters.sentiment) params.sentiment = filters.sentiment
  if (filters.term) params.term = filters.term
  if (filters.term && filters.termPolarity) params.termPolarity = filters.termPolarity
  if (page.snapshotToken) params.snapshotToken = page.snapshotToken
  if (page.cursor) params.cursor = page.cursor
  return params
}

/** 详情只接受 snapshotToken、search、mention、citedDomain、sentiment、term、termPolarity；其他键后端返回 400 INVALID_FILTER。 */
export function buildDetailParams(
  filters: Pick<AnswerFilters, 'search' | 'mention'> &
    Partial<Pick<AnswerFilters, 'citedDomain' | 'sentiment' | 'term' | 'termPolarity'>>,
  snapshotToken: string,
): MonitoringDetailParams {
  const params: MonitoringDetailParams = { snapshotToken }
  if (filters.search) params.search = filters.search
  if (filters.mention) params.mention = filters.mention
  if (filters.citedDomain) params.citedDomain = filters.citedDomain
  if (filters.sentiment) params.sentiment = filters.sentiment
  if (filters.term) params.term = filters.term
  if (filters.term && filters.termPolarity) params.termPolarity = filters.termPolarity
  return params
}

// ---------- 分页 ----------

export function toCount(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null
  const number = Number(value)
  return Number.isFinite(number) && number >= 0 ? number : null
}

/** 总页数至少 1；总数缺失（旧接口）为 null。 */
export function totalPages(totalCount: number | null): number | null {
  return totalCount === null ? null : Math.max(1, Math.ceil(totalCount / PAGE_SIZE))
}

/** 「当前页 / 总页数」；总数缺失时只显示页码。 */
export function pagePosition(pageIndex: number, totalCount: number | null): string {
  const pages = totalPages(totalCount)
  return pages === null ? `第 ${pageIndex + 1} 页` : `${pageIndex + 1} / ${pages}`
}

// ---------- 徽标与指标 ----------

export type BadgeTone = 'green' | 'red' | 'gray' | 'outline-red'
export interface MentionBadge {
  label: string
  tone: BadgeTone
}

/** 采集失败优先于提及状态；unknown 与未知取值都显示待确认。 */
export function mentionBadge(
  mentionState: string | null | undefined,
  checkStatus: string | null | undefined,
): MentionBadge {
  if (checkStatus === 'failed') return { label: '采集失败', tone: 'outline-red' }
  switch (mentionState) {
    case 'mentioned':
      return { label: '已提及', tone: 'green' }
    case 'not_mentioned':
      return { label: '未提及', tone: 'red' }
    case 'not_applicable':
      return { label: '无回答', tone: 'gray' }
    default:
      return { label: '待确认', tone: 'gray' }
  }
}

const BADGE_TONE_CLASS: Readonly<Record<BadgeTone, string>> = {
  green: 'border-emerald-200 bg-emerald-50 text-emerald-700',
  red: 'border-rose-200 bg-rose-50 text-rose-700',
  gray: 'border-transparent bg-muted text-muted-foreground',
  'outline-red': 'border-rose-300 bg-transparent text-rose-700',
}
/** 提及徽标样式（列表项与品牌指标行共用）。 */
export function mentionBadgeClass(tone: BadgeTone): string {
  return `${TAG_BASE} border ${BADGE_TONE_CLASS[tone]}`
}

/**
 * 回答模式标签：fast → 快速、deep → 深度；null / 缺失为引入回答模式前的历史回答，显示「历史」（不推测）。
 */
export function answerModeTag(mode: string | null | undefined): {
  label: string
  title: string
  className: string
} {
  // 回答模式是分类不是状态：三种都用中性标签，靠文字区分；「历史」字色更浅。
  if (mode === 'fast') return { label: '快速', title: '快速回答', className: tagClass() }
  if (mode === 'deep') return { label: '深度', title: '深度思考', className: tagClass() }
  return {
    label: '历史',
    title: '回答模式未知（历史回答）',
    className: tagClass('neutral', 'text-muted-foreground'),
  }
}

export function metricNumber(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null
  const number = Number(value)
  return Number.isFinite(number) ? number : null
}

/** 分数四舍五入取整（后端返回 85.00000000000001 一类的 double）。 */
export function exposureValue(metrics: BrandMetrics | null | undefined): number | null {
  const value = metricNumber(metrics?.exposure?.value)
  return value === null ? null : Math.round(value)
}
export function rankingValue(metrics: BrandMetrics | null | undefined): number | null {
  const value = metricNumber(metrics?.ranking?.value)
  return value === null ? null : Math.round(value)
}

/** 列表「N分」；不可用时为 null（不显示，而不是 0 分）。 */
export function listScoreLabel(metrics: BrandMetrics | null | undefined): string | null {
  const value = exposureValue(metrics)
  return value === null ? null : `${value}分`
}
/** 详情「N/100」；不可用时「—」。 */
export function exposureLabel(metrics: BrandMetrics | null | undefined): string {
  const value = exposureValue(metrics)
  return value === null ? '—' : `${value}/100`
}
/** 一位小数，去掉多余的 .0。 */
function points(value: number): string {
  return String(Math.round(value * 10) / 10)
}
/**
 * 曝光分数（exposure-v2）的分项说明，例如「提及 40 + 名次 30（第 1 名）+ 声量 10（3/6 次）+ 自有引用 0 = 80」。
 * 分数不可用或缺少分项时为 null。
 */
export function exposureBreakdown(metrics: BrandMetrics | null | undefined): string | null {
  const exposure = metrics?.exposure
  const total = exposureValue(metrics)
  if (!exposure || total === null) return null
  const part = (weight: unknown, value: unknown) => {
    const w = metricNumber(weight)
    const v = metricNumber(value)
    return w === null || v === null ? null : w * v * 100
  }
  const mention = part(exposure.mentionRateWeight, exposure.brandMentionRate?.value)
  const position = part(exposure.positionWeight, exposure.positionScore?.value)
  const voice = part(exposure.shareOfVoiceWeight, exposure.shareOfVoice?.value)
  const own = part(exposure.ownCitationWeight, exposure.ownExternalCitationRate?.value)
  if (mention === null || position === null || voice === null || own === null) return null
  const rank = rankingValue(metrics)
  const voiceCount = `${metricNumber(exposure.shareOfVoice?.numerator) ?? 0}/${metricNumber(exposure.shareOfVoice?.denominator) ?? 0} 次`
  return (
    `提及 ${points(mention)} + 名次 ${points(position)}（${rank === null ? '未排名' : `第 ${rank} 名`}）` +
    `+ 声量 ${points(voice)}（${voiceCount}）+ 自有引用 ${points(own)} = ${total}`
  )
}
/** 详情「#N」；不可用时「—」。 */
export function rankingLabel(metrics: BrandMetrics | null | undefined): string {
  const value = rankingValue(metrics)
  return value === null ? '—' : `#${value}`
}

const REASON_TEXT: Readonly<Record<string, string>> = {
  BRAND_NOT_MENTIONED: '回答未提及本品牌',
  SUBJECT_ORDER_UNAVAILABLE: '缺少提及位置，无法排序',
  NO_COMPETITOR_BASELINE: '未配置竞品，暂不计算曝光分数',
  CHECK_NOT_SUCCEEDED: '本次采集没有可分析的回答',
  NO_ANSWER: '本次采集没有可分析的回答',
  ANALYSIS_NOT_READY: '分析尚未完成',
  CONFIGURATION_MISSING: '缺少品牌配置',
}
export function reasonText(code: string | null | undefined): string {
  return (code && REASON_TEXT[code]) || '暂不可用'
}
/** 曝光分数不可用的原因；有值时为 null。缺少 brandMetrics（旧接口）视为不可用。 */
export function exposureReason(metrics: BrandMetrics | null | undefined): string | null {
  if (exposureValue(metrics) !== null) return null
  return reasonText(metrics?.exposure?.eligibilityReason)
}
export function rankingReason(metrics: BrandMetrics | null | undefined): string | null {
  if (rankingValue(metrics) !== null) return null
  return reasonText(metrics?.ranking?.unavailableReason)
}

// ---------- 提及证据与高亮 ----------

/** 本品牌的提及证据；分析未完成或缺少配置时为 null（不能当作 0 条）。 */
export function brandMentions(analysis: DetailView['analysis']): Mention[] | null {
  if (!analysis || analysis.status !== 'completed' || analysis.configurationMissing) return null
  return analysis.mentions.filter((mention) => mention.subjectType === 'brand')
}

/** 高亮词：命中文本去空白、去重，按长度从长到短（最长优先匹配）。 */
export function highlightTerms(mentions: readonly Mention[] | null | undefined): string[] {
  const terms = new Set<string>()
  for (const mention of mentions ?? []) {
    const text = mention.matchedText.trim()
    if (text) terms.add(text)
  }
  return [...terms].sort((a, b) => b.length - a.length || a.localeCompare(b))
}

export function mentionCountLabel(mentions: readonly Mention[] | null): string {
  return mentions === null ? '—' : String(mentions.length)
}

// ---------- 详情文案 ----------

/** 展示和复制使用提供方原文；缺少原文时使用已保存的分析正文。 */
export function answerDisplayText(answer: DetailView['answer'] | undefined): string {
  return answer?.originalText ?? answer?.text ?? ''
}

/** 采集未成功或没有正文时的说明；可正常展示正文时为 null。无回答但已有质量说明（如 Google 未展示 AI 概览）时不再重复提示。 */
export function answerUnavailableText(
  detail: Pick<DetailView, 'status' | 'answerPresent' | 'answer' | 'errorMessage'> & {
    resultQuality?: DetailView['resultQuality']
  },
): string | null {
  if (detail.status === 'failed') return detail.errorMessage || '本次采集失败。'
  if (detail.status === 'cancelled') return '本次采集已取消。'
  if (detail.status !== 'succeeded') return '采集尚未完成。'
  if (!detail.answerPresent || !answerDisplayText(detail.answer))
    return detail.resultQuality?.answerAbsence &&
      ABSENCE_NOTICES[detail.resultQuality.answerAbsence]
      ? null
      : '本次采集没有回答正文。'
  return null
}

/** 采集详情里的分析状态文案（同旧工程 AnswerDetail）。 */
export function analysisStatusText(
  detail: Pick<DetailView, 'status' | 'answerPresent' | 'analysis'>,
): string {
  if (detail.status !== 'succeeded' || !detail.answerPresent) return '无可分析回答，不适用'
  if (detail.analysis?.configurationMissing) return '缺少可用品牌配置，待确认'
  if (detail.analysis?.status === 'completed') return '已完成'
  if (detail.analysis?.status === 'failed') return '分析失败，待确认'
  return '分析尚未完成，待确认'
}

/** 后端 resultQuality.answerAbsence 的已知取值及其说明；未知取值退回通用"没有回答正文"提示。 */
const ABSENCE_NOTICES: Record<string, string> = {
  ai_overview_not_shown: 'Google 搜索结果页未展示 AI 概览，本次没有回答正文。',
  empty_answer: '模型返回了空回答，本次没有回答正文。',
  safety_filtered: '回答触发平台内容安全过滤，本次没有回答正文。',
}

/** 回答质量说明条（F13），每种情况一条中性说明。 */
export function qualityNotices(quality: DetailView['resultQuality']): string[] {
  const list: string[] = []
  if (!quality) return list
  if (quality.answerAbsence && ABSENCE_NOTICES[quality.answerAbsence])
    list.push(ABSENCE_NOTICES[quality.answerAbsence])
  if (quality.answerTruncated) list.push('回答正文在入库时被截断，以下只是保留的部分。')
  if (quality.answerRedacted) list.push('回答正文经过安全替换，部分内容已被屏蔽。')
  if (quality.citations?.completeness === 'partial') {
    const truncated = toCount(quality.citations.truncatedCount)
    list.push(
      truncated
        ? `引用资料只保留了部分条目，另有 ${truncated} 条未保存。`
        : '引用资料只保留了部分条目。',
    )
  }
  return list
}

/** 整条都是「“词”、“词”」这种带引号词组的一行（豆包 App 的搜索词行）。 */
const QUOTED_TERMS_LINE = /^“[^“”]+”(?:\s*[、，,]\s*“[^“”]+”)*$/

/**
 * 展示用的搜索词。App 把多个搜索词写在同一行并各自带引号，采集端没有拆开时整行会存成一条；
 * 只有整条都是带引号词组（首尾引号可能已被去掉）时才拆开并去掉引号，其他搜索词原样保留
 * （词内的顿号、引号不拆）。去重并保持顺序。
 */
export function displaySearchQueries(queries: readonly string[] | null | undefined): string[] {
  const terms = new Set<string>()
  for (const raw of queries ?? []) {
    const text = raw.trim()
    const line = text.startsWith('“') && text.endsWith('”') ? text : `“${text}”`
    const parts = QUOTED_TERMS_LINE.test(line)
      ? (line.match(/“[^“”]+”/g) ?? []).map((part) => part.slice(1, -1).trim())
      : [text]
    for (const part of parts) if (part) terms.add(part)
  }
  return [...terms]
}

/** 搜索词摘要。没有采集到搜索词状态（unknown 或历史缺失）时为 null，不展示；采集源明确返回空词列表时才展示零值。 */
export function searchQueryLabel(
  availability: string | null | undefined,
  count: number,
): string | null {
  if (availability === 'available' && count > 0) return `搜索词 ${count} 个`
  if (availability === 'empty') return '搜索词 0 个'
  if (availability === 'not_exposed') return '平台未公开搜索词'
  if (availability === 'unreadable') return '搜索词读取失败'
  return null
}

/**
 * 来源数量说明：有展示条目时就是展示的条数。没有条目时，App 回答按 App 的读取状态；其他回答按
 * resultQuality.citations.availability 区分上游确认无来源（empty）、平台不公开来源（not_exposed）
 * 和状态未知（unknown 或历史缺失）。
 */
export function sourceCountLabel(
  app: Schema<'AppAnswerView'> | null | undefined,
  displayed: number,
  webTotal?: number | string | null,
  availability?: string | null,
): string {
  if (displayed > 0) return `${displayed} 条来源`
  if (app) {
    if (app.citationsStatus === 'unreadable') return '来源读取失败'
    if (app.citationsStatus === 'not_declared') return '平台未提供来源信息'
    if (app.citationsStatus === 'absent') return '无引用来源'
    const total = toCount(app.citationsTotal ?? webTotal)
    if (total === null) return '未返回来源'
    return total === 0 ? '无引用来源' : `${total} 条来源`
  }
  const total = toCount(webTotal)
  if (availability === 'empty' || total === 0) return '无引用来源'
  if (availability === 'not_exposed') return '平台未公开来源'
  return total === null ? '来源状态未知' : `${total} 条来源`
}

export function citationTitle(citation: Schema<'AnalysisCitationView'>): string {
  return citation.title?.trim() || citation.domain?.trim() || citation.url
}

/** 引用域名：优先保存的域名，否则从安全链接解析主机；都没有时为空串。 */
export function citationDomain(
  citation: Pick<Schema<'AnalysisCitationView'>, 'domain' | 'url'>,
): string {
  const domain = citation.domain?.trim()
  if (domain) return domain
  const safe = safeHttpUrl(citation.url)
  if (!safe) return ''
  try {
    return new URL(safe).hostname
  } catch {
    return ''
  }
}

export function durationLabel(value: unknown): string {
  const ms = metricNumber(value)
  if (ms === null) return '未提供'
  return ms >= 1000 ? `${(ms / 1000).toFixed(1)} 秒` : `${ms} 毫秒`
}

/** 采集日期：品牌时区的当地日期 YYYY-MM-DD；缺失或无效为「—」。 */
export function capturedDay(value: string | null | undefined, timeZone?: string): string {
  if (!value) return '—'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return '—'
  try {
    return localDay(date, timeZone)
  } catch {
    return '—'
  }
}

// ---------- 模型多选 ----------

/** 实际生效的模型：用户所选优先，其次是洞察报表带来的模型范围；空数组表示全部。 */
export function effectiveEngines(filters: Pick<AnswerFilters, 'engines' | 'reportEngines'>): string[] {
  return filters.engines.length ? filters.engines : (filters.reportEngines ?? [])
}

/** 模型控件的选项补全与勾选收敛集中在 utils/modelGroup（全站共用）。 */
export { engineChoices, engineSelection } from '@/utils/modelGroup'

export type { RecordView, DetailView }
