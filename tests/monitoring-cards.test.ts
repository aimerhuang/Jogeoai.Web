import { readFileSync } from 'node:fs'
import { createSSRApp, effectScope, h, ref } from 'vue'
import { renderToString } from 'vue/server-renderer'
import { describe, expect, it } from 'vitest'
import type { CollectionPlatform, SitePlatform, TargetsEstimate } from '@/api/collection'
import { DEFAULT_ROUND_TIMES } from '@/api/monitoringRoundTimes'
import EstimateBar from '@/views/Team/Monitoring/components/EstimateBar.vue'
import ModelCardView from '@/views/Team/Monitoring/components/ModelCard.vue'
import { useFrequencyMode } from '@/views/Team/Monitoring/useFrequencyMode'
import {
  FREQUENCY_SCOPE_NOTE,
  creditsLabel,
  frequencyState,
  groupModelCards,
  majorityFrequency,
  scheduleDescription,
  scheduleNote,
  scheduleTime,
} from '@/views/Team/monitoringCards'
import {
  FREQUENCY_OPTIONS,
  blockerMessage,
  buildMonitoringMatrix,
  capacityNote,
  clearMatrix,
  creditPeriod,
  estimateBlockers,
  estimateBreakdown,
  estimateCredits,
  formatRuns,
  frequencyLabel,
  matrixSignature,
  matrixSummary,
  noSelectableModels,
  perPeriod,
  promptNotes,
  rebaseDraft,
  selectAllAvailable,
  setAllFrequencies,
  setPlatformEnabled,
  toMonitoringTargetsWrite,
  weeklyRuns,
  type MonitoringFrequency,
  type MonitoringMatrix,
} from '@/views/Team/monitoringMatrix'

const CHANNEL_WORDS = /手机 App|\bApp\b|网页|官方接口|渠道|深度|快速/

const platform = (
  platformKey: string,
  group: CollectionPlatform['group'],
  available = true,
): CollectionPlatform => ({
  platformKey,
  displayName: platformKey,
  group,
  available,
  unavailableMessage: available ? null : '该平台暂不可用',
  creditsPerAnswer: 10,
})
// 文心一言、Copilot 暂不可用。
const catalog = [
  platform('doubao', 'domestic'),
  platform('deepseek', 'domestic'),
  platform('ernie', 'domestic', false),
  platform('chatgpt', 'international'),
  platform('google-ai-overview', 'international'),
  platform('copilot', 'international', false),
]
const saved = (
  platformKey: string,
  frequency: MonitoringFrequency | null = 'daily',
  overrides: Partial<SitePlatform> = {},
): SitePlatform => ({
  ...(catalog.find((item) => item.platformKey === platformKey) ??
    platform(platformKey, 'domestic', false)),
  enabled: true,
  frequency,
  frequencyAnchor: null,
  checksPerPrompt: 1,
  ...overrides,
})
const build = (...platforms: SitePlatform[]) => buildMonitoringMatrix(catalog, { platforms })
const row = (matrix: MonitoringMatrix, key: string) =>
  matrix.find((item) => item.platformKey === key)!
const enabledKeys = (matrix: MonitoringMatrix) =>
  matrix.filter((item) => item.enabled).map((item) => item.platformKey)

describe('平台行', () => {
  it('每个平台一行，顺序与可用性取目录，启用、频率与检测次数取品牌配置', () => {
    const matrix = build(
      saved('google-ai-overview', 'weekly', { checksPerPrompt: '2', available: false }),
      saved('doubao', 'every_three_days'),
      saved('deepseek', null, { enabled: false }),
    )
    expect(matrix.map((item) => item.platformKey)).toEqual(catalog.map((i) => i.platformKey))
    expect(row(matrix, 'doubao')).toEqual({
      platformKey: 'doubao',
      label: '豆包',
      group: 'domestic',
      available: true,
      creditsPerAnswer: 10,
      checksPerPrompt: 1,
      enabled: true,
      savedEnabled: true,
      frequency: 'every_three_days',
    })
    expect(row(matrix, 'google-ai-overview')).toMatchObject({ available: true, checksPerPrompt: 2 })
    // 从未保存过的平台频率为空，按默认 1天1次。
    expect(row(matrix, 'deepseek')).toMatchObject({ enabled: false, frequency: 'daily' })
    expect(buildMonitoringMatrix(catalog, null).every((item) => !item.enabled)).toBe(true)
  })

  it('已启用但不可用：保持启用，改其他平台后仍提交 enabled:true；可以取消，保存前可以恢复；未启用的不能新启用', () => {
    const matrix = build(saved('doubao'), saved('ernie'))
    expect(row(matrix, 'ernie')).toMatchObject({ enabled: true, available: false })
    const edited = setPlatformEnabled(matrix, 'deepseek', true, 'daily')
    expect(toMonitoringTargetsWrite(edited, 3)).toEqual({
      expectedVersion: 3,
      platforms: [
        { platformKey: 'doubao', enabled: true, frequency: 'daily' },
        { platformKey: 'deepseek', enabled: true, frequency: 'daily' },
        { platformKey: 'ernie', enabled: true, frequency: 'daily' },
        { platformKey: 'chatgpt', enabled: false, frequency: 'daily' },
        { platformKey: 'google-ai-overview', enabled: false, frequency: 'daily' },
        { platformKey: 'copilot', enabled: false, frequency: 'daily' },
      ],
    })
    expect(row(setAllFrequencies(edited, 'weekly'), 'ernie').frequency).toBe('weekly')
    const off = setPlatformEnabled(matrix, 'ernie', false, 'daily')
    expect(row(off, 'ernie').enabled).toBe(false)
    expect(enabledKeys(setPlatformEnabled(off, 'ernie', true, 'daily'))).toEqual([
      'doubao',
      'ernie',
    ])
    // 保存停用后（已保存配置不再启用）不能新启用。
    const stopped = build(saved('doubao'), saved('ernie', 'daily', { enabled: false }))
    expect(setPlatformEnabled(stopped, 'ernie', true, 'daily')).toEqual(stopped)
  })

  it('全部关闭后再全选可用：已保存为启用的不可用平台一并恢复，不会被静默停用', () => {
    const next = selectAllAvailable(clearMatrix(build(saved('doubao'), saved('ernie'))), 'daily')
    expect(row(next, 'ernie').enabled).toBe(true)
    expect(row(next, 'copilot').enabled).toBe(false)
  })

  it('已启用但不在目录中的平台追加在末尾，只能取消；未启用的不显示', () => {
    const matrix = build(saved('legacy'), saved('gone', 'daily', { enabled: false }))
    expect(matrix.at(-1)).toMatchObject({ platformKey: 'legacy', enabled: true, available: false })
    expect(matrix.some((item) => item.platformKey === 'gone')).toBe(false)
    expect(enabledKeys(setPlatformEnabled(matrix, 'legacy', false, 'daily'))).toEqual([])
  })

  it('全选可用跳过不可用的平台且不改已启用的频率；全部关闭清空', () => {
    const all = selectAllAvailable(build(saved('doubao', 'weekly'), saved('ernie')), 'daily')
    expect(enabledKeys(all)).toEqual([
      'doubao',
      'deepseek',
      'ernie',
      'chatgpt',
      'google-ai-overview',
    ])
    expect(row(all, 'doubao').frequency).toBe('weekly')
    expect(matrixSummary(all).enabledCount).toBe(5)
    expect(matrixSummary(clearMatrix(all)).enabledCount).toBe(0)
  })

  it('签名只看已启用的平台与频率：国外平台原样提交读取到的频率，不提示有改动', () => {
    // 只启用安卓设备行的平台在前端就是一个普通平台。
    const matrix = build(saved('google-ai-overview', 'weekly'))
    expect(toMonitoringTargetsWrite(matrix, 1).platforms.find((item) => item.enabled)).toEqual({
      platformKey: 'google-ai-overview',
      enabled: true,
      frequency: 'weekly',
    })
    expect(matrixSignature(matrix)).toBe('google-ai-overview|weekly')
    expect(matrixSignature(setPlatformEnabled(matrix, 'doubao', true, 'daily'))).not.toBe(
      matrixSignature(matrix),
    )
  })

  it('每条提问每周检测次数：乘以每轮检测次数，不可用的平台不计', () => {
    const matrix = build(
      saved('doubao'),
      saved('ernie'),
      saved('google-ai-overview', 'weekly', { checksPerPrompt: 2 }),
    )
    expect(matrixSummary(matrix)).toEqual({ enabledCount: 3, weeklyRunsPerPrompt: 9 })
  })

  it('空态：没有可用平台也没有已启用的平台', () => {
    const offline = [platform('doubao', 'domestic', false)]
    expect(noSelectableModels([])).toBe(true)
    expect(noSelectableModels(buildMonitoringMatrix(offline, null))).toBe(true)
    expect(
      noSelectableModels(buildMonitoringMatrix(offline, { platforms: [saved('doubao')] })),
    ).toBe(false)
  })

  it('目录重新加载：草稿的启用与频率保留，可用性取新目录', () => {
    const draft = setPlatformEnabled(build(saved('doubao')), 'deepseek', true, 'weekly')
    const next = catalog
      .filter((item) => item.platformKey !== 'chatgpt')
      .map((item) => (item.platformKey === 'deepseek' ? { ...item, available: false } : item))
    const rebased = rebaseDraft(
      buildMonitoringMatrix(next, { platforms: [saved('doubao')] }),
      draft,
    )
    expect(enabledKeys(rebased)).toEqual(['doubao', 'deepseek'])
    expect(row(rebased, 'deepseek')).toMatchObject({ available: false, frequency: 'weekly' })
    expect(rebased.some((item) => item.platformKey === 'chatgpt')).toBe(false)
  })
})

describe('平台卡片', () => {
  const render = (matrix: MonitoringMatrix, key: string, readonly = false) => {
    const card = groupModelCards(matrix)
      .flatMap((section) => section.cards)
      .find((item) => item.platformKey === key)!
    return renderToString(createSSRApp({ render: () => h(ModelCardView, { card, readonly }) }))
  }

  it('分「国内大模型」「国外大模型」两组，每个平台一张；可读名称为「豆包 启用」', () => {
    const sections = groupModelCards(build(saved('doubao')))
    expect(sections.map((s) => [s.label, s.cards.map((card) => card.platformKey)])).toEqual([
      ['国内大模型', ['doubao', 'deepseek', 'ernie']],
      ['国外大模型', ['chatgpt', 'google-ai-overview', 'copilot']],
    ])
    expect(sections[0]!.cards[0]!.ariaLabel).toBe('豆包 启用')
    expect(groupModelCards(build().slice(0, 1))).toHaveLength(1)
  })

  it('积分行：每轮多次检测时带次数', () => {
    expect(creditsLabel({ creditsPerAnswer: 10, checksPerPrompt: 1 })).toBe('10 积分/次')
    expect(creditsLabel({ creditsPerAnswer: 10, checksPerPrompt: 2 })).toBe('10 积分/次 × 2 次')
  })

  it('每张卡只有一个开关，没有采集渠道或回答模式字样', async () => {
    const html = await render(build(saved('doubao')), 'doubao')
    expect(html.match(/role="switch"/g)).toHaveLength(1)
    expect(html).toContain('aria-checked="true"')
    expect(html).toContain('10 积分/次')
    expect(html).not.toContain('该平台暂不可用')
    expect(html).not.toMatch(CHANNEL_WORDS)
  })

  it('不可用：已启用的显示已选、警示色且可取消；未启用的不能启用；只读时都不能切换', async () => {
    const matrix = build(saved('ernie'))
    const on = await render(matrix, 'ernie')
    expect(on).toContain('aria-checked="true"')
    expect(on).toContain('aria-disabled="false"')
    expect(on).toContain('bg-amber-50')
    expect(on).toContain('该平台暂不可用')
    const off = await render(matrix, 'copilot')
    expect(off).toContain('aria-checked="false"')
    expect(off).toContain('aria-disabled="true"')
    expect(off).toContain('该平台暂不可用')
    expect(await render(matrix, 'doubao', true)).toContain('aria-disabled="true"')
  })
})

describe('预计消耗', () => {
  const item = (
    platformKey: string,
    group: CollectionPlatform['group'],
    weeklyCredits: number | string,
    expectedUncollected: number | string = 0,
  ): TargetsEstimate['platforms'][number] => ({
    platformKey,
    group,
    available: true,
    frequency: 'daily',
    promptCount: 7,
    weeklyChecks: 7,
    weeklyCredits,
    expectedUncollected,
  })
  const view = (overrides: Partial<TargetsEstimate> = {}): TargetsEstimate => ({
    promptCount: 7,
    weeklyChecks: 21,
    weeklyCredits: '210',
    nextSlotAt: '2026-12-24T04:01:00Z',
    nextSlotChecks: 3,
    nextSlotCredits: 30,
    balance: 10,
    shortfall: '20',
    blockers: [],
    excludedPrompts: { total: 0, byReason: [] },
    scopeLimitedPrompts: 0,
    platforms: [
      item('doubao', 'domestic', 70, 3),
      item('kimi', 'domestic', '70', '1'),
      item('chatgpt', 'international', 70),
    ],
    ...overrides,
  })

  it('吸底条：按频率周期显示合计、缺口与阻断项；只读时只显示本地检测次数', async () => {
    const render = (props: Record<string, unknown>) =>
      renderToString(
        createSSRApp({
          render: () =>
            h(EstimateBar, {
              readonly: false,
              summary: { enabledCount: 3, weeklyRunsPerPrompt: 21 },
              frequency: 'daily',
              estimate: view({ blockers: ['MONITORING_TOO_LARGE'] }),
              loading: false,
              failed: false,
              ...props,
            }),
        }),
      )
    const html = await render({})
    expect(html).toMatch(/约\s*<strong[^>]*>30<\/strong>\s*积分\/天/)
    expect(html).toContain('下一轮积分缺口 20')
    expect(html).toContain('请减少国外平台或提问')
    expect(html).toContain('aria-label="积分消耗明细"')
    expect(html).not.toMatch(CHANNEL_WORDS)
    const readonly = await render({ readonly: true, estimate: null })
    expect(readonly).toContain('每条提问每天约 3 次检测')
    expect(readonly).not.toContain('积分消耗明细')
  })

  it('明细问号：触屏轻点只由点击打开，进入与聚焦事件不会先打开再被点击关掉', () => {
    const source = readFileSync(
      new URL('../src/views/Team/Monitoring/components/EstimateBar.vue', import.meta.url),
      'utf8',
    )
    expect(source).not.toMatch(/@mouseenter|@focus="openDetails"/)
    expect(source).toContain("event.pointerType === 'mouse'")
    expect(source).toContain("matches(':focus-visible')")
  })

  it('按国内 / 国外合计，合计与顶层一致；只有一组时一行', () => {
    const rows = estimateBreakdown(view())
    expect(rows.map((r) => [r.label, r.weekly])).toEqual([
      ['国内大模型', 140],
      ['国外大模型', 70],
    ])
    expect(estimateCredits(view())).toEqual({ weeklyCredits: 210, shortfall: 20 })
    expect(
      estimateBreakdown(view({ platforms: [item('doubao', 'domestic', 70)] })).map((r) => r.label),
    ).toEqual(['国内大模型'])
    expect(estimateBreakdown(null)).toEqual([])
  })

  it('采集能力不足只有一段，列出全部平台', () => {
    expect(capacityNote(view())).toBe('豆包、Kimi 采集能力不足，未采到的不扣积分')
    expect(capacityNote(view({ platforms: [item('doubao', 'domestic', 70)] }))).toBe('')
    expect(capacityNote(null)).toBe('')
  })

  it('未计入的提问：条数与原因、按采集范围只采集部分平台的条数', () => {
    const excludedPrompts = {
      total: 3,
      byReason: [
        { reasonCode: 'TOO_LONG', count: 2 },
        { reasonCode: 'CONTAINS_URL', count: '1' },
      ],
    }
    const excluded = '3 条提问不采集国内平台（超过 200 字 2 条、含网址 1 条），未计入预计消耗'
    expect(promptNotes(view({ excludedPrompts }))).toEqual([excluded])
    expect(promptNotes(view({ excludedPrompts, scopeLimitedPrompts: 4 }))).toEqual([
      excluded,
      '另有 4 条提问按各自的采集范围只采集部分平台',
    ])
    expect(promptNotes(view({ scopeLimitedPrompts: 1 }))).toEqual([
      '1 条提问按各自的采集范围只采集部分平台',
    ])
    expect(promptNotes(view())).toEqual([])
    expect(
      promptNotes(
        view({ excludedPrompts: { total: 1, byReason: [{ reasonCode: 'NEW_CODE', count: 1 }] } }),
      )[0],
    ).toContain('其他原因 1 条')
  })

  it('阻断项：规模与无平台两类阻止保存，文案不带渠道', () => {
    expect(estimateBlockers(['MONITORING_TOO_LARGE', 'X']).map((b) => b.blocking)).toEqual([
      true,
      false,
    ])
    expect(blockerMessage('MONITORING_TOO_LARGE')).toBe(
      '超过每日监控规模上限，请减少国外平台或提问',
    )
    expect(estimateBlockers(['MONITORING_TARGETS_REQUIRED'])[0]!.blocking).toBe(true)
    expect(blockerMessage('MONITORING_TARGETS_REQUIRED')).toBe('请至少启用一个 AI 平台')
    expect(blockerMessage('SOME_NEW_CODE')).not.toContain('SOME_NEW_CODE')
  })

  it('按所选频率的周期显示：天 / 3天 / 周', () => {
    const units = (['daily', 'every_three_days', 'weekly'] as const).map(
      (f) => creditPeriod(f).unit,
    )
    expect(units).toEqual(['天', '3天', '周'])
    expect(perPeriod(2800, 'daily')).toBe(400)
    expect(perPeriod(2800 / 3, 'every_three_days')).toBeCloseTo(400)
    expect(perPeriod(400, 'weekly')).toBe(400)
  })
})

describe('三档频率与执行时间', () => {
  it('选项顺序与文案、每周轮数（3天1次 = 7/3）', () => {
    expect(FREQUENCY_OPTIONS.map((option) => [option.value, option.label])).toEqual([
      ['daily', '1天1次'],
      ['every_three_days', '3天1次'],
      ['weekly', '1周1次'],
    ])
    expect(FREQUENCY_OPTIONS.map((option) => weeklyRuns(option.value))).toEqual([7, 7 / 3, 1])
    expect(frequencyLabel('every_three_days')).toBe('3天1次')
    expect(frequencyLabel(null)).toBe('1天1次')
    expect(formatRuns(7 / 3)).toBe('2.3')
    // 三个 3天1次 的浮点和仍显示为整数。
    expect(formatRuns(7 / 3 + 7 / 3 + 7 / 3)).toBe('7')
    expect(formatRuns(3.5)).toBe('3.5')
  })

  it('执行时刻与说明：默认时刻与接口返回的时刻', () => {
    const times = DEFAULT_ROUND_TIMES
    expect(scheduleTime(times)).toBe('12:01')
    expect(scheduleDescription(times, 'daily')).toBe('每天 12:01')
    expect(scheduleDescription(times, 'every_three_days')).toBe('从保存当天起每 3 天的 12:01')
    expect(scheduleDescription(times, 'weekly')).toBe('从保存当天起每周同一天的 12:01')
    expect(scheduleNote({ mainLocalTime: '10:30' }, 'daily', 'Asia/Tokyo')).toBe(
      '每天 10:30（Asia/Tokyo）开始执行；修改从下一次执行开始生效。监控已开启时，国内平台会在保存后立即采集本周期还没采到的提问。',
    )
    expect(FREQUENCY_SCOPE_NOTE).toBe('频率作用于全部已选的模型。')
  })
})

describe('统一频率', () => {
  const mixedMatrix = () =>
    build(saved('doubao'), saved('deepseek', 'weekly'), saved('ernie', 'weekly'))

  it('none / uniform / mixed；统一后包含暂不可用的平台', () => {
    expect(frequencyState(build())).toEqual({ kind: 'none' })
    expect(frequencyState(build(saved('doubao', 'weekly')))).toEqual({
      kind: 'uniform',
      frequency: 'weekly',
    })
    expect(frequencyState(mixedMatrix())).toEqual({
      kind: 'mixed',
      frequencies: ['daily', 'weekly'],
    })
    const unified = setAllFrequencies(mixedMatrix(), 'every_three_days')
    expect(frequencyState(unified)).toEqual({ kind: 'uniform', frequency: 'every_three_days' })
  })

  it('majorityFrequency：取最多的一档，并列取更高频；没有已启用的平台为 null', () => {
    expect(majorityFrequency(build())).toBeNull()
    expect(majorityFrequency(mixedMatrix())).toBe('weekly')
    expect(majorityFrequency(build(saved('doubao', 'weekly'), saved('deepseek')))).toBe('daily')
    expect(
      majorityFrequency(build(saved('doubao', 'every_three_days'), saved('deepseek', 'weekly'))),
    ).toBe('every_three_days')
  })

  function setup(baseline: MonitoringMatrix) {
    const draft = ref(baseline)
    const scope = effectScope()
    const mode = scope.run(() =>
      useFrequencyMode({ baseline: () => baseline, draft, resetKey: () => 'k' }),
    )!
    return { draft, mode, scope }
  }

  it('加载混合配置：显示占多数的频率并提示，不改草稿；选择频率后全部统一', () => {
    const baseline = mixedMatrix()
    const { draft, mode, scope } = setup(baseline)
    expect(mode.globalFrequency.value).toBe('weekly')
    expect(mode.mixed.value).toBe(true)
    expect(draft.value).toStrictEqual(baseline)
    mode.setGlobalFrequency('weekly')
    expect(mode.state.value).toEqual({ kind: 'uniform', frequency: 'weekly' })
    scope.stop()
  })

  it('编辑卡片：混合配置的任何修改都统一为当前频率；原样写回保持混合；unify 只在混合时统一', () => {
    const baseline = mixedMatrix()
    const { draft, mode, scope } = setup(baseline)
    mode.edit(baseline)
    expect(mode.mixed.value).toBe(true)
    mode.edit(setPlatformEnabled(draft.value, 'chatgpt', true, mode.globalFrequency.value))
    expect(row(draft.value, 'chatgpt')).toMatchObject({ enabled: true, frequency: 'weekly' })
    expect(mode.state.value).toEqual({ kind: 'uniform', frequency: 'weekly' })
    const before = draft.value
    mode.unify()
    expect(draft.value).toBe(before)
    scope.stop()

    const untouched = setup(mixedMatrix())
    untouched.mode.unify()
    expect(untouched.mode.state.value).toEqual({ kind: 'uniform', frequency: 'weekly' })
    untouched.scope.stop()
  })
})
