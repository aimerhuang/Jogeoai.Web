import { describe, expect, it } from 'vitest'
import {
  articleTitle,
  brandPosition,
  buildParams,
  buildWindow,
  citationEmptyText,
  citationFiltersFromQuery,
  citationsLinkQuery,
  citationTabFromQuery,
  compositeHealth,
  filtersFromQuery,
  filtersToQuery,
  formatDelta,
  formatKpi,
  formatKpiDelta,
  formatMetric,
  groupDelta,
  healthLevel,
  kpiDelta,
  kpiDeltas,
  kpiSnapshot,
  metricValue,
  overviewQueryFromCitations,
  previousReputationHealth,
  previousWindow,
  rankChange,
  sameQuery,
  sortCompetitors,
  trendChartData,
  visiblePageItems,
  withBrandEntry,
  type Competitor,
  type Filters,
} from '@/views/Overview/logic'
import type { Schema } from '@/types'

const now = new Date('2026-10-15T08:00:00Z')

describe('窗口', () => {
  it('预设映射为天数并生成上一等长窗口', () => {
    const window = buildWindow('14d', 'Asia/Shanghai', now)
    expect(window.days).toBe(14)
    expect(window.to).toBe(now.toISOString())
    expect(window.from).toBe('2026-10-01T08:00:00.000Z')
    const prev = previousWindow(window)
    expect(prev.to).toBe(window.from)
    expect(prev.from).toBe('2026-09-17T08:00:00.000Z')
    expect(prev.timeZone).toBe('Asia/Shanghai')
  })
  it('跨月跨年边界', () => {
    const window = buildWindow('30d', undefined, new Date('2026-01-10T00:00:00Z'))
    expect(window.from).toBe('2025-12-11T00:00:00.000Z')
  })
})

describe('buildParams', () => {
  const window = buildWindow('7d', 'UTC', now)
  const allFilters: Filters = {
    preset: '7d',
    engines: ['chatgpt'],
    groupIds: ['g1'],
    competitorIds: ['c1'],
    tags: ['t'],
  }
  it('空数组不发送键，分组展开为 promptId', () => {
    const filters: Filters = {
      preset: '7d',
      engines: [],
      groupIds: [],
      competitorIds: [],
      tags: [],
    }
    const query = buildParams(window, filters, [])
    expect(Object.keys(query).sort()).toEqual(['aggregationMode', 'collectionScope', 'from', 'timeZone', 'to'])
    const withAll = buildParams(window, allFilters, ['p1', 'p2'])
    expect(withAll.engine).toEqual(['chatgpt'])
    expect(withAll.competitorId).toEqual(['c1'])
    expect(withAll.tag).toEqual(['t'])
    expect(withAll.promptId).toEqual(['p1', 'p2'])
  })
  it('只发送后端允许的筛选键', () => {
    const allowed = [
      'from',
      'to',
      'timeZone',
      'aggregationMode',
      'collectionScope',
      'engine',
      'competitorId',
      'tag',
      'promptId',
    ]
    const query = buildParams(window, allFilters, ['p1'])
    for (const key of Object.keys(query)) expect(allowed).toContain(key)
    for (const value of Object.values(query)) {
      if (Array.isArray(value)) expect(value.length).toBeGreaterThan(0)
    }
  })
  it('分组没有提问时不发送 promptId', () => {
    const groupOnly: Filters = { preset: '7d', engines: [], groupIds: ['g1'], competitorIds: [], tags: [] }
    const query = buildParams(window, groupOnly, [])
    expect(query.promptId).toBeUndefined()
  })
})

describe('路由 query', () => {
  it('互转且默认值不写入', () => {
    const filters: Filters = {
      preset: '14d',
      engines: ['a', 'b'],
      groupIds: [],
      competitorIds: ['c'],
      tags: ['x'],
    }
    expect(filtersToQuery(filters)).toEqual({ engine: 'a,b', competitor: 'c', tag: 'x' })
    expect(filtersFromQuery({ engine: 'a,b', competitor: 'c', tag: 'x' })).toEqual(filters)
    expect(filtersFromQuery({ range: 'bogus' }).preset).toBe('14d')
    expect(filtersFromQuery({ range: '90d' }).preset).toBe('90d')
  })
})

function competitor(
  name: string,
  isBrand: boolean,
  mention: number | null,
  ranking: number | null,
  exposure: number | null,
): Competitor {
  return {
    subjectId: name,
    name,
    isBrand,
    rank: 0,
    sampleCount: 1,
    detailsPath: '',
    mentionRate: { value: mention, numerator: 0, denominator: 0 },
    shareOfVoice: { value: 0, numerator: 0, denominator: 0 },
    averageRanking: { value: ranking, numerator: 0, denominator: 0, unavailableReason: null },
    exposure: {
      value: exposure,
      scoreVersion: 'exposure-v2',
      eligibilityReason: null,
      mentionRateWeight: 0,
      positionWeight: 0,
      positionScore: { total: 0, count: 0, value: null },
      ownCitationWeight: 0,
      shareOfVoiceWeight: 0,
      brandMentionRate: { value: 0, numerator: 0, denominator: 0 },
      ownExternalCitationRate: { value: 0, numerator: 0, denominator: 0 },
      shareOfVoice: { value: 0, numerator: 0, denominator: 0 },
    },
  }
}

describe('指标与环比', () => {
  it('metricValue 统一口径，字符串数字也可解析', () => {
    const item = competitor(
      'x',
      true,
      '0.3095' as unknown as number,
      '5.08' as unknown as number,
      25,
    )
    expect(metricValue(item, 'mentionRate')).toBeCloseTo(30.95)
    expect(metricValue(item, 'ranking')).toBe(5.08)
    expect(metricValue(item, 'exposure')).toBe(25)
    expect(metricValue(competitor('y', false, null, null, null), 'exposure')).toBeNull()
  })
  it('kpiDelta 处理 null、持平和排名方向', () => {
    expect(kpiDelta(null, 1)).toBeNull()
    expect(kpiDelta(30.95, 30.77)).toEqual({
      value: expect.closeTo(0.18, 5),
      improved: true,
      flat: false,
    })
    expect(kpiDelta(5.08, 6.25, true)?.improved).toBe(true)
    expect(kpiDelta(5, 5)?.flat).toBe(true)
  })
  it('格式化', () => {
    expect(formatMetric(30.951, 'mentionRate')).toBe('30.95%')
    expect(formatMetric(5.083, 'ranking')).toBe('5.08')
    expect(formatMetric(24.6, 'exposure')).toBe('25')
    expect(formatMetric(null, 'exposure')).toBe('—')
    expect(formatDelta(kpiDelta(5.08, 6.25, true), 'ranking')).toBe('1.17')
    expect(formatDelta(null, 'ranking')).toBe('-')
  })
})

describe('竞品排序', () => {
  const list = [
    competitor('施罗德工业', false, 0.2381, 6.0, 20),
    competitor('优联科技', true, 0.3095, 5.08, 25),
    competitor('武汉中仪', false, 0.381, null, 30),
  ]
  it('提及率降序，本品牌第 2', () => {
    expect(sortCompetitors(list, 'mentionRate').map((c) => c.name)).toEqual([
      '武汉中仪',
      '优联科技',
      '施罗德工业',
    ])
    expect(brandPosition(list, 'mentionRate')).toBe(2)
  })
  it('排名升序且空值最后，升序切换反转', () => {
    expect(sortCompetitors(list, 'ranking').map((c) => c.name)).toEqual([
      '优联科技',
      '施罗德工业',
      '武汉中仪',
    ])
    expect(sortCompetitors(list, 'mentionRate', 'asc').map((c) => c.name)).toEqual([
      '施罗德工业',
      '优联科技',
      '武汉中仪',
    ])
    expect(brandPosition(list, 'ranking')).toBe(1)
  })
})

describe('withBrandEntry（后端 competitors[] 不含本品牌）', () => {
  const brand = competitor('优联科技', true, 0.3095, 5.08, 25)
  const metrics = {
    brandMentionRate: brand.mentionRate,
    shareOfVoice: { value: 0.15, numerator: 6, denominator: 40 },
    ownExternalCitationRate: { value: 0.1, numerator: 4, denominator: 40 },
    firstPositionRate: { value: 0.2, numerator: 5, denominator: 25 },
    topThreeRate: { value: 0.6, numerator: 15, denominator: 25 },
    averageRanking: brand.averageRanking,
    exposure: brand.exposure,
    subjectCount: 3,
    competitorCount: 2,
    eligibleChecks: 42,
    totalMentions: 13,
  } satisfies Schema<'BrandDashboardMetrics'>
  const competitors = [
    competitor('施罗德工业', false, 0.2381, 6.0, null),
    competitor('武汉中仪', false, 0.381, 4.1, null),
  ]
  const subjectTrends = [
    { subjectId: 's-ulink', name: '优联科技（配置名）', isBrand: true, points: [] },
  ]
  it('用 metrics 合成本品牌项放在最前，名次与高亮可用', () => {
    const list = withBrandEntry({ metrics, competitors, subjectTrends }, '优联科技')
    expect(list).toHaveLength(3)
    expect(list[0]).toMatchObject({
      subjectId: 's-ulink',
      name: '优联科技',
      isBrand: true,
      rank: 0,
      sampleCount: 42,
      detailsPath: '',
    })
    expect(list[0]!.shareOfVoice).toBe(metrics.shareOfVoice)
    expect(metricValue(list[0], 'mentionRate')).toBeCloseTo(30.95)
    expect(brandPosition(list, 'mentionRate')).toBe(2)
    expect(brandPosition(list, 'ranking')).toBe(2)
    // 竞品没有曝光分数、或未配置竞品时没有可比对象，不给名次。
    expect(brandPosition(list, 'exposure')).toBeNull()
    const alone = withBrandEntry({ metrics, competitors: [], subjectTrends }, '优联科技')
    expect(brandPosition(alone, 'mentionRate')).toBeNull()
    // 未合成时（旧行为）真实契约下找不到本品牌。
    expect(brandPosition(competitors, 'mentionRate')).toBeNull()
  })
  it('无品牌名时取主体序列名称，再退回占位；没有序列时 subjectId 为空', () => {
    expect(withBrandEntry({ metrics, competitors, subjectTrends }, '')[0]!.name).toBe(
      '优联科技（配置名）',
    )
    const bare = withBrandEntry({ metrics, competitors: [], subjectTrends: [] }, '')
    expect(bare).toHaveLength(1)
    expect(bare[0]).toMatchObject({ subjectId: '', name: '我的品牌', isBrand: true })
  })
  it('已含 isBrand 项时原样返回，不重复', () => {
    const existing = [...competitors, brand]
    const list = withBrandEntry({ metrics, competitors: existing, subjectTrends }, '优联科技')
    expect(list).toBe(existing)
    expect(list.filter((item) => item.isBrand)).toHaveLength(1)
  })
})

describe('趋势图序列', () => {
  const ratio = (numerator: number, denominator: number) => ({
    numerator,
    denominator,
    value: denominator ? numerator / denominator : null,
  })
  const ranking = (value: number | null) => ({ value, numerator: 0, denominator: 0, unavailableReason: null })
  const exposure = competitor('x', true, 0, 0, 40).exposure
  const trendPoint = (date: string, n: number, d: number, rank: number | null, score: number) => ({
    date,
    brandMentionRate: ratio(n, d),
    shareOfVoice: ratio(0, d),
    averageRanking: ranking(rank),
    exposure: { ...exposure, value: score },
    sampleCount: d,
  })
  const view = {
    trend: [
      trendPoint('2026-10-05', 1, 4, 2, 30),
      trendPoint('2026-10-06', 0, 0, null, 0),
      trendPoint('2026-10-07', 3, 6, 3, 50),
    ],
    subjectTrends: [
      {
        subjectId: 's-ulink',
        name: '优联科技',
        isBrand: true,
        points: [
          {
            date: '2026-10-05',
            mentionRate: ratio(1, 4),
            averageRanking: ranking(2),
            sampleCount: 4,
          },
          {
            date: '2026-10-07',
            mentionRate: ratio(3, 6),
            averageRanking: ranking(3),
            sampleCount: 6,
          },
        ],
      },
      {
        subjectId: 's-wuhan',
        name: '武汉中仪',
        isBrand: false,
        points: [
          {
            date: '2026-10-07',
            mentionRate: ratio(6, 6),
            averageRanking: ranking(1),
            sampleCount: 6,
          },
        ],
      },
    ],
  }
  it('x 轴为 trend[] 全部日期，竞品按日期对齐，缺日为 null', () => {
    const data = trendChartData(view, 'mentionRate', '优联科技')
    expect(data.dates).toEqual(['2026-10-05', '2026-10-06', '2026-10-07'])
    expect(data.series.map((item) => [item.name, item.isBrand])).toEqual([
      ['优联科技', true],
      ['武汉中仪', false],
    ])
    expect(data.series[0]!.values).toEqual([25, null, 50])
    expect(data.series[1]!.values).toEqual([null, null, 100])
    expect(trendChartData(view, 'ranking', '优联科技').series[1]!.values).toEqual([null, null, 1])
  })
  it('曝光效果分数只画本品牌（取 trend[]）', () => {
    const data = trendChartData(view, 'exposure', '优联科技')
    expect(data.series).toHaveLength(1)
    expect(data.series[0]!.values).toEqual([30, 0, 50])
  })
})

describe('分组环比 groupDelta', () => {
  const diffs = (mention: unknown, ranking: unknown, exposure: unknown) =>
    ({
      previousPercentagePointDifference: mention,
      previousAverageRankingDifference: ranking,
      previousExposureDifference: exposure,
    }) as Parameters<typeof groupDelta>[0]
  it('三项指标分别读取后端差值，变好/变差与 kpiDelta 一致（排名越低越好）', () => {
    const group = diffs(-2.78, -0.42, 3.5)
    expect(groupDelta(group, 'mentionRate')).toEqual({ value: -2.78, flat: false, improved: false })
    expect(groupDelta(group, 'ranking')).toEqual({ value: -0.42, flat: false, improved: true })
    expect(groupDelta(group, 'exposure')).toEqual({ value: 3.5, flat: false, improved: true })
    const worse = diffs(1.25, 0.8, -4.2)
    expect(groupDelta(worse, 'mentionRate')?.improved).toBe(true)
    expect(groupDelta(worse, 'ranking')?.improved).toBe(false)
    expect(groupDelta(worse, 'exposure')?.improved).toBe(false)
    expect(groupDelta(diffs(null, 1, null), 'ranking')).toEqual(kpiDelta(6, 5, true))
  })
  it('差值为 0 为持平，null/缺失为不可比（显示「-」），字符串数字可解析', () => {
    expect(groupDelta(diffs(0, 0, 1e-12), 'mentionRate')).toEqual({
      value: 0,
      flat: true,
      improved: false,
    })
    expect(groupDelta(diffs(0, 0, 1e-12), 'ranking')?.flat).toBe(true)
    expect(groupDelta(diffs(0, 0, 1e-12), 'exposure')?.flat).toBe(true)
    expect(groupDelta(diffs(null, null, null), 'mentionRate')).toBeNull()
    expect(groupDelta(diffs(null, undefined, ''), 'ranking')).toBeNull()
    expect(groupDelta(diffs(null, undefined, ''), 'exposure')).toBeNull()
    expect(groupDelta(diffs('1.5', null, null), 'mentionRate')?.value).toBe(1.5)
  })
  it('胶囊文案：绝对值两位小数，提及率带 %（百分点）', () => {
    expect(formatDelta(groupDelta(diffs(-2.78, null, null), 'mentionRate'), 'mentionRate')).toBe(
      '2.78%',
    )
    expect(formatDelta(groupDelta(diffs(null, -0.4, null), 'ranking'), 'ranking')).toBe('0.40')
    expect(formatDelta(groupDelta(diffs(null, null, 3.456), 'exposure'), 'exposure')).toBe('3.46')
    expect(formatDelta(groupDelta(diffs(null, null, null), 'exposure'), 'exposure')).toBe('-')
  })
})

describe('名次变化 rankChange', () => {
  it('上升 / 下降 / 持平 / 新 / 无字段', () => {
    expect(rankChange(2, 4, true)).toEqual({ dir: 'up', n: 2 })
    expect(rankChange(3, 2, true)).toEqual({ dir: 'down', n: 1 })
    expect(rankChange(1, 1, true)).toBe('same')
    expect(rankChange(5, null, true)).toBe('new')
    expect(rankChange(5, undefined, true)).toBe('new')
    expect(rankChange(5, 3, false)).toBeNull()
    expect(rankChange(5, null, false)).toBeNull()
  })
  it('字符串数字可解析；当前名次不可用时不显示', () => {
    expect(rankChange('2', '3', true)).toEqual({ dir: 'up', n: 1 })
    expect(rankChange(null, 3, true)).toBeNull()
  })
})

describe('引用榜单辅助', () => {
  it('查看全部 query 只继承预设与模型，默认预设不写入', () => {
    expect(citationsLinkQuery('domains', { preset: '14d', engines: [] })).toEqual({
      tab: 'domains',
    })
    expect(
      citationsLinkQuery('articles', { preset: '30d', engines: ['chatgpt', 'gemini'] }),
    ).toEqual({
      tab: 'articles',
      range: '30d',
      engine: 'chatgpt,gemini',
    })
    const query = citationsLinkQuery('articles', { preset: '7d', engines: ['deepseek'] })
    const back = filtersFromQuery(query)
    expect(back.preset).toBe('7d')
    expect(back.engines).toEqual(['deepseek'])
  })
  it('文章标题为空时回退 URL，悬停提示含完整标题与 URL', () => {
    const url = 'https://sohu.com/a/1'
    expect(articleTitle({ title: '管道检测指南', url })).toEqual({
      label: '管道检测指南',
      hint: `管道检测指南\n${url}`,
    })
    expect(articleTitle({ title: null, url })).toEqual({ label: url, hint: url })
    expect(articleTitle({ title: '   ', url })).toEqual({ label: url, hint: url })
  })
  it('空状态区分没有合格回答与没有外部引用', () => {
    expect(citationEmptyText(undefined)).toBe('所选范围内没有合格回答')
    expect(citationEmptyText({ eligibleAnswers: 0, citationEvents: 0 })).toBe(
      '所选范围内没有合格回答',
    )
    expect(citationEmptyText({ eligibleAnswers: '12', citationEvents: 0 })).toBe(
      '合格回答中没有外部引用',
    )
  })
})

describe('引用来源页 query', () => {
  it('tab 缺省或非法回到 domains，数组取首项', () => {
    expect(citationTabFromQuery({})).toBe('domains')
    expect(citationTabFromQuery({ tab: 'articles' })).toBe('articles')
    expect(citationTabFromQuery({ tab: 'domains' })).toBe('domains')
    expect(citationTabFromQuery({ tab: 'urls' })).toBe('domains')
    expect(citationTabFromQuery({ tab: ['articles', 'domains'] })).toBe('articles')
    expect(citationTabFromQuery({ tab: null })).toBe('domains')
  })
  it('只读取时间预设与模型，丢弃分组/竞品/标签与非法预设', () => {
    expect(
      citationFiltersFromQuery({
        range: '30d',
        engine: 'chatgpt,gemini',
        group: 'g1',
        competitor: 'c1',
        tag: 't1',
      }),
    ).toEqual({
      preset: '30d',
      engines: ['chatgpt', 'gemini'],
      groupIds: [],
      competitorIds: [],
      tags: [],
    })
    expect(citationFiltersFromQuery({ range: '1y' }).preset).toBe('14d')
  })
  it('tab 与 query 往返一致；返回概览只保留预设与模型', () => {
    const filters = citationFiltersFromQuery({ range: '7d', engine: 'deepseek' })
    const query = citationsLinkQuery('articles', filters)
    expect(citationTabFromQuery(query)).toBe('articles')
    expect(citationFiltersFromQuery(query)).toEqual(filters)
    expect(overviewQueryFromCitations(filters)).toEqual({ range: '7d', engine: 'deepseek' })
    expect(overviewQueryFromCitations({ preset: '14d', engines: [] })).toEqual({})
  })
  it('sameQuery 判断规范化 query 是否已在路由上', () => {
    expect(sameQuery({ tab: 'domains' }, { tab: 'domains' })).toBe(true)
    expect(sameQuery({ tab: 'domains' }, { tab: ['domains'] })).toBe(true)
    expect(sameQuery({ tab: 'domains' }, {})).toBe(false)
    expect(sameQuery({ tab: 'domains' }, { tab: 'domains', group: 'g1' })).toBe(false)
    expect(sameQuery({ tab: 'domains', range: '7d' }, { range: '7d', tab: 'domains' })).toBe(true)
    expect(sameQuery({ tab: 'domains' }, { tab: 'domains', range: undefined })).toBe(true)
  })
})

describe('顺序分页页码条 visiblePageItems', () => {
  it('首末页与当前页前后各一页，不连续处为 gap', () => {
    expect(visiblePageItems(0, 0)).toEqual([])
    expect(visiblePageItems(1, 0)).toEqual([0])
    expect(visiblePageItems(3, 0)).toEqual([0, 1, 2])
    expect(visiblePageItems(10, 0)).toEqual([0, 1, 'gap', 9])
    expect(visiblePageItems(10, 5)).toEqual([0, 'gap', 4, 5, 6, 'gap', 9])
    expect(visiblePageItems(10, 9)).toEqual([0, 'gap', 8, 9])
  })
})

describe('顶部七格 KPI', () => {
  const ratio = (value: number | null) => ({ numerator: 0, denominator: 0, value })
  const metrics = (over: Record<string, unknown> = {}) =>
    ({
      brandMentionRate: ratio(0.4),
      firstPositionRate: ratio('0.158' as unknown as number),
      topThreeRate: ratio(0.261),
      averageRanking: { value: 1.8 },
      exposure: { value: 50, positionScore: { total: 0, count: 0, value: 0.299 } },
      eligibleChecks: '437',
      ...over,
    }) as unknown as Schema<'BrandDashboardMetrics'>

  it('健康度 = 0.8 曝光 + 0.2 口碑；口碑缺失只用曝光；曝光缺失为空', () => {
    expect(compositeHealth(50, 75)).toEqual({ value: 55, withReputation: true })
    expect(compositeHealth(50, null)).toEqual({ value: 50, withReputation: false })
    expect(compositeHealth(null, 75)).toEqual({ value: null, withReputation: false })
  })
  it('等级阈值按取整后判定', () => {
    expect(healthLevel(79.5)).toBe('excellent')
    expect(healthLevel(79.4)).toBe('good')
    expect(healthLevel(55)).toBe('fair')
    expect(healthLevel(49.6)).toBe('fair')
    expect(healthLevel(35)).toBe('risk')
    expect(healthLevel(34.4)).toBe('high_risk')
    expect(healthLevel(null)).toBeNull()
  })
  it('kpiSnapshot 统一为百分数 / 分数，字符串数字可解析，旧 API 缺字段为空', () => {
    const snap = kpiSnapshot(metrics(), 77.1)
    expect(snap.values.health).toBeCloseTo(0.8 * 50 + 0.2 * 77.1)
    expect(snap.values.conversations).toBe(437)
    expect(snap.values.mentionRate).toBeCloseTo(40)
    expect(snap.values.firstRate).toBeCloseTo(15.8)
    expect(snap.values.topThreeRate).toBeCloseTo(26.1)
    expect(snap.values.positionScore).toBeCloseTo(29.9)
    expect(snap.values.sentiment).toBe(77.1)
    expect(snap.healthWithReputation).toBe(true)
    const stale = kpiSnapshot(
      metrics({ firstPositionRate: undefined, topThreeRate: undefined }),
      null,
    )
    expect(stale.values.firstRate).toBeNull()
    expect(stale.values.topThreeRate).toBeNull()
    expect(stale.values.health).toBe(50)
    expect(kpiSnapshot(null, null).values.conversations).toBeNull()
  })
  it('环比：健康度只在同口径时比较；口碑上期不可用时不参与', () => {
    const current = kpiSnapshot(metrics(), 80)
    const previousWith = kpiSnapshot(metrics({ eligibleChecks: 400 }), 70)
    const deltas = kpiDeltas(current, previousWith)
    expect(deltas.health?.value).toBeCloseTo(2)
    expect(deltas.conversations?.value).toBe(37)
    expect(deltas.sentiment?.improved).toBe(true)
    expect(kpiDeltas(current, kpiSnapshot(metrics(), null)).health).toBeNull()
    expect(kpiDeltas(current, null).mentionRate).toBeNull()
    const comparison = { unavailableReason: 'INSUFFICIENT_SAMPLE', previous: { health: 60 } }
    expect(previousReputationHealth(comparison as never)).toBeNull()
    expect(previousReputationHealth({ ...comparison, unavailableReason: null } as never)).toBe(60)
  })
  it('格式化：百分比 1 位、健康度取整、计数千分位', () => {
    expect(formatKpi(15.83, 'percent')).toBe('15.8%')
    expect(formatKpi(55.4, 'score', 'health')).toBe('55')
    expect(formatKpi(29.94, 'score', 'positionScore')).toBe('29.9')
    expect(formatKpi(12345, 'count')).toBe('12,345')
    expect(formatKpi(null, 'count')).toBe('—')
    expect(formatKpiDelta(kpiDelta(15.8, 13.1), 'percent')).toBe('2.7%')
    expect(formatKpiDelta(kpiDelta(400, 437), 'count')).toBe('37')
  })
})

describe('旧渠道 / 设备深链', () => {
  it('旧 URL 的 collectionScope / device 被忽略，规范 query 与引用来源链接不带它们，请求固定全渠道', () => {
    const filters = filtersFromQuery({ collectionScope: 'web', device: 'android', engine: 'doubao' })
    expect(filters).toEqual({ preset: '14d', engines: ['doubao'], groupIds: [], competitorIds: [], tags: [] })
    const params = buildParams(buildWindow('7d'), filters, [])
    expect(params.collectionScope).toBe('all')
    expect('device' in params).toBe(false)
    expect(filtersToQuery(filters)).toEqual({ engine: 'doubao' })
    expect(citationsLinkQuery('domains', filters)).toEqual({ tab: 'domains', engine: 'doubao' })
    expect(citationFiltersFromQuery({ device: 'desktop', collectionScope: 'app' })).toEqual(
      filtersFromQuery({}),
    )
    expect(overviewQueryFromCitations(citationFiltersFromQuery({ device: 'android', range: '7d' }))).toEqual({
      range: '7d',
    })
  })
})
