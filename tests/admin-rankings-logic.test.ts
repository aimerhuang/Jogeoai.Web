import { describe, expect, it } from 'vitest'
import type { RankingQuality, RankingResult } from '@/api/adminRankings'
import { ApiError } from '@/utils/request'
import {
  actionSpec,
  allowedActions,
  brandChange,
  brandNameLookup,
  ERROR_MESSAGES,
  formatAverageRank,
  formatRate,
  isNotMigrated,
  NOT_MIGRATED_TEXT,
  parseTerms,
  qualityHints,
  questionChange,
  questionStats,
  rankingErrorMessage,
  RELOAD_ON_ERROR,
  scopeViews,
  splitSnippet,
  validateBrand,
  validateExclusions,
  validateQuestion,
  validateWithdrawReason,
  weekRange,
} from '@/views/Admin/Rankings/logic'

const apiError = (status: number, code: string, message = '') => new ApiError(message, status, code)

describe('数字显示（与公开页面同一算法）', () => {
  it('提及率按分子分母现算、四舍五入保留 1 位；分母为 0 显示「—」，分子为 0 显示 0.0%', () => {
    expect(formatRate({ numerator: 1, denominator: 3 })).toBe('33.3%')
    expect(formatRate({ numerator: 2, denominator: 3 })).toBe('66.7%')
    // 0.5 的进位远离零：1/8 = 12.5% 正好，1/16 = 6.25% → 6.3%
    expect(formatRate({ numerator: 1, denominator: 16 })).toBe('6.3%')
    expect(formatRate({ numerator: 130, denominator: 210 })).toBe('61.9%')
    expect(formatRate({ numerator: 0, denominator: 210 })).toBe('0.0%')
    expect(formatRate({ numerator: 0, denominator: 0 })).toBe('—')
    expect(formatRate({ numerator: 210, denominator: 210 })).toBe('100.0%')
    // int64 可能以字符串返回
    expect(formatRate({ numerator: '7', denominator: '9' })).toBe('77.8%')
    expect(formatRate(null)).toBe('—')
  })

  it('平均提及排名：名次之和 ÷ 个数，保留 1 位；提及次数或个数为 0 时「—」', () => {
    expect(formatAverageRank({ mentions: 130, averageRank: { sum: 208, count: 130 } })).toBe('1.6')
    expect(formatAverageRank({ mentions: 4, averageRank: { sum: 5, count: 4 } })).toBe('1.3')
    expect(formatAverageRank({ mentions: 8, averageRank: { sum: 9, count: 8 } })).toBe('1.1')
    expect(formatAverageRank({ mentions: 1, averageRank: { sum: 1, count: 1 } })).toBe('1.0')
    expect(formatAverageRank({ mentions: 0, averageRank: { sum: 0, count: 0 } })).toBe('—')
    expect(formatAverageRank({ mentions: 3, averageRank: { sum: 0, count: 0 } })).toBe('—')
    expect(formatAverageRank({ mentions: '2', averageRank: { sum: '5', count: '2' } })).toBe('2.5')
  })
})

describe('按状态允许的操作', () => {
  const allowed = (status: string, runId: string | null = 'run') =>
    allowedActions({ status, runId })
  it('与后端一致：发布 / 重新计算只在待发布与已下线；下线只在已发布；重新采集在失败、待发布、已放弃', () => {
    expect(allowed('ready')).toEqual(['publish', 'recompute', 'recollect', 'discard'])
    expect(allowed('withdrawn')).toEqual(['publish', 'recompute'])
    expect(allowed('published')).toEqual(['withdraw'])
    expect(allowed('failed', null)).toEqual(['recollect', 'discard'])
    expect(allowed('discarded')).toEqual(['recollect'])
  })
  it('采集中只有还没建出轮次时可以放弃', () => {
    expect(allowed('collecting', null)).toEqual(['discard'])
    expect(allowed('collecting', 'run-1')).toEqual([])
    expect(allowedActions(null)).toEqual([])
    expect(allowed('unknown')).toEqual([])
  })
  it('危险操作有确认文案：下线要原因，重新采集提示预留积分与真实调用', () => {
    const withdraw = actionSpec('withdraw', '2026-11-30')
    expect(withdraw).toMatchObject({ reason: true, destructive: true })
    const recollect = actionSpec('recollect', '2026-11-30', 300)
    expect(recollect.destructive).toBe(true)
    expect(recollect.notes.join()).toContain('预留积分')
    expect(recollect.notes.join()).toContain('300')
    expect(actionSpec('discard', '2026-11-30').destructive).toBe(true)
    expect(actionSpec('publish', '2026-11-30')).toMatchObject({ primary: true, reason: false })
  })
})

describe('错误码到提示', () => {
  it('契约里的每个错误码都有中文提示', () => {
    for (const code of [
      'PUBLIC_RANKING_INVALID_INPUT',
      'PUBLIC_RANKING_EXAMPLE_LIMIT',
      'INVALID_REASON',
      'RESOURCE_NOT_FOUND',
      'PUBLIC_RANKING_VERSION_CONFLICT',
      'PUBLIC_RANKING_TERM_CONFLICT',
      'PUBLIC_RANKING_QUESTION_DUPLICATE',
      'PUBLIC_RANKING_QUESTION_LIMIT',
      'PUBLIC_RANKING_NOT_READY',
      'PUBLIC_RANKING_SAMPLE_INSUFFICIENT',
      'PUBLIC_RANKING_CONTACT_MISSING',
      'PUBLIC_RANKING_INVALID_STATE',
      'PUBLIC_RANKING_SCHEMA_NOT_MIGRATED',
    ])
      expect(ERROR_MESSAGES[code], code).toBeTruthy()
  })
  it('版本冲突提示「已被其他管理员修改」并需要重新读取', () => {
    const failure = apiError(409, 'PUBLIC_RANKING_VERSION_CONFLICT', 'version mismatch')
    expect(rankingErrorMessage(failure)).toContain('已被其他管理员修改')
    expect(RELOAD_ON_ERROR.has('PUBLIC_RANKING_VERSION_CONFLICT')).toBe(true)
    expect(RELOAD_ON_ERROR.has('PUBLIC_RANKING_INVALID_STATE')).toBe(true)
    expect(RELOAD_ON_ERROR.has('PUBLIC_RANKING_TERM_CONFLICT')).toBe(false)
  })
  it('别名冲突与输入不合规附上后端指出的具体词', () => {
    const failure = apiError(409, 'PUBLIC_RANKING_TERM_CONFLICT', '词「荣耀」已属于品牌「荣耀」。')
    const message = rankingErrorMessage(failure)
    expect(message.startsWith('别名冲突')).toBe(true)
    expect(message).toContain('词「荣耀」已属于品牌「荣耀」')
    expect(rankingErrorMessage(apiError(400, 'PUBLIC_RANKING_INVALID_INPUT', ''))).toBe(
      ERROR_MESSAGES.PUBLIC_RANKING_INVALID_INPUT,
    )
  })
  it('发布被拒的原因分别说明；未知错误码退回后端文案', () => {
    expect(rankingErrorMessage(apiError(409, 'PUBLIC_RANKING_SAMPLE_INSUFFICIENT'))).toContain(
      '样本',
    )
    expect(rankingErrorMessage(apiError(409, 'PUBLIC_RANKING_CONTACT_MISSING'))).toContain(
      '申诉邮箱',
    )
    expect(rankingErrorMessage(apiError(500, 'HTTP_500', '服务暂时不可用，请稍后重试。'))).toBe(
      '服务暂时不可用，请稍后重试。',
    )
  })
  it('503 未迁移识别为整页状态', () => {
    const failure = apiError(503, 'PUBLIC_RANKING_SCHEMA_NOT_MIGRATED')
    expect(isNotMigrated(failure)).toBe(true)
    expect(isNotMigrated(apiError(503, 'HTTP_503'))).toBe(false)
    expect(isNotMigrated(new Error('x'))).toBe(false)
    expect(NOT_MIGRATED_TEXT).toBe('榜单功能尚未启用（数据库迁移 076 未执行）')
  })
})

describe('质量提示', () => {
  const quality = (overrides: Partial<RankingQuality> = {}): RankingQuality => ({
    missingPlatforms: [],
    allInsufficient: false,
    insufficientPlatforms: [],
    plannedChecks: 300,
    failedChecks: 0,
    errors: [],
    rankShifts: [],
    ...overrides,
  })
  const name = (id: string) => ({ b1: '华为', b2: '一加' })[id] ?? id

  it('还没计算时为空；没有问题时一条「未发现质量问题」', () => {
    expect(qualityHints(null, name)).toEqual([])
    expect(qualityHints(quality(), name)).toEqual([
      { key: 'ok', tone: 'good', title: '未发现质量问题', items: [] },
    ])
  })

  it('依次列出缺少的平台、样本不足、失败分布（按数量降序）与名次大幅变化', () => {
    const hints = qualityHints(
      quality({
        missingPlatforms: ['kimi'],
        allInsufficient: true,
        insufficientPlatforms: ['qingyan', 'yuanbao'],
        failedChecks: 40,
        errors: [
          { code: 'EMPTY_ANSWER', count: 4 },
          { code: null, count: 2 },
          { code: 'PROVIDER_TIMEOUT', count: '12' },
          { code: 'NOT_FINISHED', count: 22 },
        ],
        rankShifts: [
          { brandId: 'b1', previousRank: 8, rank: 4 },
          { brandId: 'b2', previousRank: 3, rank: 7 },
          { brandId: 'b9', previousRank: 1, rank: 5 },
        ],
      }),
      name,
    )
    expect(hints.map((hint) => hint.key)).toEqual([
      'missing',
      'all-insufficient',
      'insufficient',
      'failures',
      'shifts',
    ])
    expect(hints[0]!.items[0]).toContain('Kimi')
    expect(hints[1]!.tone).toBe('bad')
    expect(hints[2]!.items[0]).toContain('智谱清言、腾讯元宝')
    expect(hints[3]!.title).toBe('40 条回答没有成为合格回答（计划 300 条）')
    expect(hints[3]!.items).toEqual([
      '超过等待上限仍未完成（NOT_FINISHED）：22 条',
      'PROVIDER_TIMEOUT：12 条',
      '采集成功但回答为空（EMPTY_ANSWER）：4 条',
      '未记录错误码：2 条',
    ])
    expect(hints[4]!.items).toEqual([
      '华为：第 8 名 → 第 4 名（上升 4 位）',
      '一加：第 3 名 → 第 7 名（下降 4 位）',
      'b9：第 1 名 → 第 5 名（下降 4 位）',
    ])
  })

  it('品牌名：结果快照里冻结的显示名优先，其次当前配置', () => {
    const result = {
      brands: [{ id: 'b1', displayName: '华为（当期）', terms: [] }],
    } as unknown as RankingResult
    const lookup = brandNameLookup(result, [
      { id: 'b1', displayName: '华为（现在）' },
      { id: 'b2', displayName: '一加' },
    ])
    expect(lookup('b1')).toBe('华为（当期）')
    expect(lookup('b2')).toBe('一加')
    expect(lookup('b3')).toBe('b3')
  })
})

describe('命中片段高亮切分', () => {
  it('命中位置是 min(offsetStart, 40)：在回答开头时就是 offsetStart', () => {
    expect(splitSnippet('华为的影像系统表现稳定', '华为', 0)).toEqual([
      { text: '华为', hit: true },
      { text: '的影像系统表现稳定', hit: false },
    ])
    expect(splitSnippet('如果预算在三千元左右，小米在续航上有优势', '小米', 11)).toEqual([
      { text: '如果预算在三千元左右，', hit: false },
      { text: '小米', hit: true },
      { text: '在续航上有优势', hit: false },
    ])
  })
  it('命中在回答较后位置时片段前文固定 40 个字符；同一片段里出现多次时取预期位置', () => {
    const before = '华为'.repeat(20)
    const snippet = `${before}华为手机续航好`
    const parts = splitSnippet(snippet, '华为', 160)
    expect(parts).toEqual([
      { text: before, hit: false },
      { text: '华为', hit: true },
      { text: '手机续航好', hit: false },
    ])
  })
  it('对不上预期位置时找离它最近的一处；找不到时整段不高亮；只用文本，不解析 HTML', () => {
    expect(splitSnippet('<b>苹果</b> 和 iPhone', 'iPhone', 3)).toEqual([
      { text: '<b>苹果</b> 和 ', hit: false },
      { text: 'iPhone', hit: true },
    ])
    expect(splitSnippet('没有命中', '华为', 0)).toEqual([{ text: '没有命中', hit: false }])
    expect(splitSnippet('', '华为', 0)).toEqual([])
  })
})

describe('范围、输入整理与校验', () => {
  it('7 个范围固定顺序：全部 + 6 个平台；结果里没有的平台为空', () => {
    const result = {
      scopes: [
        { platform: null, eligibleAnswers: 210, insufficient: false, rows: [] },
        { platform: 'qingyan', eligibleAnswers: 21, insufficient: true, rows: [] },
      ],
    } as unknown as RankingResult
    const views = scopeViews(result)
    expect(views.map((view) => view.label)).toEqual([
      '全部',
      '豆包',
      'DeepSeek',
      '千问',
      '腾讯元宝',
      '智谱清言',
      'Kimi',
    ])
    expect(views[0]!.scope?.eligibleAnswers).toBe(210)
    expect(views[5]!.scope?.insufficient).toBe(true)
    expect(views[6]!.scope).toBeNull()
    expect(scopeViews(null).every((view) => view.scope === null)).toBe(true)
  })
  it('别名 / 排除词按换行、逗号、顿号拆分，去空白与完全相同的重复', () => {
    expect(parseTerms(' HUAWEI \nMate，鸿蒙手机、HUAWEI\n\n, ')).toEqual([
      'HUAWEI',
      'Mate',
      '鸿蒙手机',
    ])
    expect(parseTerms('')).toEqual([])
  })
  it('本地预检长度与数量上限', () => {
    expect(validateBrand(' ', [])).toBe('请填写品牌显示名')
    expect(validateBrand('a'.repeat(61), [])).toContain('60')
    expect(
      validateBrand(
        '华为',
        Array.from({ length: 21 }, (_, i) => `a${i}`),
      ),
    ).toContain('20')
    expect(validateBrand('华为', ['HUAWEI'])).toBeNull()
    expect(validateExclusions(Array.from({ length: 101 }, (_, i) => `w${i}`))).toContain('100')
    expect(validateQuestion('第一行\n第二行', '拍照')).toBe('问题文本只能是一行')
    expect(validateQuestion('问题', '')).toBe('请填写分类')
    expect(validateQuestion('问题', '分'.repeat(33))).toContain('32')
    expect(validateWithdrawReason('  ')).toBe('请填写下线原因')
    expect(validateWithdrawReason('字'.repeat(501))).toContain('500')
    expect(validateWithdrawReason('申诉核实')).toBeNull()
  })
  it('编辑只发送有变化的字段', () => {
    const brand = { displayName: '华为', aliases: ['HUAWEI'] }
    expect(brandChange(brand, '华为 ', ['HUAWEI'])).toBeNull()
    expect(brandChange(brand, '华为', [])).toEqual({ aliases: [] })
    expect(brandChange(brand, '华为手机', ['HUAWEI'])).toEqual({ displayName: '华为手机' })
    const question = { content: '问题', category: '拍照', isExample: false }
    expect(questionChange(question, '问题', '拍照', false)).toBeNull()
    expect(questionChange(question, '问题', '续航', true)).toEqual({
      category: '续航',
      isExample: true,
    })
  })
  it('问题统计：示例只数启用的问题（后端按启用示例限制 6 个）', () => {
    const q = (status: string, isExample: boolean, category: string) =>
      ({ status, isExample, category }) as never
    const stats = questionStats([
      q('active', true, '拍照'),
      q('active', false, '续航'),
      q('disabled', true, '拍照'),
    ])
    expect(stats).toMatchObject({ active: 2, disabled: 1, examples: 1 })
    expect(stats.categories).toEqual(expect.arrayContaining(['拍照', '续航']))
    expect(stats.categories).toHaveLength(2)
  })
  it('统计周显示周一至周日（跨月）', () => {
    expect(weekRange('2026-11-30')).toBe('2026-11-30 至 2026-12-06')
    expect(weekRange('bad')).toBe('bad')
  })
})
