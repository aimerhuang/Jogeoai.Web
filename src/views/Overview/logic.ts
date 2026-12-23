import type { CollectionScope } from '@/utils/collectionScope'
import type { Schema } from '@/types'
import { createCitationWindow, type CitationWindow } from '@/utils/window'

export type Preset = '7d' | '14d' | '30d' | '90d'
export const PRESETS: { value: Preset; label: string; days: number }[] = [
  { value: '7d', label: '近 7 天', days: 7 },
  { value: '14d', label: '近两周', days: 14 },
  { value: '30d', label: '近 30 天', days: 30 },
  { value: '90d', label: '近 90 天', days: 90 },
]
export const DEFAULT_PRESET: Preset = '14d'

export type Metric = 'mentionRate' | 'ranking' | 'exposure'
export const METRICS: { key: Metric; label: string; hint: string; lowerIsBetter: boolean }[] = [
  {
    key: 'mentionRate',
    label: '品牌提及率',
    hint: '所选时间内，提及本品牌的合格回答占全部合格回答的比例。',
    lowerIsBetter: false,
  },
  {
    key: 'ranking',
    label: '平均排名',
    hint: '品牌在回答中首次出现的平均位次，数值越小越靠前。',
    lowerIsBetter: true,
  },
  {
    key: 'exposure',
    label: '曝光效果分数',
    hint: '综合提及（40）、名次（30）、按出现次数的声量（20）与自有引用（10）的 0–100 分数。',
    lowerIsBetter: false,
  },
]

/** 页面筛选状态；报表一律按全渠道口径，旧链接里的 collectionScope、device 被忽略。 */
export interface Filters {
  preset: Preset
  engines: string[]
  groupIds: string[]
  competitorIds: string[]
  tags: string[]
}
export const EMPTY_FILTERS: Filters = {
  preset: DEFAULT_PRESET,
  engines: [],
  groupIds: [],
  competitorIds: [],
  tags: [],
}

export function presetDays(preset: Preset): number {
  return PRESETS.find((item) => item.value === preset)?.days ?? 14
}

export function buildWindow(preset: Preset, timeZone?: string, now = new Date()): CitationWindow {
  return createCitationWindow(presetDays(preset), timeZone, now)
}

/** 与当前窗口等长、紧邻其前的上一窗口。 */
export function previousWindow(window: CitationWindow): CitationWindow {
  const from = new Date(window.from)
  return {
    from: new Date(from.getTime() - window.days * 86400000).toISOString(),
    to: window.from,
    days: window.days,
    timeZone: window.timeZone,
  }
}

export interface DashboardQuery {
  collectionScope: CollectionScope
  from: string
  to: string
  timeZone?: string
  aggregationMode: 'observed'
  engine?: string[]
  competitorId?: string[]
  tag?: string[]
  promptId?: string[]
}

/** 空数组不发送对应键。分组/提问筛选已在上层展开为 promptIds（为空时不按提问过滤）。 */
export function buildParams(
  window: CitationWindow,
  filters: Pick<Filters, 'engines' | 'competitorIds' | 'tags'>,
  promptIds: string[],
): DashboardQuery {
  const query: DashboardQuery = {
    from: window.from,
    to: window.to,
    timeZone: window.timeZone,
    aggregationMode: 'observed',
    collectionScope: 'all',
  }
  if (filters.engines.length) query.engine = [...filters.engines]
  if (filters.competitorIds.length) query.competitorId = [...filters.competitorIds]
  if (filters.tags.length) query.tag = [...filters.tags]
  if (promptIds.length) query.promptId = [...promptIds]
  return query
}

/** 路由 query 与筛选状态互转（逗号分隔，缺省不写入）。 */
export function filtersToQuery(filters: Filters): Record<string, string> {
  const query: Record<string, string> = {}
  if (filters.preset !== DEFAULT_PRESET) query.range = filters.preset
  if (filters.engines.length) query.engine = filters.engines.join(',')
  if (filters.groupIds.length) query.group = filters.groupIds.join(',')
  if (filters.competitorIds.length) query.competitor = filters.competitorIds.join(',')
  if (filters.tags.length) query.tag = filters.tags.join(',')
  return query
}
export function filtersFromQuery(query: Record<string, unknown>): Filters {
  const list = (value: unknown) =>
    typeof value === 'string' && value ? value.split(',').filter(Boolean) : []
  const preset = PRESETS.some((item) => item.value === query.range)
    ? (query.range as Preset)
    : DEFAULT_PRESET
  return {
    preset,
    engines: list(query.engine),
    groupIds: list(query.group),
    competitorIds: list(query.competitor),
    tags: list(query.tag),
  }
}

export function toNumber(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null
  const number = Number(value)
  return Number.isFinite(number) ? number : null
}

type MetricHolder = {
  brandMentionRate?: Schema<'MetricRatio'>
  mentionRate?: Schema<'MetricRatio'>
  averageRanking: Schema<'RankingMetric'>
  /** 主体逐日点没有曝光分数。 */
  exposure?: Schema<'ExposureScore'>
}

/** 统一取指标数值：提及率为 0–100 百分数，排名为名次，曝光为 0–100 分。 */
export function metricValue(entry: MetricHolder | null | undefined, metric: Metric): number | null {
  if (!entry) return null
  switch (metric) {
    case 'mentionRate': {
      const ratio = toNumber((entry.brandMentionRate ?? entry.mentionRate)?.value)
      return ratio === null ? null : ratio * 100
    }
    case 'ranking':
      return toNumber(entry.averageRanking?.value)
    case 'exposure':
      return toNumber(entry.exposure?.value)
  }
}

export interface Delta {
  value: number
  improved: boolean
  flat: boolean
}
/** 环比：当前 − 上期；排名类指标数值下降视为改善。 */
export function kpiDelta(
  current: number | null,
  previous: number | null,
  lowerIsBetter = false,
): Delta | null {
  if (current === null || previous === null) return null
  const value = current - previous
  const flat = Math.abs(value) < 1e-9
  return { value, flat, improved: flat ? false : lowerIsBetter ? value < 0 : value > 0 }
}

export function formatMetric(value: number | null, metric: Metric): string {
  if (value === null) return '—'
  if (metric === 'mentionRate') return `${value.toFixed(2)}%`
  if (metric === 'ranking') return value.toFixed(2)
  return Math.round(value).toString()
}
export function formatDelta(delta: Delta | null, metric: Metric): string {
  if (!delta) return '-'
  const abs = Math.abs(delta.value)
  if (metric === 'mentionRate') return `${abs.toFixed(2)}%`
  return abs.toFixed(2)
}

// ---------- 顶部七格 KPI ----------

type DashboardMetrics = Schema<'BrandDashboardMetrics'>
type ReputationScore = Schema<'ReputationScore'>
type ReputationComparison = Schema<'ReputationComparison'>
export type HealthLevel = Schema<'ReputationHealthLevel'>

export type KpiKey =
  | 'health'
  | 'conversations'
  | 'mentionRate'
  | 'firstRate'
  | 'topThreeRate'
  | 'positionScore'
  | 'sentiment'
/** percent：0–100 百分数；score：0–100 分；count：条数。 */
export type KpiKind = 'percent' | 'score' | 'count'
export const KPI_CARDS: { key: KpiKey; label: string; hint: string; kind: KpiKind }[] = [
  {
    key: 'health',
    label: '品牌 AI 健康度',
    hint: '0.8 × 曝光效果分 + 0.2 × 口碑健康度。曝光效果分综合提及（40）、名次（30）、声量（20）与自有引用（10）；口碑不可用时只用曝光效果分。',
    kind: 'score',
  },
  {
    key: 'conversations',
    label: '对话次数',
    hint: '所选时间内采集成功、有回答且分析完成的对话数。',
    kind: 'count',
  },
  {
    key: 'mentionRate',
    label: '提及率',
    hint: '提及本品牌的有效对话占全部有效对话的比例。',
    kind: 'percent',
  },
  {
    key: 'firstRate',
    label: '首位提及率',
    hint: '本品牌在回答中排第 1 的有效对话占比；回答只提及本品牌时也算第 1。',
    kind: 'percent',
  },
  {
    key: 'topThreeRate',
    label: '前三提及率',
    hint: '本品牌在回答中排进前 3 的有效对话占比，名次口径同首位提及率。',
    kind: 'percent',
  },
  {
    key: 'positionScore',
    label: '排名分',
    hint: '每条有效对话按 1 ÷ 名次计分（未提及记 0），取平均后 × 100；越靠前、越常被提及分越高。',
    kind: 'score',
  },
  {
    key: 'sentiment',
    label: '情感状态',
    hint: '口碑健康度 = 正面占比 × 100 + 中性占比 × 50，只统计提及本品牌且已完成情感判定的回答。',
    kind: 'score',
  },
]

/**
 * 点击 KPI 卡联动下方「品牌趋势 / 竞品排行」的指标。逐日趋势只有提及率、平均排名、曝光分数三项，
 * 所以只有口径对应的三张卡可点：健康度以曝光效果分为主体，排名分由名次换算。
 */
export const KPI_TREND_METRIC: Readonly<Partial<Record<KpiKey, Metric>>> = {
  health: 'exposure',
  mentionRate: 'mentionRate',
  positionScore: 'ranking',
}

/** 0–100 口径的卡片在数字下方画比例条；对话次数没有上限，不画。 */
export const KPI_BAR_KEYS: ReadonlySet<KpiKey> = new Set<KpiKey>([
  'health',
  'mentionRate',
  'firstRate',
  'topThreeRate',
  'positionScore',
  'sentiment',
])

export const HEALTH_EXPOSURE_WEIGHT = 0.8
export const HEALTH_REPUTATION_WEIGHT = 0.2

/** 品牌 AI 健康度：两者都有时加权；口碑不可用时只用曝光分（withReputation=false）；曝光分不可用时为空。 */
export function compositeHealth(
  exposure: number | null,
  reputation: number | null,
): { value: number | null; withReputation: boolean } {
  if (exposure === null) return { value: null, withReputation: false }
  if (reputation === null) return { value: exposure, withReputation: false }
  return {
    value: HEALTH_EXPOSURE_WEIGHT * exposure + HEALTH_REPUTATION_WEIGHT * reputation,
    withReputation: true,
  }
}

/** 与口碑等级同一阈值（≥80 / 65 / 50 / 35），按取整后的值判定。 */
export function healthLevel(value: number | null): HealthLevel | null {
  if (value === null) return null
  const rounded = Math.round(value)
  if (rounded >= 80) return 'excellent'
  if (rounded >= 65) return 'good'
  if (rounded >= 50) return 'fair'
  if (rounded >= 35) return 'risk'
  return 'high_risk'
}

function percent(ratio: Schema<'MetricRatio'> | null | undefined): number | null {
  const value = toNumber(ratio?.value)
  return value === null ? null : value * 100
}

export interface KpiSnapshot {
  values: Record<KpiKey, number | null>
  /** 健康度是否含口碑；只有同口径时才计算环比。 */
  healthWithReputation: boolean
}

/** 由 dashboard.metrics 与口碑健康度得到七格数值；运行中的旧 API 缺少新字段时对应格为空。 */
export function kpiSnapshot(
  metrics: DashboardMetrics | null | undefined,
  reputationHealth: number | null,
): KpiSnapshot {
  const exposure = toNumber(metrics?.exposure?.value)
  const position = toNumber(metrics?.exposure?.positionScore?.value)
  const health = compositeHealth(exposure, reputationHealth)
  return {
    values: {
      health: health.value,
      conversations: metrics ? toNumber(metrics.eligibleChecks) : null,
      mentionRate: percent(metrics?.brandMentionRate),
      firstRate: percent(metrics?.firstPositionRate),
      topThreeRate: percent(metrics?.topThreeRate),
      positionScore: position === null ? null : position * 100,
      sentiment: reputationHealth,
    },
    healthWithReputation: health.withReputation,
  }
}

/** 口碑健康度；不可用（无样本、请求失败）时为空。 */
export function reputationHealth(score: Pick<ReputationScore, 'health'> | null | undefined) {
  return toNumber(score?.health)
}

/** 口碑上期健康度：环比不可用（上期样本不足等）时为空，不拿低样本值参与比较。 */
export function previousReputationHealth(comparison: ReputationComparison | null | undefined) {
  if (!comparison || comparison.unavailableReason) return null
  return toNumber(comparison.previous?.health)
}

/** 七格环比；健康度只在两期都含或都不含口碑时比较。 */
export function kpiDeltas(current: KpiSnapshot, previous: KpiSnapshot | null) {
  return Object.fromEntries(
    KPI_CARDS.map(({ key }) => {
      if (!previous) return [key, null]
      if (key === 'health' && current.healthWithReputation !== previous.healthWithReputation)
        return [key, null]
      return [key, kpiDelta(current.values[key], previous.values[key])]
    }),
  ) as Record<KpiKey, Delta | null>
}

export function formatKpi(value: number | null, kind: KpiKind, key?: KpiKey): string {
  if (value === null) return '—'
  if (kind === 'count') return Math.round(value).toLocaleString('zh-CN')
  if (kind === 'percent') return `${value.toFixed(1)}%`
  return key === 'health' ? Math.round(value).toString() : value.toFixed(1)
}
export function formatKpiDelta(delta: Delta | null, kind: KpiKind): string {
  if (!delta) return '-'
  const abs = Math.abs(delta.value)
  if (kind === 'count') return Math.round(abs).toLocaleString('zh-CN')
  if (kind === 'percent') return `${abs.toFixed(1)}%`
  return abs.toFixed(1)
}

const EXPOSURE_REASON: Readonly<Record<string, string>> = {
  NO_COMPETITOR_BASELINE: '未配置竞品，暂不计算',
  ZERO_REQUIRED_DENOMINATOR: '所选时间内没有有效对话',
  SUBJECT_ORDER_UNAVAILABLE: '缺少品牌出现位置，无法确定名次',
}
/** 曝光分（健康度、排名分共用）不可用原因的中文说明。 */
export function exposureUnavailableText(reason: string | null | undefined): string {
  return (reason && EXPOSURE_REASON[reason]) || '暂无数据'
}

export type Competitor = Schema<'BrandCompetitorComparison'>
/** 按指标排序；不可用值排最后；排名类升序。 */
export function sortCompetitors(
  list: Competitor[],
  metric: Metric,
  direction: 'desc' | 'asc' = 'desc',
): Competitor[] {
  const lowerIsBetter = metric === 'ranking'
  return [...list].sort((a, b) => {
    const av = metricValue(a, metric),
      bv = metricValue(b, metric)
    if (av === null && bv === null) return 0
    if (av === null) return 1
    if (bv === null) return -1
    const natural = lowerIsBetter ? av - bv : bv - av
    return direction === 'desc' ? natural : -natural
  })
}

/**
 * 本品牌在按指标自然排序（最好在前）中的位置，从 1 开始。
 * 本品牌无值，或没有任何竞品有该指标值（未配置竞品、竞品不计算曝光分数）时名次无意义，返回 null。
 */
export function brandPosition(list: Competitor[], metric: Metric): number | null {
  const sorted = sortCompetitors(list, metric, 'desc')
  const index = sorted.findIndex((item) => item.isBrand)
  if (index < 0 || metricValue(sorted[index], metric) === null) return null
  if (!sorted.some((item) => !item.isBrand && metricValue(item, metric) !== null)) return null
  return index + 1
}

/** 后端竞品不可用原因码的中文说明。 */
export function competitorUnavailableText(reason: string | null | undefined): string {
  if (reason === 'NO_COMPETITORS_CONFIGURED') return '尚未配置竞品'
  return reason || '当前筛选下没有竞品数据'
}

type DashboardView = Schema<'BrandDashboardView'>

/**
 * 竞品排行数据：后端 competitors[] 只含竞品，这里用 metrics 合成本品牌项放在最前；
 * 已含 isBrand 项（旧数据）时原样返回，不重复。
 */
export function withBrandEntry(
  view: Pick<DashboardView, 'metrics' | 'competitors' | 'subjectTrends'>,
  brandName: string,
): Competitor[] {
  if (view.competitors.some((item) => item.isBrand)) return view.competitors
  const series = (view.subjectTrends ?? []).find((item) => item.isBrand)
  const metrics = view.metrics
  const brand: Competitor = {
    subjectId: series?.subjectId ?? '',
    name: brandName || series?.name || '我的品牌',
    isBrand: true,
    mentionRate: metrics.brandMentionRate,
    shareOfVoice: metrics.shareOfVoice,
    averageRanking: metrics.averageRanking,
    exposure: metrics.exposure,
    sampleCount: metrics.eligibleChecks,
    rank: 0,
    detailsPath: '',
  }
  return [brand, ...view.competitors]
}

export interface SubjectSeries {
  subjectId: string
  name: string
  isBrand: boolean
  /** 与传入日期一一对应；缺少该日数据为 null。 */
  values: (number | null)[]
}

/**
 * 多主体逐日序列（本品牌在前，竞品按接口顺序）。
 * 本品牌的提及率/排名取 subjectTrends 中的品牌序列（缺失时回退 trend[]），曝光分数取 trend[]；
 * 竞品取 subjectTrends，曝光分数只有本品牌，因此该指标下不返回竞品。
 */
export function subjectSeries(
  view: Pick<DashboardView, 'trend' | 'subjectTrends'>,
  dates: string[],
  metric: Metric,
  brandName: string,
): SubjectSeries[] {
  const subjects = view.subjectTrends ?? []
  const brandTrend = subjects.find((item) => item.isBrand)
  const byDate = <T extends { date: string }>(points: T[]) =>
    new Map(points.map((point) => [point.date, point]))
  const trend = byDate(view.trend)
  const brandPoints = brandTrend && metric !== 'exposure' ? byDate(brandTrend.points) : null
  const brand: SubjectSeries = {
    subjectId: brandTrend?.subjectId ?? '',
    name: brandName || brandTrend?.name || '我的品牌',
    isBrand: true,
    values: dates.map((date) =>
      metricValue(brandPoints ? brandPoints.get(date) : trend.get(date), metric),
    ),
  }
  if (metric === 'exposure') return [brand]
  const competitors = subjects
    .filter((item) => !item.isBrand)
    .map((item) => {
      const points = byDate(item.points)
      return {
        subjectId: item.subjectId,
        name: item.name,
        isBrand: false,
        values: dates.map((date) => metricValue(points.get(date), metric)),
      }
    })
  return [brand, ...competitors]
}

/** 概览「品牌趋势」：x 轴为 trend[] 的全部日期，竞品按日期对齐。 */
export function trendChartData(
  view: Pick<DashboardView, 'trend' | 'subjectTrends'>,
  metric: Metric,
  brandName: string,
): { dates: string[]; series: SubjectSeries[] } {
  const dates = view.trend.map((point) => point.date)
  return { dates, series: subjectSeries(view, dates, metric, brandName) }
}

type GroupDiffs = Pick<
  Schema<'BrandDashboardGroup'>,
  | 'previousPercentagePointDifference'
  | 'previousAverageRankingDifference'
  | 'previousExposureDifference'
>
/**
 * 分组环比：直接读取后端「当前 − 前一等长窗口」差值，前端不自行推算。
 * 提及率为百分点；平均排名数值下降视为变好（与 kpiDelta 的 lowerIsBetter 一致）；
 * 任一侧不可用或前期没有该分组时后端返回 null，这里也返回 null（显示「-」）。
 */
export function groupDelta(group: GroupDiffs, metric: Metric): Delta | null {
  const raw =
    metric === 'mentionRate'
      ? group.previousPercentagePointDifference
      : metric === 'ranking'
        ? group.previousAverageRankingDifference
        : group.previousExposureDifference
  const value = toNumber(raw)
  if (value === null) return null
  const flat = Math.abs(value) < 1e-9
  return { value, flat, improved: flat ? false : metric === 'ranking' ? value < 0 : value > 0 }
}

export type RankChange = 'new' | 'same' | { dir: 'up' | 'down'; n: number } | null
/**
 * 名次较上期的变化。hasField 为 false 表示后端未返回 previousRank 字段（契约降级），不显示徽标；
 * previousRank 为 null 表示前期没有该域名，显示「新」，不能与持平混淆。
 */
export function rankChange(rank: unknown, previousRank: unknown, hasField: boolean): RankChange {
  if (!hasField) return null
  const current = toNumber(rank)
  if (current === null) return null
  if (previousRank === null || previousRank === undefined) return 'new'
  const previous = toNumber(previousRank)
  if (previous === null) return 'new'
  if (previous === current) return 'same'
  return previous > current
    ? { dir: 'up', n: previous - current }
    : { dir: 'down', n: current - previous }
}

export type CitationTab = 'domains' | 'articles'
/** 首页榜单卡的展示状态：加载中、失败、空数据与有数据分开。 */
export type RankingCardState = 'loading' | 'error' | 'empty' | 'ready'
/** 「查看全部」跳转引用来源页的 query：只继承时间预设与模型筛选（缺省不写入），不传快照。 */
export function citationsLinkQuery(
  tab: CitationTab,
  filters: Pick<Filters, 'preset' | 'engines'>,
): Record<string, string> {
  const query: Record<string, string> = { tab }
  const inherited = filtersToQuery({
    ...EMPTY_FILTERS,
    preset: filters.preset,
    engines: filters.engines,
  })
  if (inherited.range) query.range = inherited.range
  if (inherited.engine) query.engine = inherited.engine
  return query
}

/** 文章标题：后端未观测到标题（null/空白）时回退显示 URL；悬停提示同时给出完整标题与 URL。 */
export function articleTitle(row: { title?: string | null; url: string }): {
  label: string
  hint: string
} {
  const title = row.title?.trim()
  return title ? { label: title, hint: `${title}\n${row.url}` } : { label: row.url, hint: row.url }
}

/** 引用榜单空状态：没有合格回答与「有合格回答但没有外部引用」分开说明。 */
export function citationEmptyText(
  metrics: { eligibleAnswers: unknown; citationEvents: unknown } | undefined,
): string {
  if (!metrics || Number(metrics.eligibleAnswers) === 0) return '所选范围内没有合格回答'
  return '合格回答中没有外部引用'
}

/** 引用来源页的 ?tab=：缺省或非法值回到「引用域名」。 */
export function citationTabFromQuery(query: Record<string, unknown>): CitationTab {
  const raw = Array.isArray(query.tab) ? query.tab[0] : query.tab
  return raw === 'articles' ? 'articles' : 'domains'
}
/** 引用来源页只使用时间预设与模型筛选；分组、竞品、标签不影响引用统计，读取时丢弃。 */
export function citationFiltersFromQuery(query: Record<string, unknown>): Filters {
  const { preset, engines } = filtersFromQuery(query)
  return { ...EMPTY_FILTERS, preset, engines }
}
/** 「返回概览」的 query：保留时间预设与模型筛选（缺省不写入）。 */
export function overviewQueryFromCitations(
  filters: Pick<Filters, 'preset' | 'engines'>,
): Record<string, string> {
  const query = citationsLinkQuery('domains', filters)
  delete query.tab
  return query
}
/** 规范化后的 query 与当前路由 query 是否一致（数组取首项），用于避免重复 replace。 */
export function sameQuery(
  expected: Record<string, string>,
  actual: Record<string, unknown>,
): boolean {
  const keys = Object.keys(actual).filter((key) => actual[key] != null)
  if (keys.length !== Object.keys(expected).length) return false
  return keys.every((key) => {
    const value = actual[key]
    return (Array.isArray(value) ? value[0] : value) === expected[key]
  })
}

/**
 * 顺序游标分页的页码条：首页、末页与当前页前后各一页，中间不连续处用 'gap'。
 * 只有已加载的页可点击（由调用方判断），未加载页按顺序翻页后可用。
 */
export function visiblePageItems(count: number, current: number): (number | 'gap')[] {
  const pages = new Set<number>()
  for (const n of [0, current - 1, current, current + 1, count - 1])
    if (n >= 0 && n < count) pages.add(n)
  const sorted = [...pages].sort((a, b) => a - b)
  const result: (number | 'gap')[] = []
  for (const [index, n] of sorted.entries()) {
    if (index > 0 && n - sorted[index - 1]! > 1) result.push('gap')
    result.push(n)
  }
  return result
}
