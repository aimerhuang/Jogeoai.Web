import { readFileSync } from 'node:fs'
import { beforeAll, describe, expect, it } from 'vitest'
import { parse } from '@vue/compiler-sfc'
import { brandChangedSinceLastPage } from '@/composables/brandScope'
import { routes } from '@/router/routes'
import { createMemoryHistory, createRouter } from 'vue-router'
import type { MonitoringRecordPage, PromptMatrix } from '@/api/platformContract'
import {
  buildRecordsParams,
  filtersFromQuery as answerFiltersFromQuery,
} from '@/views/ModelAnswer/logic'
import { answerRecordList, answerRecords } from './answer-records-fixture.mjs'
import { promptMatrix } from './prompt-matrix-fixture.mjs'
import {
  buildInsightsParams,
  buildWindows,
  customRangeError,
  customWindow,
  EMPTY_FILTERS,
  filtersFromQuery,
  filtersToQuery,
  formatRangeLabel,
  mergePromptIds,
  rangeDates,
  type InsightsFilters,
} from '@/views/Insights/logic'
import {
  answerLink,
  cellDisplay,
  dayValue,
  formatRank,
  pageSlice,
  platformLabel,
  rankTone,
  scoreTone,
  cellInFocus,
  selectedSummary,
  selectSummary,
  summaryCards,
  type MatrixCell,
  type MatrixDay,
  type MatrixPlatform,
  withoutEmptyColumns,
} from '@/views/Insights/matrix'

describe('筛选 ↔ query', () => {
  it('默认值不写入，列表逗号分隔并去重', () => {
    expect(filtersToQuery(EMPTY_FILTERS)).toEqual({})
    const filters: InsightsFilters = {
      range: { preset: '7d' },
      promptIds: ['p1', 'p2'],
      groupIds: ['g1'],
      engines: ['chatgpt'],
      tags: ['品牌词'],
    }
    const query = filtersToQuery(filters)
    expect(query).toEqual({
      range: '7d',
      prompt: 'p1,p2',
      group: 'g1',
      engine: 'chatgpt',
      tag: '品牌词',
    })
    expect(filtersFromQuery(query)).toEqual(filters)
    expect(filtersFromQuery({ prompt: 'p1,p1,,p2' }).promptIds).toEqual(['p1', 'p2'])
    expect(filtersFromQuery({ range: 'bogus' }).range).toEqual({ preset: '30d' })
  })
  it('旧深链的渠道 / 设备参数被忽略：筛选、规范 query 与请求都不带', () => {
    const filters = filtersFromQuery({
      collectionScope: 'web',
      device: 'android',
      provider: 'doubao_api',
      engine: 'doubao',
    })
    expect(filters).toEqual({ ...EMPTY_FILTERS, engines: ['doubao'] })
    expect(filtersToQuery(filters)).toEqual({ engine: 'doubao' })
    const params = buildInsightsParams(customWindow('2026-09-08', '2026-10-10', 'UTC'), filters, [])
    for (const key of ['collectionScope', 'device', 'provider'])
      expect(params).not.toHaveProperty(key)
  })
  it('自定义区间写入 from/to，优先于 range', () => {
    const filters = { ...EMPTY_FILTERS, range: { from: '2026-09-08', to: '2026-10-10' } }
    expect(filtersToQuery(filters)).toEqual({ from: '2026-09-08', to: '2026-10-10' })
    expect(filtersFromQuery({ from: '2026-09-08', to: '2026-10-10', range: '7d' }).range).toEqual({
      from: '2026-09-08',
      to: '2026-10-10',
    })
  })
  it('无效或超过 366 天的自定义区间回退', () => {
    expect(customRangeError('2026-10-10', '2026-10-10')).toBeNull()
    expect(customRangeError('2025-10-11', '2026-10-11')).toBeNull() // 366 天
    expect(customRangeError('2025-10-10', '2026-10-11')).toBe('时间范围不能超过 366 天')
    expect(customRangeError('2026-10-10', '2026-10-09')).toBe('结束日期不能早于开始日期')
    expect(customRangeError('2026-02-30', '2026-03-01')).toBe('日期格式无效')
    expect(customRangeError('2026-9-8', '2026-10-10')).toBe('日期格式无效')
    expect(filtersFromQuery({ from: '2025-10-10', to: '2026-10-11', range: '90d' }).range).toEqual({
      preset: '90d',
    })
    expect(filtersFromQuery({ from: '2026-10-10', to: '2026-10-01' }).range).toEqual({
      preset: '30d',
    })
    expect(filtersFromQuery({ from: '2026-10-10' }).range).toEqual({ preset: '30d' })
  })
})

describe('窗口', () => {
  it('自定义区间按品牌时区换算为当地 0 点到次日 0 点', () => {
    const window = customWindow('2026-09-08', '2026-10-10', 'Asia/Shanghai')
    expect(window).toEqual({
      from: '2026-09-07T16:00:00.000Z',
      to: '2026-10-10T16:00:00.000Z',
      days: 33,
      timeZone: 'Asia/Shanghai',
    })
    // 夏令时切换日按当地 0 点，不是固定 24 小时。
    const dst = customWindow('2026-03-08', '2026-03-08', 'America/New_York')
    expect(dst.from).toBe('2026-03-08T05:00:00.000Z')
    expect(dst.to).toBe('2026-03-09T04:00:00.000Z')
  })
  it('上一窗口为紧邻其前的等长区间', () => {
    const custom = buildWindows({ from: '2026-09-08', to: '2026-10-10' }, 'Asia/Shanghai')
    expect(custom.previous).toEqual({
      from: '2026-08-05T16:00:00.000Z',
      to: '2026-09-07T16:00:00.000Z',
      days: 33,
      timeZone: 'Asia/Shanghai',
    })
    expect(custom.previous.to).toBe(custom.current.from)
    const now = new Date('2026-10-16T02:00:00Z')
    const preset = buildWindows({ preset: '30d' }, 'Asia/Shanghai', now)
    expect(preset.current.to).toBe(now.toISOString())
    expect(preset.current.from).toBe('2026-09-16T02:00:00.000Z')
    expect(preset.previous.to).toBe(preset.current.from)
    expect(preset.previous.from).toBe('2026-08-17T02:00:00.000Z')
  })
  it('按钮文案使用当地日期', () => {
    const now = new Date('2026-10-15T20:00:00Z') // 上海已是 10-16
    expect(rangeDates({ preset: '30d' }, 'Asia/Shanghai', now)).toEqual({
      from: '2026-09-16',
      to: '2026-10-16',
    })
    expect(formatRangeLabel('2026-09-08', '2026-10-10', 2026)).toBe('09/08–10/10')
    expect(formatRangeLabel('2025-12-20', '2026-01-10', 2026)).toBe('2025/12/20–2026/01/10')
  })
})

describe('请求参数', () => {
  const window = customWindow('2026-09-08', '2026-10-10', 'Asia/Shanghai')
  it('提问与分组展开取并集去重，空数组不发送键，不按竞品过滤', () => {
    expect(mergePromptIds(['p1', 'p2'], ['p2', 'p3'])).toEqual(['p1', 'p2', 'p3'])
    const base = buildInsightsParams(window, EMPTY_FILTERS, [])
    expect(Object.keys(base).sort()).toEqual(['aggregationMode', 'from', 'timeZone', 'to'])
    const query = buildInsightsParams(
      window,
      { ...EMPTY_FILTERS, engines: ['gemini'], tags: ['品牌词'] },
      ['p1'],
    )
    expect(query).toMatchObject({
      from: '2026-09-07T16:00:00.000Z',
      to: '2026-10-10T16:00:00.000Z',
      timeZone: 'Asia/Shanghai',
      aggregationMode: 'observed',
      engine: ['gemini'],
      tag: ['品牌词'],
      promptId: ['p1'],
    })
    expect(query.competitorId).toBeUndefined()
  })
  it('切换品牌后才丢弃 URL 中原品牌的 ID：首次进入、加载中与同品牌重建都保留', () => {
    expect(brandChangedSinceLastPage('')).toBe(false)
    expect(brandChangedSinceLastPage('brand-a')).toBe(false)
    expect(brandChangedSinceLastPage('brand-a')).toBe(false)
    expect(brandChangedSinceLastPage('')).toBe(false)
    expect(brandChangedSinceLastPage('brand-b')).toBe(true)
    expect(brandChangedSinceLastPage('brand-b')).toBe(false)
  })
})

// ---------- 矩阵 ----------

const platform = (over: Partial<MatrixPlatform> = {}): MatrixPlatform => ({
  platformKey: 'doubao',
  engine: 'doubao',
  displayName: '豆包',
  configured: true,
  ...over,
})
const day = (over: Partial<MatrixDay> = {}): MatrixDay => ({
  date: '2026-12-11',
  checkId: 'check-1',
  mentionState: 'mentioned',
  exposure: 61.7,
  ranking: 2,
  answerCount: 1,
  ...over,
})
const cell = (over: Partial<MatrixCell> = {}): MatrixCell => ({
  platformKey: 'doubao',
  state: 'mentioned',
  exposure: 61.7,
  ranking: 2,
  answerCount: 2,
  mentionedCount: 1,
  running: false,
  days: [day()],
  ...over,
})

describe('矩阵列：同一平台有多种历史来源', () => {
  const timeZone = 'Asia/Shanghai'
  let matrix: PromptMatrix
  beforeAll(() => {
    const now = Date.now()
    matrix = promptMatrix(
      new URLSearchParams({
        from: new Date(now - 30 * 86_400_000).toISOString(),
        to: new Date(now).toISOString(),
        timeZone,
      }),
      {
        records: answerRecordList(),
        prompts: [],
        groups: [],
        platforms: ['doubao', 'kimi', 'ernie'],
      },
    )
  })
  it('每个平台只有一列，列里不带渠道字段', () => {
    // 夹具里豆包的回答来自三种历史来源，否则本组用例不成立。
    const sources = (answerRecordList() as { engine: string; provider: string }[])
      .filter((record) => record.engine === 'doubao')
      .map((record) => record.provider)
    expect(new Set(sources).size).toBeGreaterThan(1)
    const keys = matrix.platforms.map((item) => item.platformKey)
    expect(new Set(keys).size).toBe(keys.length)
    expect(keys.filter((key) => key === 'doubao')).toHaveLength(1)
    for (const item of matrix.platforms)
      expect(Object.keys(item).sort()).toEqual([
        'configured',
        'displayName',
        'engine',
        'platformKey',
      ])
    // 已启用但没有回答的平台整列隐藏。
    expect(withoutEmptyColumns(matrix).platforms.map((item) => item.engine)).not.toContain('ernie')
  })
  it('格子某一天的回答数等于下钻列表的 totalCount，下钻只按平台、日期和问题收窄', () => {
    const { platforms, rows } = withoutEmptyColumns(matrix)
    let checked = 0
    for (const row of rows)
      row.cells.forEach((item, index) => {
        // 首尾两天可能被滚动窗口截断，下钻按当地整天取数，只核对窗口内完整的日期。
        for (const entry of item.days) {
          const start = customWindow(entry.date, entry.date, timeZone)
          if (Date.parse(start.from) < Date.now() - 30 * 86_400_000) continue
          const target = answerLink(platforms[index]!, row.promptId, entry)
          const { query } = target as { query: Record<string, unknown> }
          expect(Object.keys(query).sort()).toEqual([
            'checkId',
            'engine',
            'from',
            'origin',
            'promptId',
            'to',
          ])
          const { filters } = answerFiltersFromQuery(query)
          const params = buildRecordsParams(filters, buildWindows(filters.range, timeZone).current)
          const search = new URLSearchParams()
          for (const [key, value] of Object.entries(params))
            for (const one of [value].flat()) search.append(key, String(one))
          const page = answerRecords<MonitoringRecordPage & { totalCount: number }>(search)
          expect(page.status).toBe(200)
          expect(
            page.body.totalCount,
            `${row.promptId}/${platforms[index]!.engine}/${entry.date}`,
          ).toBe(Number(entry.answerCount))
          checked++
        }
      })
    expect(checked).toBeGreaterThan(0)
  })
})

describe('隐藏空列', () => {
  it('所有行都没有回答且没有采集中的列被隐藏，单元格按列同步剔除', () => {
    const empty = { answerCount: 0, mentionedCount: 0, days: [], exposure: null, ranking: null }
    const qwen = platform({ platformKey: 'qwen', engine: 'qwen' })
    const kimi = platform({ platformKey: 'kimi', engine: 'kimi' })
    const view = {
      platforms: [platform(), qwen, kimi],
      rows: [
        {
          promptId: 'p1',
          promptText: 'A',
          groupId: null,
          groupName: null,
          cells: [
            cell(),
            cell({ ...empty, state: 'no_data' }),
            cell({ ...empty, state: 'no_data' }),
          ],
        },
        {
          promptId: 'p2',
          promptText: 'B',
          groupId: null,
          groupName: null,
          cells: [
            cell({ ...empty, state: 'no_data' }),
            cell({ ...empty, state: 'no_data' }),
            cell({ ...empty, state: 'running', running: true }),
          ],
        },
      ],
    }
    const result = withoutEmptyColumns(view)
    expect(result.platforms.map((item) => item.engine)).toEqual(['doubao', 'kimi'])
    expect(result.hiddenCount).toBe(1)
    // 有一行有回答就保留整列，其余行仍显示「暂无回答」。
    expect(result.rows[1]!.cells.map((item) => item.state)).toEqual(['no_data', 'running'])
    expect(view.platforms).toHaveLength(3)
  })
})

describe('矩阵单元格', () => {
  it('曝光分模式取范围均值并按 0–39 / 40–69 / 70–100 分档', () => {
    expect(cellDisplay(cell(), 'score')).toEqual({
      kind: 'value',
      text: '62',
      tone: 'warn',
      clickable: true,
    })
    expect([
      scoreTone(0),
      scoreTone(39.9),
      scoreTone(40),
      scoreTone(69),
      scoreTone(70),
      scoreTone(100),
    ]).toEqual(['bad', 'bad', 'warn', 'warn', 'good', 'good'])
    // 0 分是有效数值，不当作无数据。
    expect(cellDisplay(cell({ exposure: 0 }), 'score')).toMatchObject({
      kind: 'value',
      text: '0',
      tone: 'bad',
    })
  })
  it('排名模式显示平均名次，按第 1–3 / 4–6 / 7 位及以后分档', () => {
    expect(cellDisplay(cell({ ranking: 1.5 }), 'rank')).toMatchObject({
      text: '第1.5位',
      tone: 'good',
    })
    expect(cellDisplay(cell({ ranking: 4 }), 'rank')).toMatchObject({
      text: '第4位',
      tone: 'warn',
    })
    expect(cellDisplay(cell({ ranking: 8 }), 'rank')).toMatchObject({
      text: '第8位',
      tone: 'bad',
    })
    // 按显示的一位小数判断：3.04 显示「第3位」，仍属前三。
    expect([
      rankTone(1),
      rankTone(3.04),
      rankTone(3.1),
      rankTone(6),
      rankTone(6.1),
      rankTone(20),
    ]).toEqual(['good', 'good', 'warn', 'warn', 'bad', 'bad'])
    expect(formatRank(2.04)).toBe('第2位')
  })
  it('已提及但取不到数值（未配置竞品、缺少出现位置）显示「已提及」，不以 0 代替', () => {
    expect(cellDisplay(cell({ exposure: null }), 'score')).toMatchObject({
      kind: 'unscored',
      text: '已提及',
    })
    expect(cellDisplay(cell({ ranking: null }), 'rank')).toMatchObject({
      kind: 'unscored',
      text: '已提及',
    })
  })
  it('未提及、分析中可点击；采集中、暂无回答、未配置不可点击', () => {
    expect(cellDisplay(cell({ state: 'not_mentioned' }), 'score')).toMatchObject({
      text: '未提及',
      clickable: true,
    })
    expect(cellDisplay(cell({ state: 'pending' }), 'rank')).toMatchObject({
      text: '分析中',
      clickable: true,
    })
    const empty = { answerCount: 0, mentionedCount: 0, days: [], exposure: null, ranking: null }
    expect(cellDisplay(cell({ ...empty, state: 'running', running: true }), 'score')).toMatchObject(
      {
        text: '采集中',
        clickable: false,
      },
    )
    expect(cellDisplay(cell({ ...empty, state: 'no_data' }), 'score')).toMatchObject({
      text: '暂无回答',
      clickable: false,
    })
    expect(cellDisplay(cell({ ...empty, state: 'not_configured' }), 'rank')).toMatchObject({
      text: '未配置',
      clickable: false,
    })
  })
  it('逐日取值按当前模式', () => {
    expect(dayValue(day(), 'score')).toBe('62 分')
    expect(dayValue(day(), 'rank')).toBe('第2位')
    expect(dayValue(day({ mentionState: 'not_mentioned', ranking: null }), 'rank')).toBe('未提及')
    expect(dayValue(day({ mentionState: 'unknown' }), 'score')).toBe('分析中')
  })
})

describe('跳转回答记录', () => {
  it('锁定当天、这一列的模型、这一行的问题，并打开当天那条回答', () => {
    const target = answerLink(
      platform(),
      'prompt-1',
      day({ date: '2026-12-11', checkId: 'check-9' }),
    )
    expect(target).toMatchObject({ name: 'ModelAnswer' })
    const query = (target as { query: Record<string, unknown> }).query
    expect(query).toEqual({
      engine: 'doubao',
      from: '2026-12-11',
      to: '2026-12-11',
      promptId: ['prompt-1'],
      origin: '可见度分析',
      checkId: 'check-9',
    })
    // 回答记录按同一组 query 还原筛选与选中的回答。
    const parsed = answerFiltersFromQuery(query)
    expect(parsed.checkId).toBe('check-9')
    expect(parsed.filters).toMatchObject({
      engines: ['doubao'],
      range: { from: '2026-12-11', to: '2026-12-11' },
      promptIds: ['prompt-1'],
      origin: '可见度分析',
    })
    const router = createRouter({ history: createMemoryHistory(), routes })
    expect(router.resolve(target).path).toBe('/model-answer')
  })
})

describe('汇总与分页', () => {
  it('汇总卡分母为 0 时为空，不显示成 0', () => {
    const ratio = (value: number | null) => ({
      numerator: 0,
      denominator: value === null ? 0 : 10,
      value,
    })
    const cards = summaryCards({
      brandMentionRate: ratio(0.1667),
      firstPositionRate: ratio(null),
      exposure: { value: null, eligibilityReason: 'NO_COMPETITOR_BASELINE' } as never,
      averageRanking: { total: 3, count: 2, value: 1.5 },
      eligibleChecks: 12,
    })
    expect(cards.map((card) => [card.label, card.value])).toEqual([
      ['提及率', '16.7%'],
      ['首位率', null],
      ['曝光分', null],
      ['平均排名', '第1.5位'],
    ])
    expect(cards[0]!.number).toBeCloseTo(16.67)
    expect(cards.slice(1).map((card) => [card.key, card.number, card.bar])).toEqual([
      ['first', null, true],
      ['exposure', null, true],
      ['ranking', 1.5, false],
    ])
    expect(cards[0]!.format(8.24)).toBe('8.2%')
  })
  it('汇总卡联动矩阵：曝光分 / 排名切换指标，提及率 / 首位率突出显示并可再次点击取消', () => {
    const start = { mode: 'score', focus: null } as const
    expect(selectedSummary(start)).toBe('exposure')
    expect(selectSummary('ranking', start)).toEqual({ mode: 'rank', focus: null })
    const mention = selectSummary('mention', start)
    expect(mention).toEqual({ mode: 'score', focus: 'mention' })
    expect(selectedSummary(mention)).toBe('mention')
    expect(selectSummary('mention', mention)).toEqual({ mode: 'score', focus: null })
    const first = selectSummary('first', mention)
    expect(first).toEqual({ mode: 'rank', focus: 'first' })
    expect(selectSummary('first', first)).toEqual({ mode: 'rank', focus: null })
    expect(selectSummary('exposure', first)).toEqual({ mode: 'score', focus: null })
  })
  it('突出显示只看已提及的格子；首位按一位小数判断平均名次为第 1 位', () => {
    const cell = (state: string, ranking: number | null = null) => ({ state, ranking })
    expect(cellInFocus(cell('mentioned'), 'mention')).toBe(true)
    expect(cellInFocus(cell('not_mentioned'), 'mention')).toBe(false)
    expect(cellInFocus(cell('pending'), 'mention')).toBe(false)
    expect(cellInFocus(cell('mentioned', 1), 'first')).toBe(true)
    expect(cellInFocus(cell('mentioned', 1.04), 'first')).toBe(true)
    expect(cellInFocus(cell('mentioned', 1.06), 'first')).toBe(false)
    expect(cellInFocus(cell('mentioned', null), 'first')).toBe(false)
  })
  it('本地分页越界回到最后一页，空列表为 0 条', () => {
    const items = Array.from({ length: 45 }, (_, index) => index)
    expect(pageSlice(items, 2, 20)).toMatchObject({ page: 2, pages: 3, from: 41, to: 45 })
    expect(pageSlice(items, 9, 20)).toMatchObject({ page: 2 })
    expect(pageSlice([], 0, 20)).toMatchObject({ page: 0, pages: 1, from: 0, to: 0 })
  })
})

describe('可见度分析视图源码', () => {
  it('列名优先用接口的 displayName；没有名称或只是模型代码时按代码取名', () => {
    expect(platformLabel({ engine: 'qwen', displayName: '千问' })).toBe('千问')
    expect(platformLabel({ engine: 'chatgpt', displayName: 'chatgpt' })).toBe('ChatGPT')
    expect(platformLabel({ engine: 'doubao', displayName: ' ' })).toBe('豆包')
  })
  it('列标题只显示模型名', () => {
    const source = readFileSync(
      new URL('../src/views/Insights/components/VisibilityMatrix.vue', import.meta.url),
      'utf8',
    )
    expect(source).toContain('{{ platformLabel(platform) }}')
    expect(source).not.toMatch(/channel|captureMode|provider/)
  })
  const read = (path: string) =>
    readFileSync(new URL(`../src/views/Insights/${path}`, import.meta.url), 'utf8')
  it('index.vue 不直接发请求，只经 useInsights；数据只来自 prompt-matrix', () => {
    const source = read('index.vue')
    expect(source).not.toMatch(/analyticsApi|reputationApi|request\.get|axios/)
    expect(source).toMatch(/useInsights\(\)/)
    const composable = read('useInsights.ts')
    expect(composable).toMatch(/analyticsApi\.promptMatrix\(/)
    expect(composable).not.toMatch(/analyticsApi\.dashboard\(|reputationApi/)
  })
  it('所有 SFC 可解析且不含 Element Plus', () => {
    for (const file of [
      'index.vue',
      'components/InsightsFilterBar.vue',
      'components/DateRangePicker.vue',
      'components/VisibilityMatrix.vue',
      'components/SummaryCards.vue',
    ]) {
      const source = read(file)
      expect(source).not.toMatch(/element-plus|<el-/)
      expect(parse(source).errors).toEqual([])
    }
  })
})
