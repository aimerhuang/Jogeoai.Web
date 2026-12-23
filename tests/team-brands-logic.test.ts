import { readFileSync } from 'node:fs'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Brand, Schema } from '@/types'
import { ApiError } from '@/utils/request'
import { DEFAULT_ROUND_TIMES } from '@/api/monitoringRoundTimes'
import {
  blockerMessage,
  BLOCKING_ESTIMATE_CODES,
  brandInitial,
  brandLimit,
  buildMonitoringMatrix,
  cellSelectable,
  clearMatrix,
  columnState,
  competitorLimit,
  enabledEngines,
  estimateCredits,
  filterBrands,
  formatRuns,
  FREQUENCY_OPTIONS,
  frequencyEditable,
  frequencyLabel,
  localeLabel,
  matrixSignature,
  matrixSummary,
  monitoringSaveErrorMessage,
  normalizeDomain,
  noSelectableModels,
  parseAliases,
  patchHasChanges,
  REANALYSIS_NOTICE,
  setAllFrequencies,
  setCellEnabled,
  setCellFrequency,
  setColumn,
  subjectConfigChanged,
  toCompetitorWrite,
  toForm,
  toMonitoringTargetsWrite,
  toPatch,
  validateCompetitor,
  validateForm,
  websiteUrl,
  weeklyRuns,
} from '@/views/Team/Brands/logic'

type PlanUsage = Schema<'PlanUsageView'>
type CollectionTarget = Schema<'CollectionTargetView'>

const brand = (overrides: Partial<Brand> = {}): Brand => ({
  siteId: 'site-a',
  name: '优联科技',
  aliases: ['ulinktek'],
  primaryDomain: 'szulink.com.cn',
  additionalDomains: [],
  defaultLocale: 'zh-CN',
  defaultCountry: 'CN',
  timeZone: 'Asia/Shanghai',
  includeSubdomains: true,
  reportTitle: null,
  remark: '优联',
  description: '专注管道内窥镜',
  status: 'active',
  subjectConfigVersion: 7,
  targetConfigVersion: 2,
  createdAt: '2026-10-01T00:00:00Z',
  updatedAt: '2026-10-02T00:00:00Z',
  ...overrides,
})

const usage = (overrides: Partial<PlanUsage> = {}): PlanUsage => ({
  brands: { current: 1, limit: 1 },
  members: { current: 2, limit: 3 },
  prompts: { current: 7, limit: 20 },
  competitors: [{ siteId: 'site-a', brandName: '优联科技', current: 2, limit: 2 }],
  signupCredits: 500,
  signupUsed: 0,
  availableCredits: 500,
  reservedCredits: 0,
  ...overrides,
})

const target = (overrides: Partial<CollectionTarget>): CollectionTarget => ({
  targetId: null,
  provider: 'cloro',
  engine: 'chatgpt',
  displayName: 'chatgpt',
  captureMode: 'api',
  country: 'US',
  locale: 'en-US',
  enabled: false,
  availability: 'available',
  answerCapability: 'full',
  citationCapability: 'full',
  searchQueryCapability: 'none',
  evidenceClass: 'model_answer',
  ...overrides,
})

describe('品牌信息表单 ↔ BrandPatch', () => {
  it('toForm 把别名拼成逗号串、空备注 / 描述转空串', () => {
    const form = toForm(brand({ aliases: ['a', 'b'], remark: null, description: undefined }))
    expect(form.aliases).toBe('a, b')
    expect(form.remark).toBe('')
    expect(form.description).toBe('')
    expect(form.includeSubdomains).toBe(true)
    expect(form.defaultLocale).toBe('zh-CN')
  })

  it('未改动时只带 expectedVersion', () => {
    const source = brand()
    const patch = toPatch(toForm(source), source)
    expect(patch).toEqual({ expectedVersion: 7 })
    expect(patchHasChanges(patch)).toBe(false)
  })

  it('别名按逗号 / 换行解析去重，域名去协议与路径并小写', () => {
    expect(parseAliases('a, b，c\n d；a、e')).toEqual(['a', 'b', 'c', 'd', 'e'])
    expect(normalizeDomain('HTTPS://www.Example.com/path?x=1#h')).toBe('www.example.com')
    expect(normalizeDomain('example.com:8443/')).toBe('example.com')
    expect(normalizeDomain('  ')).toBe('')
    const source = brand()
    const patch = toPatch(
      {
        ...toForm(source),
        aliases: 'ulinktek\n优联',
        primaryDomain: 'https://www.szulink.com.cn/about',
      },
      source,
    )
    expect(patch.aliases).toEqual(['ulinktek', '优联'])
    expect(patch.primaryDomain).toBe('www.szulink.com.cn')
    expect(patch.expectedVersion).toBe(7)
    expect(patch.name).toBeUndefined()
  })

  it('清空备注 / 描述时发送空串，名称与语言、开关按改动带入', () => {
    const source = brand()
    const patch = toPatch(
      {
        ...toForm(source),
        name: '  优联  ',
        remark: '',
        description: '   ',
        defaultLocale: 'en-US',
        includeSubdomains: false,
      },
      source,
    )
    expect(patch).toEqual({
      expectedVersion: 7,
      name: '优联',
      remark: '',
      description: '',
      defaultLocale: 'en-US',
      includeSubdomains: false,
    })
    expect(patchHasChanges(patch)).toBe(true)
  })

  it('validateForm：名称与官网必填、长度上限、语言枚举', () => {
    const form = toForm(brand())
    expect(validateForm(form)).toEqual({})
    expect(validateForm({ ...form, name: ' ', primaryDomain: 'http://' })).toEqual({
      name: '请输入品牌名称',
      primaryDomain: '官网域名格式不正确',
    })
    expect(validateForm({ ...form, primaryDomain: 'not a domain' }).primaryDomain).toBe(
      '官网域名格式不正确',
    )
    expect(validateForm({ ...form, name: 'x'.repeat(201) }).name).toContain('200')
    expect(validateForm({ ...form, remark: '备'.repeat(201) }).remark).toContain('200')
    expect(validateForm({ ...form, description: 'd'.repeat(2001) }).description).toContain('2000')
    expect(validateForm({ ...form, defaultLocale: 'fr-FR' }).defaultLocale).toBe('请选择品牌语言')
  })

  it('localeLabel 带国旗，未知语言原样显示', () => {
    expect(localeLabel('zh-CN')).toEqual({ label: '简体中文', flag: '🇨🇳' })
    expect(localeLabel('en-US')).toEqual({ label: 'English', flag: '🇺🇸' })
    expect(localeLabel('ja-JP')).toEqual({ label: 'ja-JP', flag: '' })
    expect(localeLabel(null)).toEqual({ label: '—', flag: '' })
  })

  it('websiteUrl 与 brandInitial', () => {
    expect(websiteUrl('https://szulink.com.cn/x')).toBe('https://szulink.com.cn/')
    expect(websiteUrl('')).toBe('')
    expect(brandInitial('优联科技')).toBe('优')
    expect(brandInitial('ulink')).toBe('U')
    expect(brandInitial('')).toBe('品')
  })
})

describe('限额', () => {
  it('brandLimit：达到上限 reached，null 上限视为不限', () => {
    expect(brandLimit(usage())).toEqual({ current: 1, limit: 1, reached: true })
    expect(brandLimit(usage({ brands: { current: 1, limit: '5' } }))).toEqual({
      current: 1,
      limit: 5,
      reached: false,
    })
    expect(brandLimit(usage({ brands: { current: 3, limit: null } }))).toEqual({
      current: 3,
      limit: null,
      reached: false,
    })
    expect(brandLimit(null)).toEqual({ current: 0, limit: null, reached: false })
  })

  it('competitorLimit：按品牌取用量，本地 current 优先；不在列表时不限', () => {
    expect(competitorLimit(usage(), 'site-a')).toEqual({ current: 2, limit: 2, reached: true })
    expect(competitorLimit(usage(), 'site-a', 1)).toEqual({ current: 1, limit: 2, reached: false })
    expect(competitorLimit(usage(), 'site-b')).toEqual({ current: 0, limit: null, reached: false })
    expect(competitorLimit(undefined, 'site-a', 3)).toEqual({
      current: 3,
      limit: null,
      reached: false,
    })
  })
})

describe('竞品表单', () => {
  it('名称必填、域名规范化、别名解析', () => {
    expect(validateCompetitor({ name: '', aliases: '', domains: '' }).name).toBe('请输入竞品名称')
    expect(
      validateCompetitor({ name: '施罗德', aliases: '', domains: 'ok.com, http://' }).domains,
    ).toBe('域名格式不正确')
    expect(
      toCompetitorWrite(
        {
          name: ' 施罗德工业 ',
          aliases: '施罗德，Schroeder',
          domains: 'https://Schroeder.cn/x, schroeder.cn',
        },
        7,
      ),
    ).toEqual({
      name: '施罗德工业',
      aliases: ['施罗德', 'Schroeder'],
      domains: ['schroeder.cn'],
      expectedVersion: 7,
    })
  })
})

describe('监控目标（模型 × 回答模式矩阵）', () => {
  afterEach(() => vi.restoreAllMocks())

  type Mode = 'fast' | 'deep'
  const api = (
    provider: string,
    engine: string,
    supported: Mode[],
    defaultMode: Mode,
    overrides: Partial<CollectionTarget> = {},
  ) =>
    target({
      provider,
      engine,
      displayName: engine,
      captureMode: provider === 'cloro' ? 'scraped' : 'api',
      country: provider === 'cloro' ? 'US' : 'CN',
      locale: provider === 'cloro' ? 'en-US' : 'zh-CN',
      monitoringEligible: true,
      supportedAnswerModes: supported,
      defaultAnswerMode: defaultMode,
      targetKey: `${provider}|${engine}`,
      ...overrides,
    })
  // 与后端目录同序：Cloro 6 个（只有快速）→ 豆包（默认深度）→ DeepSeek → 千问 → 智谱（只有快速）→ Kimi（不可用）→ 元宝（只有深度）→ 国内网页采集（隐藏）。
  const catalog: CollectionTarget[] = [
    ...['chatgpt', 'perplexity', 'copilot', 'gemini', 'google-ai-mode', 'google-ai-overview'].map(
      (engine) => api('cloro', engine, ['fast'], 'fast'),
    ),
    api('doubao_api', 'doubao', ['fast', 'deep'], 'deep'),
    api('deepseek_api', 'deepseek', ['fast', 'deep'], 'fast'),
    api('packy_qwen', 'qwen', ['fast', 'deep'], 'fast'),
    api('packy_glm', 'zhipu_qingyan', ['fast'], 'fast'),
    api('packy_kimi', 'kimi', ['fast', 'deep'], 'fast', { availability: 'unavailable' }),
    api('packy_yuanbao', 'tencent_yuanbao', ['deep'], 'deep'),
    target({
      provider: 'domestic_collector',
      engine: 'deepseek',
      displayName: 'DeepSeek',
      captureMode: 'consumer_web',
      country: 'CN',
      locale: 'zh-CN',
      monitoringEligible: false,
      supportedAnswerModes: ['fast'],
      defaultAnswerMode: 'fast',
    }),
  ]
  const site = (
    provider: string,
    engine: string,
    answerMode: Mode,
    frequency: Schema<'MonitoringFrequency'>,
    enabled = true,
    overrides: Partial<CollectionTarget> = {},
  ) => {
    const base = catalog.find((item) => item.provider === provider && item.engine === engine)
    return target({
      ...base,
      targetId: `${engine}-${answerMode}`,
      enabled,
      availability: enabled ? 'available' : 'disabled',
      answerMode,
      frequency,
      targetKey: `${provider}|${engine}|${answerMode}`,
      ...overrides,
    })
  }
  const siteTargets: Schema<'SiteTargetsView'> = {
    configVersion: 5,
    items: [
      site('cloro', 'chatgpt', 'fast', 'daily'),
      site('cloro', 'gemini', 'fast', 'weekly'),
      site('cloro', 'copilot', 'fast', 'weekly', false),
      site('doubao_api', 'doubao', 'deep', 'every_three_days'),
      site('doubao_api', 'doubao', 'fast', 'daily'),
      site('packy_kimi', 'kimi', 'fast', 'daily'),
      target({
        targetId: 'web',
        provider: 'domestic_collector',
        engine: 'deepseek',
        captureMode: 'consumer_web',
        country: 'CN',
        locale: 'zh-CN',
        enabled: true,
        monitoringEligible: false,
        answerMode: 'fast',
      }),
    ],
  }
  const cellsOf = (matrix: ReturnType<typeof buildMonitoringMatrix>, engine: string) =>
    matrix.find((row) => row.engine === engine)!.cells

  it('一张平铺表：只含可监控目标、按目录顺序、每个引擎一行，网页采集目标隐藏', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const matrix = buildMonitoringMatrix(catalog, siteTargets)
    expect(matrix.map((row) => row.engine)).toEqual([
      'chatgpt',
      'perplexity',
      'copilot',
      'gemini',
      'google-ai-mode',
      'google-ai-overview',
      'doubao',
      'deepseek',
      'qwen',
      'zhipu_qingyan',
      'kimi',
      'tencent_yuanbao',
    ])
    // DeepSeek 行来自 API Provider，而不是同引擎的网页采集目标；网页采集的启用状态不影响矩阵。
    const deepseek = matrix.find((row) => row.engine === 'deepseek')!
    expect(deepseek.provider).toBe('deepseek_api')
    expect(deepseek.cells.fast.enabled).toBe(false)
    expect(matrix.find((row) => row.engine === 'chatgpt')!.label).toBe('ChatGPT')
    expect(warn).not.toHaveBeenCalled()
  })

  it('单元格按 supportedAnswerModes 标记支持，按站点目标的 answerMode / frequency 标记启用与频率', () => {
    const matrix = buildMonitoringMatrix(catalog, siteTargets)
    expect(cellsOf(matrix, 'chatgpt').fast).toMatchObject({
      supported: true,
      enabled: true,
      frequency: 'daily',
      available: true,
      targetKey: 'cloro|chatgpt|fast',
    })
    expect(cellsOf(matrix, 'chatgpt').deep.supported).toBe(false)
    expect(cellsOf(matrix, 'gemini').fast.frequency).toBe('weekly')
    // 停用的目标只带回频率，不勾选。
    expect(cellsOf(matrix, 'copilot').fast).toMatchObject({
      enabled: false,
      frequency: 'weekly',
      targetKey: null,
    })
    // 同一模型两种模式同时启用，频率各自独立。
    expect(cellsOf(matrix, 'doubao').deep).toMatchObject({
      enabled: true,
      frequency: 'every_three_days',
    })
    expect(cellsOf(matrix, 'doubao').fast).toMatchObject({ enabled: true, frequency: 'daily' })
    // 只支持一种模式：智谱只有快速、元宝只有深度。
    expect(cellsOf(matrix, 'zhipu_qingyan').deep.supported).toBe(false)
    expect(cellsOf(matrix, 'tencent_yuanbao').fast.supported).toBe(false)
    expect(cellsOf(matrix, 'tencent_yuanbao').deep).toMatchObject({
      supported: true,
      enabled: false,
      frequency: 'daily',
    })
  })

  it('Provider 不可用：整行不可用，已勾选的单元格保留，只能取消、不能新勾选', () => {
    const matrix = buildMonitoringMatrix(catalog, siteTargets)
    const kimi = matrix.find((row) => row.engine === 'kimi')!
    expect(kimi.available).toBe(false)
    expect(kimi.cells.fast).toMatchObject({ enabled: true, available: false })
    expect(cellSelectable(kimi, 'fast')).toBe(true)
    expect(cellSelectable(kimi, 'deep')).toBe(false)
    expect(cellsOf(setCellEnabled(matrix, 'api:kimi', 'deep', true), 'kimi').deep.enabled).toBe(
      false,
    )
    expect(cellsOf(setCellEnabled(matrix, 'api:kimi', 'fast', false), 'kimi').fast.enabled).toBe(
      false,
    )
    // 不支持的单元格不能勾选。
    expect(
      cellsOf(setCellEnabled(matrix, 'api:chatgpt', 'deep', true), 'chatgpt').deep.enabled,
    ).toBe(false)
  })

  it('站点中已启用但目录已没有的模型补在末尾并按不可用处理；同引擎多个可监控 Provider 时取第一个并告警', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const legacy = site('cloro', 'chatgpt', 'fast', 'daily', true, {
      engine: 'legacy',
      targetKey: 'legacy',
    })
    const matrix = buildMonitoringMatrix(catalog.slice(0, 2), {
      configVersion: 1,
      items: [legacy],
    })
    expect(matrix.map((row) => [row.engine, row.available])).toEqual([
      ['chatgpt', true],
      ['perplexity', true],
      ['legacy', false],
    ])
    expect(cellsOf(matrix, 'legacy').fast.enabled).toBe(true)
    const duplicated = buildMonitoringMatrix(
      [
        api('deepseek_api', 'deepseek', ['fast', 'deep'], 'fast'),
        api('other_api', 'deepseek', ['fast'], 'fast'),
      ],
      undefined,
    )
    expect(duplicated).toHaveLength(1)
    expect(duplicated[0]!.provider).toBe('deepseek_api')
    expect(warn).toHaveBeenCalledTimes(1)
  })

  it('网页端行：web:<engine> 紧跟同平台 App，只有网页端的文心排末尾；只有快速、固定 CN 网页表面；保存体显式提交停用', () => {
    const app = (engine: string) =>
      api('app_collector', engine, ['fast'], 'fast', {
        channel: 'app',
        captureMode: 'app',
        targetKey: `app-${engine}`,
      })
    const web = (engine: string, overrides: Partial<CollectionTarget> = {}) =>
      api('web_collector', engine, ['fast'], 'fast', {
        channel: 'web',
        captureMode: 'consumer_web',
        targetKey: `web-${engine}`,
        ...overrides,
      })
    const apiRow = api('doubao_api', 'doubao', ['fast', 'deep'], 'deep')
    // 目录误报 deep 也只按快速处理（网页端不开放深度思考）；旧桌面网页采集仍被过滤。
    const legacy = target({
      provider: 'domestic_collector',
      engine: 'doubao',
      captureMode: 'consumer_web',
      channel: 'web',
      monitoringEligible: false,
    })
    const catalogWithWeb = [
      apiRow,
      legacy,
      app('doubao'),
      web('doubao', { supportedAnswerModes: ['fast', 'deep'], captureMode: 'scraped' }),
      web('ernie'),
      web('kimi', { availability: 'unavailable' }),
    ]
    const saved = {
      configVersion: 3,
      items: [
        {
          ...web('doubao'),
          enabled: true,
          answerMode: 'fast' as const,
          frequency: 'weekly' as const,
          targetKey: 'web-doubao',
        },
      ],
    }
    const matrix = buildMonitoringMatrix(catalogWithWeb, saved)
    expect(matrix.map((row) => row.rowKey)).toEqual([
      'api:doubao',
      'app:doubao',
      'web:doubao',
      'web:ernie',
      'web:kimi',
    ])
    const doubaoWeb = matrix[2]!
    expect(doubaoWeb).toMatchObject({
      channel: 'web',
      provider: 'web_collector',
      captureMode: 'consumer_web',
      country: 'CN',
      locale: 'zh-CN',
    })
    expect(doubaoWeb.appDeep).toBeUndefined()
    expect(doubaoWeb.cells.deep.supported).toBe(false)
    expect(doubaoWeb.cells.fast).toMatchObject({
      enabled: true,
      frequency: 'weekly',
      targetKey: 'web-doubao',
    })
    // 全选可用勾上可用的网页端（不可用的 Kimi 不勾）；全部关闭清空。
    const all = setColumn(setColumn(matrix, 'fast', true), 'deep', true)
    expect(all.filter((row) => row.channel === 'web').map((row) => row.cells.fast.enabled)).toEqual(
      [true, true, false],
    )
    expect(matrixSummary(all, 2)).toMatchObject({ enabledAppCount: 1, enabledWebCount: 2 })
    expect(matrixSummary(clearMatrix(all), 2)).toMatchObject({
      enabledCount: 0,
      enabledWebCount: 0,
    })
    // 只选网页端也能保存：目录里的网页端行（含未勾选、不可用的）都显式提交，只有快速。
    const onlyWeb = setCellEnabled(
      setCellEnabled(clearMatrix(all), 'web:ernie', 'fast', true),
      'web:doubao',
      'fast',
      true,
    )
    const write = toMonitoringTargetsWrite(onlyWeb, 3)
    expect(
      write.targets
        .filter((item) => item.provider === 'web_collector')
        .map((item) => [
          item.engine,
          item.enabled,
          item.answerMode,
          item.captureMode,
          item.country,
        ]),
    ).toEqual([
      ['doubao', true, 'fast', 'consumer_web', 'CN'],
      ['ernie', true, 'fast', 'consumer_web', 'CN'],
      ['kimi', false, 'fast', 'consumer_web', 'CN'],
    ])
    expect(write.targets.some((item) => item.provider === 'domestic_collector')).toBe(false)
    expect(matrixSignature(onlyWeb)).toContain('web_collector|ernie|')
  })

  it('同引擎两渠道独立定位，App 紧跟 API，只有 App 的平台留在末尾', () => {
    const app = (engine: string) =>
      api('app_collector', engine, ['fast'], 'fast', {
        channel: 'app',
        fixedFrequency: null,
        captureMode: 'app',
        targetKey: `app-${engine}`,
      })
    const apiRow = api('doubao_api', 'doubao', ['fast', 'deep'], 'deep')
    const appRow = app('doubao')
    const appOnly = {
      ...app('ernie'),
      availability: 'unavailable',
      unavailableReason: { code: 'APP_EMULATOR_REJECTED', message: 'App 拒绝在模拟器上运行' },
    }
    const targets = {
      configVersion: 1,
      items: [
        { ...apiRow, enabled: true, answerMode: 'fast' as const },
        { ...appRow, enabled: true, answerMode: 'fast' as const, frequency: 'weekly' as const },
      ],
    }
    const matrix = buildMonitoringMatrix([apiRow, appOnly, appRow], targets)
    expect(matrix.map((row) => row.rowKey)).toEqual(['api:doubao', 'app:doubao', 'app:ernie'])
    const selectedApp = matrix[1]!
    expect(selectedApp.cells.fast).toMatchObject({
      enabled: true,
      frequency: 'weekly',
      targetKey: 'app-doubao',
    })
    expect(selectedApp.cells.deep.supported).toBe(false)
    expect(matrix[2]!.unavailableReason?.message).toContain('模拟器')
    expect(enabledEngines(targets).map((row) => row.rowKey)).toEqual(['api:doubao', 'app:doubao'])
    // 目录未加载：不判断可用性；官方接口已关闭（目录不可用）或不在目录中：不可用。
    expect(enabledEngines(targets).map((row) => row.available)).toEqual([null, null])
    const closedApi = { ...apiRow, availability: 'unavailable' }
    expect(
      enabledEngines(targets, [closedApi, appRow]).map((row) => [row.rowKey, row.available]),
    ).toEqual([
      ['api:doubao', false],
      ['app:doubao', true],
    ])
    expect(enabledEngines(targets, [appRow]).map((row) => row.available)).toEqual([false, true])
    expect(matrixSummary(matrix, 2)).toMatchObject({
      enabledCount: 2,
      enabledAppCount: 1,
      selectableCount: 3,
      weeklyChecks: 16,
    })
    expect(matrixSummary(matrix, 2).groups[0]!.items.map((item) => item.channel)).toEqual([
      'api',
      'app',
    ])
    const onlyApp = setCellEnabled(matrix, 'api:doubao', 'fast', false)
    const attempts = setCellFrequency(
      setAllFrequencies(onlyApp, 'weekly'),
      'app:doubao',
      'fast',
      'daily',
    )
    // App 不再固定每周：批量与单格频率都作用于 App（未勾选的 App 保持默认 1天1次）。
    const write = toMonitoringTargetsWrite(attempts, 3)
    expect(write.targets).toEqual(
      ['doubao', 'ernie'].map((engine) => ({
        provider: 'app_collector',
        engine,
        captureMode: 'app',
        country: 'CN',
        locale: 'zh-CN',
        enabled: engine === 'doubao',
        answerMode: 'fast',
        frequency: 'daily',
      })),
    )
    expect(
      toMonitoringTargetsWrite(setAllFrequencies(onlyApp, 'every_three_days'), 3).targets[0]!
        .frequency,
    ).toBe('every_three_days')
    const cleared = clearMatrix(attempts)
    expect(toMonitoringTargetsWrite(cleared, 3).targets.every((row) => !row.enabled)).toBe(true)
    const allFast = setColumn(cleared, 'fast', true)
    expect(allFast.map((row) => row.cells.fast.enabled)).toEqual([true, true, false])
    expect(setCellEnabled(allFast, 'app:doubao', 'fast', false)[0]!.cells.fast.enabled).toBe(true)
  })

  it('已经从目录移除的 App 目标仍保留，用户取消后通过 monitoring 的替换语义停用', () => {
    const enabled = api('app_collector', 'doubao', ['fast'], 'fast', { enabled: true })
    const apiRow = api('doubao_api', 'doubao', ['fast'], 'fast')
    const matrix = buildMonitoringMatrix([apiRow], {
      configVersion: 1,
      items: [enabled],
    })
    const withApi = setCellEnabled(matrix, 'api:doubao', 'fast', true)
    expect(toMonitoringTargetsWrite(withApi, 1).targets.map((target) => target.provider)).toEqual([
      'doubao_api',
      'app_collector',
    ])
    const cancelled = setCellEnabled(withApi, 'app:doubao', 'fast', false)
    expect(toMonitoringTargetsWrite(cancelled, 1).targets.map((target) => target.provider)).toEqual(
      ['doubao_api'],
    )
  })

  it('全部不可用仅在已保存配置没有可用 / 已启用单元格时替换整张表，App-only 可勾选', () => {
    const offline = api('app_collector', 'doubao', ['fast'], 'fast', {
      availability: 'unavailable',
    })
    expect(noSelectableModels([])).toBe(true)
    expect(noSelectableModels(buildMonitoringMatrix([offline], null))).toBe(true)
    const saved = { configVersion: 1, items: [{ ...offline, enabled: true }] }
    const baseline = buildMonitoringMatrix([offline], saved)
    expect(noSelectableModels(baseline)).toBe(false)
    expect(
      noSelectableModels(buildMonitoringMatrix([{ ...offline, availability: 'available' }], null)),
    ).toBe(false)
  })

  it('已保存配置有一个已启用的不可用单元格：草稿取消勾选后表格仍显示（按 baseline 判断）', () => {
    const offline = api('doubao_api', 'doubao', ['fast'], 'fast', { availability: 'unavailable' })
    const baseline = buildMonitoringMatrix([offline], {
      configVersion: 1,
      items: [{ ...offline, enabled: true }],
    })
    const draft = setCellEnabled(baseline, 'api:doubao', 'fast', false)
    expect(draft[0]!.cells.fast.enabled).toBe(false)
    // 草稿本身已没有可勾选单元格，但提示只看已保存配置。
    expect(noSelectableModels(draft)).toBe(true)
    expect(noSelectableModels(baseline)).toBe(false)
    // 卡片网格的空态按 baseline 判断；页面把已保存配置作为 baseline 传入（团队默认与品牌共用）。
    const grid = readFileSync(
      new URL('../src/views/Team/Monitoring/components/ModelCardGrid.vue', import.meta.url),
      'utf8',
    )
    expect(grid).toContain('noSelectableModels(props.baseline)')
    expect(grid).not.toContain('noSelectableModels(props.modelValue')
    expect(
      readFileSync(new URL('../src/views/Team/Monitoring/index.vue', import.meta.url), 'utf8'),
    ).toMatch(/<ModelCardGrid[^>]*:baseline="baseline"/)
  })

  it('批量设置只在有已勾选且频率可改的单元格时可用（App 可改；只有目录声明固定频率的行不算）', () => {
    const app = api('app_collector', 'doubao', ['fast'], 'fast', {
      channel: 'app',
      captureMode: 'app',
    })
    const apiRow = api('doubao_api', 'doubao', ['fast', 'deep'], 'fast')
    const matrix = buildMonitoringMatrix([apiRow, app], null)
    expect(frequencyEditable(matrix)).toBe(false)
    const onlyApp = setCellEnabled(matrix, 'app:doubao', 'fast', true)
    expect(matrixSummary(onlyApp, null).enabledCount).toBe(1)
    expect(frequencyEditable(onlyApp)).toBe(true)
    const fixedApp = buildMonitoringMatrix(
      [apiRow, { ...app, fixedFrequency: 'weekly' as const }],
      null,
    )
    expect(frequencyEditable(setCellEnabled(fixedApp, 'app:doubao', 'fast', true))).toBe(false)
  })

  it('国家 / 语言取该引擎已启用目标，否则取目录默认', () => {
    const matrix = buildMonitoringMatrix(catalog, {
      configVersion: 1,
      items: [site('cloro', 'chatgpt', 'fast', 'daily', true, { country: 'GB', locale: 'en-GB' })],
    })
    expect(matrix[0]).toMatchObject({ country: 'GB', locale: 'en-GB' })
    expect(matrix[1]).toMatchObject({ country: 'US', locale: 'en-US' })
  })

  it('toMonitoringTargetsWrite：scope=monitoring、只发送勾选单元格并带 answerMode / frequency', () => {
    const matrix = buildMonitoringMatrix(catalog, siteTargets)
    const write = toMonitoringTargetsWrite(matrix, siteTargets.configVersion)
    expect(write.expectedVersion).toBe(5)
    expect(write.scope).toBe('monitoring')
    expect(write.targets).toEqual([
      {
        provider: 'cloro',
        engine: 'chatgpt',
        captureMode: 'scraped',
        country: 'US',
        locale: 'en-US',
        answerMode: 'fast',
        frequency: 'daily',
        enabled: true,
      },
      {
        provider: 'cloro',
        engine: 'gemini',
        captureMode: 'scraped',
        country: 'US',
        locale: 'en-US',
        answerMode: 'fast',
        frequency: 'weekly',
        enabled: true,
      },
      {
        provider: 'doubao_api',
        engine: 'doubao',
        captureMode: 'api',
        country: 'CN',
        locale: 'zh-CN',
        answerMode: 'fast',
        frequency: 'daily',
        enabled: true,
      },
      {
        provider: 'doubao_api',
        engine: 'doubao',
        captureMode: 'api',
        country: 'CN',
        locale: 'zh-CN',
        answerMode: 'deep',
        frequency: 'every_three_days',
        enabled: true,
      },
      {
        provider: 'packy_kimi',
        engine: 'kimi',
        captureMode: 'api',
        country: 'CN',
        locale: 'zh-CN',
        answerMode: 'fast',
        frequency: 'daily',
        enabled: true,
      },
    ])
    // 网页采集目标不在写入体中（scope=monitoring 由后端保留）。
    expect(write.targets.some((item) => item.provider === 'domestic_collector')).toBe(false)
    // 往返：写入结果重建站点目标后矩阵签名不变。
    const roundTrip = buildMonitoringMatrix(catalog, {
      configVersion: 6,
      items: write.targets.map((item) =>
        site(item.provider, item.engine, item.answerMode as Mode, item.frequency!),
      ),
    })
    expect(matrixSignature(roundTrip)).toBe(matrixSignature(matrix))
  })

  it('列头三态只统计可勾选单元格；全选跳过不可用与不支持，全不选清空该列', () => {
    const matrix = buildMonitoringMatrix(catalog, siteTargets)
    expect(columnState(matrix, 'fast')).toBe('indeterminate')
    const allFast = setColumn(matrix, 'fast', true)
    expect(columnState(allFast, 'fast')).toBe(true)
    expect(cellsOf(allFast, 'perplexity').fast.enabled).toBe(true)
    expect(cellsOf(allFast, 'tencent_yuanbao').fast.enabled).toBe(false)
    // 不可用的 Kimi 已勾选的快速保留；深度列全选不会勾选 Kimi。
    const allDeep = setColumn(matrix, 'deep', true)
    expect(cellsOf(allDeep, 'kimi').deep.enabled).toBe(false)
    expect(cellsOf(allDeep, 'tencent_yuanbao').deep.enabled).toBe(true)
    expect(columnState(allDeep, 'deep')).toBe(true)
    const noFast = setColumn(matrix, 'fast', false)
    expect(columnState(noFast, 'fast')).toBe(false)
    expect(cellsOf(noFast, 'doubao').deep.enabled).toBe(true)
  })

  it('一键关闭与批量设置；批量只改勾选单元格，单格频率独立', () => {
    const matrix = buildMonitoringMatrix(catalog, siteTargets)
    const cleared = clearMatrix(matrix)
    expect(matrixSummary(cleared, 3).enabledCount).toBe(0)
    expect(toMonitoringTargetsWrite(cleared, 1).targets).toEqual([])
    const batch = setAllFrequencies(matrix, 'daily')
    expect(cellsOf(batch, 'gemini').fast.frequency).toBe('daily')
    expect(cellsOf(batch, 'doubao').deep.frequency).toBe('daily')
    expect(cellsOf(batch, 'copilot').fast.frequency).toBe('weekly')
    const single = setCellFrequency(matrix, 'api:doubao', 'fast', 'weekly')
    expect(cellsOf(single, 'doubao').fast.frequency).toBe('weekly')
    expect(cellsOf(single, 'doubao').deep.frequency).toBe('every_three_days')
    // 输入矩阵不被修改（草稿不可变）。
    expect(cellsOf(matrix, 'gemini').fast.frequency).toBe('weekly')
    expect(matrixSignature(single)).not.toBe(matrixSignature(matrix))
  })

  it('weeklyRuns / 频率文案与后端枚举一致', () => {
    expect(FREQUENCY_OPTIONS.map((item) => [item.value, item.label])).toEqual([
      ['daily', '1天1次'],
      ['every_three_days', '3天1次'],
      ['weekly', '1周1次'],
    ])
    expect(frequencyLabel('weekly')).toBe('1周1次')
    expect(FREQUENCY_OPTIONS.map((item) => weeklyRuns(item.value))).toEqual([7, 7 / 3, 1])
    expect(formatRuns(35)).toBe('35')
    expect(formatRuns(38.5)).toBe('38.5')
  })

  it('matrixSummary：X = Σ 每周轮数，X × n；按模式分组带频率；y 为可勾选单元格数', () => {
    const matrix = buildMonitoringMatrix(catalog, siteTargets)
    const summary = matrixSummary(matrix, 7)
    // chatgpt 7 + gemini 1 + 豆包快速 7 + Kimi 7 + 豆包深度 7/3
    expect(summary.weeklyRunsPerPrompt).toBeCloseTo(22 + 7 / 3)
    expect(summary.weeklyChecks).toBeCloseTo(7 * (22 + 7 / 3))
    expect(summary.enabledCount).toBe(5)
    // 可用 Provider 的支持单元格（6 + 2 + 2 + 2 + 1 + 1 = 14）+ 不可用 Kimi 已勾选的 1 个。
    expect(summary.selectableCount).toBe(15)
    expect(
      summary.groups.map((group) => [
        group.label,
        group.items.map((i) => `${i.label}:${i.frequencyLabel}`),
      ]),
    ).toEqual([
      ['快速回答', ['ChatGPT:1天1次', 'Gemini:1周1次', '豆包:1天1次', 'Kimi:1天1次']],
      ['深度思考', ['豆包:3天1次']],
    ])
    expect(summary.groups[0]!.items.find((i) => i.engine === 'kimi')!.available).toBe(false)
    expect(matrixSummary(matrix, null).weeklyChecks).toBeNull()
    expect(
      matrixSummary(setCellFrequency(matrix, 'api:chatgpt', 'fast', 'weekly'), 2)
        .weeklyRunsPerPrompt,
    ).toBeCloseTo(16 + 7 / 3)
    // 3天1次 按每周 7/3 次。
    expect(
      matrixSummary(setCellFrequency(matrix, 'api:chatgpt', 'fast', 'every_three_days'), 2)
        .weeklyRunsPerPrompt,
    ).toBeCloseTo(15 + (2 * 7) / 3)
  })

  it('预估：积分取后端数值，下一轮显示接口返回的每日监控时刻；只有规模与无目标两类阻断保存', () => {
    const view = {
      promptCount: 7,
      weeklyChecks: 252,
      weeklyCredits: 2520,
      nextSlotChecks: '7',
      nextSlotCredits: 70,
      nextSlotAt: '2026-11-10T04:01:00Z',
      nextSlotKind: 'main',
      cells: [],
      balance: 30,
      shortfall: 40,
      blockers: [],
      unitPrice: 10,
      sampleCount: 1,
    } as const
    const credits = estimateCredits(view, DEFAULT_ROUND_TIMES)
    expect(credits).toMatchObject({
      nextSlotChecks: 7,
      nextSlotLabel: '12:01',
      shortfall: 40,
      unitPrice: 10,
    })
    // 非默认时刻：按接口返回的每日监控时刻显示，不带「凌晨」「中午」等时段名称。
    expect(estimateCredits(view, { mainLocalTime: '10:30' }).nextSlotLabel).toBe('10:30')
    expect(BLOCKING_ESTIMATE_CODES.has('MONITORING_TOO_LARGE')).toBe(true)
    expect(BLOCKING_ESTIMATE_CODES.has('MONITORING_TARGETS_REQUIRED')).toBe(true)
    expect(BLOCKING_ESTIMATE_CODES.has('ANSWER_MODE_UNSUPPORTED')).toBe(false)
    expect(blockerMessage('ANSWER_MODE_UNSUPPORTED')).not.toMatch(/Cloro|Packy|API/)
    expect(blockerMessage('X')).toContain('X')
  })

  it('保存返回 400 TARGET_NOT_ALLOWED 时显示中文说明（含 App 与网页入口），其他错误交给原有处理', () => {
    expect(
      monitoringSaveErrorMessage(new ApiError('target not allowed', 400, 'TARGET_NOT_ALLOWED')),
    ).toBe('该平台的 App 或网页入口当前不可用，请取消后重试')
    expect(blockerMessage('TARGET_NOT_ALLOWED')).toBe(
      '该平台的 App 或网页入口当前不可用，或该目标不在可监控范围内，请刷新后重试。',
    )
    expect(monitoringSaveErrorMessage(new ApiError('x', 400, 'FREQUENCY_INVALID'))).toBeNull()
    expect(monitoringSaveErrorMessage(new ApiError('x', 409, 'TARGET_NOT_ALLOWED'))).toBeNull()
    expect(monitoringSaveErrorMessage(new Error('x'))).toBeNull()
  })

  it('enabledEngines 按引擎去重（同一模型两种模式只显示一次）', () => {
    expect(enabledEngines(siteTargets).map((item) => item.label)).toEqual([
      'ChatGPT',
      'Gemini',
      '豆包',
      'Kimi',
      'DeepSeek',
    ])
    expect(
      enabledEngines({
        configVersion: 1,
        items: [
          target({ engine: 'chatgpt', enabled: true }),
          target({ engine: 'chatgpt', enabled: true, country: 'GB' }),
          target({ engine: 'perplexity', enabled: false }),
        ],
      }).map((item) => item.label),
    ).toEqual(['ChatGPT'])
  })

  it('旧桌面网页采集目标与同平台 API 合并为 api:<engine>，App 单独一项；是否开放 App 不影响结果', () => {
    const web = target({
      engine: 'doubao',
      provider: 'domestic_collector',
      captureMode: 'consumer_web',
      channel: 'web',
      enabled: true,
      monitoringEligible: false,
    })
    const app = api('app_collector', 'doubao', ['fast'], 'fast', { enabled: true })
    const disabledApi = api('doubao_api', 'doubao', ['fast'], 'fast', { enabled: false })
    const keys = (items: CollectionTarget[]) =>
      enabledEngines({ configVersion: 1, items }).map((item) => item.rowKey)
    // App 租户：网页目标不会被过滤，App 单独显示。
    expect(keys([web, app, disabledApi])).toEqual(['api:doubao', 'app:doubao'])
    // 非 App 租户：同样显示网页目标。
    expect(keys([web, disabledApi])).toEqual(['api:doubao'])
    // 网页与 API 同时启用时合并为一项。
    expect(keys([web, app, { ...disabledApi, enabled: true }])).toEqual([
      'api:doubao',
      'app:doubao',
    ])
    expect(enabledEngines({ configVersion: 1, items: [web] })[0]!.label).toBe('豆包')
  })

  it('网页端目标（web_collector）单独一项 web:<engine>，旧桌面网页采集仍并入 api；按目录标记可用', () => {
    const legacy = target({
      engine: 'doubao',
      provider: 'domestic_collector',
      captureMode: 'consumer_web',
      channel: 'web',
      enabled: true,
      monitoringEligible: false,
    })
    const web = api('web_collector', 'doubao', ['fast'], 'fast', {
      enabled: true,
      channel: 'web',
      captureMode: 'consumer_web',
      country: 'CN',
      locale: 'zh-CN',
    })
    // 不带 channel 的旧版视图同样按 Provider 识别网页端。
    const ernie = { ...web, engine: 'ernie', channel: undefined }
    const app = api('app_collector', 'doubao', ['fast'], 'fast', { enabled: true })
    const engines = enabledEngines({ configVersion: 1, items: [legacy, app, web, ernie] }, [
      { ...web, enabled: true },
      { ...app, enabled: true },
    ])
    expect(engines.map((item) => [item.rowKey, item.channel, item.available])).toEqual([
      ['api:doubao', 'api', false],
      ['app:doubao', 'app', true],
      ['web:doubao', 'web', true],
      ['web:ernie', 'web', false],
    ])
    expect(engines.find((item) => item.engine === 'ernie')!.label).toBe('文心')
  })

  it('已启用的安卓目标不显示，同模型的桌面目标照常一项（api:<engine>），不带 device', () => {
    const desktop = target({ engine: 'google-ai-mode', enabled: true, device: 'desktop' })
    const android = { ...desktop, device: 'android', targetKey: 'android-key' }
    const engines = enabledEngines({ configVersion: 1, items: [android, desktop] })
    expect(engines).toEqual([
      {
        engine: 'google-ai-mode',
        rowKey: 'api:google-ai-mode',
        channel: 'api',
        label: expect.any(String),
        available: null,
      },
    ])
    expect(enabledEngines({ configVersion: 1, items: [android] })).toEqual([])
  })
})

describe('团队夹具与契约一致（品牌监控弹窗）', () => {
  it('目录 → 矩阵：12 个 API 模型一行一个 + 7 个网页端行，旧网页采集隐藏，Kimi 不可用；没有 Provider 告警', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    vi.resetModules()
    const team = await import('./team-fixture.mjs')
    const call = (method: string, path: string, body: unknown = {}) =>
      team.handleTeam(method, path, new URL(`http://fixture.test${path}`), body) as {
        status: number
        body: any
      }
    const catalogView = call('GET', '/collection-targets').body as CollectionTarget[]
    const targetsView = call('GET', '/sites/brand-a/targets').body as Schema<'SiteTargetsView'>
    const matrix = buildMonitoringMatrix(catalogView, targetsView)
    expect(matrix).toHaveLength(19)
    expect(warn).not.toHaveBeenCalled()
    expect(matrix.every((row) => row.provider !== 'domestic_collector')).toBe(true)
    expect(
      matrix.filter((row) => row.channel === 'web').map((row) => [row.rowKey, row.provider]),
    ).toEqual(
      ['doubao', 'deepseek', 'qwen', 'zhipu_qingyan', 'kimi', 'tencent_yuanbao', 'ernie'].map(
        (engine) => [`web:${engine}`, 'web_collector'],
      ),
    )
    // 网页端行按 API 行的顺序紧随同平台 API 行；只有网页端的文心排在最后。
    expect(matrix.map((row) => row.rowKey).slice(-3)).toEqual([
      'api:tencent_yuanbao',
      'web:tencent_yuanbao',
      'web:ernie',
    ])
    // brand-a 已保存 DeepSeek 网页端 1天1次。
    expect(cellsOfRow(matrix, 'deepseek', 'web')).toEqual({ fast: 'daily', deep: null })
    expect(matrix.find((row) => row.engine === 'kimi')!.available).toBe(false)
    expect(cellsOfRow(matrix, 'doubao')).toEqual({ fast: 'daily', deep: 'every_three_days' })
    expect(cellsOfRow(matrix, 'gemini')).toEqual({ fast: 'weekly', deep: null })
    // 保存 scope=monitoring：网页采集目标保持启用。
    const write = toMonitoringTargetsWrite(
      setCellEnabled(matrix, 'api:chatgpt', 'fast', false),
      targetsView.configVersion,
    )
    const estimate = call('POST', '/sites/brand-a/targets/estimate', { targets: write.targets })
    expect(estimate.status).toBe(200)
    expect(estimate.body.unitPrice).toBe(10)
    expect(estimate.body.weeklyChecks).toBe(
      matrixSummary(setCellEnabled(matrix, 'api:chatgpt', 'fast', false), estimate.body.promptCount)
        .weeklyChecks,
    )
    const saved = call('PUT', '/sites/brand-a/targets', write)
    expect(saved.status).toBe(200)
    const web = (saved.body.items as CollectionTarget[]).filter(
      (item) => !item.monitoringEligible && item.enabled,
    )
    expect(web.map((item) => item.engine).sort()).toEqual(['deepseek', 'tencent_yuanbao'])
    // 目录里的网页端行全部显式提交（未勾选为 enabled:false），保存后只有 DeepSeek 网页端启用。
    expect(write.targets.filter((item) => item.provider === 'web_collector')).toHaveLength(7)
    expect(
      (saved.body.items as CollectionTarget[])
        .filter((item) => item.provider === 'web_collector' && item.enabled)
        .map((item) => item.engine),
    ).toEqual(['deepseek'])
    expect(call('PUT', '/sites/brand-a/targets', write).status).toBe(409)
    vi.restoreAllMocks()
  })
})

function cellsOfRow(
  matrix: ReturnType<typeof buildMonitoringMatrix>,
  engine: string,
  channel: 'api' | 'app' | 'web' = 'api',
) {
  const cells = matrix.find((row) => row.engine === engine && row.channel === channel)!.cells
  return {
    fast: cells.fast.enabled ? cells.fast.frequency : null,
    deep: cells.deep.enabled ? cells.deep.frequency : null,
  }
}

describe('品牌列表', () => {
  const list = [
    brand({ siteId: 'a', name: '优联科技', primaryDomain: 'szulink.com.cn' }),
    brand({ siteId: 'b', name: 'Acme', primaryDomain: 'acme.io' }),
  ]
  it('filterBrands 按名称 / 官网不区分大小写过滤，空查询返回全部', () => {
    expect(filterBrands(list, '').map((b) => b.siteId)).toEqual(['a', 'b'])
    expect(filterBrands(list, ' ACME ').map((b) => b.siteId)).toEqual(['b'])
    expect(filterBrands(list, 'szulink').map((b) => b.siteId)).toEqual(['a'])
    expect(filterBrands(list, '无')).toEqual([])
  })
})

describe('识别配置变化提示', () => {
  it('版本变大才提示自动重新分析，接受字符串数值', () => {
    expect(subjectConfigChanged(4, 5)).toBe(true)
    expect(subjectConfigChanged('4', '5')).toBe(true)
    expect(subjectConfigChanged(5, 5)).toBe(false)
    expect(subjectConfigChanged(undefined, 5)).toBe(false)
    expect(REANALYSIS_NOTICE).toContain('自动重新分析')
  })
})
