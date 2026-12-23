import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { parse } from '@vue/compiler-sfc'
import type { Schema } from '@/types'
import { brandChangedSinceLastPage } from '@/composables/brandScope'
import { routes } from '@/router/routes'
import {
  analysisStatusText,
  answerDisplayText,
  answerModeTag,
  answerUnavailableText,
  brandMentions,
  buildDetailParams,
  buildRecordsParams,
  capturedDay,
  citationDomain,
  citationTitle,
  durationLabel,
  EMPTY_FILTERS,
  effectiveEngines,
  engineChoices,
  engineSelection,
  exposureBreakdown,
  exposureLabel,
  exposureReason,
  filtersFromQuery,
  filtersToQuery,
  highlightTerms,
  listScoreLabel,
  mentionBadge,
  mentionBadgeClass,
  mentionCountLabel,
  normalizeSearch,
  PAGE_SIZE,
  pagePosition,
  qualityNotices,
  displaySearchQueries,
  searchQueryLabel,
  rankingLabel,
  rankingReason,
  reasonText,
  sameQuery,
  sourceCountLabel,
  totalPages,
  reputationScopeDetail,
  type AnswerFilters,
} from '@/views/ModelAnswer/logic'
import {
  collectionMethod,
  isAppRecord,
  isWebRecord,
  modelCategory,
} from '@/views/ModelAnswer/recordSources'

type Metrics = Schema<'CheckBrandMetrics'>
type Analysis = Schema<'CheckAnalysisView'>
type Mention = Schema<'MentionEvidenceView'>
type Quality = Schema<'ResultQualityView'>

const read = (path: string) => readFileSync(new URL(`../src/${path}`, import.meta.url), 'utf8')
const ratio = (numerator: number, denominator: number) => ({
  numerator,
  denominator,
  value: denominator ? numerator / denominator : null,
})
function metrics(
  exposure: number | string | null,
  ranking: number | null,
  reasons: { exposure?: string; ranking?: string } = {},
): Metrics {
  return {
    exposure: {
      value: exposure,
      scoreVersion: 'exposure-v2',
      eligibilityReason: reasons.exposure ?? null,
      mentionRateWeight: 0.4,
      positionWeight: 0.3,
      shareOfVoiceWeight: 0.2,
      ownCitationWeight: 0.1,
      brandMentionRate: ratio(1, 1),
      positionScore: { total: 1, count: 1, value: 1 },
      shareOfVoice: ratio(1, 2),
      ownExternalCitationRate: ratio(0, 1),
    },
    ranking: {
      value: ranking,
      numerator: ranking === null ? 0 : 1,
      denominator: ranking === null ? 0 : 1,
      unavailableReason: reasons.ranking ?? null,
      metricVersion: 'check-subject-first-offset-v1',
    },
  }
}
const mention = (matchedText: string, subjectType = 'brand', snippet = ''): Mention => ({
  extractorVersion: 'v1',
  matchBasis: 'name',
  matchedText,
  offsetEnd: 0,
  offsetStart: 0,
  snippet,
  subjectConfigVersion: 1,
  subjectId: 's-1',
  subjectType,
})
const analysis = (status: string, mentions: Mention[], configurationMissing = false): Analysis => ({
  analysisVersion: 1,
  checkId: 'c-1',
  configurationMissing,
  configurationOutdated: false,
  mentions,
  releaseId: 'r-1',
  status,
  subjectConfigVersion: 1,
})
const quality = (
  overrides: Partial<Quality> = {},
  citations: Partial<Quality['citations']> = {},
): Quality => ({
  answerAbsence: null,
  answerRedacted: false,
  answerTruncated: false,
  modelVersionProvided: true,
  schemaVersion: 1,
  citations: {
    availability: 'available',
    completeness: 'complete',
    filteredCount: null,
    invalidCount: null,
    reasons: [],
    receivedCount: 3,
    retainedCount: 3,
    truncatedCount: null,
    ...citations,
  },
  ...overrides,
})

const fullFilters: AnswerFilters = {
  ...EMPTY_FILTERS,
  engines: ['doubao'],
  range: { from: '2026-09-01', to: '2026-09-30' },
  mention: 'mentioned',
  search: '管道检测',
  tags: ['市政', '工业'],
  citedDomain: 'sohu.com',
}

describe('URL query ↔ 筛选', () => {
  it('完整筛选与 checkId 往返一致，tag 可重复', () => {
    const query = filtersToQuery(fullFilters, 'chk-1')
    expect(query).toEqual({
      engine: 'doubao',
      from: '2026-09-01',
      to: '2026-09-30',
      mention: 'mentioned',
      q: '管道检测',
      tag: ['市政', '工业'],
      citedDomain: 'sohu.com',
      checkId: 'chk-1',
    })
    expect(filtersFromQuery(query)).toEqual({ filters: fullFilters, checkId: 'chk-1' })
  })

  it('citedDomain：来自域名详情抽屉的链接解析为规范化主机，非法值丢弃，移除后不写入 query', () => {
    // 抽屉「查看回答记录」的跳转 query
    const fromDrawer = filtersFromQuery({
      citedDomain: 'B2bwiki.Baidu.com',
      from: '2026-10-09',
      to: '2026-10-23',
      engine: 'doubao',
    })
    expect(fromDrawer.filters).toEqual({
      ...EMPTY_FILTERS,
      engines: ['doubao'],
      range: { from: '2026-10-09', to: '2026-10-23' },
      citedDomain: 'b2bwiki.baidu.com',
    })
    for (const bad of ['bad host', 'localhost', 'javascript:alert(1)', '', 3])
      expect(filtersFromQuery({ citedDomain: bad }).filters.citedDomain).toBe('')
    expect(filtersFromQuery({ citedDomain: ['a.com', 'b.com'] }).filters.citedDomain).toBe('a.com')
    expect(EMPTY_FILTERS.citedDomain).toBe('')
    // 移除筛选标签 = citedDomain 置空：query 中不再出现该键，其他筛选保留
    const removed = filtersToQuery({ ...fromDrawer.filters, citedDomain: '' })
    expect(removed).toEqual({ engine: 'doubao', from: '2026-10-09', to: '2026-10-23' })
    expect(sameQuery(removed, filtersToQuery(fromDrawer.filters))).toBe(false)
  })

  it('默认值不写入；预设范围只写 range=；页码不在 query 中', () => {
    expect(filtersToQuery(EMPTY_FILTERS)).toEqual({})
    expect(filtersToQuery({ ...EMPTY_FILTERS, range: { preset: '7d' } })).toEqual({ range: '7d' })
    expect(Object.keys(filtersToQuery(fullFilters, 'chk'))).not.toContain('page')
  })

  it('非法取值回退：mention 只接受两种，q 截断 200 字，checkId 去空白', () => {
    const parsed = filtersFromQuery({
      mention: 'unknown',
      q: ` ${'x'.repeat(300)} `,
      tag: ['a', 'a', ''],
      checkId: ' chk-2 ',
      range: 'bogus',
    })
    expect(parsed.filters.mention).toBe('')
    expect(parsed.filters.search).toHaveLength(200)
    expect(parsed.filters.tags).toEqual(['a'])
    expect(parsed.filters.range).toEqual(EMPTY_FILTERS.range)
    expect(parsed.checkId).toBe('chk-2')
  })

  it('旧深链的 status、device 与非 all 的 collectionScope 被忽略：筛选、规范 query 与请求都不带', () => {
    const window = {
      from: '2026-09-01T00:00:00.000Z',
      to: '2026-10-01T00:00:00.000Z',
      days: 30,
      timeZone: 'Asia/Shanghai',
    }
    for (const status of ['failed', 'succeeded', ['pending', 'running']]) {
      const parsed = filtersFromQuery({ status, collectionScope: 'web', device: 'android', engine: 'doubao' })
      expect(parsed.filters).toEqual({ ...EMPTY_FILTERS, engines: ['doubao'], collectionScope: undefined })
      expect(filtersToQuery(parsed.filters)).toEqual({ engine: 'doubao' })
      const params = buildRecordsParams(parsed.filters, window)
      expect(params).not.toHaveProperty('status')
      expect(params).not.toHaveProperty('device')
      expect(params).not.toHaveProperty('collectionScope')
    }
    // 报表下钻链接带来的 all 口径原样透传。
    const drill = filtersFromQuery({ collectionScope: 'all', device: 'android', citedDomain: 'example.com' }).filters
    expect(drill.collectionScope).toBe('all')
    expect(filtersToQuery(drill)).toEqual({ citedDomain: 'example.com', collectionScope: 'all' })
    expect(buildRecordsParams(drill, window)).toMatchObject({ collectionScope: 'all', citedDomain: 'example.com' })
    expect(buildRecordsParams(drill, window)).not.toHaveProperty('device')
  })

  it('换品牌后丢弃 URL 中的 checkId（实体 ID），按名称的筛选保留', () => {
    const url = filtersToQuery(fullFilters, 'chk-1')
    expect(brandChangedSinceLastPage('brand-a')).toBe(false)
    const switched = brandChangedSinceLastPage('brand-b')
    expect(switched).toBe(true)
    const parsed = filtersFromQuery(url)
    const kept = filtersToQuery(parsed.filters, switched ? '' : parsed.checkId)
    expect(kept.checkId).toBeUndefined()
    expect(kept.engine).toBe('doubao')
    expect(kept.tag).toEqual(['市政', '工业'])
  })

  it('sameQuery 区分选中记录', () => {
    expect(sameQuery(filtersToQuery(fullFilters), filtersToQuery({ ...fullFilters }))).toBe(true)
    expect(sameQuery(filtersToQuery(fullFilters), filtersToQuery(fullFilters, 'x'))).toBe(false)
  })

  it('normalizeSearch 去空白、截断 200、非字符串为空', () => {
    expect(normalizeSearch('  管道 ')).toBe('管道')
    expect(normalizeSearch('a'.repeat(250))).toHaveLength(200)
    expect(normalizeSearch(undefined)).toBe('')
    expect(normalizeSearch(['x'])).toBe('')
  })
})

describe('请求参数', () => {
  const window = {
    from: '2026-09-01T00:00:00.000Z',
    to: '2026-10-01T00:00:00.000Z',
    days: 30,
    timeZone: 'Asia/Shanghai',
  }

  it('首页不带快照与游标，每页 20，engine 为所选模型数组', () => {
    expect(buildRecordsParams(fullFilters, window)).toEqual({
      from: window.from,
      to: window.to,
      timeZone: 'Asia/Shanghai',
      limit: PAGE_SIZE,
      engine: ['doubao'],
      mention: 'mentioned',
      search: '管道检测',
      tag: ['市政', '工业'],
      citedDomain: 'sohu.com',
    })
    expect(PAGE_SIZE).toBe(20)
  })

  it('翻页沿用同一快照与游标；空筛选不带可选键', () => {
    const params = buildRecordsParams(EMPTY_FILTERS, window, {
      snapshotToken: 'snap',
      cursor: 'c2',
    })
    expect(params).toEqual({
      from: window.from,
      to: window.to,
      timeZone: 'Asia/Shanghai',
      limit: 20,
      snapshotToken: 'snap',
      cursor: 'c2',
    })
  })

  it('详情只传 snapshotToken / search / mention / citedDomain', () => {
    expect(buildDetailParams(fullFilters, 'snap')).toEqual({
      snapshotToken: 'snap',
      search: '管道检测',
      mention: 'mentioned',
      citedDomain: 'sohu.com',
    })
    expect(buildDetailParams(EMPTY_FILTERS, 'snap')).toEqual({ snapshotToken: 'snap' })
  })
})

describe('分页', () => {
  it('总页数至少 1；总数缺失为 null', () => {
    expect(totalPages(null)).toBeNull()
    expect(totalPages(0)).toBe(1)
    expect(totalPages(20)).toBe(1)
    expect(totalPages(21)).toBe(2)
    expect(totalPages(45)).toBe(3)
  })
  it('页码文案：有总数显示「当前页 / 总页数」，否则只显示页码', () => {
    expect(pagePosition(0, 45)).toBe('1 / 3')
    expect(pagePosition(2, 45)).toBe('3 / 3')
    expect(pagePosition(0, 0)).toBe('1 / 1')
    expect(pagePosition(1, null)).toBe('第 2 页')
  })
})

describe('提及徽标', () => {
  it('采集失败优先于提及状态', () => {
    expect(mentionBadge('mentioned', 'failed')).toEqual({ label: '采集失败', tone: 'outline-red' })
    expect(mentionBadge(undefined, 'failed').label).toBe('采集失败')
  })
  it('四种提及状态与未知取值', () => {
    expect(mentionBadge('mentioned', 'succeeded')).toEqual({ label: '已提及', tone: 'green' })
    expect(mentionBadge('not_mentioned', 'succeeded')).toEqual({ label: '未提及', tone: 'red' })
    expect(mentionBadge('unknown', 'succeeded')).toEqual({ label: '待确认', tone: 'gray' })
    expect(mentionBadge('not_applicable', 'succeeded')).toEqual({ label: '无回答', tone: 'gray' })
    expect(mentionBadge('weird', 'running').label).toBe('待确认')
    expect(mentionBadge(undefined, undefined).label).toBe('待确认')
  })
  it('每种语气有不同的样式类', () => {
    const classes = (['green', 'red', 'gray', 'outline-red'] as const).map(mentionBadgeClass)
    expect(new Set(classes).size).toBe(4)
    expect(classes[0]).toContain('emerald')
    expect(classes[1]).toContain('rose')
    expect(classes[3]).toContain('border-rose')
  })
})

describe('指标格式化：不可用与 0 区分', () => {
  it('有值时四舍五入取整，字符串数值也接受', () => {
    const m = metrics(85.00000000000001, 1)
    expect(listScoreLabel(m)).toBe('85分')
    expect(exposureLabel(m)).toBe('85/100')
    expect(exposureReason(m)).toBeNull()
    expect(rankingLabel(m)).toBe('#1')
    expect(rankingReason(m)).toBeNull()
    expect(exposureLabel(metrics('72.4', 2))).toBe('72/100')
    expect(rankingLabel(metrics(0, 3))).toBe('#3')
  })
  it('曝光分数悬浮说明列出 v2 分项，分数不可用时没有说明', () => {
    expect(exposureBreakdown(metrics(80, 1))).toBe(
      '提及 40 + 名次 30（第 1 名）+ 声量 10（1/2 次）+ 自有引用 0 = 80',
    )
    expect(
      exposureBreakdown(metrics(null, null, { exposure: 'NO_COMPETITOR_BASELINE' })),
    ).toBeNull()
  })
  it('0 分显示 0 而不是「—」，且没有原因提示', () => {
    const zero = metrics(0, null, { ranking: 'BRAND_NOT_MENTIONED' })
    expect(listScoreLabel(zero)).toBe('0分')
    expect(exposureLabel(zero)).toBe('0/100')
    expect(exposureReason(zero)).toBeNull()
    expect(rankingLabel(zero)).toBe('—')
    expect(rankingReason(zero)).toBe('回答未提及本品牌')
  })
  it('null 时列表不显示分数，详情显示「—」并带原因', () => {
    const none = metrics(null, null, {
      exposure: 'NO_COMPETITOR_BASELINE',
      ranking: 'ANALYSIS_NOT_READY',
    })
    expect(listScoreLabel(none)).toBeNull()
    expect(exposureLabel(none)).toBe('—')
    expect(exposureReason(none)).toBe('未配置竞品，暂不计算曝光分数')
    expect(rankingReason(none)).toBe('分析尚未完成')
  })
  it('缺少 brandMetrics（旧接口）视为不可用', () => {
    expect(listScoreLabel(undefined)).toBeNull()
    expect(exposureLabel(null)).toBe('—')
    expect(exposureReason(null)).toBe('暂不可用')
    expect(rankingLabel(undefined)).toBe('—')
    expect(rankingReason(undefined)).toBe('暂不可用')
  })
})

describe('原因码文案', () => {
  it('覆盖设计约定的原因码，未知与空值为「暂不可用」', () => {
    expect(reasonText('BRAND_NOT_MENTIONED')).toBe('回答未提及本品牌')
    expect(reasonText('SUBJECT_ORDER_UNAVAILABLE')).toBe('缺少提及位置，无法排序')
    expect(reasonText('NO_COMPETITOR_BASELINE')).toBe('未配置竞品，暂不计算曝光分数')
    expect(reasonText('CHECK_NOT_SUCCEEDED')).toBe('本次采集没有可分析的回答')
    expect(reasonText('NO_ANSWER')).toBe('本次采集没有可分析的回答')
    expect(reasonText('ANALYSIS_NOT_READY')).toBe('分析尚未完成')
    expect(reasonText('CONFIGURATION_MISSING')).toBe('缺少品牌配置')
    expect(reasonText('SOMETHING_NEW')).toBe('暂不可用')
    expect(reasonText(null)).toBe('暂不可用')
    expect(reasonText(undefined)).toBe('暂不可用')
  })
})

describe('提及证据与高亮', () => {
  it('只在分析完成且有配置时返回本品牌证据；否则为 null（不是 0 条）', () => {
    const brand = mention('优联科技')
    const competitor = mention('武汉中仪', 'competitor')
    expect(brandMentions(analysis('completed', [brand, competitor]))).toEqual([brand])
    expect(brandMentions(analysis('completed', []))).toEqual([])
    expect(brandMentions(analysis('pending', [brand]))).toBeNull()
    expect(brandMentions(analysis('completed', [brand], true))).toBeNull()
    expect(brandMentions(null)).toBeNull()
    expect(mentionCountLabel(null)).toBe('—')
    expect(mentionCountLabel([])).toBe('0')
    expect(mentionCountLabel([brand])).toBe('1')
  })
  it('高亮词去空白、去重，按长度从长到短', () => {
    expect(
      highlightTerms([mention(' 优联 '), mention('优联科技'), mention('优联'), mention('  ')]),
    ).toEqual(['优联科技', '优联'])
    expect(highlightTerms(null)).toEqual([])
  })
})

describe('详情文案', () => {
  it('展示和复制保留原文中的段落与链接；旧接口回退到已保存正文', () => {
    const text = '用于历史分析的正文和长引用标题'
    const originalText = '## 建议\n\n- 查阅[设备说明](https://docs.example.test/guide)\n'
    expect(answerDisplayText({ text, originalText })).toBe(originalText)
    expect(answerDisplayText({ text, originalText: null })).toBe(text)
    expect(answerDisplayText({ text })).toBe(text)
    expect(answerDisplayText(null)).toBe('')
  })

  it('采集未成功或无正文的说明；可展示正文时为 null', () => {
    const base = { answerPresent: true, answer: { text: '正文' }, errorMessage: null }
    expect(answerUnavailableText({ ...base, status: 'failed', errorMessage: '上游超时' })).toBe(
      '上游超时',
    )
    expect(answerUnavailableText({ ...base, status: 'failed' })).toBe('本次采集失败。')
    expect(answerUnavailableText({ ...base, status: 'cancelled' })).toBe('本次采集已取消。')
    expect(answerUnavailableText({ ...base, status: 'running' })).toBe('采集尚未完成。')
    expect(answerUnavailableText({ ...base, status: 'succeeded', answerPresent: false })).toBe(
      '本次采集没有回答正文。',
    )
    expect(answerUnavailableText({ ...base, status: 'succeeded', answer: null })).toBe(
      '本次采集没有回答正文。',
    )
    // Google 未展示 AI 概览：质量说明已解释无回答，不再重复通用提示。
    expect(
      answerUnavailableText({
        ...base,
        status: 'succeeded',
        answerPresent: false,
        resultQuality: { answerAbsence: 'ai_overview_not_shown' } as never,
      }),
    ).toBeNull()
    // 豆包 API：空回答 / 安全过滤同样由质量说明解释，未知取值仍用通用提示。
    for (const answerAbsence of ['empty_answer', 'safety_filtered']) {
      expect(
        answerUnavailableText({
          ...base,
          status: 'succeeded',
          answerPresent: false,
          resultQuality: { answerAbsence } as never,
        }),
      ).toBeNull()
    }
    expect(
      answerUnavailableText({
        ...base,
        status: 'succeeded',
        answerPresent: false,
        resultQuality: { answerAbsence: 'something_new' } as never,
      }),
    ).toBe('本次采集没有回答正文。')
    expect(answerUnavailableText({ ...base, status: 'succeeded' })).toBeNull()
  })
  it('分析状态文案', () => {
    const ok = { status: 'succeeded', answerPresent: true }
    expect(analysisStatusText({ ...ok, analysis: analysis('completed', []) })).toBe('已完成')
    expect(analysisStatusText({ ...ok, analysis: analysis('failed', []) })).toBe('分析失败，待确认')
    expect(analysisStatusText({ ...ok, analysis: analysis('pending', []) })).toBe(
      '分析尚未完成，待确认',
    )
    expect(analysisStatusText({ ...ok, analysis: analysis('completed', [], true) })).toBe(
      '缺少可用品牌配置，待确认',
    )
    expect(analysisStatusText({ ...ok, analysis: null })).toBe('分析尚未完成，待确认')
    expect(analysisStatusText({ status: 'failed', answerPresent: false, analysis: null })).toBe(
      '无可分析回答，不适用',
    )
  })
  it('质量说明条：每种情况一条，引用部分保留时带未保存条数', () => {
    expect(qualityNotices(null)).toEqual([])
    expect(qualityNotices(quality())).toEqual([])
    expect(qualityNotices(quality({ answerAbsence: 'ai_overview_not_shown' }))).toEqual([
      'Google 搜索结果页未展示 AI 概览，本次没有回答正文。',
    ])
    expect(qualityNotices(quality({ answerAbsence: 'empty_answer' }))).toEqual([
      '模型返回了空回答，本次没有回答正文。',
    ])
    expect(qualityNotices(quality({ answerAbsence: 'safety_filtered' }))).toEqual([
      '回答触发平台内容安全过滤，本次没有回答正文。',
    ])
    expect(qualityNotices(quality({ answerAbsence: 'something_new' }))).toEqual([])
    expect(qualityNotices(quality({ answerTruncated: true, answerRedacted: true }))).toEqual([
      '回答正文在入库时被截断，以下只是保留的部分。',
      '回答正文经过安全替换，部分内容已被屏蔽。',
    ])
    expect(qualityNotices(quality({}, { completeness: 'partial', truncatedCount: 3 }))).toEqual([
      '引用资料只保留了部分条目，另有 3 条未保存。',
    ])
    expect(qualityNotices(quality({}, { completeness: 'partial', truncatedCount: null }))).toEqual([
      '引用资料只保留了部分条目。',
    ])
  })
  it('搜索资料摘要、搜索词缺失说明、引用标题与域名', () => {
    expect(searchQueryLabel('available', 2)).toBe('搜索词 2 个')
    expect(searchQueryLabel('empty', 0)).toBe('搜索词 0 个')
    expect(searchQueryLabel('not_exposed', 0)).toBe('平台未公开搜索词')
    expect(searchQueryLabel('unreadable', 0)).toBe('搜索词读取失败')
    // 没有采集到搜索词状态时不展示任何说明。
    expect(searchQueryLabel('unknown', 0)).toBeNull()
    expect(searchQueryLabel(undefined, 0)).toBeNull()
    expect(searchQueryLabel('available', 0)).toBeNull()
    // 有展示条目时只报展示的条数，不再区分可打开链接。
    expect(sourceCountLabel({ citationsStatus: 'read', citationsTotal: 2 } as never, 2)).toBe('2 条来源')
    expect(sourceCountLabel({ citationsStatus: 'read', citationsTotal: 5 } as never, 3)).toBe('3 条来源')
    expect(sourceCountLabel({ citationsStatus: 'unreadable' } as never, 0)).toBe('来源读取失败')
    expect(sourceCountLabel(null, 1, 3)).toBe('1 条来源')
    expect(sourceCountLabel(null, 0, 3)).toBe('3 条来源')
    expect(sourceCountLabel(null, 0, 0)).toBe('无引用来源')
    expect(sourceCountLabel(null, 0, null)).toBe('来源状态未知')
  })
  it('搜索词展示：整行带引号的词组拆成多个，其他搜索词原样保留', () => {
    // 豆包 App 把多个搜索词写在一行，采集端没有拆开时整行是一条。
    expect(
      displaySearchQueries(['“管道摄像机 高清成像 精准定位 厂家”、“管道内窥镜 管道CCTV检测设备品牌厂家”、“管道检测机器人 带定位功能 生产厂家”']),
    ).toEqual(['管道摄像机 高清成像 精准定位 厂家', '管道内窥镜 管道CCTV检测设备品牌厂家', '管道检测机器人 带定位功能 生产厂家'])
    // 首尾引号已被去掉的同一行。
    expect(displaySearchQueries(['词一”、“词二”，“词三'])).toEqual(['词一', '词二', '词三'])
    // 已拆开但带引号的词去掉引号（界面自己加引号），重复的只留一个。
    expect(displaySearchQueries(['“苹果手机”', '“华为手机”', '苹果手机'])).toEqual(['苹果手机', '华为手机'])
    // 词内的顿号、引号不拆。
    expect(displaySearchQueries(['国外管道CCTV品牌 如Pearpoint、Ridgid', '对比 “A”、“B” 哪个好'])).toEqual([
      '国外管道CCTV品牌 如Pearpoint、Ridgid',
      '对比 “A”、“B” 哪个好',
    ])
    expect(displaySearchQueries([' 管道摄像机 厂家 ', ''])).toEqual(['管道摄像机 厂家'])
    expect(displaySearchQueries(null)).toEqual([])
  })
  it('非 App 回答按来源可用状态区分无来源、平台未公开与状态未知', () => {
    // 上游确认来源为空数组。
    expect(sourceCountLabel(null, 0, null, 'empty')).toBe('无引用来源')
    expect(sourceCountLabel(undefined, 0, undefined, 'empty')).toBe('无引用来源')
    expect(sourceCountLabel(null, 0, null, 'not_exposed')).toBe('平台未公开来源')
    expect(sourceCountLabel(null, 0, null, 'unknown')).toBe('来源状态未知')
    expect(sourceCountLabel(null, 0, null, undefined)).toBe('来源状态未知')
    expect(sourceCountLabel(null, 0, null, null)).toBe('来源状态未知')
    // 有来源时显示展示的条数，不受可用状态和公布总数影响。
    expect(sourceCountLabel(null, 2, null, 'available')).toBe('2 条来源')
    expect(sourceCountLabel(null, 2, 5, 'available')).toBe('2 条来源')
    // 国内网页公布总数为零时同样是无来源。
    expect(sourceCountLabel(null, 0, 0, 'unknown')).toBe('无引用来源')
    // App 回答仍按 App 的读取状态，不读回答质量的可用状态。
    expect(sourceCountLabel({ citationsStatus: 'unreadable' } as never, 0, null, 'empty')).toBe('来源读取失败')
    expect(sourceCountLabel({ citationsStatus: 'not_declared' } as never, 0, null, 'empty')).toBe('平台未提供来源信息')
    expect(sourceCountLabel({ citationsStatus: 'read' } as never, 0, null, 'not_exposed')).toBe('未返回来源')
    expect(sourceCountLabel({ citationsStatus: 'absent' } as never, 0, null)).toBe('无引用来源')
  })
  it('搜索资料摘要不出现「状态未知」的搜索词和「可打开链接」', () => {
    const source = read('views/ModelAnswer/components/SearchSources.vue')
    expect(source).not.toMatch(/可打开链接|搜索词状态未知/)
    expect(source).toMatch(/<div v-if="queryLabel">/)
    expect(source).toMatch(/v-for="\(query, index\) in terms"/)
  })
  it('详情页把回答质量里的来源可用状态传给搜索资料组件', () => {
    expect(read('views/ModelAnswer/index.vue')).toMatch(/:citation-availability="record\.resultQuality\?\.citations\?\.availability"/)
    expect(read('views/ModelAnswer/components/SearchSources.vue')).toMatch(/sourceCountLabel\([^)]*props\.citationAvailability\)/)
  })
  it('引用标题与域名', () => {
    const citation = {
      title: ' 标题 ',
      domain: ' a.example ',
      url: 'https://b.example/x',
      position: 1,
    }
    expect(citationTitle(citation)).toBe('标题')
    expect(citationTitle({ ...citation, title: null })).toBe('a.example')
    expect(citationTitle({ ...citation, title: '', domain: null })).toBe('https://b.example/x')
    expect(citationDomain(citation)).toBe('a.example')
    expect(citationDomain({ domain: null, url: 'https://b.example/x' })).toBe('b.example')
    expect(citationDomain({ domain: null, url: 'javascript:alert(1)' })).toBe('')
  })
  it('采集耗时与品牌时区日期', () => {
    expect(durationLabel(null)).toBe('未提供')
    expect(durationLabel(0)).toBe('0 毫秒')
    expect(durationLabel(850)).toBe('850 毫秒')
    expect(durationLabel('12345')).toBe('12.3 秒')
    expect(capturedDay('2026-10-16T17:30:00Z', 'Asia/Shanghai')).toBe('2026-10-17')
    expect(capturedDay('2026-10-16T17:30:00Z', 'America/Los_Angeles')).toBe('2026-10-16')
    expect(capturedDay(null, 'Asia/Shanghai')).toBe('—')
    expect(capturedDay('not-a-date', 'Asia/Shanghai')).toBe('—')
  })
})

describe('模型多选', () => {
  const options = [
    { value: 'doubao', label: '豆包' },
    { value: 'deepseek', label: 'DeepSeek' },
  ]
  const grouped = options.map((option) => ({ ...option, group: 'domestic' }))
  it('下拉选项：品牌的模型选项（带国内 / 国外分组），已选但不在其中的历史模型补在后面', () => {
    expect(engineChoices(options, [])).toEqual(grouped)
    expect(engineChoices(options, ['deepseek'])).toEqual(grouped)
    expect(engineChoices(options, ['ernie'])).toEqual([
      ...grouped,
      { value: 'ernie', label: '文心', group: 'domestic' },
    ])
    expect(engineChoices([], ['gemini'])).toEqual([
      { value: 'gemini', label: 'Gemini', group: 'international' },
    ])
    // 选项已带分组时沿用选项的分组。
    expect(engineChoices([{ value: 'x', label: 'X', group: 'international' }], [])).toEqual([
      { value: 'x', label: 'X', group: 'international' },
    ])
    // 选项尚未加载或读取失败时只有已选的模型。
    expect(engineChoices(undefined, [])).toEqual([])
    expect(engineChoices(undefined, ['zz-unknown'])).toEqual([
      { value: 'zz-unknown', label: 'zz-unknown', group: 'domestic' },
    ])
  })

  it('勾选结果：全部勾选等同不限模型，否则按选项顺序保留', () => {
    expect(engineSelection(options, ['deepseek', 'doubao'])).toEqual([])
    expect(engineSelection(options, ['deepseek'])).toEqual(['deepseek'])
    const three = [...options, { value: 'kimi', label: 'Kimi' }]
    expect(engineSelection(three, ['kimi', 'doubao'])).toEqual(['doubao', 'kimi'])
    expect(engineSelection(three, ['gone'])).toEqual([])
  })

  it('URL 的 engine 可重复：单选写成单值（与旧链接一致），多选写成数组并去重去空白', () => {
    expect(filtersFromQuery({ engine: 'doubao' }).filters.engines).toEqual(['doubao'])
    const many = filtersFromQuery({ engine: ['doubao', ' deepseek ', 'doubao', ''] }).filters
    expect(many.engines).toEqual(['doubao', 'deepseek'])
    expect(filtersToQuery(many)).toEqual({ engine: ['doubao', 'deepseek'] })
    expect(filtersToQuery({ ...EMPTY_FILTERS, engines: ['doubao'] })).toEqual({ engine: 'doubao' })
    expect(filtersFromQuery({}).filters.engines).toEqual([])
    const window = { from: 'a', to: 'b', days: 1, timeZone: 'Asia/Shanghai' }
    expect(buildRecordsParams(many, window).engine).toEqual(['doubao', 'deepseek'])
    expect(buildRecordsParams(EMPTY_FILTERS, window)).not.toHaveProperty('engine')
  })

  it('生效中的模型：用户所选优先，其次是报表带来的模型范围', () => {
    expect(effectiveEngines(EMPTY_FILTERS)).toEqual([])
    const report = { ...EMPTY_FILTERS, reportEngines: ['gemini', 'chatgpt'] }
    expect(effectiveEngines(report)).toEqual(['gemini', 'chatgpt'])
    expect(effectiveEngines({ ...report, engines: ['doubao'] })).toEqual(['doubao'])
  })
})

describe('视图文件', () => {
  const files = [
    'views/ModelAnswer/index.vue',
    'views/ModelAnswer/components/TaskStatusBar.vue',
    'views/ModelAnswer/components/AnswerFilters.vue',
    'views/ModelAnswer/components/AnswerListItem.vue',
    'views/ModelAnswer/components/AnswerPager.vue',
    'views/ModelAnswer/components/AnswerHeader.vue',
    'views/ModelAnswer/components/BrandMetricsRow.vue',
    'views/ModelAnswer/components/SearchSources.vue',
    'views/ModelAnswer/components/AnswerBody.vue',
  ]
  it('所有 SFC 可解析，不用 v-html、Element Plus 或第三方图标', () => {
    for (const file of files) {
      const source = read(file)
      expect(parse(source).errors, file).toEqual([])
      expect(source, file).not.toMatch(/v-html=|element-plus|<el-|favicon|<img/)
    }
  })
  it('参考资料行用共享 SiteIcon 显示站点图标，无域名时保留地球图标', () => {
    const source = read('views/ModelAnswer/components/SearchSources.vue')
    expect(source).toContain("import SiteIcon from '@/components/common/SiteIcon.vue'")
    expect(source).toMatch(/<SiteIcon v-if="row\.domain" :domain="row\.domain"/)
    expect(source).toMatch(/<Globe v-else /)
  })
  it('index.vue 不直接发请求，只经组合式函数', () => {
    const source = read('views/ModelAnswer/index.vue')
    expect(source).not.toMatch(/monitoringApi|request\.get|axios/)
    expect(source).toMatch(/useAnswerList\(\)/)
    expect(source).toMatch(/useAnswerDetail\(/)
  })
  it('回答记录不展示口碑：列表无情感徽标、详情无口碑判定面板；口碑下钻来源标签保留', () => {
    const list = read('views/ModelAnswer/components/AnswerListItem.vue')
    expect(list).not.toMatch(/sentimentBadge|reputationSentiment/)
    const page = read('views/ModelAnswer/index.vue')
    expect(page).not.toMatch(/SentimentPanel|reputationSentiment|口碑判定/)
    const bar = read('views/ModelAnswer/components/AnswerFilters.vue')
    expect(bar).toMatch(/hasReputationScope/)
    expect(bar).toMatch(/clearReputationScope/)
  })
  it('筛选全部在页面顶部：左栏只有列表与分页，模型为多选下拉', () => {
    const page = read('views/ModelAnswer/index.vue')
    const aside = page.slice(page.indexOf('<aside'), page.indexOf('</aside>'))
    expect(aside).not.toMatch(/<AnswerFilters|<Input|<Select|citedDomain/)
    expect(page).toMatch(/@update:engines="setEngines"/)
    expect(page).not.toMatch(/EngineTabs/)
    const bar = read('views/ModelAnswer/components/AnswerFilters.vue')
    for (const control of ['<DateRangePicker', '<ModelFilter', '<MultiSelectChip'])
      expect(bar, control).toContain(control)
    expect(bar).toContain("import ModelFilter from '@/components/common/ModelFilter.vue'")
    // 不再有渠道、设备与采集状态筛选。
    expect(bar).not.toMatch(/<EnginePicker|<CollectionScopeFilter|<DeviceFilter|aria-label="采集状态"|device/)
    for (const label of ['aria-label="提及状态"', 'aria-label="搜索提问"'])
      expect(bar, label).toContain(label)
    expect(bar).not.toMatch(/高级筛选|<Popover/)
    const picker = read('components/common/ModelFilter.vue')
    // 国内 / 国外分组、整组勾选；全选 / 清空 / 取消 / 应用。
    expect(picker).toMatch(/groupOptions/)
    for (const text of ['全选', '清空', '取消', '应用'])
      expect(picker, text).toContain(text)
  })
  it('筛选栏显示可移除的「引用域名」筛选标签', () => {
    const source = read('views/ModelAnswer/components/AnswerFilters.vue')
    expect(source).toMatch(/if \(filters\.citedDomain\)/)
    expect(source).toMatch(/`引用域名：\$\{filters\.citedDomain\}/)
    expect(source).toMatch(/remove: \(\) => update\(\{ citedDomain: '' \}\)/)
  })
  it('「来自」标签说明：平台按模型与采集方式描述，不出现接入方代码', () => {
    const app = { ...EMPTY_FILTERS, engines: ['doubao'], provider: 'app_collector', captureMode: 'app', origin: '品牌口碑' }
    expect(reputationScopeDetail(app)).toBe('平台：豆包（App）')
    expect(reputationScopeDetail({ ...app, provider: 'doubao_api', captureMode: 'api' })).toBe('平台：豆包（官方接口）')
    expect(reputationScopeDetail({ ...app, provider: 'cloro', captureMode: 'scraped' })).not.toMatch(/cloro|scraped/)
    expect(reputationScopeDetail({ ...app, provider: 'web_collector', captureMode: 'scraped' })).toBe('平台：豆包（网页端）')
  })
  it('路由指向真实页面并使用新的说明文案', () => {
    const shell = routes.find((record) => record.path === '/' && record.meta?.requiresAuth)
    const record = shell?.children?.find((child) => child.name === 'ModelAnswer')
    expect(record?.meta?.description).toBe('查看各大模型对品牌相关提问的回答内容与引用详情')
    expect(String(record?.component)).toContain('ModelAnswer')
    expect(read('router/routes.ts')).toMatch(/import\('@\/views\/ModelAnswer\/index\.vue'\)/)
  })
})

describe('回答模式标签', () => {
  it('fast → 快速、deep → 深度、null / 缺失 → 历史（不推测）', () => {
    expect(answerModeTag('fast').label).toBe('快速')
    expect(answerModeTag('deep').label).toBe('深度')
    expect(answerModeTag(null).label).toBe('历史')
    expect(answerModeTag(undefined).label).toBe('历史')
    expect(answerModeTag('deep').title).toBe('深度思考')
  })
})

describe('采集渠道', () => {
  it('App 渠道判断：优先 channel，旧接口按 provider / captureMode', () => {
    expect(isAppRecord({ channel: 'app', provider: 'app_collector' })).toBe(true)
    expect(isAppRecord({ channel: 'web', provider: 'domestic_collector' })).toBe(false)
    expect(isAppRecord({ provider: 'app_collector' })).toBe(true)
    expect(isAppRecord({ captureMode: 'app' })).toBe(true)
    expect(isAppRecord({ provider: 'doubao_api', captureMode: 'api' })).toBe(false)
    expect(isAppRecord({ channel: 'api', provider: 'cloro', captureMode: 'scraped' })).toBe(false)
    expect(isAppRecord(null)).toBe(false)
  })

  it('网页渠道判断：优先 channel，旧接口按 provider（采集模式 scraped 与 Cloro 相同，不作依据）', () => {
    expect(isWebRecord({ channel: 'web', provider: 'web_collector' })).toBe(true)
    expect(isWebRecord({ channel: 'web', provider: 'domestic_collector' })).toBe(true)
    expect(isWebRecord({ provider: 'web_collector', captureMode: 'scraped' })).toBe(true)
    expect(isWebRecord({ provider: 'domestic_collector' })).toBe(true)
    expect(isWebRecord({ channel: 'api', provider: 'cloro', captureMode: 'scraped' })).toBe(false)
    expect(isWebRecord({ provider: 'cloro', captureMode: 'scraped' })).toBe(false)
    expect(isWebRecord({ channel: 'app', provider: 'app_collector' })).toBe(false)
    expect(isWebRecord(null)).toBe(false)
  })

  it('采集详情：模型类别分国内 / 国外；采集方式只对国内模型给出 App、网页端或官方接口', () => {
    expect(modelCategory({ engine: 'doubao', provider: 'app_collector' })).toBe('国内大模型')
    expect(modelCategory({ engine: 'chatgpt', provider: 'cloro' })).toBe('国外大模型')
    expect(modelCategory({ engine: 'zz-new', provider: 'cloro' })).toBe('国外大模型')
    expect(modelCategory(null)).toBe('国内大模型')
    expect(collectionMethod({ engine: 'doubao', channel: 'app', provider: 'app_collector' })).toBe('App')
    expect(collectionMethod({ engine: 'doubao', captureMode: 'app' })).toBe('App')
    expect(collectionMethod({ engine: 'deepseek', channel: 'api', captureMode: 'api' })).toBe('官方接口')
    expect(collectionMethod({ engine: 'deepseek', captureMode: 'api' })).toBe('官方接口')
    // 国内网页回答（网页端采集与旧桌面网页采集）统称「网页端」；国外模型不显示采集方式。
    expect(
      collectionMethod({ engine: 'deepseek', channel: 'web', provider: 'web_collector' }),
    ).toBe('网页端')
    expect(collectionMethod({ engine: 'ernie', provider: 'web_collector' })).toBe('网页端')
    expect(collectionMethod({ engine: 'doubao', channel: 'web', captureMode: 'scraped' })).toBe(
      '网页端',
    )
    expect(collectionMethod({ engine: 'chatgpt', channel: 'api', provider: 'cloro', captureMode: 'scraped' })).toBeNull()
    expect(collectionMethod({ engine: 'gemini', channel: 'app' })).toBeNull()
    expect(collectionMethod(undefined)).toBeNull()
  })

  it('列表与详情给 App 回答显示 App 标记、网页回答显示网页标记；采集详情只有模型类别与采集方式，不出现渠道或设备', () => {
    for (const name of ['AnswerListItem', 'AnswerHeader']) {
      const component = read(`views/ModelAnswer/components/${name}.vue`)
      expect(component).toContain('<AppChannelBadge v-if="app"')
      expect(component).toContain('<WebChannelBadge v-else-if="web"')
      expect(component).toContain('isAppRecord(')
      expect(component).toContain('isWebRecord(')
      expect(component).not.toMatch(/安卓|channelLabel|webSourceStatus|来源读取|采集渠道|采集来源/)
    }
    const header = read('views/ModelAnswer/components/AnswerHeader.vue')
    expect(header).toContain("['模型类别', modelCategory(props.detail)]")
    expect(header).toContain("['采集方式', method.value]")
  })
})
