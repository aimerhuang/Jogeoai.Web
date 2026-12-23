import { readFileSync } from 'node:fs'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { ApiError } from '../src/utils/request'
import { buildWindows } from '../src/views/Insights/logic'
import {
  buildDetailParams,
  buildRecordsParams,
  clearReputationScope,
  filtersFromQuery as answerFiltersFromQuery,
  filtersToQuery as answerFiltersToQuery,
  hasReputationScope,
  reputationScopeDetail,
} from '../src/views/ModelAnswer/logic'
import {
  analyticsCaptureMode,
  buildReputationParams,
  classifyFailure,
  comparisonLine,
  EMPTY_REPUTATION_FILTERS,
  FACTOR_CARDS,
  factorTags,
  polarityAnswers,
  filtersFromQuery,
  filtersToQuery,
  healthPrecise,
  healthText,
  parsePlatformKey,
  percentText,
  platformLabels,
  platformOptions,
  rangeValueText,
  reputationWindow,
  resolveDates,
  roundHalfAway,
  SENTIMENT_META,
  sharePercents,
  sortQuestions,
  termTier,
  termTooltip,
  toAnswerQuery,
  trendPoints,
  type ReputationComparison,
  type ReputationQuestion,
  type ReputationScore,
  type ReputationTerm,
} from '../src/views/Reputation/logic'

const TZ = 'Asia/Shanghai'
// 当地 2026-10-30 10:00
const NOW = new Date('2026-10-30T02:00:00Z')

const ratio = (numerator: number, denominator: number) => ({
  numerator,
  denominator,
  value: denominator ? numerator / denominator : null,
})
function score(
  positive: number,
  neutral: number,
  negative: number,
  extra: Partial<ReputationScore> = {},
): ReputationScore {
  const classified = positive + neutral + negative
  return {
    positive,
    neutral,
    negative,
    classified,
    positiveRate: ratio(positive, classified),
    neutralRate: ratio(neutral, classified),
    negativeRate: ratio(negative, classified),
    displayPercents: classified
      ? {
          positive: Math.round((positive / classified) * 1000) / 10,
          neutral: Math.round((neutral / classified) * 1000) / 10,
          negative: Math.round((negative / classified) * 1000) / 10,
        }
      : null,
    health: classified ? (positive * 100 + neutral * 50) / classified : null,
    level: null,
    lowSample: classified > 0 && classified < 3,
    unknown: 0,
    pending: 0,
    failed: 0,
    mentioned: classified,
    coverage: ratio(classified, classified),
    partialCoverage: false,
    unavailableReason: classified ? null : 'NO_MENTIONED_ANSWERS',
    ...extra,
  }
}

describe('筛选 ↔ URL', () => {
  it('默认值不写入，范围 / 当日 / 问题 / 模型往返一致', () => {
    expect(filtersToQuery(EMPTY_REPUTATION_FILTERS)).toEqual({})
    const filters = {
      view: 'range' as const,
      range: { from: '2026-10-01', to: '2026-10-15' },
      day: '',
      promptIds: ['p1', 'p2'],
      engines: ['doubao', 'chatgpt'],
    }
    const query = filtersToQuery(filters)
    expect(query).toEqual({
      from: '2026-10-01',
      to: '2026-10-15',
      prompt: 'p1,p2',
      engine: 'doubao,chatgpt',
    })
    expect(filtersFromQuery(query)).toEqual(filters)
    expect(filtersFromQuery({ engine: ['doubao', 'qwen,doubao', ' '] }).engines).toEqual(['doubao', 'qwen'])
    const day = { ...EMPTY_REPUTATION_FILTERS, view: 'day' as const, day: '2026-10-28' }
    expect(filtersToQuery(day)).toEqual({ view: 'day', day: '2026-10-28' })
    expect(filtersFromQuery(filtersToQuery(day))).toEqual(day)
    expect(filtersToQuery({ ...EMPTY_REPUTATION_FILTERS, range: { preset: '30d' } })).toEqual({
      range: '30d',
    })
  })
  it('无效日期、超过 366 天、未知预设和格式错误的旧平台键回退默认', () => {
    expect(filtersFromQuery({ from: '2026-13-01', to: '2026-10-01' }).range).toEqual({
      preset: '7d',
    })
    expect(filtersFromQuery({ from: '2024-01-01', to: '2026-10-01' }).range).toEqual({
      preset: '7d',
    })
    expect(filtersFromQuery({ range: '90d' }).range).toEqual({ preset: '7d' })
    expect(filtersFromQuery({ platform: 'doubao' }).engines).toEqual([])
    expect(filtersFromQuery({ platform: 'a||b' }).engines).toEqual([])
    expect(filtersFromQuery({ view: 'day', day: 'yesterday' }).day).toBe('')
    expect(filtersFromQuery({ day: '2026-10-28' }).day).toBe('')
  })
  it('旧链接：platform=provider|engine|mode 取其中的模型；collectionScope、device 被忽略并从规范 query 移除', () => {
    const legacy = filtersFromQuery({
      platform: 'doubao_api|doubao|api',
      collectionScope: 'web',
      device: 'android',
      range: '30d',
    })
    expect(legacy).toEqual({ ...EMPTY_REPUTATION_FILTERS, range: { preset: '30d' }, engines: ['doubao'] })
    expect(filtersToQuery(legacy)).toEqual({ range: '30d', engine: 'doubao' })
    expect(filtersFromQuery({ collectionScope: 'app', device: 'desktop' })).toEqual(EMPTY_REPUTATION_FILTERS)
  })
})

describe('当地整天窗口', () => {
  it('近 7 天恰好 7 个当地日期（含今天），窗口为当地 0 点边界', () => {
    const dates = resolveDates(EMPTY_REPUTATION_FILTERS, TZ, NOW)
    expect(dates).toEqual({ from: '2026-10-24', to: '2026-10-30' })
    const window = reputationWindow(dates, TZ)
    expect(window).toMatchObject({
      from: '2026-10-23T16:00:00.000Z',
      to: '2026-10-30T16:00:00.000Z',
      days: 7,
      timeZone: TZ,
    })
  })
  it('当日数据默认今天，未来日期回落到今天；自定义原样', () => {
    const day = { ...EMPTY_REPUTATION_FILTERS, view: 'day' as const }
    expect(resolveDates(day, TZ, NOW)).toEqual({ from: '2026-10-30', to: '2026-10-30' })
    expect(resolveDates({ ...day, day: '2026-11-02' }, TZ, NOW).from).toBe('2026-10-30')
    expect(resolveDates({ ...day, day: '2026-10-27' }, TZ, NOW).to).toBe('2026-10-27')
    expect(
      resolveDates(
        { ...EMPTY_REPUTATION_FILTERS, range: { from: '2026-09-01', to: '2026-09-03' } },
        TZ,
        NOW,
      ),
    ).toEqual({ from: '2026-09-01', to: '2026-09-03' })
  })
  it('与回答记录页自定义范围的换算一致（下钻可复用快照）', () => {
    const dates = { from: '2026-10-24', to: '2026-10-30' }
    expect(reputationWindow(dates, TZ)).toEqual(buildWindows(dates, TZ).current)
  })
  it('请求参数：固定全渠道口径，模型多选只下发 engine（不带 provider / captureMode），问题多选', () => {
    const window = reputationWindow({ from: '2026-10-30', to: '2026-10-30' }, TZ)
    const params = buildReputationParams(
      { view: 'day', promptIds: ['p1'], engines: ['doubao', 'qwen'] },
      window,
    )
    expect(params).toEqual({
      from: window.from,
      to: window.to,
      timeZone: TZ,
      view: 'day',
      collectionScope: 'all',
      promptId: ['p1'],
      engine: ['doubao', 'qwen'],
    })
    expect(params).not.toHaveProperty('provider')
    expect(params).not.toHaveProperty('captureMode')
    expect(buildReputationParams({ view: 'range', promptIds: [], engines: [] }, window)).toEqual({
      from: window.from,
      to: window.to,
      timeZone: TZ,
      view: 'range',
      collectionScope: 'all',
    })
  })
})

describe('平台', () => {
  const target = (provider: string, engine: string, captureMode: string, enabled = true) => ({
    provider,
    engine,
    captureMode,
    displayName: engine,
    enabled,
  })
  it('目标的 consumer_web 换算为分析口径 scraped，停用目标不列，响应平台补充', () => {
    expect(analyticsCaptureMode('consumer_web')).toBe('scraped')
    expect(analyticsCaptureMode('api')).toBe('api')
    const options = platformOptions(
      [
        target('cloro', 'chatgpt', 'scraped'),
        target('cloro', 'copilot', 'scraped', false),
        target('doubao_api', 'doubao', 'api'),
        target('domestic_collector', 'deepseek', 'consumer_web'),
        target('domestic_collector', 'deepseek', 'consumer_web'),
      ],
      [
        {
          platformKey: 'domestic_collector|doubao|scraped',
          provider: 'domestic_collector',
          engine: 'doubao',
          captureMode: 'scraped',
          displayName: 'doubao',
        },
        {
          platformKey: 'doubao_api|doubao|api',
          provider: 'doubao_api',
          engine: 'doubao',
          captureMode: 'api',
          displayName: 'doubao',
        },
      ],
    )
    expect(options.map((item) => item.key)).toEqual([
      'cloro|chatgpt|scraped',
      'doubao_api|doubao|api',
      'domestic_collector|deepseek|scraped',
      'domestic_collector|doubao|scraped',
    ])
  })
  it('同一模型多平台时按采集方式追加「· 官方接口」/「· App」/「· 其他」，仍重名再附序号；不显示接入方代码；单平台不加后缀', () => {
    const labels = platformLabels([
      {
        key: 'doubao_api|doubao|api',
        provider: 'doubao_api',
        engine: 'doubao',
        captureMode: 'api',
        displayName: '豆包',
      },
      {
        key: 'app_collector|doubao|app',
        provider: 'app_collector',
        engine: 'doubao',
        captureMode: 'app',
        displayName: 'doubao',
      },
      {
        key: 'domestic_collector|doubao|scraped',
        provider: 'domestic_collector',
        engine: 'doubao',
        captureMode: 'scraped',
        displayName: 'doubao',
      },
      {
        key: 'cloro|chatgpt|scraped',
        provider: 'cloro',
        engine: 'chatgpt',
        captureMode: 'scraped',
        displayName: 'chatgpt',
      },
      {
        key: 'deepseek_api|deepseek|api',
        provider: 'deepseek_api',
        engine: 'deepseek',
        captureMode: 'api',
        displayName: 'deepseek',
      },
      {
        key: 'packy_x|deepseek|api',
        provider: 'packy_x',
        engine: 'deepseek',
        captureMode: 'api',
        displayName: 'deepseek',
      },
    ])
    expect(labels.get('doubao_api|doubao|api')).toBe('豆包 · 官方接口')
    expect(labels.get('app_collector|doubao|app')).toBe('豆包 · App')
    expect(labels.get('domestic_collector|doubao|scraped')).toBe('豆包 · 其他')
    expect(labels.get('cloro|chatgpt|scraped')).toBe('ChatGPT')
    expect(labels.get('deepseek_api|deepseek|api')).toBe('DeepSeek · 官方接口 1')
    expect(labels.get('packy_x|deepseek|api')).toBe('DeepSeek · 官方接口 2')
    for (const label of labels.values())
      expect(label).not.toMatch(/doubao_api|app_collector|domestic_collector|cloro|deepseek_api|packy_x|API|网页/)
    // 只按 App 采集方式（无 captureMode）也识别为 App。
    expect(
      platformLabels([
        { key: 'a', provider: 'app_collector', engine: 'kimi', captureMode: '', displayName: 'kimi' },
        { key: 'b', provider: 'kimi_api', engine: 'kimi', captureMode: 'api', displayName: 'kimi' },
      ]),
    ).toEqual(new Map([['a', 'Kimi · App'], ['b', 'Kimi · 官方接口']]))
  })
  it('平台键解析', () => {
    expect(parsePlatformKey('cloro|chatgpt|scraped')).toEqual({
      key: 'cloro|chatgpt|scraped',
      provider: 'cloro',
      engine: 'chatgpt',
      captureMode: 'scraped',
    })
    expect(parsePlatformKey('cloro|chatgpt')).toBeNull()
    expect(parsePlatformKey(undefined)).toBeNull()
  })
})

describe('显示：同一 0–100 刻度，只取整与取 API 占比', () => {
  it('四舍五入远离零，与后端等级判定一致', () => {
    expect(roundHalfAway(62.5)).toBe(63)
    expect(roundHalfAway(-0.5)).toBe(-1)
    expect(roundHalfAway(64.4999999)).toBe(64)
    expect(roundHalfAway(0.05, 1)).toBe(0.1)
    expect(roundHalfAway(-0.04, 1)).toBe(0)
    expect(Object.is(roundHalfAway(-0.04, 1), -0)).toBe(false)
  })
  it('健康度整数 / tooltip 1 位小数，空值为「—」而不是 0', () => {
    expect(healthText({ health: 62.5 })).toBe('63')
    expect(healthText({ health: '78.04' })).toBe('78')
    expect(healthText({ health: null })).toBe('—')
    expect(healthPrecise({ health: 62.45 })).toBe('62.5')
    expect(percentText(33.35)).toBe('33.4%')
    expect(percentText(null)).toBe('—')
  })
  it('三项占比直接取 displayPercents（后端已补差），样本为 0 时为 null', () => {
    expect(
      sharePercents({ displayPercents: { positive: 33.4, neutral: '33.3', negative: 33.3 } }),
    ).toEqual({ positive: 33.4, neutral: 33.3, negative: 33.3 })
    expect(sharePercents(score(0, 0, 0))).toBeNull()
  })
  it('标题值为范围整体值（KPI 同值），不是末日值', () => {
    const overall = score(5, 2, 1)
    expect(rangeValueText(overall, 'health')).toBe('75 分')
    expect(rangeValueText(overall, 'negative')).toBe('12.5%')
    expect(rangeValueText(score(0, 0, 0), 'health')).toBe('—')
  })
})

describe('环比', () => {
  const base: ReputationComparison = {
    previousFrom: '',
    previousTo: '',
    previous: score(3, 1, 1),
    healthDifference: 3.4,
    positiveRatePointDifference: 2.06,
    negativeRatePointDifference: 2.06,
    unavailableReason: null,
  }
  it('健康度整数分差、正 / 负面百分点差；负面上升为变差', () => {
    expect(comparisonLine(base, 'health')).toEqual({
      available: true,
      text: '较上期 +3 分',
      improved: true,
      direction: 'up',
    })
    expect(comparisonLine(base, 'positive').text).toBe('较上期 +2.1 个百分点')
    expect(comparisonLine(base, 'negative')).toMatchObject({ improved: false, direction: 'up' })
    expect(
      comparisonLine({ ...base, negativeRatePointDifference: -1.25 }, 'negative'),
    ).toMatchObject({ text: '较上期 -1.3 个百分点', improved: true, direction: 'down' })
    expect(comparisonLine({ ...base, healthDifference: 0.2 }, 'health')).toMatchObject({
      text: '较上期持平',
      direction: null,
    })
  })
  it('前期样本不足显示「对比数据不足」及原因，不显示 0 或箭头', () => {
    const line = comparisonLine(
      {
        ...base,
        previous: score(1, 1, 0),
        healthDifference: null,
        unavailableReason: 'INSUFFICIENT_SAMPLE',
      },
      'health',
    )
    expect(line.available).toBe(false)
    expect(line.direction).toBeNull()
    expect(line.text).toContain('对比数据不足')
    expect(line.text).toContain('2 条')
    expect(
      comparisonLine({ ...base, unavailableReason: 'NO_CURRENT_SAMPLE' }, 'positive').text,
    ).toBe('本期暂无样本，无法对比')
  })
})

describe('趋势', () => {
  it('无样本日期为 null（断线）并标「无样本」，占比 = 未舍入比率 × 100', () => {
    const points = [
      { date: '2026-10-28', score: score(2, 1, 1) },
      { date: '2026-10-29', score: score(0, 0, 0) },
      { date: '2026-10-30', score: score(1, 0, 2) },
    ]
    expect(trendPoints(points, 'health').map((p) => p.value)).toEqual([62.5, null, 33.3])
    expect(trendPoints(points, 'negative')).toEqual([
      { date: '2026-10-28', value: 25, detail: '1/4 条' },
      { date: '2026-10-29', value: null, detail: '无样本' },
      { date: '2026-10-30', value: 66.7, detail: '2/3 条' },
    ])
  })
})

describe('监测问题排名', () => {
  const question = (promptId: string, s: ReputationScore): ReputationQuestion => ({
    promptId,
    promptText: promptId,
    score: s,
  })
  const list = [
    question('a', score(8, 2, 0)), // 90, 10 条
    question('b', score(1, 1, 0)), // 75, 样本不足
    question('c', score(2, 2, 2)), // 50, 6 条
    question('d', score(1, 0, 1)), // 50, 2 条，样本不足
    question('e', score(4, 4, 4)), // 50, 12 条
    question('f', score(0, 0, 4)), // 0, 4 条
  ]
  it('默认风险优先：健康度升序，同值按总条数降序，样本不足置后', () => {
    expect(sortQuestions(list, 'health').map((q) => q.promptId)).toEqual([
      'f',
      'e',
      'c',
      'a',
      'd',
      'b',
    ])
  })
  it('按负面数 / 总条数降序，样本不足仍置后', () => {
    expect(sortQuestions(list, 'negative').map((q) => q.promptId)).toEqual([
      'e',
      'f',
      'c',
      'a',
      'd',
      'b',
    ])
    expect(sortQuestions(list, 'total').map((q) => q.promptId)).toEqual([
      'e',
      'a',
      'c',
      'f',
      'b',
      'd',
    ])
  })
})

describe('印象词', () => {
  it('字号按贡献回答数分档 0–4', () => {
    expect(termTier(10, 10)).toBe(4)
    expect(termTier(1, 10)).toBe(0)
    expect(termTier(5, 10)).toBe(2)
    expect(termTier(0, 0)).toBe(0)
  })
  it('情感因子三栏顺序为正向、中性、负向', () => {
    expect(FACTOR_CARDS.map((card) => card.polarity)).toEqual(['positive', 'neutral', 'negative'])
  })
  it('栏内首位实心，按该极性回答数接近最大值的加粗', () => {
    const term = (key: string, negative: number, positive = 0) =>
      ({
        term: key,
        termKey: key,
        dominantPolarity: 'negative',
        answerCount: negative + positive,
        occurrences: negative + positive,
        positiveAnswers: positive,
        neutralAnswers: 0,
        negativeAnswers: negative,
      }) as ReputationTerm
    // 「贵」总回答数最高，但强调只看负面回答数。
    const tags = factorTags([term('慢', 10), term('卡', 7), term('贵', 1, 20)], 'negative')
    expect(tags.map((tag) => [tag.term.termKey, tag.lead, tag.strong])).toEqual([
      ['慢', true, true],
      ['卡', false, true],
      ['贵', false, false],
    ])
    expect(factorTags([], 'positive')).toEqual([])
  })
})

describe('下钻到大模型回答记录', () => {
  const context = {
    dates: { from: '2026-10-24', to: '2026-10-30' },
    promptIds: [] as string[],
    engines: [] as string[],
    snapshotToken: 'rep-snap-1',
    expiresAt: '2026-10-30T02:15:00Z',
    now: NOW,
  }
  it('只收窄情感 / 印象词时携带同一快照令牌', () => {
    const query = toAnswerQuery({ origin: '负面回答', sentiment: 'negative' }, context)
    expect(query).toEqual({
      from: '2026-10-24',
      to: '2026-10-30',
      collectionScope: 'all',
      sentiment: 'negative',
      origin: '品牌口碑 · 负面回答',
      snapshotToken: 'rep-snap-1',
    })
    expect(toAnswerQuery({ origin: '词', term: '性价比高' }, context).snapshotToken).toBe(
      'rep-snap-1',
    )
  })
  it('按平台 / 问题 / 日期收窄会生成子快照（带父快照，不带令牌）；令牌过期两者都不带', () => {
    const platform = toAnswerQuery(
      { origin: '豆包 · 官方接口', platform: 'doubao_api|doubao|api' },
      context,
    )
    expect(platform).toMatchObject({
      collectionScope: 'all',
      engine: 'doubao',
      provider: 'doubao_api',
      captureMode: 'api',
      parentSnapshotToken: 'rep-snap-1',
    })
    expect(platform.snapshotToken).toBeUndefined()
    expect(toAnswerQuery({ origin: 'q', promptId: 'p1' }, context)).toMatchObject({
      parentSnapshotToken: 'rep-snap-1',
    })
    expect(toAnswerQuery({ origin: 'q', promptId: 'p1' }, context).snapshotToken).toBeUndefined()
    expect(
      toAnswerQuery({ origin: 't', date: '2026-10-28', sentiment: 'positive' }, context),
    ).toMatchObject({ from: '2026-10-28', to: '2026-10-28', sentiment: 'positive' })
    expect(
      toAnswerQuery({ origin: 't', date: '2026-10-28' }, context).snapshotToken,
    ).toBeUndefined()
    const expired = toAnswerQuery(
      { origin: 'x', platform: 'doubao_api|doubao|api', sentiment: 'neutral' },
      { ...context, now: new Date('2026-10-30T03:00:00Z') },
    )
    expect(expired.snapshotToken).toBeUndefined()
    expect(expired.parentSnapshotToken).toBeUndefined()
  })
  it('卡片下钻保留平台的 provider / captureMode，回答记录列表据此收窄，「来自」说明按采集方式描述', () => {
    const query = toAnswerQuery(
      { origin: '豆包 · App', platform: 'app_collector|doubao|app', sentiment: 'negative' },
      { ...context, engines: ['doubao', 'qwen'] },
    )
    expect(query).toMatchObject({
      engine: 'doubao',
      provider: 'app_collector',
      captureMode: 'app',
      parentSnapshotToken: 'rep-snap-1',
    })
    const { filters } = answerFiltersFromQuery(query as Record<string, unknown>)
    expect(filters).toMatchObject({
      engines: ['doubao'],
      provider: 'app_collector',
      captureMode: 'app',
      collectionScope: 'all',
      parentSnapshotToken: 'rep-snap-1',
    })
    expect(answerFiltersToQuery(filters)).toMatchObject({ provider: 'app_collector', captureMode: 'app' })
    const records = buildRecordsParams(filters, buildWindows(filters.range, TZ).current)
    expect(records).toMatchObject({
      collectionScope: 'all',
      engine: ['doubao'],
      provider: ['app_collector'],
      captureMode: ['app'],
    })
    expect(reputationScopeDetail(filters)).toContain('平台：豆包（App）')
    expect(reputationScopeDetail(filters)).not.toContain('app_collector')
  })
  it('页面已按同一模型 / 问题 / 当日筛选时，同范围的非平台下钻复用令牌并带上页面模型', () => {
    const narrowed = {
      ...context,
      dates: { from: '2026-10-30', to: '2026-10-30' },
      promptIds: ['p1'],
      engines: ['doubao', 'qwen'],
    }
    const query = toAnswerQuery(
      {
        origin: '热力图',
        promptId: 'p1',
        date: '2026-10-30',
        sentiment: 'negative',
      },
      narrowed,
    )
    expect(query.snapshotToken).toBe('rep-snap-1')
    expect(query.parentSnapshotToken).toBeUndefined()
    expect(query.promptId).toEqual(['p1'])
    expect(query.engine).toEqual(['doubao', 'qwen'])
    expect(query).not.toHaveProperty('provider')
    expect(query).not.toHaveProperty('captureMode')
    // 同一格子下钻到卡片平台仍生成子快照。
    const cell = toAnswerQuery(
      { origin: '热力图', promptId: 'p1', date: '2026-10-30', platform: 'doubao_api|doubao|api' },
      narrowed,
    )
    expect(cell.snapshotToken).toBeUndefined()
    expect(cell.parentSnapshotToken).toBe('rep-snap-1')
    expect(cell.engine).toBe('doubao')
  })
  it('回答记录页解析下钻 query，请求参数与口碑页快照的显式筛选一致', () => {
    const narrowed = {
      ...context,
      promptIds: ['p2', 'p1'],
      engines: ['doubao'],
    }
    const query = toAnswerQuery({ origin: '印象词「好用」', term: '好用' }, narrowed)
    const { filters } = answerFiltersFromQuery(query as Record<string, unknown>)
    expect(filters).toMatchObject({
      engines: ['doubao'],
      provider: '',
      captureMode: '',
      collectionScope: 'all',
      promptIds: ['p2', 'p1'],
      term: '好用',
      sentiment: '',
      origin: '品牌口碑 · 印象词「好用」',
      snapshotToken: 'rep-snap-1',
      range: { from: '2026-10-24', to: '2026-10-30' },
    })
    expect(hasReputationScope(filters)).toBe(true)
    const window = buildWindows(filters.range, TZ).current
    const reputation = buildReputationParams(
      { view: 'range', promptIds: narrowed.promptIds, engines: narrowed.engines },
      reputationWindow(narrowed.dates, TZ),
    )
    const records = buildRecordsParams(filters, window, { snapshotToken: filters.snapshotToken })
    for (const key of [
      'from',
      'to',
      'timeZone',
      'collectionScope',
      'provider',
      'engine',
      'captureMode',
      'promptId',
    ] as const)
      expect(records[key]).toEqual(reputation[key])
    expect(records).toMatchObject({ term: '好用', snapshotToken: 'rep-snap-1' })
    const cleared = clearReputationScope(filters)
    expect(hasReputationScope(cleared)).toBe(false)
    expect(cleared.engines).toEqual(['doubao'])
    expect(cleared.snapshotToken).toBe('')
  })
  it('非法 sentiment 与超长 term 不发给后端', () => {
    const { filters } = answerFiltersFromQuery({ sentiment: 'angry', term: 'x'.repeat(65) })
    expect(filters.sentiment).toBe('')
    expect(filters.term).toBe('')
  })
  it('情感因子按栏极性下钻：term + termPolarity 透传到列表与详情，仍复用同一快照', () => {
    const query = toAnswerQuery(
      { origin: '情感因子（负面）「价格偏高」', term: '价格偏高', termPolarity: 'negative' },
      context,
    )
    expect(query).toMatchObject({
      term: '价格偏高',
      termPolarity: 'negative',
      snapshotToken: 'rep-snap-1',
      origin: '品牌口碑 · 情感因子（负面）「价格偏高」',
    })
    expect(query.sentiment).toBeUndefined()
    // 没有 term 时不带词极性（后端单独收到 termPolarity 返回 400）。
    expect(
      toAnswerQuery({ origin: 'x', termPolarity: 'negative' }, context).termPolarity,
    ).toBeUndefined()

    const { filters } = answerFiltersFromQuery(query as Record<string, unknown>)
    expect(filters).toMatchObject({ term: '价格偏高', termPolarity: 'negative' })
    expect(reputationScopeDetail(filters)).toContain('印象词：价格偏高（以负面出现）')
    expect(answerFiltersToQuery(filters)).toMatchObject({
      term: '价格偏高',
      termPolarity: 'negative',
    })
    const window = buildWindows(filters.range, TZ).current
    expect(buildRecordsParams(filters, window)).toMatchObject({
      term: '价格偏高',
      termPolarity: 'negative',
    })
    expect(buildDetailParams(filters, 'rep-snap-1')).toMatchObject({
      term: '价格偏高',
      termPolarity: 'negative',
    })
    expect(clearReputationScope(filters).termPolarity).toBe('')
  })
  it('非法词极性或缺少 term 时丢弃词极性', () => {
    expect(
      answerFiltersFromQuery({ term: '价格偏高', termPolarity: 'mixed' }).filters.termPolarity,
    ).toBe('')
    expect(answerFiltersFromQuery({ termPolarity: 'negative' }).filters.termPolarity).toBe('')
    expect(
      answerFiltersFromQuery({ term: 'x'.repeat(65), termPolarity: 'negative' }).filters
        .termPolarity,
    ).toBe('')
  })
})

describe('情感因子计数与回答列表夹具同口径', () => {
  // 夹具在模块加载时按「当地 10:00 回推 daysAgo 天」生成采集时间，窗口是滚动的 30×24 小时：
  // 真实时钟在当地 10:00 前后，第 30 天的记录会进出窗口，改变「续航一般」的主导极性。
  // 固定时钟（先于夹具的动态导入）到当地 14:00，使每条记录与窗口边界的关系确定；只替换 Date，不影响定时器。
  beforeAll(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-12-03T06:00:00Z'))
  })
  afterAll(() => {
    vi.useRealTimers()
  })
  type Fixture = {
    status: number
    body: {
      meta: { snapshotToken: string }
      termGroups: Record<'positive' | 'neutral' | 'negative', ReputationTerm[]>
      totalCount: number
      error?: { code: string }
    }
  }
  async function fixtures() {
    const reputation = await import('./reputation-fixture.mjs')
    const answers = await import('./answer-records-fixture.mjs')
    const now = Date.now()
    const window = {
      from: new Date(now - 30 * 86_400_000).toISOString(),
      to: new Date(now).toISOString(),
      timeZone: TZ,
    }
    const url = new URL('http://fixture.test/sites/brand-a/analytics/reputation')
    for (const [key, value] of Object.entries(window)) url.searchParams.set(key, value)
    const summary = reputation.handleReputation<Fixture['body']>('GET', url.pathname, url, {
      records: answers.answerRecordList(),
    })!
    const records = (extra: Record<string, string>): Fixture =>
      answers.answerRecords<Fixture['body']>(
        new URLSearchParams({
          ...window,
          snapshotToken: summary.body.meta.snapshotToken,
          limit: '100',
          ...extra,
        }),
      )
    return { summary, records }
  }

  it('每个因子显示的该极性回答数 = 同一快照 records?term=X&termPolarity=P 的 totalCount', async () => {
    const { summary, records } = await fixtures()
    expect(summary.status).toBe(200)
    const groups = summary.body.termGroups
    const factors = FACTOR_CARDS.flatMap((card) =>
      (groups[card.polarity] ?? []).map((term) => ({ term, polarity: card.polarity })),
    )
    expect(factors.length).toBeGreaterThan(0)
    // 夹具里「续航一般」主要以负面出现、也以中性出现：按栏下钻须少于只按 term 的条数。
    const battery = factors.find(({ term }) => term.termKey === '续航一般')!
    expect(battery.polarity).toBe('negative')
    expect(polarityAnswers(battery.term, 'negative')).toBeGreaterThan(0)
    expect(polarityAnswers(battery.term, 'negative')).toBeLessThan(Number(battery.term.answerCount))
    for (const { term, polarity } of factors) {
      const page = records({ term: term.termKey, termPolarity: polarity })
      expect(page.status).toBe(200)
      expect(page.body.totalCount, `${term.termKey}/${polarity}`).toBe(
        polarityAnswers(term, polarity),
      )
      expect(records({ term: term.termKey }).body.totalCount).toBe(Number(term.answerCount))
    }
    const price = factors.find(({ term }) => term.termKey === '价格偏高')!
    expect(price.polarity).toBe('negative')
    // 词极性与回答整体判定相互独立：整体正面的回答里「价格偏高」以负面出现。
    expect(
      records({ term: '价格偏高', termPolarity: 'negative', sentiment: 'positive' }).body
        .totalCount,
    ).toBeGreaterThan(0)
    expect(termTooltip(price.term, 'negative')).toContain(
      `点击查看以负面出现的 ${polarityAnswers(price.term, 'negative')} 条回答`,
    )
  })

  it('termPolarity 单独传或取值非法返回 400 INVALID_FILTER', async () => {
    const { records } = await fixtures()
    const extras: Record<string, string>[] = [
      { termPolarity: 'negative' },
      { term: '价格偏高', termPolarity: 'mixed' },
    ]
    for (const extra of extras) {
      const page = records(extra)
      expect(page.status).toBe(400)
      expect(page.body.error?.code).toBe('INVALID_FILTER')
    }
  })
})

describe('错误与情感判定展示', () => {
  it('503 未迁移、旧版后端 404、409 过期分别识别', () => {
    expect(classifyFailure(new ApiError('未迁移', 503, 'REPUTATION_SCHEMA_NOT_MIGRATED'))).toBe(
      'not_migrated',
    )
    expect(classifyFailure(new ApiError('x', 404, 'HTTP_404'))).toBe('unsupported')
    expect(classifyFailure(new ApiError('x', 404, 'RESOURCE_NOT_FOUND'))).toBe('error')
    expect(classifyFailure(new ApiError('x', 409, 'SNAPSHOT_EXPIRED'))).toBe('expired')
    expect(classifyFailure(new ApiError('x', 503, 'HTTP_503'))).toBe('error')
    expect(classifyFailure(new Error('x'))).toBe('error')
  })
  it('pending 状态显示「判定中」，正 / 中 / 负文案不变', () => {
    expect(SENTIMENT_META.pending.label).toBe('判定中')
    expect(SENTIMENT_META.negative.label).toBe('负面')
    expect(Object.values(SENTIMENT_META).some((meta) => meta.label === '待判定')).toBe(false)
  })
})

describe('洞察口碑卡与独立口碑页', () => {
  it('保留精确窗口、多个模型与标签，旧渠道参数被忽略（固定全渠道），午夜边界下钻始终在父快照内', () => {
    const from = '2026-11-03T12:30:00.000Z'
    const to = '2026-11-10T12:30:00.000Z'
    const filters = filtersFromQuery({
      from: '2026-11-03', to: '2026-11-10', windowStart: from, windowEnd: to,
      collectionScope: 'web', engine: ['gemini', 'chatgpt'], tag: ['出海,零售'], snapshotToken: 'current',
    })
    expect(filtersFromQuery(filtersToQuery(filters))).toEqual(filters)
    expect(filters.engines).toEqual([])
    expect(filtersToQuery(filters)).not.toHaveProperty('collectionScope')
    const days = { from: '2026-11-03', to: '2026-11-10' }
    const window = reputationWindow(days, 'UTC')
    expect(buildReputationParams(filters, window)).toMatchObject({
      from, to, collectionScope: 'all', engine: ['gemini', 'chatgpt'], tag: ['出海,零售'],
    })
    const drill = toAnswerQuery({ date: '2026-11-03', origin: '趋势' }, {
      dates: days, timeZone: 'UTC', insight: filters.insight,
      promptIds: [], engines: [], snapshotToken: 'current', expiresAt: '2099-01-01T00:00:00Z',
    })
    const answer = answerFiltersFromQuery(drill).filters
    expect(drill.parentSnapshotToken).toBe('current')
    expect(buildRecordsParams(answer, window)).toMatchObject({
      from, to: '2026-11-04T00:00:00.000Z', engine: ['gemini', 'chatgpt'],
      tag: ['出海,零售'], collectionScope: 'all',
    })
  })
})

describe('口碑页区块标题', () => {
  const read = (path: string) => readFileSync(new URL(`../src/${path}`, import.meta.url), 'utf8')
  it('以「模型」称呼对比、热力、分线与当日分布区块', () => {
    expect(read('views/Reputation/components/PlatformCompare.vue')).toContain('AI 模型口碑对比')
    expect(read('views/Reputation/components/ReputationHeatmap.vue')).toContain('监测问题 × 模型口碑热力')
    const trend = read('views/Reputation/components/SentimentTrend.vue')
    expect(trend).toContain('各模型分线')
    expect(trend).toContain('当日各模型情感分布')
  })
})
