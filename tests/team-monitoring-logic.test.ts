import { effectScope, nextTick, ref } from 'vue'
import { useFrequencyMode } from '@/views/Team/Monitoring/useFrequencyMode'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Schema } from '@/types'
import {
  buildDefaultMatrix,
  canEditBrandTargets,
  defaultBrandId,
  TEAM_MONITORING_TEXT,
  brandSubjectTag,
  querySiteId,
  resolveSubject,
  toDefaultCells,
  type TeamMonitoringBrand,
  type TeamMonitoringCell,
} from '@/views/Team/Monitoring/logic'
import {
  appShortPlatforms,
  catalogRows,
  cellSelectable,
  creditPeriod,
  matrixSignature,
  matrixSummary,
  perPeriod,
  setCellEnabled,
  setCellFrequency,
  withoutUnavailable,
  type MonitoringFrequency,
} from '@/views/Team/monitoringMatrix'

type CollectionTarget = Schema<'CollectionTargetView'>
type Mode = 'fast' | 'deep'

const api = (
  provider: string,
  engine: string,
  supported: Mode[],
  defaultMode: Mode,
  overrides: Partial<CollectionTarget> = {},
): CollectionTarget => ({
  targetId: null,
  provider,
  engine,
  displayName: engine,
  captureMode: provider === 'cloro' ? 'scraped' : 'api',
  country: provider === 'cloro' ? 'US' : 'CN',
  locale: provider === 'cloro' ? 'en-US' : 'zh-CN',
  enabled: true,
  availability: 'available',
  answerCapability: 'supported',
  citationCapability: 'conditional',
  searchQueryCapability: 'conditional',
  evidenceClass: 'api_response',
  monitoringEligible: true,
  supportedAnswerModes: supported,
  defaultAnswerMode: defaultMode,
  targetKey: `${provider}|${engine}`,
  ...overrides,
})
// 与后端目录同序：Cloro（只有快速）→ 豆包（默认深度）→ DeepSeek → Kimi（不可用）→ 国内网页采集（不可监控，隐藏）。
const catalog: CollectionTarget[] = [
  api('cloro', 'chatgpt', ['fast'], 'fast'),
  api('cloro', 'gemini', ['fast'], 'fast'),
  api('doubao_api', 'doubao', ['fast', 'deep'], 'deep'),
  api('deepseek_api', 'deepseek', ['fast', 'deep'], 'fast'),
  api('packy_kimi', 'kimi', ['fast', 'deep'], 'fast', { availability: 'unavailable' }),
  api('domestic_collector', 'deepseek', ['fast'], 'fast', {
    captureMode: 'consumer_web',
    monitoringEligible: false,
  }),
]
const cell = (
  provider: string,
  engine: string,
  answerMode: Mode,
  frequency: TeamMonitoringCell['frequency'] = 'daily',
  displayName = engine,
): TeamMonitoringCell => ({ provider, engine, displayName, answerMode, frequency })
const brand = (
  siteId: string,
  displayName: string,
  followsTeamDefault: boolean,
  cells: TeamMonitoringCell[] = [],
): TeamMonitoringBrand => ({
  siteId,
  displayName,
  followsTeamDefault,
  monitoringStarted: true,
  targetConfigVersion: 3,
  cells,
})
const cellsOf = (matrix: ReturnType<typeof buildDefaultMatrix>, engine: string) =>
  matrix.find((row) => row.engine === engine)!.cells

describe('团队默认配置 ↔ 矩阵', () => {
  afterEach(() => vi.restoreAllMocks())

  it('基线（configVersion = 0）：只勾选 ChatGPT 快速 1次/天，行结构与品牌矩阵一致且隐藏国内网页采集', () => {
    const matrix = buildDefaultMatrix(catalog, [cell('cloro', 'chatgpt', 'fast')])
    expect(matrix.map((row) => row.engine)).toEqual([
      'chatgpt',
      'gemini',
      'doubao',
      'deepseek',
      'kimi',
    ])
    expect(cellsOf(matrix, 'chatgpt').fast).toMatchObject({
      enabled: true,
      frequency: 'daily',
      targetKey: null,
    })
    expect(cellsOf(matrix, 'chatgpt').deep.supported).toBe(false)
    const summary = matrixSummary(matrix, null)
    expect(summary.enabledCount).toBe(1)
    // 可勾选：chatgpt、gemini 各 1，豆包 / DeepSeek 各 2；Kimi 不可用且未勾选 → 0。
    expect(summary.selectableCount).toBe(6)
    expect(summary.weeklyRunsPerPrompt).toBe(7)
  })

  it('按模式与频率标记；豆包默认模式已由后端解析为 deep', () => {
    const matrix = buildDefaultMatrix(catalog, [
      cell('doubao_api', 'doubao', 'deep', 'every_three_days'),
      cell('deepseek_api', 'deepseek', 'fast', 'weekly'),
      cell('deepseek_api', 'deepseek', 'deep', 'daily'),
    ])
    expect(cellsOf(matrix, 'doubao').deep).toMatchObject({
      enabled: true,
      frequency: 'every_three_days',
    })
    expect(cellsOf(matrix, 'doubao').fast.enabled).toBe(false)
    expect(cellsOf(matrix, 'deepseek').fast).toMatchObject({ enabled: true, frequency: 'weekly' })
    expect(matrixSummary(matrix, null).weeklyRunsPerPrompt).toBeCloseTo(7 / 3 + 1 + 7)
  })

  it('目录中已没有的模型补在末尾、不可用，只能取消；不支持的模式与 Provider 不一致的单元格忽略并告警', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const matrix = buildDefaultMatrix(catalog, [
      cell('packy_legacy', 'legacy', 'deep', 'weekly', 'Legacy Model'),
      cell('cloro', 'chatgpt', 'deep'),
      cell('other_api', 'deepseek', 'fast'),
      cell('packy_kimi', 'kimi', 'fast'),
    ])
    const legacy = matrix.at(-1)!
    expect(legacy).toMatchObject({ engine: 'legacy', label: 'Legacy Model', available: false })
    expect(legacy.cells.deep).toMatchObject({ supported: true, enabled: true, frequency: 'weekly' })
    expect(legacy.cells.fast.supported).toBe(false)
    expect(cellSelectable(legacy, 'deep')).toBe(true)
    expect(setCellEnabled(matrix, 'api:legacy', 'deep', false).at(-1)!.cells.deep.enabled).toBe(
      false,
    )
    expect(cellsOf(matrix, 'chatgpt').fast.enabled).toBe(false)
    expect(cellsOf(matrix, 'deepseek').fast.enabled).toBe(false)
    // 不可用模型保留已勾选。
    expect(cellsOf(matrix, 'kimi').fast).toMatchObject({ enabled: true, available: false })
    expect(warn).toHaveBeenCalledTimes(2)
  })

  it('toDefaultCells 只发送已勾选单元格的 provider / engine / answerMode / frequency', () => {
    let matrix = buildDefaultMatrix(catalog, [cell('cloro', 'chatgpt', 'fast')])
    matrix = setCellEnabled(matrix, 'api:doubao', 'fast', true)
    matrix = setCellFrequency(matrix, 'api:doubao', 'fast', 'every_three_days')
    expect(toDefaultCells(matrix)).toEqual([
      { provider: 'cloro', engine: 'chatgpt', answerMode: 'fast', frequency: 'daily' },
      {
        provider: 'doubao_api',
        engine: 'doubao',
        answerMode: 'fast',
        frequency: 'every_three_days',
      },
    ])
    expect(toDefaultCells(buildDefaultMatrix(catalog, []))).toEqual([])
  })

  it('团队默认单元格里的安卓单元格忽略：不生成行、不下发，也不带 device', () => {
    const matrix = buildDefaultMatrix(catalog, [
      { ...cell('cloro', 'chatgpt', 'fast'), device: 'android' },
      cell('cloro', 'gemini', 'fast'),
    ])
    expect(matrix.some((row) => row.rowKey.endsWith(':android'))).toBe(false)
    expect(cellsOf(matrix, 'chatgpt').fast.enabled).toBe(false)
    expect(toDefaultCells(matrix)).toEqual([
      { provider: 'cloro', engine: 'gemini', answerMode: 'fast', frequency: 'daily' },
    ])
  })

  it('团队与品牌摘要区分同一平台的 App 和 API，只下发启用的默认单元格', () => {
    const app = api('app_collector', 'doubao', ['fast'], 'fast', {
      channel: 'app',
      captureMode: 'app',
      fixedFrequency: null,
    })
    const enabled = [
      cell('doubao_api', 'doubao', 'fast'),
      cell('app_collector', 'doubao', 'fast', 'every_three_days'),
    ]
    const matrix = buildDefaultMatrix([...catalog, app], enabled)
    const apiIndex = matrix.findIndex((row) => row.rowKey === 'api:doubao')
    expect(matrix[apiIndex + 1]).toMatchObject({
      rowKey: 'app:doubao',
      fixedFrequency: null,
      cells: { fast: { enabled: true, frequency: 'every_three_days' }, deep: { supported: false } },
    })
    const onlyApp = setCellEnabled(matrix, 'api:doubao', 'fast', false)
    expect(toDefaultCells(onlyApp)).toEqual([
      {
        provider: 'app_collector',
        engine: 'doubao',
        answerMode: 'fast',
        frequency: 'every_three_days',
      },
    ])
    // App 单元格的频率可改（不再固定每周）。
    expect(
      toDefaultCells(setCellFrequency(onlyApp, 'app:doubao', 'fast', 'weekly'))[0]!.frequency,
    ).toBe('weekly')
    expect(toDefaultCells(setCellEnabled(onlyApp, 'app:doubao', 'fast', false))).toEqual([])
  })

  it('团队默认单元格不带 channel：按 Provider 识别网页端（web:<engine>），紧跟同平台 App；只下发快速', () => {
    const app = api('app_collector', 'doubao', ['fast'], 'fast', {
      channel: 'app',
      captureMode: 'app',
    })
    const web = (engine: string) =>
      api('web_collector', engine, ['fast'], 'fast', {
        channel: 'web',
        captureMode: 'consumer_web',
      })
    const matrix = buildDefaultMatrix(
      [...catalog, app, web('doubao'), web('ernie')],
      [cell('web_collector', 'doubao', 'fast'), cell('web_collector', 'ernie', 'fast', 'weekly')],
    )
    const keys = matrix.map((row) => row.rowKey)
    expect(keys.slice(keys.indexOf('api:doubao'), keys.indexOf('api:doubao') + 3)).toEqual([
      'api:doubao',
      'app:doubao',
      'web:doubao',
    ])
    expect(keys.at(-1)).toBe('web:ernie')
    expect(toDefaultCells(matrix)).toEqual([
      { provider: 'web_collector', engine: 'doubao', answerMode: 'fast', frequency: 'daily' },
      { provider: 'web_collector', engine: 'ernie', answerMode: 'fast', frequency: 'weekly' },
    ])
  })

  it('目录外的 App 单元格（orphan）不固定频率', () => {
    const matrix = buildDefaultMatrix(catalog, [cell('app_collector', 'qwen', 'fast', 'daily')])
    expect(matrix.at(-1)).toMatchObject({
      rowKey: 'app:qwen',
      fixedFrequency: null,
      available: false,
      cells: { fast: { enabled: true, frequency: 'daily' } },
    })
  })

  it('同一配置的签名稳定（单元格顺序无关），用于判断草稿是否有改动', () => {
    const a = buildDefaultMatrix(catalog, [
      cell('cloro', 'chatgpt', 'fast'),
      cell('deepseek_api', 'deepseek', 'deep'),
    ])
    const b = buildDefaultMatrix(catalog, [
      cell('deepseek_api', 'deepseek', 'deep'),
      cell('cloro', 'chatgpt', 'fast'),
    ])
    expect(matrixSignature(a)).toBe(matrixSignature(b))
    expect(matrixSignature(setCellEnabled(a, 'api:gemini', 'fast', true))).not.toBe(
      matrixSignature(a),
    )
  })
})

describe('团队默认配置：手机 App 开启深度思考', () => {
  afterEach(() => vi.restoreAllMocks())
  const appRow = (engine: string, deep: boolean) =>
    api('app_collector', engine, deep ? ['fast', 'deep'] : ['fast'], 'fast', {
      channel: 'app',
      captureMode: 'app',
      fixedFrequency: null,
      ...(deep ? { deepThinkingExtraCredits: 5 } : {}),
    })
  const withApps = [...catalog, appRow('doubao', true), appRow('tencent_yuanbao', false)]

  it('载入深度单元格：App 启用并勾选深度思考；保存时仍只有一个 App 单元格，answerMode = deep', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const matrix = buildDefaultMatrix(withApps, [cell('app_collector', 'doubao', 'deep', 'weekly')])
    expect(warn).not.toHaveBeenCalled()
    const row = matrix.find((item) => item.rowKey === 'app:doubao')!
    expect(row.cells.fast).toMatchObject({ enabled: true, frequency: 'weekly' })
    expect(row.cells.deep.enabled).toBe(false)
    expect(row.appDeep).toMatchObject({
      offered: true,
      extraCredits: 5,
      enabled: true,
      stored: true,
    })
    expect(toDefaultCells(matrix)).toEqual([
      { provider: 'app_collector', engine: 'doubao', answerMode: 'deep', frequency: 'weekly' },
    ])
    // 取消 App：深度思考一并取消，不再下发。
    expect(toDefaultCells(setCellEnabled(matrix, 'app:doubao', 'fast', false))).toEqual([])
  })

  it('快速单元格照旧发 fast；签名随深度思考变化', () => {
    const fast = buildDefaultMatrix(withApps, [cell('app_collector', 'doubao', 'fast', 'daily')])
    expect(fast.find((item) => item.rowKey === 'app:doubao')!.appDeep!.enabled).toBe(false)
    expect(toDefaultCells(fast)).toEqual([
      { provider: 'app_collector', engine: 'doubao', answerMode: 'fast', frequency: 'daily' },
    ])
    const deep = buildDefaultMatrix(withApps, [cell('app_collector', 'doubao', 'deep', 'daily')])
    expect(matrixSignature(deep)).not.toBe(matrixSignature(fast))
  })

  it('D9：平台已不提供深度思考的深度单元格保持勾选（只能取消）；目录外的深度 App 单元格保留为不可用', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const matrix = buildDefaultMatrix(withApps, [
      cell('app_collector', 'tencent_yuanbao', 'deep', 'weekly'),
      cell('app_collector', 'qwen', 'deep', 'daily'),
    ])
    expect(warn).not.toHaveBeenCalled()
    expect(matrix.find((item) => item.rowKey === 'app:tencent_yuanbao')!.appDeep).toMatchObject({
      offered: false,
      enabled: true,
      stored: true,
    })
    const orphan = matrix.at(-1)!
    expect(orphan).toMatchObject({ rowKey: 'app:qwen', inCatalog: false, available: false })
    expect(orphan.cells.fast.enabled).toBe(true)
    expect(orphan.appDeep).toMatchObject({ offered: false, enabled: true })
    expect(toDefaultCells(matrix).map((item) => [item.engine, item.answerMode])).toEqual([
      ['tencent_yuanbao', 'deep'],
      ['qwen', 'deep'],
    ])
  })
})

describe('配置对象（品牌）', () => {
  const brands = [
    brand('a', '优联科技', true),
    brand('b', 'New Faith', false, [cell('cloro', 'chatgpt', 'fast')]),
    brand('c', '云巡科技', true),
    brand('d', '示例运动空间', false),
  ]

  it('defaultBrandId：当前品牌在列表中取它，否则取第一个，没有品牌为 null', () => {
    expect(defaultBrandId(brands, 'c')).toBe('c')
    expect(defaultBrandId(brands, 'zzz')).toBe('a')
    expect(defaultBrandId(brands, null)).toBe('a')
    expect(defaultBrandId([], 'a')).toBeNull()
  })

  it('resolveSubject：没有 siteId 为 none；按 siteId（不按名称）在品牌列表中查找，未加载为 pending、找不到为 missing', () => {
    const a = brand('a', '示例运动', false, [
      cell('cloro', 'chatgpt', 'fast', 'every_three_days'),
      cell('doubao_api', 'doubao', 'deep', 'weekly'),
    ])
    const b = brand('b', '云巡科技', true, [cell('deepseek_api', 'deepseek', 'fast', 'daily')])
    expect(resolveSubject(undefined, [a, b])).toEqual({ kind: 'none' })
    expect(resolveSubject('', [a, b])).toEqual({ kind: 'none' })
    expect(resolveSubject('a', [a, b])).toEqual({ kind: 'brand', siteId: 'a', brand: a })
    expect(resolveSubject(['b', 'a'], [a, b])).toEqual({ kind: 'brand', siteId: 'b', brand: b })
    expect(resolveSubject('示例运动', [a, b])).toEqual({ kind: 'missing', siteId: '示例运动' })
    expect(resolveSubject('a', undefined)).toEqual({ kind: 'pending', siteId: 'a' })
    expect(querySiteId(null)).toBe('')
    expect(querySiteId(' a ')).toBe('a')
  })

  it('配置对象选择器的品牌标签：只标未开启监控，不再显示跟随默认 / 单独配置', () => {
    expect(brandSubjectTag(brand('a', 'A', true))).toBe('')
    expect(brandSubjectTag(brand('b', 'B', false))).toBe('')
    expect(brandSubjectTag({ ...brand('c', 'C', true), monitoringStarted: false })).toBe(
      '未开启监控',
    )
  })

  it('页面文案：冲突、放弃修改、至少选择 1 项', () => {
    expect(TEAM_MONITORING_TEXT.conflict).toBe('配置已被他人修改，已加载最新配置')
    expect(TEAM_MONITORING_TEXT.discardTitle).toBe('放弃未保存的修改？')
    expect(TEAM_MONITORING_TEXT.minSelection).toBe('至少选择 1 个模型')
    expect(TEAM_MONITORING_TEXT.subjectMissing).toBe('未找到该品牌的监控配置')
    expect(TEAM_MONITORING_TEXT.frequencyMixed).toBe('当前各模型频率不一致，保存后统一为所选频率')
  })

  it('预计消耗按所选频率的周期显示：天 / 3天 / 周', () => {
    expect(
      (['daily', 'every_three_days', 'weekly'] as MonitoringFrequency[]).map(
        (f) => creditPeriod(f).unit,
      ),
    ).toEqual(['天', '3天', '周'])
    expect(perPeriod(2800, 'daily')).toBe(400)
    expect(perPeriod(2800 / 3, 'every_three_days')).toBeCloseTo(400)
    expect(perPeriod(400, 'weekly')).toBe(400)
  })

  it('手机 App 按全部需求预估，产能不足的平台单独列出', () => {
    const view = {
      channels: {
        app: {
          platforms: [
            { engine: 'doubao', weeklyCapacity: 6048, weeklyDemand: 70, expectedUncollected: 0 },
            { engine: 'kimi', weeklyCapacity: 0, weeklyDemand: 70, expectedUncollected: '70' },
          ],
        },
      },
    } as unknown as Schema<'MonitoringTargetsEstimateView'>
    expect(appShortPlatforms(view)).toEqual(['Kimi'])
    expect(appShortPlatforms({} as Schema<'MonitoringTargetsEstimateView'>)).toEqual([])
    expect(appShortPlatforms(null)).toEqual([])
  })

  it('角色：viewer 不能修改品牌监控配置，其余可以', () => {
    expect(canEditBrandTargets('viewer')).toBe(false)
    expect(['owner', 'admin', 'member'].map(canEditBrandTargets)).toEqual([true, true, true])
  })
})

describe('监测设置的统一频率', () => {
  const rows = [
    api('doubao_api', 'doubao', ['fast', 'deep'], 'fast'),
    api('deepseek_api', 'deepseek', ['fast', 'deep'], 'fast'),
  ]
  const mixedBaseline = () =>
    buildDefaultMatrix(rows, [
      cell('doubao_api', 'doubao', 'fast', 'daily'),
      cell('deepseek_api', 'deepseek', 'deep', 'weekly'),
    ])
  function setup(baselineMatrix: ReturnType<typeof buildDefaultMatrix>) {
    const baseline = ref(baselineMatrix)
    const draft = ref(baselineMatrix)
    const key = ref('team:1')
    const scope = effectScope()
    const mode = scope.run(() =>
      useFrequencyMode({ baseline: () => baseline.value, draft, resetKey: () => key.value }),
    )!
    return { baseline, draft, key, mode, scope }
  }

  it('加载混合频率（1 : 1 并列）不改草稿：设置区显示更高频的一档并提示；选择后全部一致', () => {
    const { draft, mode, scope } = setup(mixedBaseline())
    const before = matrixSignature(draft.value)
    expect(mode.mixed.value).toBe(true)
    expect(mode.globalFrequency.value).toBe('daily')
    expect(matrixSignature(draft.value)).toBe(before)
    mode.setGlobalFrequency('every_three_days')
    expect(mode.mixed.value).toBe(false)
    expect(mode.state.value).toEqual({ kind: 'uniform', frequency: 'every_three_days' })
    scope.stop()
  })

  it('切换对象（resetKey 变化）按新的已保存配置重置设置区频率', async () => {
    const { draft, mode, scope, key, baseline } = setup(mixedBaseline())
    mode.setGlobalFrequency('weekly')
    baseline.value = buildDefaultMatrix(rows, [
      cell('doubao_api', 'doubao', 'fast', 'every_three_days'),
    ])
    draft.value = baseline.value
    key.value = 'brand:a:1'
    await nextTick()
    expect(mode.globalFrequency.value).toBe('every_three_days')
    expect(mode.mixed.value).toBe(false)
    scope.stop()
  })
})

describe('国外模型额度耗尽', () => {
  it('Cloro 行带着目录的不可用原因：已勾选的可取消，未勾选的不能新勾选', () => {
    const reason = { code: 'CLORO_KEYS_EXHAUSTED', message: '国外模型的采集额度已用完' }
    const row = catalogRows([
      api('cloro', 'chatgpt', ['fast', 'deep'], 'fast', {
        availability: 'unavailable',
        unavailableReason: reason,
      }),
    ]).get('api:chatgpt')!
    expect(row.available).toBe(false)
    expect(row.unavailableReason).toEqual(reason)
    expect(cellSelectable(row, 'fast')).toBe(false)
    row.cells.fast.enabled = true
    expect(cellSelectable(row, 'fast')).toBe(true)
  })

  it('配置页的已保存矩阵：不可用模型不显示为勾选、不能勾选，目录外的模型整行去掉，保存时省略', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const unavailable = catalog.map((item) =>
      item.provider === 'cloro'
        ? {
            ...item,
            availability: 'unavailable' as const,
            unavailableReason: {
              code: 'CLORO_KEYS_EXHAUSTED',
              message: '国外模型的采集额度已用完',
            },
          }
        : item,
    )
    const raw = buildDefaultMatrix(unavailable, [
      cell('cloro', 'chatgpt', 'fast'),
      cell('doubao_api', 'doubao', 'deep'),
      cell('packy_legacy', 'legacy', 'deep', 'weekly', 'Legacy Model'),
    ])
    const matrix = withoutUnavailable(raw)
    expect(matrix.map((row) => row.engine)).not.toContain('legacy')
    expect(cellsOf(matrix, 'chatgpt').fast).toMatchObject({ enabled: false, available: false })
    expect(
      cellSelectable(
        matrix.find((row) => row.engine === 'chatgpt')!,
        'fast',
      ),
    ).toBe(false)
    expect(cellsOf(matrix, 'doubao').deep.enabled).toBe(true)
    expect(toDefaultCells(matrix)).toEqual([
      { provider: 'doubao_api', engine: 'doubao', answerMode: 'deep', frequency: 'daily' },
    ])
    // 原矩阵不被修改；全部可用时原样返回同一行对象。
    expect(cellsOf(raw, 'chatgpt').fast.enabled).toBe(true)
    expect(matrix.find((row) => row.engine === 'doubao')).toBe(
      raw.find((row) => row.engine === 'doubao'),
    )
    vi.restoreAllMocks()
  })
})
