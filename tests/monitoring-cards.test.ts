import { effectScope, nextTick, ref } from 'vue'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Schema } from '@/types'
import { DEFAULT_ROUND_TIMES } from '@/api/monitoringRoundTimes'
import {
  APP_DEEP_UNAVAILABLE_HINT,
  SOURCE_HINTS,
  SOURCE_LABELS,
  STANDARD_COLLECTION_LABEL,
  APP_COLLECTION_LABEL,
  WEB_COLLECTION_LABEL,
  applyUniformFrequency,
  baseCreditsLabel,
  chipAriaLabel,
  estimateBreakdown,
  extraCreditsLabel,
  frequencyScopeNote,
  frequencyState,
  groupModelCards,
  majorityFrequency,
  scheduleDescription,
  scheduleNote,
  scheduleTime,
  selectAllAvailable,
  selectedCount,
  toModelCards,
  toggleAppDeep,
  toggleChip,
} from '@/views/Team/monitoringCards'
import {
  FREQUENCY_OPTIONS,
  buildMonitoringMatrix,
  clearMatrix,
  formatRuns,
  frequencyLabel,
  matrixSignature,
  matrixSummary,
  setCellEnabled,
  setCellFrequency,
  toMonitoringTargetsWrite,
  webShortPlatforms,
  appShortPlatforms,
  weeklyRuns,
  withoutUnavailable,
  type MonitoringFrequency,
  type MonitoringMatrix,
} from '@/views/Team/monitoringMatrix'
import { useFrequencyMode } from '@/views/Team/Monitoring/useFrequencyMode'

type CollectionTarget = Schema<'CollectionTargetView'>
type Mode = 'fast' | 'deep'

const api = (
  provider: string,
  engine: string,
  supported: Mode[],
  overrides: Partial<CollectionTarget> = {},
): CollectionTarget => ({
  targetId: null,
  provider,
  engine,
  displayName: engine,
  captureMode: 'api',
  country: 'CN',
  locale: 'zh-CN',
  enabled: true,
  availability: 'available',
  answerCapability: 'supported',
  citationCapability: 'conditional',
  searchQueryCapability: 'conditional',
  evidenceClass: 'api_response',
  monitoringEligible: true,
  supportedAnswerModes: supported,
  defaultAnswerMode: supported[0]!,
  targetKey: `${provider}|${engine}`,
  ...overrides,
})
const app = (engine: string, overrides: Partial<CollectionTarget> = {}) =>
  api('app_collector', engine, ['fast'], {
    channel: 'app',
    captureMode: 'app',
    // 后端：App 支持三档频率，目录不再声明固定频率。
    fixedFrequency: null,
    ...overrides,
  })

const reason = { code: 'CLORO_KEYS_EXHAUSTED', message: '国外模型的采集额度已用完' }
const catalog: CollectionTarget[] = [
  api('doubao_api', 'doubao', ['fast', 'deep'], { displayName: '豆包' }),
  // 国外大模型：后端归入 api 渠道（captureMode = scraped），卡片不显示行名。
  api('cloro', 'chatgpt', ['fast'], {
    captureMode: 'scraped',
    availability: 'unavailable',
    unavailableReason: reason,
  }),
  api('deepseek_api', 'deepseek', ['fast', 'deep']),
  app('doubao', { displayName: '豆包' }),
  app('ernie'),
]
const site = (
  item: CollectionTarget,
  answerMode: Mode,
  frequency: MonitoringFrequency,
  enabled = true,
): CollectionTarget => ({ ...item, answerMode, frequency, enabled })

describe('模型卡片投影', () => {
  it('目录与已有配置返回的安卓行一律忽略：Google 只有一行，勾选不联动，保存体与签名不带 device', () => {
    const desktop = api('cloro', 'google-ai-mode', ['fast'], {
      captureMode: 'scraped',
      device: 'desktop',
    })
    const android = { ...desktop, device: 'android', targetKey: 'android-key' }
    const matrix = buildMonitoringMatrix([android, desktop], {
      configVersion: 1,
      items: [site(android, 'fast', 'daily')],
    })
    expect(matrix.map((row) => row.rowKey)).toEqual(['api:google-ai-mode'])
    expect(matrix[0]!.cells.fast.enabled).toBe(false)
    const [card] = toModelCards(matrix)
    expect(card).toMatchObject({ group: 'international' })
    expect(card!.lines.map((line) => line.label)).toEqual(['手机 App'])
    const on = toggleChip(matrix, 'api:google-ai-mode', 'fast', true, 'weekly')
    expect(matrixSummary(on, 2)).toMatchObject({ enabledCount: 1, weeklyChecks: 2 })
    const write = toMonitoringTargetsWrite(on, 1)
    expect(write.targets).toHaveLength(1)
    expect(write.targets.every((target) => !('device' in target))).toBe(true)
    expect(matrixSignature(on)).not.toContain('device')
    // 只有安卓行的目录：没有任何行。
    expect(buildMonitoringMatrix([android], null)).toEqual([])
  })

  it('同模型官方接口与手机 App 合成一张卡片（官方接口在前），只有 App 的模型单独成卡；不支持的模式不出现', () => {
    const cards = toModelCards(buildMonitoringMatrix(catalog, null))
    expect(cards.map((card) => card.engine)).toEqual(['doubao', 'chatgpt', 'deepseek', 'ernie'])
    const doubao = cards[0]!
    expect(doubao.lines.map((line) => [line.channel, line.label])).toEqual([
      ['api', '官方接口'],
      ['app', '手机 App'],
    ])
    expect(doubao.lines[0]!.chips.map((chip) => chip.label)).toEqual(['快速', '深度'])
    expect(doubao.lines[1]!.chips.map((chip) => chip.mode)).toEqual(['fast'])
    expect(doubao.lines[1]!.fixedFrequency).toBeNull()
    expect(cards[1]!.lines[0]!.chips.map((chip) => chip.mode)).toEqual(['fast'])
    // 国外大模型后端归入 api 渠道，卡片上展示为手机 App 采集。
    expect(
      cards[1]!.lines.map((line) => [line.channel, line.source, line.displaySource, line.label]),
    ).toEqual([['api', 'api', 'app', '手机 App']])
    expect(cards[3]!.lines.map((line) => line.channel)).toEqual(['app'])
  })

  it('卡片分「国内大模型」「国外大模型」两组：国内在前，组内保持目录顺序；国内行名只有官方接口与手机 App', () => {
    const cards = toModelCards(buildMonitoringMatrix(catalog, null))
    expect(cards.map((card) => [card.engine, card.group])).toEqual([
      ['doubao', 'domestic'],
      ['chatgpt', 'international'],
      ['deepseek', 'domestic'],
      ['ernie', 'domestic'],
    ])
    expect(
      groupModelCards(cards).map((section) => [
        section.label,
        section.cards.map((card) => card.engine),
      ]),
    ).toEqual([
      ['国内大模型', ['doubao', 'deepseek', 'ernie']],
      ['国外大模型', ['chatgpt']],
    ])
    const labels = new Set(cards.flatMap((card) => card.lines.map((line) => line.label)))
    expect([...labels].sort()).toEqual(['官方接口', '手机 App'])
    expect(SOURCE_LABELS).toEqual({ api: '官方接口', app: '手机 App', web: '网页端' })
    expect(groupModelCards(cards.filter((card) => card.group === 'domestic'))).toHaveLength(1)
  })

  it('开关带可读名称（国内：模型 渠道 模式；国外：模型 模式）', () => {
    const doubao = toModelCards(buildMonitoringMatrix(catalog, null))[0]!
    expect(doubao.lines[0]!.chips[1]!.ariaLabel).toBe('豆包 官方接口 深度')
    // 手机 App 的勾选框是「启用该 App」，名称不带模式（深度思考是单独的勾选项）。
    expect(doubao.lines[1]!.chips[0]).toMatchObject({ label: '启用', ariaLabel: '豆包 手机 App' })
    expect(chipAriaLabel('DeepSeek', 'api', 'fast')).toBe('DeepSeek 官方接口 快速')
    const chatgpt = toModelCards(buildMonitoringMatrix(catalog, null))[1]!
    expect(chatgpt.lines[0]!.chips[0]!.ariaLabel).toBe('ChatGPT 快速')
    expect(chipAriaLabel('ChatGPT', null, 'deep')).toBe('ChatGPT 深度')
  })

  it('全部渠道不可用：卡片不可用并带原因；已选但不可用的标签可取消、不可新勾选', () => {
    const chatgpt = catalog[1]!
    const matrix = buildMonitoringMatrix(catalog, {
      configVersion: 1,
      items: [site(chatgpt, 'fast', 'daily')],
    })
    const card = toModelCards(matrix).find((item) => item.engine === 'chatgpt')!
    expect(card.available).toBe(false)
    expect(card.unavailableReason).toBe('国外模型的采集额度已用完')
    const chip = card.lines[0]!.chips[0]!
    expect(chip).toMatchObject({ enabled: true, selectable: true, available: false })
    const off = toggleChip(matrix, 'api:chatgpt', 'fast', false, 'daily')
    const offChip = toModelCards(off).find((item) => item.engine === 'chatgpt')!.lines[0]!.chips[0]!
    expect(offChip).toMatchObject({ enabled: false, selectable: false })
    // 不可用后不能再勾选回去。
    expect(toggleChip(off, 'api:chatgpt', 'fast', true, 'daily')).toEqual(off)
    expect(toModelCards(matrix)[0]!.available).toBe(true)
    expect(toModelCards(matrix)[0]!.unavailableReason).toBeNull()
  })

  it('官方接口已关闭：有可用渠道的卡片不显示该渠道，已选中的仍显示供取消', () => {
    const closed = { availability: 'unavailable' as const, unavailableReason: reason }
    const offCatalog = catalog.map((item) =>
      item.provider === 'doubao_api' ? { ...item, ...closed } : item,
    )
    const doubao = (matrix: ReturnType<typeof buildMonitoringMatrix>) =>
      toModelCards(matrix).find((card) => card.engine === 'doubao')!
    expect(doubao(buildMonitoringMatrix(offCatalog, null)).lines.map((l) => l.channel)).toEqual([
      'app',
    ])
    const saved = buildMonitoringMatrix(offCatalog, {
      configVersion: 1,
      items: [site(offCatalog[0]!, 'fast', 'daily')],
    })
    expect(doubao(saved).lines.map((l) => l.channel)).toEqual(['api', 'app'])
    // 全部渠道不可用的卡片仍显示原有行与原因。
    const chatgpt = toModelCards(buildMonitoringMatrix(catalog, null))[1]!
    expect(chatgpt).toMatchObject({ available: false })
    expect(chatgpt.lines).toHaveLength(1)
  })

  it('toggleChip 勾选写入给定频率，取消只改启用；手机 App 与官方接口相同', () => {
    const matrix = buildMonitoringMatrix(catalog, null)
    const on = toggleChip(matrix, 'api:doubao', 'deep', true, 'every_three_days')
    expect(on[0]!.cells.deep).toMatchObject({ enabled: true, frequency: 'every_three_days' })
    const off = toggleChip(on, 'api:doubao', 'deep', false, 'daily')
    expect(off[0]!.cells.deep).toMatchObject({ enabled: false, frequency: 'every_three_days' })
    const appOn = toggleChip(matrix, 'app:doubao', 'fast', true, 'every_three_days')
    expect(appOn.find((row) => row.rowKey === 'app:doubao')!.cells.fast).toMatchObject({
      enabled: true,
      frequency: 'every_three_days',
    })
  })

  it('全选可用不勾选不可用项、新勾选项用给定频率且不改已选项；全部关闭后已选 0 项', () => {
    const deepseek = catalog[2]!
    const matrix = buildMonitoringMatrix(catalog, {
      configVersion: 1,
      items: [site(deepseek, 'fast', 'weekly')],
    })
    expect(selectedCount(matrix)).toBe(1)
    const all = selectAllAvailable(matrix, 'every_three_days')
    const byKey = (key: string) => all.find((row) => row.rowKey === key)!
    expect(byKey('api:chatgpt').cells.fast.enabled).toBe(false)
    expect(byKey('api:deepseek').cells.fast.frequency).toBe('weekly')
    expect(byKey('api:deepseek').cells.deep).toMatchObject({
      enabled: true,
      frequency: 'every_three_days',
    })
    expect(byKey('api:doubao').cells.fast.frequency).toBe('every_three_days')
    expect(byKey('app:doubao').cells.fast).toMatchObject({
      enabled: true,
      frequency: 'every_three_days',
    })
    // 豆包 2 + DeepSeek 2 + 豆包 App 1 + 文心 App 1
    expect(selectedCount(all)).toBe(6)
    expect(selectedCount(clearMatrix(all))).toBe(0)
  })

  it('只改官方接口项后保存体仍带已启用的手机 App 项', () => {
    const [doubao, , , doubaoApp] = catalog
    const matrix = buildMonitoringMatrix(catalog, {
      configVersion: 4,
      items: [site(doubao!, 'fast', 'daily'), site(doubaoApp!, 'fast', 'weekly')],
    })
    const draft = toggleChip(matrix, 'api:doubao', 'deep', true, 'daily')
    const write = toMonitoringTargetsWrite(draft, 4)
    expect(write.targets).toContainEqual(
      expect.objectContaining({ provider: 'app_collector', engine: 'doubao', enabled: true }),
    )
  })
})

describe('三档频率与执行时间', () => {
  it('选项顺序与文案、每周轮数（3天1次 = 7/3）；不再有 1天2次 / 2天1次', () => {
    expect(FREQUENCY_OPTIONS.map((option) => [option.value, option.label])).toEqual([
      ['daily', '1天1次'],
      ['every_three_days', '3天1次'],
      ['weekly', '1周1次'],
    ])
    expect(FREQUENCY_OPTIONS.map((option) => weeklyRuns(option.value))).toEqual([7, 7 / 3, 1])
    expect(FREQUENCY_OPTIONS.map((option) => option.label).join()).not.toMatch(/1天2次|2天1次/)
    expect(frequencyLabel('every_three_days')).toBe('3天1次')
    expect(frequencyLabel(null)).toBe('1天1次')
    expect(formatRuns(7 / 3)).toBe('2.3')
    // 三个 3天1次 的浮点和仍显示为整数。
    expect(formatRuns(7 / 3 + 7 / 3 + 7 / 3)).toBe('7')
    expect(formatRuns(3.5)).toBe('3.5')
  })

  it('手机 App 的每周轮数随频率变化', () => {
    const [, , , doubaoApp] = catalog
    const matrix = buildMonitoringMatrix(catalog, {
      configVersion: 1,
      items: [site(doubaoApp!, 'fast', 'every_three_days')],
    })
    expect(matrix.find((row) => row.rowKey === 'app:doubao')!.cells.fast.frequency).toBe(
      'every_three_days',
    )
    expect(matrixSummary(matrix, 3).weeklyChecks).toBe(7)
  })

  it('执行时刻与说明（默认时刻）：每天只有一轮 12:01，官方接口与手机 App 不再分开写', () => {
    const times = DEFAULT_ROUND_TIMES
    expect(scheduleTime(times)).toBe('12:01')
    expect(scheduleDescription(times, 'daily')).toBe('每天 12:01')
    expect(scheduleDescription(times, 'every_three_days')).toBe('从保存当天起每 3 天的 12:01')
    expect(scheduleDescription(times, 'weekly')).toBe('从保存当天起每周同一天的 12:01')
    expect(scheduleNote(times, 'daily', 'Asia/Shanghai')).toBe(
      '每天 12:01（Asia/Shanghai）开始执行；修改从下一次执行开始生效，不补采已错过的时间。',
    )
    for (const frequency of FREQUENCY_OPTIONS.map((option) => option.value))
      expect(scheduleNote(times, frequency, 'Asia/Shanghai')).not.toMatch(
        /官方接口|手机 App|00:05|21:11|凌晨|晚间|和/,
      )
    expect(STANDARD_COLLECTION_LABEL).toBe('官方接口与国外大模型')
    expect(APP_COLLECTION_LABEL).toBe('国内手机 App')
    expect(SOURCE_HINTS.app).not.toContain('每周 1 次')
    expect(SOURCE_HINTS.app).not.toMatch(/排队|排不到/)
    expect(WEB_COLLECTION_LABEL).toBe('国内网页端')
    // 官方接口、手机 App、网页端三条说明；网页端只有快速、与 App 分开计费。
    expect(Object.keys(SOURCE_HINTS).sort()).toEqual(['api', 'app', 'web'])
    expect(SOURCE_HINTS.api + SOURCE_HINTS.app).not.toMatch(/网页|安卓|Cloro/)
    expect(SOURCE_HINTS.web).toMatch(/网页/)
    expect(SOURCE_HINTS.web).not.toMatch(/安卓|Cloro|深度思考/)
    expect(frequencyScopeNote(false, false)).toBe('频率作用于全部已选的模型。')
    expect(frequencyScopeNote(true, false)).toBe('频率作用于全部已选的模型（含国内手机 App）。')
    expect(frequencyScopeNote(false, true)).toBe('频率作用于全部已选的模型（含国内网页端）。')
    expect(frequencyScopeNote(true, true)).toBe(
      '频率作用于全部已选的模型（含国内手机 App 与网页端）。',
    )
  })

  it('执行时刻按接口返回的每日监控时刻显示（非默认时刻），不再写死 12:01', () => {
    const times = { mainLocalTime: '10:30' }
    expect(scheduleTime(times)).toBe('10:30')
    expect(scheduleDescription(times, 'every_three_days')).toBe('从保存当天起每 3 天的 10:30')
    expect(scheduleNote(times, 'weekly', '按各品牌自己的时区')).toBe(
      '从保存当天起每周同一天的 10:30（按各品牌自己的时区）开始执行；修改从下一次执行开始生效，不补采已错过的时间。',
    )
    expect(scheduleNote(times, 'daily', 'Asia/Tokyo')).toBe(
      '每天 10:30（Asia/Tokyo）开始执行；修改从下一次执行开始生效，不补采已错过的时间。',
    )
    expect(scheduleNote(times, 'daily', 'Asia/Tokyo')).not.toMatch(/12:01/)
  })
})

describe('统一频率', () => {
  const [doubao, , deepseek, doubaoApp] = catalog
  it('none / uniform / mixed；手机 App 参与判断；统一后包含手机 App', () => {
    expect(frequencyState(buildMonitoringMatrix(catalog, null))).toEqual({ kind: 'none' })
    const onlyApp = buildMonitoringMatrix(catalog, {
      configVersion: 1,
      items: [site(doubaoApp!, 'fast', 'weekly')],
    })
    expect(frequencyState(onlyApp)).toEqual({ kind: 'uniform', frequency: 'weekly' })
    const uniform = buildMonitoringMatrix(catalog, {
      configVersion: 1,
      items: [
        site(doubao!, 'fast', 'daily'),
        site(deepseek!, 'deep', 'daily'),
        site(doubaoApp!, 'fast', 'daily'),
      ],
    })
    expect(frequencyState(uniform)).toEqual({ kind: 'uniform', frequency: 'daily' })
    const mixed = setCellFrequency(uniform, 'app:doubao', 'fast', 'weekly')
    expect(frequencyState(mixed)).toEqual({ kind: 'mixed', frequencies: ['daily', 'weekly'] })
    const unified = applyUniformFrequency(mixed, 'every_three_days')
    expect(frequencyState(unified)).toEqual({ kind: 'uniform', frequency: 'every_three_days' })
    expect(unified.find((row) => row.rowKey === 'app:doubao')!.cells.fast.frequency).toBe(
      'every_three_days',
    )
    // 未选格的频率不影响签名。
    expect(matrixSignature(applyUniformFrequency(uniform, 'daily'))).toBe(matrixSignature(uniform))
  })

  it('目录声明固定频率的行（旧 API）不参与判断也不被统一', () => {
    const fixed = [...catalog.slice(0, 3), app('doubao', { fixedFrequency: 'weekly' })]
    const matrix = buildMonitoringMatrix(fixed, {
      configVersion: 1,
      items: [site(doubao!, 'fast', 'daily'), site(fixed[3]!, 'fast', 'weekly')],
    })
    expect(frequencyState(matrix)).toEqual({ kind: 'uniform', frequency: 'daily' })
    const unified = applyUniformFrequency(matrix, 'every_three_days')
    expect(unified.find((row) => row.rowKey === 'app:doubao')!.cells.fast.frequency).toBe('weekly')
  })

  it('majorityFrequency：取已选项中最多的一档，并列取更高频；没有已选项为 null', () => {
    const saved = (items: CollectionTarget[]) =>
      buildMonitoringMatrix(catalog, { configVersion: 1, items })
    expect(majorityFrequency(saved([]))).toBeNull()
    expect(
      majorityFrequency(
        saved([
          site(doubao!, 'fast', 'weekly'),
          site(doubao!, 'deep', 'weekly'),
          site(deepseek!, 'fast', 'daily'),
        ]),
      ),
    ).toBe('weekly')
    // 1 : 1 并列 → 更高频的 1天1次；手机 App 计入。
    expect(
      majorityFrequency(
        saved([site(doubao!, 'fast', 'weekly'), site(doubaoApp!, 'fast', 'daily')]),
      ),
    ).toBe('daily')
    expect(
      majorityFrequency(
        saved([site(doubao!, 'fast', 'every_three_days'), site(deepseek!, 'fast', 'weekly')]),
      ),
    ).toBe('every_three_days')
  })
})

describe('监测设置统一频率（useFrequencyMode）', () => {
  const [doubao, , deepseek, doubaoApp] = catalog
  const saved = (items: CollectionTarget[]) =>
    buildMonitoringMatrix(catalog, { configVersion: 1, items })
  function setup(baselineMatrix: ReturnType<typeof saved>) {
    const draft = ref(baselineMatrix)
    const scope = effectScope()
    const mode = scope.run(() =>
      useFrequencyMode({ baseline: () => baselineMatrix, draft, resetKey: () => 'k' }),
    )!
    return { draft, mode, scope }
  }
  const mixedItems = [
    site(doubao!, 'fast', 'daily'),
    site(deepseek!, 'deep', 'weekly'),
    site(doubaoApp!, 'fast', 'weekly'),
  ]
  const appFrequency = (matrix: ReturnType<typeof saved>) =>
    matrix.find((row) => row.rowKey === 'app:doubao')!.cells.fast.frequency

  it('加载混合配置：显示占多数的频率并提示，不改草稿', () => {
    const baseline = saved(mixedItems)
    const { draft, mode, scope } = setup(baseline)
    expect(mode.globalFrequency.value).toBe('weekly')
    expect(mode.mixed.value).toBe(true)
    expect(draft.value).toStrictEqual(baseline)
    expect(frequencyState(draft.value).kind).toBe('mixed')
    scope.stop()
  })

  it('选择频率作用于全部已选项（含手机 App）；再次选择当前档也会统一混合配置', () => {
    const { draft, mode, scope } = setup(saved(mixedItems))
    mode.setGlobalFrequency('weekly')
    expect(mode.state.value).toEqual({ kind: 'uniform', frequency: 'weekly' })
    mode.setGlobalFrequency('every_three_days')
    expect(frequencyState(draft.value)).toEqual({ kind: 'uniform', frequency: 'every_three_days' })
    expect(appFrequency(draft.value)).toBe('every_three_days')
    scope.stop()
  })

  it('编辑模型卡片：新勾选项用当前频率；混合配置的任何修改都统一为当前频率', () => {
    const { draft, mode, scope } = setup(saved(mixedItems))
    mode.edit(toggleChip(draft.value, 'api:doubao', 'deep', true, mode.globalFrequency.value))
    expect(draft.value.find((row) => row.rowKey === 'api:doubao')!.cells.deep).toMatchObject({
      enabled: true,
      frequency: 'weekly',
    })
    expect(mode.state.value).toEqual({ kind: 'uniform', frequency: 'weekly' })
    expect(mode.mixed.value).toBe(false)
    scope.stop()
  })

  it('一致配置：编辑不改其他项；回到已保存的混合选择时保持原样；unify 只在混合时统一', () => {
    const uniform = saved([site(doubao!, 'fast', 'daily'), site(doubaoApp!, 'fast', 'daily')])
    const { draft, mode, scope } = setup(uniform)
    expect(mode.globalFrequency.value).toBe('daily')
    mode.edit(toggleChip(draft.value, 'api:deepseek', 'fast', true, 'daily'))
    expect(mode.state.value).toEqual({ kind: 'uniform', frequency: 'daily' })
    const before = draft.value
    mode.unify()
    expect(draft.value).toBe(before)
    expect(mode.state.value).toEqual({ kind: 'uniform', frequency: 'daily' })
    scope.stop()

    const baseline = saved(mixedItems)
    const mixed = setup(baseline)
    // 原样写回已保存的混合选择（如取消后再勾选回同一频率）不改写草稿。
    mixed.mode.edit(baseline)
    expect(mixed.draft.value).toStrictEqual(baseline)
    expect(mixed.mode.mixed.value).toBe(true)
    mixed.mode.unify()
    expect(mixed.mode.state.value).toEqual({ kind: 'uniform', frequency: 'weekly' })
    mixed.scope.stop()
  })
})

describe('手机 App 开启深度思考', () => {
  afterEach(() => vi.restoreAllMocks())
  // 豆包 App 提供深度思考（加收积分由目录给出）；Kimi App 只有快速；元宝 App 平台已不提供深度思考。
  const deepCatalog: CollectionTarget[] = [
    api('doubao_api', 'doubao', ['fast', 'deep'], { displayName: '豆包' }),
    app('doubao', {
      displayName: '豆包',
      supportedAnswerModes: ['fast', 'deep'],
      deepThinkingExtraCredits: 5,
    }),
    app('kimi', { displayName: 'Kimi' }),
    app('tencent_yuanbao', { displayName: '元宝' }),
  ]
  const [, doubaoApp, kimiApp, yuanbaoApp] = deepCatalog
  const appLine = (matrix: MonitoringMatrix, engine: string) =>
    toModelCards(matrix)
      .find((card) => card.engine === engine)!
      .lines.find((line) => line.channel === 'app')!
  const appTargets = (matrix: MonitoringMatrix, engine: string) =>
    toMonitoringTargetsWrite(matrix, 1).targets.filter(
      (target) => target.provider === 'app_collector' && target.engine === engine,
    )

  it('目录提供深度思考的平台多一项「开启深度思考」（App 未启用时不可勾选）；只提供快速的平台没有这一项', () => {
    const matrix = buildMonitoringMatrix(deepCatalog, null)
    const doubao = appLine(matrix, 'doubao')
    expect(doubao.chips.map((chip) => chip.mode)).toEqual(['fast'])
    expect(doubao.deep).toEqual({
      ariaLabel: '豆包 手机 App 开启深度思考',
      enabled: false,
      selectable: false,
      offered: true,
      extraCredits: 5,
      unavailable: false,
    })
    expect(appLine(matrix, 'kimi').deep).toBeNull()
    expect(appLine(matrix, 'tencent_yuanbao').deep).toBeNull()
    // App 未启用：勾选深度思考不生效。
    expect(toggleAppDeep(matrix, 'app:doubao', true)).toEqual(matrix)
    const on = toggleChip(matrix, 'app:doubao', 'fast', true, 'daily')
    expect(appLine(on, 'doubao').deep).toMatchObject({ enabled: false, selectable: true })
    const deep = toggleAppDeep(on, 'app:doubao', true)
    expect(appLine(deep, 'doubao').deep).toMatchObject({ enabled: true, selectable: true })
    // 只提供快速的平台不能开启。
    const kimi = toggleChip(matrix, 'app:kimi', 'fast', true, 'daily')
    expect(toggleAppDeep(kimi, 'app:kimi', true)).toEqual(kimi)
  })

  it('「+N 积分」取目录的 deepThinkingExtraCredits，不写死；没有给出时不显示', () => {
    const withValue = (value: CollectionTarget['deepThinkingExtraCredits']) =>
      appLine(
        buildMonitoringMatrix([{ ...doubaoApp!, deepThinkingExtraCredits: value }], null),
        'doubao',
      ).deep!.extraCredits
    expect(withValue(7)).toBe(7)
    expect(withValue('5')).toBe(5)
    expect(withValue(null)).toBeNull()
    expect(withValue(undefined)).toBeNull()
    expect(extraCreditsLabel(7)).toBe('+7 积分')
    expect(extraCreditsLabel(null)).toBe('')
    // 「基础 X 积分/次」只在单价已知时显示。
    expect(baseCreditsLabel(10)).toBe('基础 10 积分/次')
    expect(baseCreditsLabel(null)).toBe('')
    expect(baseCreditsLabel(undefined)).toBe('')
  })

  it('载入已保存的深度 App 目标：App 已启用、深度思考已勾选，没有告警', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const matrix = buildMonitoringMatrix(deepCatalog, {
      configVersion: 1,
      items: [{ ...site(doubaoApp!, 'deep', 'weekly'), targetKey: 'app-doubao' }],
    })
    const row = matrix.find((item) => item.rowKey === 'app:doubao')!
    expect(row.cells.fast).toMatchObject({
      enabled: true,
      frequency: 'weekly',
      targetKey: 'app-doubao',
    })
    expect(row.cells.deep.enabled).toBe(false)
    expect(row.appDeep).toMatchObject({ enabled: true, stored: true, offered: true })
    expect(appLine(matrix, 'doubao').deep).toMatchObject({ enabled: true, unavailable: false })
    expect(selectedCount(matrix)).toBe(1)
    expect(warn).not.toHaveBeenCalled()
    // 已停用的深度目标只带回频率，不勾选。
    const disabled = buildMonitoringMatrix(deepCatalog, {
      configVersion: 1,
      items: [site(doubaoApp!, 'deep', 'weekly', false)],
    })
    expect(disabled.find((item) => item.rowKey === 'app:doubao')!.appDeep).toMatchObject({
      enabled: false,
      stored: false,
    })
  })

  it('保存：深度为 answerMode = deep，快速与原来一样为 fast；每个平台只发一个 App 目标', () => {
    const on = toggleChip(
      buildMonitoringMatrix(deepCatalog, null),
      'app:doubao',
      'fast',
      true,
      'daily',
    )
    expect(appTargets(on, 'doubao')).toEqual([
      expect.objectContaining({ enabled: true, answerMode: 'fast', frequency: 'daily' }),
    ])
    const deep = toggleAppDeep(on, 'app:doubao', true)
    expect(appTargets(deep, 'doubao')).toEqual([
      {
        provider: 'app_collector',
        engine: 'doubao',
        captureMode: 'app',
        country: 'CN',
        locale: 'zh-CN',
        answerMode: 'deep',
        frequency: 'daily',
        enabled: true,
      },
    ])
    // 草稿签名随深度思考变化（页面据此标记有修改并重新预估），汇总归入「深度思考」。
    expect(matrixSignature(deep)).not.toBe(matrixSignature(on))
    expect(matrixSignature(toggleAppDeep(deep, 'app:doubao', false))).toBe(matrixSignature(on))
    expect(matrixSummary(deep, null).groups.map((group) => group.mode)).toEqual(['deep'])
    expect(selectedCount(deep)).toBe(1)
  })

  it('取消 App 一并取消深度思考；全部关闭同样清除；重新启用 App 时深度思考不自动恢复', () => {
    const deep = toggleAppDeep(
      toggleChip(buildMonitoringMatrix(deepCatalog, null), 'app:doubao', 'fast', true, 'daily'),
      'app:doubao',
      true,
    )
    const off = toggleChip(deep, 'app:doubao', 'fast', false, 'daily')
    expect(appLine(off, 'doubao').deep).toMatchObject({ enabled: false, selectable: false })
    expect(appTargets(off, 'doubao')).toEqual([
      expect.objectContaining({ enabled: false, answerMode: 'fast' }),
    ])
    expect(appLine(clearMatrix(deep), 'doubao').deep!.enabled).toBe(false)
    expect(appLine(setCellEnabled(deep, 'app:doubao', 'fast', false), 'doubao').deep!.enabled).toBe(
      false,
    )
    const again = toggleChip(off, 'app:doubao', 'fast', true, 'daily')
    expect(appLine(again, 'doubao').deep!.enabled).toBe(false)
  })

  it('D9：已保存为深度但平台已不提供深度思考——保持勾选并提示，可以取消，取消后不能再勾选', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const matrix = buildMonitoringMatrix(deepCatalog, {
      configVersion: 1,
      items: [site(yuanbaoApp!, 'deep', 'weekly'), site(kimiApp!, 'fast', 'weekly')],
    })
    expect(warn).not.toHaveBeenCalled()
    expect(appLine(matrix, 'tencent_yuanbao').deep).toEqual({
      ariaLabel: '腾讯元宝 手机 App 开启深度思考',
      enabled: true,
      selectable: true,
      offered: false,
      extraCredits: null,
      unavailable: true,
    })
    expect(APP_DEEP_UNAVAILABLE_HINT).toBe('深度思考暂不可用，取消勾选可恢复快速采集')
    // 原样保存仍为深度（后端接受保存前已经是深度的平台）。
    expect(appTargets(matrix, 'tencent_yuanbao')).toEqual([
      expect.objectContaining({ enabled: true, answerMode: 'deep' }),
    ])
    // 只提供快速的 Kimi 与原来一样。
    expect(appLine(matrix, 'kimi').deep).toBeNull()
    const off = toggleAppDeep(matrix, 'app:tencent_yuanbao', false)
    expect(appLine(off, 'tencent_yuanbao').deep).toMatchObject({
      enabled: false,
      selectable: false,
      unavailable: false,
    })
    expect(appTargets(off, 'tencent_yuanbao')).toEqual([
      expect.objectContaining({ enabled: true, answerMode: 'fast' }),
    ])
    expect(toggleAppDeep(off, 'app:tencent_yuanbao', true)).toEqual(off)
  })

  it('已保存的深度 App 当前不可用：已保存矩阵里不勾选 App，深度思考随之取消', () => {
    const offline = { ...doubaoApp!, availability: 'unavailable' as const }
    const matrix = withoutUnavailable(
      buildMonitoringMatrix([offline], {
        configVersion: 1,
        items: [site(offline, 'deep', 'weekly')],
      }),
    )
    expect(matrix[0]!.cells.fast.enabled).toBe(false)
    expect(matrix[0]!.appDeep!.enabled).toBe(false)
  })
})

describe('网页端行（web_collector）', () => {
  const web = (engine: string, overrides: Partial<CollectionTarget> = {}) =>
    api('web_collector', engine, ['fast'], {
      channel: 'web',
      captureMode: 'consumer_web',
      fixedFrequency: null,
      targetKey: `web|${engine}`,
      ...overrides,
    })
  const appErnie = app('ernie', {
    availability: 'unavailable',
    unavailableReason: { code: 'APP_CONTENT_UNREADABLE', message: 'App 内容无法读取' },
  })
  const webCatalog: CollectionTarget[] = [
    api('doubao_api', 'doubao', ['fast', 'deep'], { displayName: '豆包' }),
    api('cloro', 'chatgpt', ['fast'], { captureMode: 'scraped' }),
    app('doubao', { displayName: '豆包' }),
    appErnie,
    web('doubao', { displayName: '豆包' }),
    web('ernie', { displayName: '文心一言' }),
  ]

  it('卡片内依次为官方接口、手机 App、网页端；网页端只有「启用」，没有深度思考；国外卡片没有网页端', () => {
    const cards = toModelCards(buildMonitoringMatrix(webCatalog, null))
    expect(cards.map((card) => card.engine)).toEqual(['doubao', 'chatgpt', 'ernie'])
    const doubao = cards[0]!
    expect(doubao.lines.map((line) => [line.rowKey, line.source, line.label])).toEqual([
      ['api:doubao', 'api', '官方接口'],
      ['app:doubao', 'app', '手机 App'],
      ['web:doubao', 'web', '网页端'],
    ])
    const webLine = doubao.lines[2]!
    expect(webLine.deep).toBeNull()
    expect(webLine.displaySource).toBe('web')
    expect(webLine.chips).toEqual([
      expect.objectContaining({ mode: 'fast', label: '启用', ariaLabel: '豆包 网页端' }),
    ])
    expect(cards[1]!.lines.map((line) => line.source)).toEqual(['api'])
  })

  it('文心卡片：App 不可用且未选时隐藏，只显示可用的网页端行；名称为「文心」', () => {
    const ernie = toModelCards(buildMonitoringMatrix(webCatalog, null)).find(
      (card) => card.engine === 'ernie',
    )!
    expect(ernie).toMatchObject({ label: '文心', group: 'domestic', available: true })
    expect(ernie.unavailableReason).toBeNull()
    expect(ernie.lines.map((line) => line.rowKey)).toEqual(['web:ernie'])
    // 网页采集开关关闭（目录没有网页端行）：文心只剩不可用的 App 行，整卡置灰并带原因。
    const closed = toModelCards(
      buildMonitoringMatrix(
        webCatalog.filter((item) => item.provider !== 'web_collector'),
        null,
      ),
    ).find((card) => card.engine === 'ernie')!
    expect(closed).toMatchObject({ available: false, unavailableReason: 'App 内容无法读取' })
    expect(closed.lines.map((line) => line.rowKey)).toEqual(['app:ernie'])
  })

  it('全选可用包含可用的网页端，已选数计入；全部关闭清空；保存体显式提交网页端停用', () => {
    const matrix = buildMonitoringMatrix(webCatalog, null)
    const all = selectAllAvailable(matrix, 'weekly')
    expect(selectedCount(all)).toBe(6)
    expect(matrixSummary(all, null)).toMatchObject({ enabledAppCount: 1, enabledWebCount: 2 })
    expect(all.find((row) => row.rowKey === 'web:ernie')!.cells.fast).toMatchObject({
      enabled: true,
      frequency: 'weekly',
    })
    expect(selectedCount(clearMatrix(all))).toBe(0)
    const onlyWeb = toggleChip(matrix, 'web:ernie', 'fast', true, 'daily')
    const write = toMonitoringTargetsWrite(onlyWeb, 2)
    expect(
      write.targets
        .filter((target) => target.provider !== 'doubao_api' && target.provider !== 'cloro')
        .map((target) => [target.provider, target.engine, target.enabled, target.answerMode]),
    ).toEqual([
      ['app_collector', 'doubao', false, 'fast'],
      ['web_collector', 'doubao', false, 'fast'],
      ['app_collector', 'ernie', false, 'fast'],
      ['web_collector', 'ernie', true, 'fast'],
    ])
    expect(
      write.targets.find((target) => target.engine === 'ernie' && target.enabled),
    ).toMatchObject({
      captureMode: 'consumer_web',
      country: 'CN',
      locale: 'zh-CN',
      frequency: 'daily',
    })
  })

  it('预计消耗明细：按本地勾选拆成官方接口与国外大模型 / 国内手机 App / 国内网页端，合计与顶层一致', () => {
    const view = {
      weeklyCredits: 700,
      channels: {
        api: { targets: 1, weeklyChecks: 14, weeklyCredits: 140 },
        app: {
          targets: 1,
          weeklyChecks: 7,
          weeklyCredits: 70,
          platforms: [
            { engine: 'doubao', weeklyCapacity: 4, weeklyDemand: 7, expectedUncollected: 3 },
          ],
          excludedPrompts: [],
          firstResultAt: null,
        },
        web: {
          targets: 2,
          weeklyChecks: '49',
          weeklyCredits: '490',
          platforms: [
            { engine: 'kimi', weeklyCapacity: 10, weeklyDemand: 49, expectedUncollected: '39' },
            { engine: 'ernie', weeklyCapacity: 60, weeklyDemand: 49, expectedUncollected: 0 },
          ],
        },
      },
    } as unknown as Schema<'MonitoringTargetsEstimateView'>
    const both = estimateBreakdown(view, { enabledAppCount: 1, enabledWebCount: 2 })
    expect(both).toEqual([
      { label: '官方接口与国外大模型', weekly: 140 },
      { label: '国内手机 App', weekly: 70 },
      { label: '国内网页端', weekly: 490 },
    ])
    expect(both.reduce((sum, row) => sum + row.weekly, 0)).toBe(700)
    expect(
      estimateBreakdown(view, { enabledAppCount: 0, enabledWebCount: 1 }).map((row) => row.label),
    ).toEqual(['官方接口与国外大模型', '国内网页端'])
    expect(
      estimateBreakdown(view, { enabledAppCount: 1, enabledWebCount: 0 }).map((row) => row.label),
    ).toEqual(['官方接口与国外大模型', '国内手机 App'])
    // 没有 App / 网页端勾选，或响应没有渠道分项：只有一行，取顶层。
    expect(estimateBreakdown(view, { enabledAppCount: 0, enabledWebCount: 0 })).toEqual([
      { label: '官方接口与国外大模型', weekly: 700 },
    ])
    expect(
      estimateBreakdown({ ...view, channels: null }, { enabledAppCount: 0, enabledWebCount: 1 }),
    ).toEqual([{ label: '官方接口与国外大模型', weekly: 700 }])
    expect(estimateBreakdown(null, { enabledAppCount: 1, enabledWebCount: 1 })).toEqual([])
    // 产能不足按渠道分开：App 看设备，网页端看网页账号。
    expect(appShortPlatforms(view)).toEqual(['豆包'])
    expect(webShortPlatforms(view)).toEqual(['Kimi'])
    expect(webShortPlatforms({ ...view, channels: null })).toEqual([])
  })
})
