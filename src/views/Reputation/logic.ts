import { collectionMethodLabel } from '@/utils/modelGroup'
import { parseDate } from '@internationalized/date'
import type { LocationQuery, LocationQueryRaw } from 'vue-router'
import type { ReputationParams } from '@/api/reputation'
import { CHART_BRAND, CHART_STATUS } from '@/components/charts/theme'
import type { Schema } from '@/types'
import { resolveModelName } from '@/utils/modelName'
import { ApiError } from '@/utils/request'
import type { CitationWindow } from '@/utils/window'
import { customRangeError, customWindow, localDay } from '@/views/Insights/logic'

export type ReputationSummary = Schema<'ReputationSummaryView'>
export type ReputationScore = Schema<'ReputationScore'>
export type ReputationPlatform = Schema<'ReputationPlatformView'>
export type ReputationPlatformWithoutData = Schema<'ReputationPlatformWithoutData'>
export type ReputationQuestion = Schema<'ReputationQuestionView'>
export type ReputationTerm = Schema<'ReputationTermView'>
export type ReputationTermGroups = Schema<'ReputationTermGroups'>
export type ReputationTrendPoint = Schema<'ReputationTrendPoint'>
export type ReputationComparison = Schema<'ReputationComparison'>
export type HealthLevel = Schema<'ReputationHealthLevel'>
export type SentimentState = Schema<'ReputationSentimentState'>
export type TermPolarity = Schema<'ReputationTermPolarity'>
export type CellState = Schema<'ReputationCellState'>

// ---------- 数值（int64 / double 可能以字符串返回） ----------

export function toNumber(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null
  const number = Number(value)
  return Number.isFinite(number) ? number : null
}
export function toCount(value: unknown): number {
  return toNumber(value) ?? 0
}

/** 四舍五入（远离零），与后端 MidpointRounding.AwayFromZero 一致；先截掉浮点噪声再取整。 */
export function roundHalfAway(value: number, digits = 0): number {
  const factor = 10 ** digits
  const scaled = Number((Math.abs(value) * factor).toFixed(9))
  return (Math.sign(value) * Math.round(scaled)) / factor || 0
}

// ---------- 筛选与 URL ----------

export type ReputationPreset = '7d' | '14d' | '30d'
export const REPUTATION_PRESETS: { value: ReputationPreset; label: string; days: number }[] = [
  { value: '7d', label: '近 7 天', days: 7 },
  { value: '14d', label: '近 14 天', days: 14 },
  { value: '30d', label: '近 30 天', days: 30 },
]
export const DEFAULT_REPUTATION_PRESET: ReputationPreset = '7d'

export type RangeChoice = { preset: ReputationPreset } | { from: string; to: string }
export type ReputationViewMode = 'range' | 'day'

export interface ReputationFilters {
  /** 洞察卡可能按多个引擎和标签、精确到秒的时间窗统计。 */
  insight?: { from: string; to: string; engines: string[]; tags: string[]; snapshotToken?: string }
  view: ReputationViewMode
  /** 范围数据的时间范围（当地日期，含首尾）。 */
  range: RangeChoice
  /** 当日数据的当地日期 YYYY-MM-DD；空串表示品牌时区的今天。 */
  day: string
  promptIds: string[]
  /** 所选模型（engine，可多个）；空数组表示全部模型。卡片、热力图与分线仍按平台（接入方 + 模型 + 采集方式）拆分。 */
  engines: string[]
}

export const EMPTY_REPUTATION_FILTERS: ReputationFilters = {
  view: 'range',
  range: { preset: DEFAULT_REPUTATION_PRESET },
  day: '',
  promptIds: [],
  engines: [],
}

export function isCustomChoice(range: RangeChoice): range is { from: string; to: string } {
  return 'from' in range
}

const DAY_PATTERN = /^\d{4}-\d{2}-\d{2}$/
function validDay(value: unknown): value is string {
  if (typeof value !== 'string' || !DAY_PATTERN.test(value)) return false
  try {
    parseDate(value)
    return true
  } catch {
    return false
  }
}

export interface PlatformIdentity {
  key: string
  provider: string
  engine: string
  captureMode: string
}

/** 平台键 provider|engine|captureMode → 三元组；格式不对返回 null（不发给后端）。 */
export function parsePlatformKey(key: unknown): PlatformIdentity | null {
  if (typeof key !== 'string') return null
  const parts = key.split('|')
  if (parts.length !== 3 || parts.some((part) => !part.trim())) return null
  const [provider, engine, captureMode] = parts.map((part) => part.trim()) as [
    string,
    string,
    string,
  ]
  return { key: `${provider}|${engine}|${captureMode}`, provider, engine, captureMode }
}

function queryList(value: unknown): string[] {
  const raw = Array.isArray(value) ? value : [value]
  return [
    ...new Set(
      raw
        .filter((item): item is string => typeof item === 'string')
        .flatMap((item) => item.split(','))
        .map((item) => item.trim())
        .filter(Boolean),
    ),
  ]
}

/**
 * URL：view=day&day=、range= 或 from=&to=、prompt=a,b、engine=a,b；默认值不写入。
 * 来自洞察时 engine 表示洞察的模型范围（与 windowStart / windowEnd 一起出现），用户改任何筛选即丢弃洞察范围。
 */
export function filtersToQuery(filters: ReputationFilters): Record<string, string | string[]> {
  const query: Record<string, string | string[]> = {}
  if (filters.insight) {
    const { from, to, engines, tags, snapshotToken } = filters.insight
    query.windowStart = from
    query.windowEnd = to
    if (engines.length) query.engine = engines
    if (tags.length) query.tag = tags
    if (snapshotToken) query.snapshotToken = snapshotToken
  } else if (filters.engines.length) query.engine = filters.engines.join(',')
  if (filters.view === 'day') {
    query.view = 'day'
    if (filters.day) query.day = filters.day
  } else if (isCustomChoice(filters.range)) {
    query.from = filters.range.from
    query.to = filters.range.to
  } else if (filters.range.preset !== DEFAULT_REPUTATION_PRESET) query.range = filters.range.preset
  if (filters.promptIds.length) query.prompt = filters.promptIds.join(',')
  return query
}

/**
 * 无效日期、超 366 天的自定义范围都回退默认值。旧链接的 platform=provider|engine|mode 取其中的模型；
 * collectionScope、device 被忽略（报表一律按全渠道口径）。
 */
export function filtersFromQuery(
  query: LocationQuery | Record<string, unknown>,
): ReputationFilters {
  const view: ReputationViewMode = query.view === 'day' ? 'day' : 'range'
  let range: RangeChoice = { preset: DEFAULT_REPUTATION_PRESET }
  if (
    validDay(query.from) &&
    validDay(query.to) &&
    customRangeError(query.from as string, query.to as string) === null
  )
    range = { from: query.from as string, to: query.to as string }
  else if (REPUTATION_PRESETS.some((item) => item.value === query.range))
    range = { preset: query.range as ReputationPreset }
  const from = typeof query.windowStart === 'string' ? query.windowStart : ''
  const to = typeof query.windowEnd === 'string' ? query.windowEnd : ''
  const duration = Date.parse(to) - Date.parse(from)
  const tags = Array.isArray(query.tag) ? query.tag : [query.tag]
  const insight = view === 'range' && duration > 0 && duration <= 366 * 86400000
    ? { from, to, engines: queryList(query.engine), tags: tags.filter((tag): tag is string => typeof tag === 'string' && !!tag),
        snapshotToken: typeof query.snapshotToken === 'string' ? query.snapshotToken : undefined }
    : undefined
  const legacy = parsePlatformKey(query.platform)?.engine
  return {
    ...(insight && { insight }),
    view,
    range,
    day: view === 'day' && validDay(query.day) ? (query.day as string) : '',
    promptIds: queryList(query.prompt),
    engines: insight ? [] : legacy ? [legacy] : queryList(query.engine),
  }
}

// ---------- 时间窗口 ----------

export interface LocalDates {
  /** 起始当地日期（含）。 */
  from: string
  /** 结束当地日期（含）。 */
  to: string
}

/**
 * 当地整天的日期范围：快捷项 = 今天及之前 N−1 天，当日 = 所选日期（默认今天），自定义原样。
 * 口碑趋势按当地日期出点，用整天窗口才能让「近 7 天」恰好 7 个日期（滚动 168 小时会跨 8 个日期）。
 */
export function resolveDates(
  filters: Pick<ReputationFilters, 'view' | 'range' | 'day'>,
  timeZone?: string,
  now = new Date(),
): LocalDates {
  const today = localDay(now, timeZone)
  if (filters.view === 'day') {
    const day = filters.day && filters.day <= today ? filters.day : today
    return { from: day, to: day }
  }
  if (isCustomChoice(filters.range)) return { ...filters.range }
  const preset = filters.range.preset
  const days = REPUTATION_PRESETS.find((item) => item.value === preset)?.days ?? 7
  return {
    from: parseDate(today)
      .subtract({ days: days - 1 })
      .toString(),
    to: today,
  }
}

/** [from 当地 0 点, to 次日当地 0 点) 的 UTC 时间；与回答记录页自定义范围的换算完全相同，下钻可复用快照。 */
export function reputationWindow(dates: LocalDates, timeZone?: string): CitationWindow {
  return customWindow(dates.from, dates.to, timeZone)
}

export function buildReputationParams(
  filters: Pick<ReputationFilters, 'view' | 'promptIds' | 'engines' | 'insight'>,
  window: CitationWindow,
): ReputationParams {
  const params: ReputationParams = {
    from: filters.insight?.from ?? window.from,
    to: filters.insight?.to ?? window.to,
    view: filters.view,
    collectionScope: 'all',
  }
  if (window.timeZone) params.timeZone = window.timeZone
  if (filters.insight?.engines.length) params.engine = [...filters.insight.engines]
  if (filters.insight?.tags.length) params.tag = [...filters.insight.tags]
  if (filters.promptIds.length) params.promptId = [...filters.promptIds]
  if (filters.engines.length) params.engine = [...filters.engines]
  return params
}

// ---------- 平台 ----------

/**
 * 采集目标里的 captureMode 与分析口径不同：历史上登记为 consumer_web 的国内目标，
 * 其回答在分析中记为 scraped（后端 Modes 只有 api / scraped）。
 */
export function analyticsCaptureMode(mode: string): string {
  return mode === 'consumer_web' ? 'scraped' : mode
}

export interface PlatformOption extends PlatformIdentity {
  /** 后端 displayName（引擎代码或目录名）。 */
  displayName: string
}

/** 平台芯片：已启用目标（按分析口径换算 captureMode）∪ 响应中出现的平台，按平台键去重，目标顺序优先。 */
export function platformOptions(
  targets: readonly Pick<
    Schema<'CollectionTargetView'>,
    'provider' | 'engine' | 'captureMode' | 'displayName' | 'enabled'
  >[],
  observed: readonly Pick<
    ReputationPlatform,
    'platformKey' | 'provider' | 'engine' | 'captureMode' | 'displayName'
  >[] = [],
): PlatformOption[] {
  const options = new Map<string, PlatformOption>()
  for (const target of targets) {
    if (!target.enabled) continue
    const captureMode = analyticsCaptureMode(target.captureMode)
    const key = `${target.provider}|${target.engine}|${captureMode}`
    if (!options.has(key))
      options.set(key, {
        key,
        provider: target.provider,
        engine: target.engine,
        captureMode,
        displayName: target.displayName,
      })
  }
  for (const item of observed)
    if (!options.has(item.platformKey))
      options.set(item.platformKey, {
        key: item.platformKey,
        provider: item.provider,
        engine: item.engine,
        captureMode: item.captureMode,
        displayName: item.displayName,
      })
  return [...options.values()]
}

/**
 * 平台显示名：resolveModelName(engine, displayName)；同一模型出现多次时按采集方式追加「· 官方接口」「· App」「· 其他」，
 * 仍重名再追加序号，任何情况下不显示接入方代码。键始终是 platformKey。
 */
export function platformLabels(
  platforms: readonly Pick<
    PlatformOption,
    'key' | 'provider' | 'engine' | 'captureMode' | 'displayName'
  >[],
): Map<string, string> {
  const unique = new Map<string, (typeof platforms)[number]>()
  for (const item of platforms) if (!unique.has(item.key)) unique.set(item.key, item)
  const list = [...unique.values()]
  const base = (item: (typeof list)[number]) => resolveModelName(item.engine, item.displayName)
  const count = (values: string[], value: string) => values.filter((v) => v === value).length
  const bases = list.map(base)
  const withMode = list.map((item, index) =>
    count(bases, bases[index]!) > 1
      ? `${bases[index]} · ${collectionMethodLabel(item.provider, item.captureMode)}`
      : bases[index]!,
  )
  const labels = new Map<string, string>()
  const seen = new Map<string, number>()
  list.forEach((item, index) => {
    const label = withMode[index]!
    const order = (seen.get(label) ?? 0) + 1
    seen.set(label, order)
    labels.set(item.key, count(withMode, label) > 1 ? `${label} ${order}` : label)
  })
  return labels
}

/** 标签缺失（平台不在已知集合里）时退回引擎名。 */
export function platformLabel(labels: Map<string, string>, key: string): string {
  return labels.get(key) ?? resolveModelName(parsePlatformKey(key)?.engine ?? key)
}

export const PLATFORM_REASON: Readonly<Record<string, string>> = {
  NO_ANSWERS: '暂无有效回答',
  NO_MENTIONS: '回答均未提及本品牌',
  NOT_CLASSIFIED: '已提及，尚未完成情感判定',
}
export const QUESTION_REASON: Readonly<Record<string, string>> = {
  NO_MENTIONS: '回答均未提及本品牌',
  NOT_CLASSIFIED: '已提及，尚未完成情感判定',
}

// ---------- 显示格式 ----------

/** 健康度整数（与后端等级判定同一取整）；样本为 0 时 null。 */
export function healthValue(
  score: Pick<ReputationScore, 'health'> | null | undefined,
): number | null {
  const value = toNumber(score?.health)
  return value === null ? null : roundHalfAway(value)
}
export function healthText(score: Pick<ReputationScore, 'health'> | null | undefined): string {
  const value = healthValue(score)
  return value === null ? '—' : String(value)
}
/** tooltip 用 1 位小数。 */
export function healthPrecise(score: Pick<ReputationScore, 'health'> | null | undefined): string {
  const value = toNumber(score?.health)
  return value === null ? '—' : roundHalfAway(value, 1).toFixed(1)
}

/** 百分数（0–100）显示 1 位小数。 */
export function percentText(value: number | null | undefined): string {
  return value === null || value === undefined ? '—' : `${roundHalfAway(value, 1).toFixed(1)}%`
}

export interface SharePercents {
  positive: number
  neutral: number
  negative: number
}
/** 三项显示占比直接取后端 displayPercents（已补差，和为 100.0）；样本为 0 时 null，不显示 0%。 */
export function sharePercents(
  score: Pick<ReputationScore, 'displayPercents'> | null | undefined,
): SharePercents | null {
  const percents = score?.displayPercents
  if (!percents) return null
  return {
    positive: toNumber(percents.positive) ?? 0,
    neutral: toNumber(percents.neutral) ?? 0,
    negative: toNumber(percents.negative) ?? 0,
  }
}

export interface LevelMeta {
  label: string
  /** 范围说明，用于图例。 */
  range: string
  text: string
  ring: string
  badge: string
  cell: string
  swatch: string
}
/** 等级文案与色阶：热力图、KPI、卡片共用（阈值 80 / 65 / 50 / 35 由后端判定）。 */
export const LEVEL_META: Readonly<Record<HealthLevel, LevelMeta>> = {
  excellent: {
    label: '口碑优秀',
    range: '≥80',
    text: 'text-emerald-700',
    ring: 'stroke-emerald-500',
    badge: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    cell: 'bg-emerald-500 text-white',
    swatch: 'bg-emerald-500',
  },
  good: {
    label: '口碑良好',
    range: '65–79',
    text: 'text-teal-600',
    ring: 'stroke-teal-500',
    badge: 'bg-teal-50 text-teal-700 border-teal-200',
    cell: 'bg-teal-300 text-teal-950',
    swatch: 'bg-teal-300',
  },
  fair: {
    label: '口碑一般',
    range: '50–64',
    text: 'text-amber-700',
    ring: 'stroke-amber-400',
    badge: 'bg-amber-50 text-amber-700 border-amber-200',
    cell: 'bg-amber-200 text-amber-950',
    swatch: 'bg-amber-200',
  },
  risk: {
    label: '存在风险',
    range: '35–49',
    text: 'text-orange-600',
    ring: 'stroke-orange-500',
    badge: 'bg-orange-50 text-orange-700 border-orange-200',
    cell: 'bg-orange-400 text-white',
    swatch: 'bg-orange-400',
  },
  high_risk: {
    label: '高风险',
    range: '<35',
    text: 'text-rose-700',
    ring: 'stroke-rose-500',
    badge: 'bg-rose-50 text-rose-700 border-rose-200',
    cell: 'bg-rose-500 text-white',
    swatch: 'bg-rose-500',
  },
}
export const LEVEL_ORDER: HealthLevel[] = ['excellent', 'good', 'fair', 'risk', 'high_risk']

export function levelMeta(level: HealthLevel | null | undefined): LevelMeta | null {
  return level ? (LEVEL_META[level] ?? null) : null
}

export const UNAVAILABLE_TEXT: Readonly<Record<string, string>> = {
  NO_ELIGIBLE_ANSWERS: '所选范围内没有有效回答',
  NO_MENTIONED_ANSWERS: '有效回答均未提及本品牌',
  NO_CLASSIFIED_SAMPLE: '已提及本品牌的回答尚未完成情感判定',
}
export function unavailableText(reason: string | null | undefined): string {
  return (reason && UNAVAILABLE_TEXT[reason]) || '暂无样本'
}

// ---------- 环比 ----------

export interface ComparisonLine {
  /** 可显示差值时为 true；否则 text 为不可用原因。 */
  available: boolean
  text: string
  /** 改善（健康度升、正面升、负面降）为 true；持平或不可用为 null。 */
  improved: boolean | null
  /** 数值方向；持平或不可用为 null。 */
  direction: 'up' | 'down' | null
}

function signed(value: number, digits: number): string {
  const rounded = roundHalfAway(value, digits)
  const text = Math.abs(rounded).toFixed(digits)
  return rounded > 0 ? `+${text}` : rounded < 0 ? `-${text}` : text
}

export function comparisonUnavailable(comparison: ReputationComparison | null | undefined): string {
  if (!comparison) return '对比数据不足'
  if (comparison.unavailableReason === 'INSUFFICIENT_SAMPLE')
    return `对比数据不足（上期已判定 ${toCount(comparison.previous.classified)} 条，少于最低样本数）`
  if (comparison.unavailableReason === 'NO_CURRENT_SAMPLE') return '本期暂无样本，无法对比'
  return '对比数据不足'
}

/** 健康度分差（整数分）、正 / 负面占比百分点差（1 位小数）；不可用时说明原因，不显示 0 或箭头。 */
export function comparisonLine(
  comparison: ReputationComparison | null | undefined,
  metric: 'health' | 'positive' | 'negative',
): ComparisonLine {
  const raw =
    metric === 'health'
      ? comparison?.healthDifference
      : metric === 'positive'
        ? comparison?.positiveRatePointDifference
        : comparison?.negativeRatePointDifference
  const value = toNumber(raw)
  if (!comparison || comparison.unavailableReason || value === null)
    return {
      available: false,
      text: comparisonUnavailable(comparison),
      improved: null,
      direction: null,
    }
  const digits = metric === 'health' ? 0 : 1
  const rounded = roundHalfAway(value, digits)
  const unit = metric === 'health' ? ' 分' : ' 个百分点'
  if (rounded === 0) return { available: true, text: '较上期持平', improved: null, direction: null }
  const better = metric === 'negative' ? rounded < 0 : rounded > 0
  return {
    available: true,
    text: `较上期 ${signed(value, digits)}${unit}`,
    improved: better,
    direction: rounded > 0 ? 'up' : 'down',
  }
}

// ---------- 趋势 ----------

export type TrendMetric = 'health' | 'positive' | 'neutral' | 'negative'
export const TREND_METRICS: { key: TrendMetric; label: string; color: string }[] = [
  { key: 'health', label: '健康度', color: CHART_BRAND },
  { key: 'positive', label: '正面占比', color: CHART_STATUS.positive },
  { key: 'neutral', label: '中性占比', color: CHART_STATUS.neutral },
  { key: 'negative', label: '负面占比', color: CHART_STATUS.negative },
]

export interface TrendPointView {
  date: string
  /** 健康度（0–100）或占比（0–100）；无样本为 null（断线）。 */
  value: number | null
  /** tooltip：分子 / 分母或「无样本」。 */
  detail: string
}

/** 某一指标的逐日值：直接取后端分数与未舍入比率 × 100，不重算分母；无样本日期保留 null。 */
export function trendPoints(
  points: readonly ReputationTrendPoint[],
  metric: TrendMetric,
): TrendPointView[] {
  return points.map((point) => {
    const score = point.score
    const classified = toCount(score.classified)
    if (classified === 0) return { date: point.date, value: null, detail: '无样本' }
    if (metric === 'health') {
      const value = toNumber(score.health)
      return {
        date: point.date,
        value: value === null ? null : roundHalfAway(value, 1),
        detail: `已判定 ${classified} 条（正 ${toCount(score.positive)} / 中 ${toCount(score.neutral)} / 负 ${toCount(score.negative)}）`,
      }
    }
    const ratio =
      metric === 'positive'
        ? score.positiveRate
        : metric === 'neutral'
          ? score.neutralRate
          : score.negativeRate
    const value = toNumber(ratio.value)
    return {
      date: point.date,
      value: value === null ? null : roundHalfAway(value * 100, 1),
      detail: `${toCount(ratio.numerator)}/${toCount(ratio.denominator)} 条`,
    }
  })
}

/** 情感趋势图的一条线。 */
export interface ChartSeries {
  name: string
  color: string
  values: (number | null)[]
  /** tooltip 中每个点的补充说明（分子 / 分母或「无样本」）。 */
  details: string[]
  area?: boolean
  dashed?: boolean
}

/** 小图标题旁的数值 = 所选范围整体值（与 KPI 相同），不是末日值。 */
export function rangeValueText(
  score: ReputationScore | null | undefined,
  metric: TrendMetric,
): string {
  if (!score) return '—'
  if (metric === 'health') {
    const value = healthValue(score)
    return value === null ? '—' : `${value} 分`
  }
  const shares = sharePercents(score)
  return shares ? percentText(shares[metric]) : '—'
}

// ---------- 监测问题排名 ----------

export type QuestionSort = 'health' | 'negative' | 'total'
export const QUESTION_SORTS: { value: QuestionSort; label: string }[] = [
  { value: 'health', label: '按健康度' },
  { value: 'negative', label: '按负面数' },
  { value: 'total', label: '按总条数' },
]

/**
 * 样本不足统一置后；按健康度升序（风险优先，默认）、负面数降序或总条数降序；
 * 同值按总条数降序，最后按问题标识稳定排序。
 */
export function sortQuestions(
  questions: readonly ReputationQuestion[],
  sort: QuestionSort,
): ReputationQuestion[] {
  const health = (q: ReputationQuestion) => toNumber(q.score.health) ?? Number.POSITIVE_INFINITY
  const total = (q: ReputationQuestion) => toCount(q.score.classified)
  const negative = (q: ReputationQuestion) => toCount(q.score.negative)
  return [...questions].sort((a, b) => {
    const low = Number(a.score.lowSample) - Number(b.score.lowSample)
    if (low) return low
    let primary = 0
    if (sort === 'health') primary = health(a) - health(b)
    else if (sort === 'negative') primary = negative(b) - negative(a)
    return primary || total(b) - total(a) || a.promptId.localeCompare(b.promptId)
  })
}

// ---------- 印象词 ----------

export const POLARITY_META: Readonly<
  Record<TermPolarity, { label: string; text: string; dot: string; chip: string }>
> = {
  positive: {
    label: '正面',
    text: 'text-emerald-700',
    dot: 'bg-emerald-500',
    chip: 'bg-emerald-50 text-emerald-700',
  },
  neutral: {
    label: '中性',
    text: 'text-muted-foreground',
    dot: 'bg-foreground/30',
    chip: 'bg-muted text-foreground/70',
  },
  negative: {
    label: '负面',
    text: 'text-rose-700',
    dot: 'bg-rose-500',
    chip: 'bg-rose-50 text-rose-700',
  },
}

export const TERM_TIERS = 5
/** 分档 0–4：按回答数相对最大值线性分档，避免单条长回答重复刷高频次。 */
export function termTier(answerCount: number, maxCount: number): number {
  if (maxCount <= 0 || answerCount <= 0) return 0
  return Math.min(TERM_TIERS - 1, Math.max(0, Math.ceil((answerCount / maxCount) * TERM_TIERS) - 1))
}

/** 情感因子三栏：每个词只归入其主要极性一栏，栏内顺序沿用后端（该极性回答数降序）。 */
export const FACTOR_CARDS: readonly {
  polarity: TermPolarity
  title: string
  header: string
  badge: string
  lead: string
  strong: string
  soft: string
}[] = [
  {
    polarity: 'positive',
    title: '情感因子分析（正向）',
    header: 'border-emerald-100 bg-emerald-50/70 text-emerald-800',
    badge: 'bg-emerald-500',
    lead: 'bg-emerald-600 text-white',
    strong: 'bg-emerald-100 text-emerald-800',
    soft: 'bg-emerald-50 text-emerald-700',
  },
  {
    polarity: 'neutral',
    title: '情感因子分析（中性）',
    header: 'border-border bg-muted/60 text-foreground/80',
    badge: 'bg-foreground/30',
    lead: 'bg-foreground/70 text-white',
    strong: 'bg-foreground/10 text-foreground',
    soft: 'bg-muted text-foreground/70',
  },
  {
    polarity: 'negative',
    title: '情感因子分析（负向）',
    header: 'border-rose-100 bg-rose-50/70 text-rose-800',
    badge: 'bg-rose-500',
    lead: 'bg-rose-600 text-white',
    strong: 'bg-rose-100 text-rose-800',
    soft: 'bg-rose-50 text-rose-700',
  },
]

export function polarityAnswers(term: ReputationTerm, polarity: TermPolarity): number {
  if (polarity === 'positive') return toCount(term.positiveAnswers)
  if (polarity === 'negative') return toCount(term.negativeAnswers)
  return toCount(term.neutralAnswers)
}

/** 栏内标签强调：首位实心；该极性回答数分档 ≥ 3（接近栏内最大值）加粗放大，其余为浅色小字。 */
export function factorTags(terms: readonly ReputationTerm[], polarity: TermPolarity) {
  const max = Math.max(0, ...terms.map((term) => polarityAnswers(term, polarity)))
  return terms.map((term, index) => ({
    term,
    lead: index === 0,
    strong: termTier(polarityAnswers(term, polarity), max) >= TERM_TIERS - 2,
  }))
}

/** 悬停说明；传入所在栏极性时补充点击后列表的条数（该词以此极性出现的回答数）。 */
export function termTooltip(term: ReputationTerm, column?: TermPolarity): string {
  const polarity = POLARITY_META[term.dominantPolarity]?.label ?? '中性'
  const text =
    `${term.term} · ${polarity} · 出现在 ${toCount(term.answerCount)} 条回答` +
    `（正 ${toCount(term.positiveAnswers)} / 中 ${toCount(term.neutralAnswers)} / 负 ${toCount(term.negativeAnswers)}）`
  if (!column) return text
  return `${text}；点击查看以${POLARITY_META[column].label}出现的 ${polarityAnswers(term, column)} 条回答`
}

export function isTermPolarity(value: unknown): value is TermPolarity {
  return value === 'positive' || value === 'neutral' || value === 'negative'
}

// ---------- 情感判定状态（口碑页与回答记录下钻来源标签共用） ----------

export const SENTIMENT_META: Readonly<Record<SentimentState, { label: string; badge: string }>> = {
  positive: { label: '正面', badge: 'border-emerald-200 bg-emerald-50 text-emerald-700' },
  neutral: { label: '中性', badge: 'border-border bg-muted/60 text-foreground/70' },
  negative: { label: '负面', badge: 'border-rose-200 bg-rose-50 text-rose-700' },
  unknown: { label: '未知', badge: 'border-amber-200 bg-amber-50 text-amber-700' },
  not_mentioned: { label: '未关联', badge: 'border-transparent bg-muted text-muted-foreground' },
  pending: { label: '判定中', badge: 'border-dashed border-foreground/20 bg-card text-muted-foreground' },
  failed: { label: '判定失败', badge: 'border-rose-300 bg-card text-rose-700' },
  not_applicable: { label: '不适用', badge: 'border-transparent bg-muted text-muted-foreground' },
}
export const SENTIMENT_STATES = Object.keys(SENTIMENT_META) as SentimentState[]

export function isSentimentState(value: unknown): value is SentimentState {
  return typeof value === 'string' && (SENTIMENT_STATES as string[]).includes(value)
}

// ---------- 下钻 ----------

export interface DrillSource {
  /** 「来自：」标签文案（不含前缀）。 */
  origin: string
  sentiment?: SentimentState
  /** 印象词规范化词键。 */
  term?: string
  /** 词在回答中的极性（情感因子所在栏）；只与 term 一起生效，与回答整体判定 sentiment 无关。 */
  termPolarity?: TermPolarity
  /** 单个当地日期。 */
  date?: string
  /** 平台身份键（卡片、热力图列或趋势分线）；下钻时作为隐藏条件，保证回答记录条数与卡片一致。 */
  platform?: string
  promptId?: string
}
export interface DrillContext {
  insight?: ReputationFilters['insight']
  timeZone?: string
  dates: LocalDates
  promptIds: readonly string[]
  /** 口碑页当前所选模型（空数组为全部）。 */
  engines: readonly string[]
  snapshotToken: string | null
  expiresAt?: string | null
  now?: Date
}

/**
 * 「大模型回答记录」路由 query。后端只允许在同一快照令牌下收窄 sentiment / term / termPolarity；
 * 按平台、问题或日期收窄（与口碑页筛选不同）会生成新快照，因此只在范围不变且令牌未过期时携带 snapshotToken，
 * 否则以 parentSnapshotToken 继承父快照。口碑快照都按全渠道口径签发，下钻固定带 collectionScope=all。
 */
export function toAnswerQuery(source: DrillSource, context: DrillContext): LocationQueryRaw {
  const from = source.date ?? context.dates.from
  const to = source.date ?? context.dates.to
  const platform = parsePlatformKey(source.platform)
  const promptIds = source.promptId ? [source.promptId] : [...context.promptIds]

  const query: LocationQueryRaw = { from, to }
  if (context.insight) {
    // 洞察快捷项使用滚动的精确时间窗。逐日下钻只取该自然日与父窗口的交集。
    const requested = reputationWindow({ from, to }, context.timeZone)
    const start = Math.max(Date.parse(context.insight.from), Date.parse(requested.from))
    const end = Math.min(Date.parse(context.insight.to), Date.parse(requested.to))
    if (start < end) {
      query.windowStart = new Date(start).toISOString()
      query.windowEnd = new Date(end).toISOString()
    }
    if (!platform && !context.engines.length && context.insight.engines.length)
      query.reportEngine = [...context.insight.engines]
    if (context.insight.tags.length) query.tag = [...context.insight.tags]
  }
  query.collectionScope = 'all'
  if (platform) {
    query.engine = platform.engine
    query.provider = platform.provider
    query.captureMode = platform.captureMode
  } else if (context.engines.length) query.engine = [...context.engines]
  if (promptIds.length) query.promptId = promptIds
  if (source.sentiment) query.sentiment = source.sentiment
  if (source.term) {
    query.term = source.term
    if (source.termPolarity) query.termPolarity = source.termPolarity
  }
  query.origin = `品牌口碑 · ${source.origin}`.slice(0, 80)

  const sameDates = from === context.dates.from && to === context.dates.to
  const samePlatform = !platform
  const samePrompts =
    promptIds.length === context.promptIds.length &&
    [...promptIds].sort().join(',') === [...context.promptIds].sort().join(',')
  const expiresAt = context.expiresAt ? Date.parse(context.expiresAt) : NaN
  const fresh = !Number.isFinite(expiresAt) || expiresAt > (context.now ?? new Date()).getTime()
  if (context.snapshotToken && sameDates && samePlatform && samePrompts && fresh)
    query.snapshotToken = context.snapshotToken
  else if (context.snapshotToken && fresh) query.parentSnapshotToken = context.snapshotToken
  return query
}

// ---------- 错误状态 ----------

export type ReputationFailure = 'not_migrated' | 'unsupported' | 'expired' | 'error'

/** 503 未迁移与旧版后端（路由不存在）单独展示，不当作可重试的错误。 */
export function classifyFailure(failure: unknown): ReputationFailure {
  if (failure instanceof ApiError) {
    if (failure.status === 503 && failure.code === 'REPUTATION_SCHEMA_NOT_MIGRATED')
      return 'not_migrated'
    if (failure.status === 409 && failure.code === 'SNAPSHOT_EXPIRED') return 'expired'
    if (failure.status === 404 && failure.code !== 'RESOURCE_NOT_FOUND') return 'unsupported'
  }
  return 'error'
}

// ---------- 质量说明 ----------

/** 覆盖率与未判定说明：分母、未判定（未知 / 判定中 / 失败）数量与情感覆盖率。 */
export function coverageSummary(quality: Schema<'ReputationQuality'> | null | undefined): string {
  if (!quality) return ''
  const unknown = toCount(quality.unknownAnswers)
  const pending = toCount(quality.pendingAnswers)
  const failed = toCount(quality.failedAnswers)
  const coverage = toNumber(quality.coverageRate.value)
  const parts = [
    `已提及本品牌 ${toCount(quality.mentionedAnswers)} 条，已判定 ${toCount(quality.classifiedAnswers)} 条`,
  ]
  if (unknown || pending || failed)
    parts.push(
      `未判定 ${unknown + pending + failed} 条（未知 ${unknown} / 判定中 ${pending} / 失败 ${failed}）`,
    )
  if (coverage !== null) parts.push(`情感覆盖率 ${percentText(coverage * 100)}`)
  return parts.join('，')
}
