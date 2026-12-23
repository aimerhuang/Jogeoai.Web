import { modelGroupOf, type ModelGroup } from '@/utils/modelGroup'
import type { PeriodMetric, TeamBrandRow, TeamSummaryParams } from '@/api/team'
import type { Schema } from '@/types'
import { resolveModelName } from '@/utils/modelName'
import { ApiError } from '@/utils/request'
import { kpiDelta, toNumber, type Delta } from '@/views/Overview/logic'

export type { Delta } from '@/views/Overview/logic'

// ---------------------------------------------------------------------------
// 时间范围
// ---------------------------------------------------------------------------

export type Range = 'week' | '2weeks' | 'month'
export const RANGE_OPTIONS: { value: Range; label: string; days: number }[] = [
  { value: 'week', label: '近一周', days: 7 },
  { value: '2weeks', label: '近两周', days: 14 },
  { value: 'month', label: '近一月', days: 30 },
]
export const DEFAULT_RANGE: Range = 'week'

export function isRange(value: unknown): value is Range {
  return RANGE_OPTIONS.some((item) => item.value === value)
}
export function rangeDays(range: Range): number {
  return RANGE_OPTIONS.find((item) => item.value === range)?.days ?? 7
}

/** 候选时区可被 Intl 识别时原样返回，否则回退到浏览器时区（与后端默认「第一个品牌的时区」口径一致由调用方保证）。 */
export function resolveTimeZone(candidate?: string | null): string {
  const zone = candidate?.trim()
  if (zone) {
    try {
      new Intl.DateTimeFormat('en-US', { timeZone: zone })
      return zone
    } catch {
      // 无效时区回退
    }
  }
  return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
}

interface WallClock {
  year: number
  month: number
  day: number
  hour: number
  minute: number
  second: number
}
function wallClock(date: Date, timeZone: string): WallClock {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).formatToParts(date)
  const read = (type: Intl.DateTimeFormatPartTypes) =>
    Number(parts.find((part) => part.type === type)?.value ?? 0)
  return {
    year: read('year'),
    month: read('month'),
    day: read('day'),
    hour: read('hour') % 24,
    minute: read('minute'),
    second: read('second'),
  }
}
/** 指定时区某一自然日 00:00 对应的 UTC 时刻；迭代两次以处理夏令时切换日的偏移变化。 */
function zonedMidnight(year: number, month: number, day: number, timeZone: string): Date {
  const target = Date.UTC(year, month - 1, day)
  let instant = target
  for (let round = 0; round < 2; round++) {
    const local = wallClock(new Date(instant), timeZone)
    const asUtc = Date.UTC(
      local.year,
      local.month - 1,
      local.day,
      local.hour,
      local.minute,
      local.second,
    )
    instant = target - (asUtc - instant)
  }
  return new Date(instant)
}

export interface RangeDates {
  /** 本地「今天 − (天数 − 1)」的 00:00，ISO（UTC）。 */
  from: string
  /** 当前时刻，ISO（UTC）。 */
  to: string
  timeZone: string
}
/** 范围 → 请求时间：from 为团队时区下 today−6 / −13 / −29 的 00:00，to 为 now；上一期由后端按等长窗口推算。 */
export function rangeToDates(range: Range, now = new Date(), timeZone?: string | null): RangeDates {
  const zone = resolveTimeZone(timeZone)
  const today = wallClock(now, zone)
  // 先在 UTC 日历上回退天数（避免手工处理月末），再换算为该时区的本地午夜。
  const shifted = new Date(
    Date.UTC(today.year, today.month - 1, today.day - (rangeDays(range) - 1)),
  )
  const from = zonedMidnight(
    shifted.getUTCFullYear(),
    shifted.getUTCMonth() + 1,
    shifted.getUTCDate(),
    zone,
  )
  return { from: from.toISOString(), to: now.toISOString(), timeZone: zone }
}

// ---------------------------------------------------------------------------
// 筛选状态与路由 query
// ---------------------------------------------------------------------------

export type Preset = 'all' | 'prompt' | 'article' | 'rank'
export const PRESET_OPTIONS: { value: Preset; label: string }[] = [
  { value: 'all', label: '全部字段' },
  { value: 'prompt', label: '提问维度' },
  { value: 'article', label: '文章维度' },
  { value: 'rank', label: '排名维度' },
]
export const DEFAULT_PRESET: Preset = 'all'
export function isPreset(value: unknown): value is Preset {
  return PRESET_OPTIONS.some((item) => item.value === value)
}

export const PAGE_SIZES = [10, 20, 50] as const
export type PageSize = (typeof PAGE_SIZES)[number]
export const DEFAULT_PAGE_SIZE: PageSize = 10
export function normalizePageSize(value: unknown): PageSize {
  const number = Number(value)
  return (PAGE_SIZES as readonly number[]).includes(number)
    ? (number as PageSize)
    : DEFAULT_PAGE_SIZE
}

/** 汇总一律按全渠道口径，旧链接里的 collectionScope、device 被忽略并从地址栏移除。 */
export interface OverviewState {
  range: Range
  /** '' 为全部模型，否则为模型代码（engine）；同一模型的各接入方合并统计。 */
  engine: string
  /** '' 为全部品牌。 */
  siteId: string
  preset: Preset
}
export const DEFAULT_STATE: OverviewState = {
  range: DEFAULT_RANGE,
  engine: '',
  siteId: '',
  preset: DEFAULT_PRESET,
}

/** 地址栏的模型值：旧链接的 `provider:engine` 取冒号后的模型代码；空值或格式不合法视为全部。 */
export function engineFromQuery(value: string): string {
  const engine = value.slice(value.indexOf(':') + 1).trim()
  return /^[a-z0-9][a-z0-9_.-]*$/i.test(engine) ? engine : ''
}

function single(value: unknown): string {
  const raw = Array.isArray(value) ? value[0] : value
  return typeof raw === 'string' ? raw : ''
}
/** 路由 query → 状态：非法值回到默认。 */
export function stateFromQuery(query: Record<string, unknown>): OverviewState {
  return {
    range: isRange(query.range) ? query.range : DEFAULT_RANGE,
    engine: engineFromQuery(single(query.engine)),
    siteId: single(query.site),
    preset: isPreset(query.preset) ? query.preset : DEFAULT_PRESET,
  }
}
/** 状态 → 路由 query：缺省值不写入。 */
export function stateToQuery(state: OverviewState): Record<string, string> {
  const query: Record<string, string> = {}
  if (state.range !== DEFAULT_RANGE) query.range = state.range
  if (state.engine) query.engine = state.engine
  if (state.siteId) query.site = state.siteId
  if (state.preset !== DEFAULT_PRESET) query.preset = state.preset
  return query
}

/** 组装 `GET /team/summary` 参数：按全渠道口径，只带 engine（不带 provider）；模型与品牌为空时不发送对应键。 */
export function summaryParams(
  state: Pick<OverviewState, 'range' | 'engine' | 'siteId'>,
  now = new Date(),
  timeZone?: string | null,
): TeamSummaryParams {
  const dates = rangeToDates(state.range, now, timeZone)
  const params: TeamSummaryParams = {
    from: dates.from,
    to: dates.to,
    timeZone: dates.timeZone,
    collectionScope: 'all',
  }
  if (state.engine) params.engine = state.engine
  if (state.siteId) params.siteId = state.siteId
  return params
}

export interface EngineOption {
  value: string
  label: string
  group: ModelGroup
}
/**
 * 采集目录与汇总里出现的平台 → 模型下拉项：按模型（engine）合并，同一模型的不同接入方只出现一次；
 * 标签与概览页一致（resolveModelName 修复目录显示名），分组由 modelGroupOf 判定。
 */
export function engineOptions(
  catalog: readonly Pick<Schema<'CollectionTargetView'>, 'engine' | 'provider' | 'displayName'>[],
): EngineOption[] {
  const seen = new Map<string, EngineOption>()
  for (const item of catalog)
    if (!seen.has(item.engine))
      seen.set(item.engine, {
        value: item.engine,
        label: resolveModelName(item.engine, item.displayName),
        group: modelGroupOf(item.engine, item.provider),
      })
  return [...seen.values()]
}

// ---------------------------------------------------------------------------
// 列定义
// ---------------------------------------------------------------------------

/** percent = 0–100 百分数（差值为百分点）；exposure / ranking = 两位小数；count = 整数。 */
export type MetricKind = 'percent' | 'exposure' | 'ranking' | 'count'
export type MetricField = 'mentionRate' | 'exposure' | 'averageRanking' | 'monitoredPrompts'
export type DeltaKind = 'percent' | 'decimal' | 'integer'
export const DELTA_KIND: Record<MetricKind, DeltaKind> = {
  percent: 'percent',
  exposure: 'decimal',
  ranking: 'decimal',
  count: 'integer',
}

export type ColumnKey =
  | 'brand'
  | 'mentionRate'
  | 'exposure'
  | 'averageRanking'
  | 'monitoredPrompts'
  | 'industryRank'
  | 'exposureIndustryRank'
  | 'mentionIndustryRank'
  | 'rankingIndustryRank'
  | 'articles'
  | 'trackingArticles'
  | 'citedArticles'

export interface ColumnDef {
  key: ColumnKey
  title: string
  /** 表头提示；品牌列无提示。 */
  hint: string
  /** 所属列预设。 */
  presets: readonly Preset[]
  /** 横向滚动时固定在左侧。 */
  sticky: boolean
  align: 'left' | 'right'
  /** 带环比的核心指标：取 TeamBrandRow 上的 PeriodMetric 字段。 */
  metric?: MetricField
  kind?: MetricKind
  /** 单元格文本；指标列为本期值，行业排名与文章计数为整数或「-」。 */
  value: (row: TeamBrandRow) => string
}

const ALL_PRESETS: readonly Preset[] = ['all', 'prompt', 'article', 'rank']
const metricColumn = (
  key: MetricField,
  title: string,
  hint: string,
  kind: MetricKind,
  presets: readonly Preset[],
): ColumnDef => ({
  key,
  title,
  hint,
  presets,
  sticky: false,
  align: 'right',
  metric: key,
  kind,
  value: (row) => formatMetricValue(row[key], kind),
})
const integerColumn = (
  key: ColumnKey,
  title: string,
  hint: string,
  presets: readonly Preset[],
  read: (row: TeamBrandRow) => unknown,
): ColumnDef => ({
  key,
  title,
  hint,
  presets,
  sticky: false,
  align: 'right',
  value: (row) => formatInteger(read(row)),
})

/** 列顺序即「全部字段」下的表头顺序；行业排名四列后端尚无数据，恒显示「-」（PRD D05）。 */
export const COLUMNS: readonly ColumnDef[] = [
  {
    key: 'brand',
    title: '品牌',
    hint: '',
    presets: ALL_PRESETS,
    sticky: true,
    align: 'left',
    value: (row) => row.name,
  },
  metricColumn(
    'mentionRate',
    '提及率',
    '所选时间内提及本品牌的合格回答占全部合格回答的比例；小标为与上一周期的百分点差。',
    'percent',
    ['all', 'prompt'],
  ),
  metricColumn(
    'exposure',
    '曝光效果分数',
    '综合提及（40）、名次（30）、按出现次数的声量（20）与自有引用（10）的 0–100 分数；小标为与上一周期的分数差。',
    'exposure',
    ['all', 'prompt'],
  ),
  metricColumn(
    'averageRanking',
    '平均排名',
    '品牌在回答中首次出现的平均位次，数值越小越靠前；小标为与上一周期的名次差，数值变小为上升。',
    'ranking',
    ['all', 'prompt', 'rank'],
  ),
  metricColumn(
    'monitoredPrompts',
    '监控提问数',
    '所选时间内有合格回答的去重提问数；小标为与上一周期的条数差。',
    'count',
    ['all', 'prompt'],
  ),
  integerColumn(
    'industryRank',
    '行业排名',
    '行业综合排名；后端暂未提供数据。',
    ['all', 'rank'],
    (row) => row.industryRank,
  ),
  integerColumn(
    'exposureIndustryRank',
    '曝光效果分数行业排名',
    '按曝光效果分数的行业排名；后端暂未提供数据。',
    ['all', 'rank'],
    (row) => row.exposureIndustryRank,
  ),
  integerColumn(
    'mentionIndustryRank',
    '提及率行业排名',
    '按提及率的行业排名；后端暂未提供数据。',
    ['all', 'rank'],
    (row) => row.mentionIndustryRank,
  ),
  integerColumn(
    'rankingIndustryRank',
    '平均排名行业排名',
    '按平均排名的行业排名；后端暂未提供数据。',
    ['all', 'rank'],
    (row) => row.rankingIndustryRank,
  ),
  integerColumn(
    'articles',
    '文章数',
    '该品牌未归档的文章总数。',
    ['all', 'article'],
    (row) => row.articles.total,
  ),
  integerColumn(
    'trackingArticles',
    '追踪中文章数',
    '处于「追踪中」阶段的文章数。',
    ['all', 'article'],
    (row) => row.articles.tracking,
  ),
  integerColumn(
    'citedArticles',
    '被引用文章数',
    '近 30 天内被大模型回答引用过的去重文章数；没有合格回答时显示「-」。',
    ['all', 'article'],
    (row) => row.articles.cited,
  ),
]

/** 预设下的可见列，保持 COLUMNS 顺序。 */
export function presetColumns(preset: Preset): ColumnDef[] {
  return COLUMNS.filter((column) => column.presets.includes(preset))
}

// ---------------------------------------------------------------------------
// 指标格式化与环比
// ---------------------------------------------------------------------------

/** 本期值 / 上一期值任一为空时不显示环比；平均排名数值下降视为改善。 */
export function metricDelta(
  metric: PeriodMetric | null | undefined,
  kind: MetricKind,
): Delta | null {
  if (!metric) return null
  return kpiDelta(toNumber(metric.current), toNumber(metric.previous), kind === 'ranking')
}

export function formatMetricValue(
  metric: PeriodMetric | null | undefined,
  kind: MetricKind,
): string {
  const value = toNumber(metric?.current)
  if (value === null) return '-'
  switch (kind) {
    case 'percent':
      return `${value.toFixed(2)}%`
    case 'exposure':
    case 'ranking':
      return value.toFixed(2)
    case 'count':
      return Math.round(value).toString()
  }
}

/** 整数计数：null / 非数字显示「-」，0 显示 0。 */
export function formatInteger(value: unknown): string {
  const number = toNumber(value)
  return number === null ? '-' : Math.round(number).toString()
}

/** 列对应的环比；非指标列返回 null。 */
export function columnDelta(column: ColumnDef, row: TeamBrandRow): Delta | null {
  if (!column.metric || !column.kind) return null
  return metricDelta(row[column.metric], column.kind)
}

/** 指标不可用原因（本期值为空时显示在提示中）。 */
export function columnReason(column: ColumnDef, row: TeamBrandRow): string | null {
  if (!column.metric) return null
  const metric = row[column.metric]
  return toNumber(metric.current) === null ? (metric.unavailableReason ?? null) : null
}

/** 品牌头像首字：空名显示「?」。 */
export function brandInitial(name: string): string {
  const first = [...name.trim()][0]
  return first ? first.toUpperCase() : '?'
}

// ---------------------------------------------------------------------------
// 行过滤与分页
// ---------------------------------------------------------------------------

export function filterRows<T extends { siteId: string }>(rows: readonly T[], siteId: string): T[] {
  return siteId ? rows.filter((row) => row.siteId === siteId) : [...rows]
}

export interface Page<T> {
  items: T[]
  /** 规范化后的页码（从 1 开始；无数据时为 1）。 */
  page: number
  pageCount: number
  /** 「第 from 到 to 条」；无数据时均为 0。 */
  from: number
  to: number
  total: number
}
/** 页码越界时就近收敛到首页/末页。 */
export function paginate<T>(rows: readonly T[], page: number, pageSize: number): Page<T> {
  const size = Math.max(1, Math.floor(pageSize) || 1)
  const total = rows.length
  const pageCount = Math.max(1, Math.ceil(total / size))
  const current = Math.min(Math.max(1, Math.floor(page) || 1), pageCount)
  const start = (current - 1) * size
  const items = rows.slice(start, start + size)
  return {
    items,
    page: current,
    pageCount,
    from: total ? start + 1 : 0,
    to: total ? start + items.length : 0,
    total,
  }
}

export function pageRangeText(page: Pick<Page<unknown>, 'from' | 'to' | 'total'>): string {
  return `第 ${page.from} 到 ${page.to} 条，共 ${page.total} 条`
}

// ---------------------------------------------------------------------------
// 错误态
// ---------------------------------------------------------------------------

export const LEGACY_API_MESSAGE = '后端版本过旧，尚未提供团队汇总接口'
/** 运行中的旧版 API 没有 `/team/summary` 路由时返回 404，与其他错误区分提示。 */
export function isLegacyApiError(error: unknown): boolean {
  return error instanceof ApiError && error.status === 404
}
