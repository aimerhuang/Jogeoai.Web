import { describe, expect, it } from 'vitest'
import type { PeriodMetric, TeamBrandRow } from '@/api/team'
import type { Schema } from '@/types'
import { ApiError } from '@/utils/request'
import {
  brandInitial,
  COLUMNS,
  columnDelta,
  columnReason,
  DELTA_KIND,
  engineFromQuery,
  engineOptions,
  filterRows,
  formatInteger,
  formatMetricValue,
  isLegacyApiError,
  metricDelta,
  normalizePageSize,
  pageRangeText,
  paginate,
  presetColumns,
  rangeToDates,
  resolveTimeZone,
  stateFromQuery,
  stateToQuery,
  summaryParams,
  type ColumnKey,
} from '@/views/Team/Overview/logic'

const metric = (current: number | null, previous: number | null = null): PeriodMetric => ({
  current,
  previous,
  difference: current !== null && previous !== null ? current - previous : null,
  unavailableReason: current === null ? 'NO_ELIGIBLE_CHECKS' : null,
})
const row = (overrides: Partial<TeamBrandRow> = {}): TeamBrandRow => ({
  siteId: 'brand-a',
  name: '优联科技',
  primaryDomain: 'example.com',
  mentionRate: metric(12.5, 10),
  exposure: metric(43.21, 50),
  averageRanking: metric(2.4, 3.1),
  monitoredPrompts: metric(18, 20),
  enabledPromptCount: 20,
  promptGroupCount: 3,
  competitorCount: 2,
  articles: { total: 12, tracking: 4, cited: 3 },
  enabledTargets: [],
  industryRank: null,
  exposureIndustryRank: null,
  mentionIndustryRank: null,
  rankingIndustryRank: null,
  ...overrides,
})

describe('rangeToDates', () => {
  // 2026-10-20 03:30 UTC = 上海 11:30、纽约 23:30（10-19）。
  const now = new Date('2026-10-20T03:30:00Z')
  it('近一周从上海时区的 today−6 00:00 开始，to 为当前时刻', () => {
    const dates = rangeToDates('week', now, 'Asia/Shanghai')
    expect(dates.from).toBe('2026-10-13T16:00:00.000Z') // 10-14 00:00 +08:00
    expect(dates.to).toBe(now.toISOString())
    expect(dates.timeZone).toBe('Asia/Shanghai')
  })
  it('近两周与近一月分别回退 13 / 29 天', () => {
    expect(rangeToDates('2weeks', now, 'Asia/Shanghai').from).toBe('2026-10-06T16:00:00.000Z')
    expect(rangeToDates('month', now, 'Asia/Shanghai').from).toBe('2026-09-20T16:00:00.000Z')
  })
  it('按时区切分自然日：纽约仍是 10-19，近一周从 10-13 00:00 −04:00 开始', () => {
    expect(rangeToDates('week', now, 'America/New_York').from).toBe('2026-10-13T04:00:00.000Z')
    expect(rangeToDates('week', now, 'UTC').from).toBe('2026-10-14T00:00:00.000Z')
  })
  it('跨月与跨年时按日历回退', () => {
    const newYear = new Date('2026-01-02T01:00:00Z') // 上海 01-02 09:00
    expect(rangeToDates('month', newYear, 'Asia/Shanghai').from).toBe('2025-12-03T16:00:00.000Z')
  })
  it('无效时区回退到浏览器时区且不抛错', () => {
    const fallback = Intl.DateTimeFormat().resolvedOptions().timeZone
    expect(resolveTimeZone('Mars/Olympus')).toBe(fallback)
    expect(resolveTimeZone('')).toBe(fallback)
    expect(resolveTimeZone('Asia/Tokyo')).toBe('Asia/Tokyo')
    expect(rangeToDates('week', now, 'Mars/Olympus').timeZone).toBe(fallback)
  })
})

describe('summaryParams 与 query', () => {
  const now = new Date('2026-10-20T03:30:00Z')
  it('全部大模型 / 全部品牌时只发送时间与全渠道口径，不发送 provider、engine、siteId', () => {
    const params = summaryParams({ range: 'week', engine: '', siteId: '' }, now, 'Asia/Shanghai')
    expect(Object.keys(params).sort()).toEqual(['collectionScope', 'from', 'timeZone', 'to'])
    expect(params.collectionScope).toBe('all')
  })
  it('只发送 engine（不带 provider），siteId 透传', () => {
    const params = summaryParams(
      { range: 'month', engine: 'chatgpt', siteId: 'brand-a' },
      now,
      'UTC',
    )
    expect(params).not.toHaveProperty('provider')
    expect(params.engine).toBe('chatgpt')
    expect(params.siteId).toBe('brand-a')
    expect(params.collectionScope).toBe('all')
  })
  it('engineFromQuery：旧 provider:engine 取模型代码，非法值视为全部', () => {
    expect(engineFromQuery('domestic_collector:doubao')).toBe('doubao')
    expect(engineFromQuery('cloro:chatgpt')).toBe('chatgpt')
    expect(engineFromQuery('chatgpt')).toBe('chatgpt')
    expect(engineFromQuery('x:')).toBe('')
    expect(engineFromQuery('')).toBe('')
    expect(engineFromQuery('bad value')).toBe('')
  })
  it('query 往返：缺省不写入，非法值回到默认；旧链接的 provider:engine、collectionScope、device 被规范化', () => {
    expect(stateToQuery({ range: 'week', engine: '', siteId: '', preset: 'all' })).toEqual({})
    const state = {
      range: '2weeks' as const,
      engine: 'gemini',
      siteId: 's1',
      preset: 'rank' as const,
    }
    const query = stateToQuery(state)
    expect(query).toEqual({ range: '2weeks', engine: 'gemini', site: 's1', preset: 'rank' })
    expect(stateFromQuery(query)).toEqual(state)
    expect(stateFromQuery({ range: 'year', engine: 'b@d', preset: 'x', site: ['a', 'b'] })).toEqual(
      {
        range: 'week',
        engine: '',
        siteId: 'a',
        preset: 'all',
      },
    )
    const legacy = stateFromQuery({
      engine: 'cloro:gemini',
      collectionScope: 'web',
      device: 'android',
      site: 's1',
    })
    expect(legacy).toEqual({ range: 'week', engine: 'gemini', siteId: 's1', preset: 'all' })
    expect(stateToQuery(legacy)).toEqual({ engine: 'gemini', site: 's1' })
  })
  it('采集目录按 engine 去重（同一模型的不同接入方只出现一次）并给出标签与分组', () => {
    const item = (provider: string, engine: string, displayName: string) =>
      ({ provider, engine, displayName }) as Schema<'CollectionTargetView'>
    const options = engineOptions([
      item('cloro', 'chatgpt', 'chatgpt'),
      item('cloro', 'chatgpt', 'chatgpt'),
      item('domestic_collector', 'doubao', '豆包'),
      item('app_collector', 'doubao', '豆包'),
    ])
    expect(options).toEqual([
      { value: 'chatgpt', label: 'ChatGPT', group: 'international' },
      { value: 'doubao', label: '豆包', group: 'domestic' },
    ])
  })
})

describe('列预设', () => {
  const keys = (preset: Parameters<typeof presetColumns>[0]) =>
    presetColumns(preset).map((column) => column.key)
  it('全部字段按 PRD 顺序包含 12 列，品牌列固定', () => {
    expect(keys('all')).toEqual<ColumnKey[]>([
      'brand',
      'mentionRate',
      'exposure',
      'averageRanking',
      'monitoredPrompts',
      'industryRank',
      'exposureIndustryRank',
      'mentionIndustryRank',
      'rankingIndustryRank',
      'articles',
      'trackingArticles',
      'citedArticles',
    ])
    expect(COLUMNS.filter((column) => column.sticky).map((column) => column.key)).toEqual(['brand'])
  })
  it('提问维度 = 品牌 + 四个核心指标', () => {
    expect(keys('prompt')).toEqual([
      'brand',
      'mentionRate',
      'exposure',
      'averageRanking',
      'monitoredPrompts',
    ])
  })
  it('文章维度 = 品牌 + 文章数 + 追踪中 + 被引用', () => {
    expect(keys('article')).toEqual(['brand', 'articles', 'trackingArticles', 'citedArticles'])
  })
  it('排名维度 = 品牌 + 平均排名 + 四个行业排名', () => {
    expect(keys('rank')).toEqual([
      'brand',
      'averageRanking',
      'industryRank',
      'exposureIndustryRank',
      'mentionIndustryRank',
      'rankingIndustryRank',
    ])
  })
  it('只有四个核心指标列带环比，且环比小标类型正确', () => {
    const withDelta = COLUMNS.filter((column) => column.metric).map((column) => [
      column.key,
      DELTA_KIND[column.kind!],
    ])
    expect(withDelta).toEqual([
      ['mentionRate', 'percent'],
      ['exposure', 'decimal'],
      ['averageRanking', 'decimal'],
      ['monitoredPrompts', 'integer'],
    ])
    expect(COLUMNS.every((column) => column.key === 'brand' || column.hint)).toBe(true)
  })
})

describe('环比', () => {
  it('提及率、曝光分数、提问数上升为改善；平均排名数值变小为改善', () => {
    expect(metricDelta(metric(12.5, 10), 'percent')).toEqual({
      value: 2.5,
      flat: false,
      improved: true,
    })
    expect(metricDelta(metric(43.21, 50), 'exposure')).toMatchObject({ improved: false })
    expect(metricDelta(metric(43.21, 50), 'exposure')!.value).toBeCloseTo(-6.79)
    expect(metricDelta(metric(2.4, 3.1), 'ranking')).toMatchObject({ improved: true })
    expect(metricDelta(metric(2.4, 3.1), 'ranking')!.value).toBeCloseTo(-0.7)
    expect(metricDelta(metric(4, 3), 'ranking')).toMatchObject({ value: 1, improved: false })
    expect(metricDelta(metric(18, 20), 'count')).toEqual({
      value: -2,
      flat: false,
      improved: false,
    })
  })
  it('持平时不标记改善', () => {
    expect(metricDelta(metric(5, 5), 'percent')).toEqual({ value: 0, flat: true, improved: false })
  })
  it('本期或上一期为空时不显示小标', () => {
    expect(metricDelta(metric(null, 10), 'percent')).toBeNull()
    expect(metricDelta(metric(10, null), 'percent')).toBeNull()
    expect(metricDelta(metric(null), 'ranking')).toBeNull()
    expect(metricDelta(null, 'count')).toBeNull()
  })
  it('字符串形式的 double 也能参与计算（生成类型允许 number | string）', () => {
    const value: PeriodMetric = {
      current: '12.5',
      previous: '10',
      difference: '2.5',
      unavailableReason: null,
    }
    expect(metricDelta(value, 'percent')).toMatchObject({ value: 2.5, improved: true })
  })
  it('columnDelta / columnReason 只对指标列生效', () => {
    const byKey = Object.fromEntries(COLUMNS.map((column) => [column.key, column]))
    const data = row({ averageRanking: metric(null) })
    expect(columnDelta(byKey.mentionRate!, data)).toMatchObject({ value: 2.5 })
    expect(columnDelta(byKey.brand!, data)).toBeNull()
    expect(columnDelta(byKey.articles!, data)).toBeNull()
    expect(columnReason(byKey.averageRanking!, data)).toBe('NO_ELIGIBLE_CHECKS')
    expect(columnReason(byKey.mentionRate!, data)).toBeNull()
    expect(columnReason(byKey.articles!, data)).toBeNull()
  })
})

describe('格式化', () => {
  it('指标值：百分比两位小数、曝光与排名两位小数、计数整数、空值「-」', () => {
    expect(formatMetricValue(metric(12.5), 'percent')).toBe('12.50%')
    expect(formatMetricValue(metric(0), 'percent')).toBe('0.00%')
    expect(formatMetricValue(metric(43.216), 'exposure')).toBe('43.22')
    expect(formatMetricValue(metric(2.4), 'ranking')).toBe('2.40')
    expect(formatMetricValue(metric(18.4), 'count')).toBe('18')
    expect(formatMetricValue(metric(null), 'percent')).toBe('-')
    expect(formatMetricValue(undefined, 'count')).toBe('-')
  })
  it('行业排名恒「-」，文章计数为整数，被引用为空时「-」', () => {
    const byKey = Object.fromEntries(COLUMNS.map((column) => [column.key, column]))
    const data = row({ articles: { total: 12, tracking: 4, cited: null } })
    for (const key of [
      'industryRank',
      'exposureIndustryRank',
      'mentionIndustryRank',
      'rankingIndustryRank',
    ])
      expect(byKey[key]!.value(data)).toBe('-')
    expect(byKey.articles!.value(data)).toBe('12')
    expect(byKey.trackingArticles!.value(data)).toBe('4')
    expect(byKey.citedArticles!.value(data)).toBe('-')
    expect(byKey.brand!.value(data)).toBe('优联科技')
    expect(formatInteger('7')).toBe('7')
    expect(formatInteger(0)).toBe('0')
    expect(formatInteger('abc')).toBe('-')
  })
  it('品牌首字头像', () => {
    expect(brandInitial('优联科技')).toBe('优')
    expect(brandInitial('  jogeo')).toBe('J')
    expect(brandInitial('')).toBe('?')
  })
})

describe('过滤与分页', () => {
  const rows = Array.from({ length: 23 }, (_, index) => row({ siteId: `s${index + 1}` }))
  it('按品牌过滤；空值返回全部副本', () => {
    expect(filterRows(rows, 's3').map((item) => item.siteId)).toEqual(['s3'])
    expect(filterRows(rows, 'missing')).toEqual([])
    const all = filterRows(rows, '')
    expect(all).toHaveLength(23)
    expect(all).not.toBe(rows)
  })
  it('分页边界：首页、末页、越界收敛、空数据', () => {
    expect(paginate(rows, 1, 10)).toMatchObject({
      page: 1,
      pageCount: 3,
      from: 1,
      to: 10,
      total: 23,
    })
    expect(paginate(rows, 3, 10)).toMatchObject({ page: 3, from: 21, to: 23 })
    expect(paginate(rows, 3, 10).items.map((item) => item.siteId)).toEqual(['s21', 's22', 's23'])
    expect(paginate(rows, 9, 10)).toMatchObject({ page: 3, from: 21, to: 23 })
    expect(paginate(rows, 0, 10)).toMatchObject({ page: 1, from: 1 })
    expect(paginate(rows, 1, 50)).toMatchObject({ page: 1, pageCount: 1, from: 1, to: 23 })
    expect(paginate([], 1, 10)).toEqual({
      items: [],
      page: 1,
      pageCount: 1,
      from: 0,
      to: 0,
      total: 0,
    })
    expect(pageRangeText(paginate(rows, 2, 20))).toBe('第 21 到 23 条，共 23 条')
    expect(pageRangeText(paginate([], 1, 10))).toBe('第 0 到 0 条，共 0 条')
  })
  it('每页行数只接受 10 / 20 / 50', () => {
    expect(normalizePageSize('20')).toBe(20)
    expect(normalizePageSize(50)).toBe(50)
    expect(normalizePageSize('15')).toBe(10)
    expect(normalizePageSize(undefined)).toBe(10)
  })
})

describe('错误态', () => {
  it('只有 404 视为旧版 API', () => {
    expect(isLegacyApiError(new ApiError('Not Found', 404, 'HTTP_404'))).toBe(true)
    expect(isLegacyApiError(new ApiError('boom', 500, 'HTTP_500'))).toBe(false)
    expect(isLegacyApiError(new Error('x'))).toBe(false)
  })
})
