import {
  fromDate,
  getLocalTimeZone,
  parseDate,
  toCalendarDate,
  type CalendarDate,
} from '@internationalized/date'
import type { CitationWindow } from '@/utils/window'
import {
  buildParams,
  buildWindow,
  PRESETS,
  previousWindow,
  type DashboardQuery,
  type Preset,
} from '@/views/Overview/logic'

// ---------- 筛选与 URL ----------

export const DEFAULT_RANGE_PRESET: Preset = '30d'
/** 与后端 brand-dashboard 的时间范围上限一致（含首尾的当地日期数）。 */
export const MAX_RANGE_DAYS = 366

/** 快捷项（滚动窗口，与概览口径一致）或自定义当地日期区间（YYYY-MM-DD，含首尾）。 */
export type RangeSelection = { preset: Preset } | { from: string; to: string }

/** 报表一律按平台合并；旧链接里的采集渠道参数被忽略，首次进入时从地址栏移除。 */
export interface InsightsFilters {
  range: RangeSelection
  promptIds: string[]
  groupIds: string[]
  engines: string[]
  tags: string[]
}
export const EMPTY_FILTERS: InsightsFilters = {
  range: { preset: DEFAULT_RANGE_PRESET },
  promptIds: [],
  groupIds: [],
  engines: [],
  tags: [],
}

export function isCustomRange(range: RangeSelection): range is { from: string; to: string } {
  return 'from' in range
}

function parseDay(value: unknown): CalendarDate | null {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null
  try {
    return parseDate(value)
  } catch {
    return null
  }
}

/** 含首尾的天数；日期无效返回 null。 */
export function rangeDays(from: string, to: string): number | null {
  const start = parseDay(from),
    end = parseDay(to)
  return start && end ? end.compare(start) + 1 : null
}

/** 自定义区间校验：格式有效、结束不早于开始、跨度不超过上限（默认 366 天）；通过返回 null。 */
export function customRangeError(
  from: string,
  to: string,
  maxDays = MAX_RANGE_DAYS,
): string | null {
  const days = rangeDays(from, to)
  if (days === null) return '日期格式无效'
  if (days < 1) return '结束日期不能早于开始日期'
  if (days > maxDays) return `时间范围不能超过 ${maxDays} 天`
  return null
}

/** 路由 query：range= 或 from=&to=，prompt/group/engine/tag 逗号分隔；默认值不写入。 */
export function filtersToQuery(filters: InsightsFilters): Record<string, string> {
  const query: Record<string, string> = {}
  if (isCustomRange(filters.range)) {
    query.from = filters.range.from
    query.to = filters.range.to
  } else if (filters.range.preset !== DEFAULT_RANGE_PRESET) query.range = filters.range.preset
  if (filters.promptIds.length) query.prompt = filters.promptIds.join(',')
  if (filters.groupIds.length) query.group = filters.groupIds.join(',')
  if (filters.engines.length) query.engine = filters.engines.join(',')
  if (filters.tags.length) query.tag = filters.tags.join(',')
  return query
}

/** 无效的自定义区间（格式、先后、超 366 天）回退到 range 或默认近 30 天。 */
export function filtersFromQuery(query: Record<string, unknown>): InsightsFilters {
  const list = (value: unknown) =>
    typeof value === 'string' && value ? [...new Set(value.split(',').filter(Boolean))] : []
  let range: RangeSelection = { preset: DEFAULT_RANGE_PRESET }
  if (
    typeof query.from === 'string' &&
    typeof query.to === 'string' &&
    customRangeError(query.from, query.to) === null
  )
    range = { from: query.from, to: query.to }
  else if (PRESETS.some((item) => item.value === query.range))
    range = { preset: query.range as Preset }
  return {
    range,
    promptIds: list(query.prompt),
    groupIds: list(query.group),
    engines: list(query.engine),
    tags: list(query.tag),
  }
}

// ---------- 时间窗口 ----------

/** 某一时刻在指定时区的当地日期（YYYY-MM-DD）。 */
export function localDay(instant: Date | string, timeZone?: string): string {
  return toCalendarDate(fromDate(new Date(instant), timeZone || getLocalTimeZone())).toString()
}

/** 自定义当地日期区间 → [from 当地 0 点, to 次日当地 0 点) 的 UTC ISO 时间。 */
export function customWindow(from: string, to: string, timeZone?: string): CitationWindow {
  const zone = timeZone || getLocalTimeZone()
  const start = parseDate(from),
    end = parseDate(to)
  return {
    from: start.toDate(zone).toISOString(),
    to: end.add({ days: 1 }).toDate(zone).toISOString(),
    days: end.compare(start) + 1,
    timeZone: zone,
  }
}

/** 当前窗口与紧邻其前的等长上一窗口：快捷项沿用概览滚动窗口，自定义按当地整天前移。 */
export function buildWindows(
  range: RangeSelection,
  timeZone?: string,
  now = new Date(),
): { current: CitationWindow; previous: CitationWindow } {
  if (!isCustomRange(range)) {
    const current = buildWindow(range.preset, timeZone, now)
    return { current, previous: previousWindow(current) }
  }
  const current = customWindow(range.from, range.to, timeZone)
  const start = parseDate(range.from)
  const previous = customWindow(
    start.subtract({ days: current.days }).toString(),
    start.subtract({ days: 1 }).toString(),
    timeZone,
  )
  return { current, previous }
}

/** 选择对应的当地起止日期（含首尾），用于按钮文案与日历初值。 */
export function rangeDates(
  range: RangeSelection,
  timeZone?: string,
  now = new Date(),
): { from: string; to: string } {
  if (isCustomRange(range)) return { from: range.from, to: range.to }
  const window = buildWindow(range.preset, timeZone, now)
  return { from: localDay(window.from, timeZone), to: localDay(now, timeZone) }
}

/** 同一年且为今年时显示 MM/DD–MM/DD，否则带年份。 */
export function formatRangeLabel(from: string, to: string, currentYear: number): string {
  const short = from.slice(0, 4) === to.slice(0, 4) && Number(from.slice(0, 4)) === currentYear
  const format = (day: string) =>
    short ? `${day.slice(5, 7)}/${day.slice(8, 10)}` : day.replaceAll('-', '/')
  return `${format(from)}–${format(to)}`
}

/** 提问下拉与分组展开的 promptId 取并集去重；空数组表示不按提问过滤。 */
export function mergePromptIds(selected: string[], fromGroups: string[]): string[] {
  return [...new Set([...selected, ...fromGroups])]
}

/** 可见度分析不按竞品过滤（曝光分与名次按全部已配置竞品计算）。 */
export function buildInsightsParams(
  window: CitationWindow,
  filters: InsightsFilters,
  promptIds: string[],
): DashboardQuery {
  return buildParams(
    window,
    { engines: filters.engines, tags: filters.tags, competitorIds: [] },
    promptIds,
  )
}
