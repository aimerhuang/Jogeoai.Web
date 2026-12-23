import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Schema } from '@/types'

const config = '/team/monitoring-config'
const brandA = '/sites/brand-a/targets'
const brandB = '/sites/brand-b/targets'
const appCell = {
  provider: 'app_collector',
  engine: 'doubao',
  answerMode: 'fast',
  frequency: 'weekly',
}
const target = { ...appCell, country: 'CN', locale: 'zh-CN', captureMode: 'app', enabled: true }
const WEB_ENGINES = [
  'doubao',
  'deepseek',
  'tencent_yuanbao',
  'qwen',
  'kimi',
  'zhipu_qingyan',
  'ernie',
]
const webTarget = (engine: string, overrides: Record<string, unknown> = {}) => ({
  provider: 'web_collector',
  engine,
  captureMode: 'consumer_web',
  country: 'CN',
  locale: 'zh-CN',
  answerMode: 'fast',
  frequency: 'daily',
  enabled: true,
  ...overrides,
})

afterEach(() => vi.unstubAllEnvs())
async function fixture(
  app = true,
  noApi = false,
  noSelected = false,
  unsaved = false,
  web: { off?: boolean; unavailable?: string } = {},
) {
  vi.stubEnv('TEAM_FIXTURE_APP', app ? '1' : '')
  vi.stubEnv('TEAM_FIXTURE_WEB_OFF', web.off ? '1' : '')
  vi.stubEnv('TEAM_FIXTURE_WEB_UNAVAILABLE', web.unavailable ?? '')
  vi.stubEnv('TEAM_FIXTURE_ALL_UNAVAILABLE', noApi ? '1' : '')
  vi.stubEnv('TEAM_FIXTURE_NO_SELECTED', noSelected ? '1' : '')
  vi.stubEnv('TEAM_FIXTURE_MONITORING_UNSAVED', unsaved ? '1' : '')
  vi.resetModules()
  const { handleTeam } = await import('./team-fixture.mjs')
  return function call<T>(method: string, path: string, body: unknown = {}) {
    return handleTeam(method, path, new URL(`http://fixture.test${path}`), body) as {
      status: number
      body: T
    }
  }
}

describe('监控配置 App 夹具', () => {
  it('拒绝错误表面、无效频率、模式和不可用平台，允许提交未启用的不可用平台', async () => {
    const call = await fixture()
    for (const [patch, code] of [
      [{ captureMode: 'api' }, 'TARGET_NOT_ALLOWED'],
      [{ country: 'US' }, 'TARGET_NOT_ALLOWED'],
      [{ locale: 'en-US' }, 'TARGET_NOT_ALLOWED'],
      [{ frequency: 'hourly' }, 'FREQUENCY_INVALID'],
      // 豆包 App 提供深度思考；Kimi App 只有快速，以深度启用被拒；其他模式取值一律拒绝。
      [{ engine: 'kimi', answerMode: 'deep' }, 'ANSWER_MODE_UNSUPPORTED'],
      [{ answerMode: 'turbo' }, 'ANSWER_MODE_UNSUPPORTED'],
      [{ engine: 'ernie' }, 'TARGET_NOT_ALLOWED'],
    ] as const) {
      const result = call<{ error: { code: string } }>('POST', `${brandA}/estimate`, {
        targets: [{ ...target, ...patch }],
      })
      expect(result.status).toBe(400)
      expect(result.body.error.code).toBe(code)
    }
    expect(
      call('POST', `${brandA}/estimate`, {
        targets: [{ ...target, engine: 'ernie', enabled: false }],
      }).status,
    ).toBe(200)
    expect(
      call('POST', `${config}/estimate`, { cells: [{ ...appCell, frequency: 'hourly' }] }).status,
    ).toBe(400)
  })
  it('App 接受三档频率（省略按 1天1次），已取消的旧档返回 400；目录不再声明固定频率；预估按频率折算每周', async () => {
    const call = await fixture()
    const catalog = call<Schema<'CollectionTargetView'>[]>('GET', '/collection-targets').body
    expect(
      catalog.filter((row) => row.channel === 'app').every((row) => row.fixedFrequency === null),
    ).toBe(true)
    for (const frequency of ['daily', 'every_three_days', 'weekly'])
      expect(
        call('POST', `${config}/estimate`, { cells: [{ ...appCell, frequency }] }).status,
      ).toBe(200)
    for (const frequency of ['twice_daily', 'every_other_day'])
      expect(
        call('POST', `${config}/estimate`, { cells: [{ ...appCell, frequency }] }).status,
      ).toBe(400)
    const omitted = call<Schema<'MonitoringTargetsEstimateView'>>('POST', `${brandA}/estimate`, {
      targets: [{ ...target, frequency: undefined }],
    })
    expect(omitted.status).toBe(200)
    const weekly = call<Schema<'MonitoringTargetsEstimateView'>>('POST', `${brandA}/estimate`, {
      targets: [target],
    }).body
    const daily = call<Schema<'MonitoringTargetsEstimateView'>>('POST', `${brandA}/estimate`, {
      targets: [{ ...target, frequency: 'daily' }],
    }).body
    expect(daily.channels!.app.weeklyChecks).toBe(weekly.channels!.app.weeklyChecks * 7)
    expect(daily.cells.find((cell) => cell.engine === 'doubao')).toMatchObject({
      frequency: 'daily',
      weeklyRuns: 7,
    })
  })
  it('团队默认从未保存：取主品牌启用的单元格（main_brand），主品牌没有启用单元格时为系统基线', async () => {
    const call = await fixture(true, false, false, true)
    const view = call<Schema<'TeamMonitoringConfigView'>>('GET', config).body
    expect(view).toMatchObject({
      configVersion: 0,
      defaultSource: 'main_brand',
      mainBrandSiteId: 'brand-a',
      mainBrandDisplayName: view.brands[0]!.displayName,
    })
    expect(view.cells).toEqual(view.brands[0]!.cells)
    expect(new Set(view.cells.map((cell) => cell.frequency)).size).toBeGreaterThan(1)
    // 恢复跟随下发的就是页面看到的主品牌配置。
    const followed = call<Schema<'SiteTargetsView'>>('POST', `${brandB}/follow-default`, {
      expectedVersion: 1,
    })
    expect(followed.status).toBe(200)
    const baseline = await fixture(true, false, true, true)
    expect(baseline<Schema<'TeamMonitoringConfigView'>>('GET', config).body).toMatchObject({
      configVersion: 0,
      defaultSource: 'baseline',
      mainBrandSiteId: null,
      mainBrandDisplayName: null,
      // 系统基线：ChatGPT + 全部可用的国内网页端（1天1次，只有快速）。
      cells: [
        { provider: 'cloro', engine: 'chatgpt', answerMode: 'fast', frequency: 'daily' },
        ...WEB_ENGINES.map((engine) => ({
          provider: 'web_collector',
          engine,
          answerMode: 'fast',
          frequency: 'daily',
        })),
      ],
    })
    // 网页采集开关关闭：基线没有网页端。
    const webOff = await fixture(true, false, true, true, { off: true })
    expect(
      webOff<Schema<'TeamMonitoringConfigView'>>('GET', config).body.cells.map((c) => c.provider),
    ).toEqual(['cloro'])
    const saved = await fixture()
    expect(saved<Schema<'TeamMonitoringConfigView'>>('GET', config).body.defaultSource).toBe(
      'saved',
    )
  })
  it('仅含 App 的团队草稿下发给跟随品牌；独立品牌保留配置，恢复跟随后同步', async () => {
    const call = await fixture()
    const cells = [{ ...appCell, engine: 'kimi' }]
    const save = () => call('PUT', config, { expectedVersion: 1, cells })
    expect(save().status).toBe(200)
    expect(save().status).toBe(409)
    const team = call<Schema<'TeamMonitoringConfigView'>>('GET', config).body
    expect(team.brands.find((b) => b.siteId === 'brand-b')?.cells).toEqual(team.cells)
    expect(
      team.brands.find((b) => b.siteId === 'brand-a')?.cells.some((c) => c.engine === 'chatgpt'),
    ).toBe(true)
    const applied = call<Schema<'SiteTargetsView'>>('POST', `${brandA}/follow-default`, {
      expectedVersion: 1,
    })
    expect(applied.body.followsTeamDefault).toBe(true)
    expect(
      applied.body.items
        .filter((t) => t.enabled && t.monitoringEligible)
        .map((t) => [t.provider, t.engine, t.frequency]),
    ).toEqual([['app_collector', 'kimi', 'weekly']])
    expect(call<Schema<'SiteTargetsView'>>('GET', brandB).body.configVersion).toBe(2)
  })
  it('预估区分 API 每日时隙及 App 容量排期，App 积分按全部需求，有容量的新目标立即开始', async () => {
    const call = await fixture()
    const estimate = (engine: string) =>
      call<Schema<'MonitoringTargetsEstimateView'>>('POST', `${brandA}/estimate`, {
        targets: [{ ...target, engine }],
      }).body
    const saved = estimate('doubao')
    // App 积分按全部需求预估（6 次/周），不受 doubao 容量 4 限制；排不到的部分在 expectedUncollected。
    expect(saved).toMatchObject({
      weeklyChecks: 6,
      weeklyCredits: 60,
      nextSlotChecks: 0,
      shortfall: 0,
      blockers: [],
      channels: {
        api: { targets: 0, weeklyChecks: 0, weeklyCredits: 0 },
        app: {
          targets: 1,
          weeklyChecks: 6,
          weeklyCredits: 60,
          excludedPrompts: [{ reasonCode: 'EXCLUDED_BY_OPERATOR', count: 1 }],
          platforms: [
            { engine: 'doubao', weeklyCapacity: 4, weeklyDemand: 8, expectedUncollected: 4 },
          ],
        },
      },
    })
    expect(Date.parse(saved.channels!.app.firstResultAt!)).toBeGreaterThan(Date.now())
    expect(estimate('deepseek').channels!.app.firstResultAt).toBeNull()
    expect(Date.parse(estimate('kimi').channels!.app.firstResultAt!)).toBeLessThanOrEqual(
      Date.now(),
    )
    expect(
      call<Schema<'MonitoringTargetsEstimateView'>>('POST', `${brandA}/estimate`, { targets: [] })
        .body,
    ).not.toHaveProperty('channels')
  })
  it('全部 API 不可用时区分已配置、空态、仅 App 可用三种环境', async () => {
    for (const [app, empty] of [
      [false, false],
      [false, true],
      [true, true],
    ] as const) {
      const call = await fixture(app, true, empty)
      const catalog = call<Schema<'CollectionTargetView'>[]>('GET', '/collection-targets').body
      const selectable = catalog.filter(
        (row) => row.monitoringEligible && row.availability === 'available',
      )
      // 网页端面向全部租户、不受 App 开放与 API 可用性影响：7 个平台都可选。
      expect(selectable).toHaveLength((app ? 6 : 0) + 7)
      const defaults = call<Schema<'TeamMonitoringConfigView'>>('GET', config).body.cells
      const enabled = call<Schema<'SiteTargetsView'>>('GET', brandA).body.items.filter(
        (t) => t.enabled && t.monitoringEligible,
      )
      expect(defaults.length > 0).toBe(!empty)
      expect(enabled.length > 0).toBe(!empty)
    }
  })
  it('提问保存 App 平台范围，逐轮预估和立即采集不把 App 算作 API 检测', async () => {
    const call = await fixture()
    const item = call<Schema<'SiteTargetsView'>>('GET', brandA).body.items.find(
      (t) => t.channel === 'app',
    )!
    const { handlePromptWizard } = await import('./prompt-wizard-fixture.mjs')
    const context = { prompts: [], promptGroups: [] }
    const headers = { 'idempotency-key': 'fixture-app-only' }
    const post = (path: string, body: unknown) =>
      handlePromptWizard('POST', '/sites/brand-a/' + path, body, headers, context)!.body
    expect(
      post('prompt-monitoring/estimate', { newPromptCount: 1, targetKeys: [item.targetKey] }),
    ).toMatchObject({ addedChecksPerRound: 0, blockers: [] })
    expect(
      post('prompts/batch', {
        rows: [{ content: '仅限 App 的测试提问' }],
        targetKeys: [item.targetKey],
      }),
    ).toMatchObject({ createdCount: 1, instantCollection: { status: 'skipped', checkCount: 0 } })
    expect(context.prompts).toMatchObject([{ targetScope: 'custom', targetKeys: [item.targetKey] }])
  })
})

describe('监控配置 App 夹具：开启深度思考', () => {
  const appRow = (catalog: Schema<'CollectionTargetView'>[], engine: string) =>
    catalog.find((row) => row.channel === 'app' && row.engine === engine)!

  it('目录：豆包 App 提供深度思考（加收 5 积分），其余平台只有快速；brand-a 的元宝 App 已保存为深度', async () => {
    const call = await fixture()
    const catalog = call<Schema<'CollectionTargetView'>[]>('GET', '/collection-targets').body
    expect(appRow(catalog, 'doubao')).toMatchObject({
      supportedAnswerModes: ['fast', 'deep'],
      deepThinkingExtraCredits: 5,
    })
    for (const engine of [
      'deepseek',
      'tencent_yuanbao',
      'qwen',
      'kimi',
      'zhipu_qingyan',
      'ernie',
    ]) {
      expect(appRow(catalog, engine).supportedAnswerModes).toEqual(['fast'])
      expect(appRow(catalog, engine)).not.toHaveProperty('deepThinkingExtraCredits')
    }
    const targets = call<Schema<'SiteTargetsView'>>('GET', brandA).body
    const apps = targets.items.filter((item) => item.channel === 'app' && item.enabled)
    expect(apps.map((item) => [item.engine, item.answerMode])).toEqual([
      ['doubao', 'fast'],
      ['tencent_yuanbao', 'deep'],
    ])
    // 只有 brand-a 有元宝 App 的深度目标。
    expect(
      call<Schema<'SiteTargetsView'>>('GET', brandB)
        .body.items.filter((item) => item.channel === 'app' && item.enabled)
        .map((item) => item.engine),
    ).toEqual(['doubao'])

    const { buildMonitoringMatrix } = await import('@/views/Team/monitoringMatrix')
    const { toModelCards } = await import('@/views/Team/monitoringCards')
    const lines = toModelCards(buildMonitoringMatrix(catalog, targets)).flatMap((card) =>
      card.lines.filter((line) => line.channel === 'app').map((line) => [card.engine, line.deep]),
    )
    expect(Object.fromEntries(lines)).toMatchObject({
      doubao: { offered: true, enabled: false, selectable: true, extraCredits: 5 },
      tencent_yuanbao: { offered: false, enabled: true, unavailable: true },
      kimi: null,
      qwen: null,
    })
  })

  it('保存深度：回显 answerMode = deep、目标键不变、不产生第二个 App 目标；预估每次深度检测加 5 积分', async () => {
    const call = await fixture()
    const catalog = call<Schema<'CollectionTargetView'>[]>('GET', '/collection-targets').body
    const targets = call<Schema<'SiteTargetsView'>>('GET', brandA).body
    const { buildMonitoringMatrix, toMonitoringTargetsWrite } =
      await import('@/views/Team/monitoringMatrix')
    const { toggleAppDeep } = await import('@/views/Team/monitoringCards')
    const before = buildMonitoringMatrix(catalog, targets)
    const draft = toggleAppDeep(before, 'app:doubao', true)
    const estimate = (matrix: typeof draft) =>
      call<Schema<'MonitoringTargetsEstimateView'>>('POST', `${brandA}/estimate`, {
        targets: toMonitoringTargetsWrite(matrix, 0).targets,
      }).body
    const fast = estimate(before)
    const deep = estimate(draft)
    // 豆包 App 每周 6 次检测（每周 1 次 × 6 条提问），深度每次 15：多 30 积分；检测数不变。
    expect(deep.channels!.app.weeklyChecks).toBe(fast.channels!.app.weeklyChecks)
    expect(
      Number(deep.channels!.app.weeklyCredits) - Number(fast.channels!.app.weeklyCredits),
    ).toBe(30)
    expect(Number(deep.weeklyCredits) - Number(fast.weeklyCredits)).toBe(30)
    expect(deep.unitPrice).toBe(10)
    expect(
      deep.cells
        .filter((cell) => cell.engine === 'doubao' && 'channel' in cell && cell.channel === 'app')
        .map((cell) => cell.answerMode),
    ).toEqual(['deep'])

    const doubaoKey = targets.items.find(
      (i) => i.channel === 'app' && i.engine === 'doubao',
    )!.targetKey
    const saved = call<Schema<'SiteTargetsView'>>(
      'PUT',
      brandA,
      toMonitoringTargetsWrite(draft, targets.configVersion),
    )
    expect(saved.status).toBe(200)
    const doubao = saved.body.items.filter((i) => i.channel === 'app' && i.engine === 'doubao')
    expect(doubao.map((i) => [i.enabled, i.answerMode, i.targetKey])).toEqual([
      [true, 'deep', doubaoKey],
    ])
    // 读回：深度思考已勾选；取消后保存回到快速。
    const reloaded = buildMonitoringMatrix(catalog, saved.body)
    expect(reloaded.find((row) => row.rowKey === 'app:doubao')!.appDeep!.enabled).toBe(true)
    const back = call<Schema<'SiteTargetsView'>>(
      'PUT',
      brandA,
      toMonitoringTargetsWrite(
        toggleAppDeep(reloaded, 'app:doubao', false),
        saved.body.configVersion,
      ),
    )
    expect(
      back.body.items
        .filter((i) => i.channel === 'app' && i.engine === 'doubao')
        .map((i) => i.answerMode),
    ).toEqual(['fast'])
  })

  it('D9：已是深度的元宝 App 原样保存被接受，取消后保存为快速；之后再以深度启用返回 400', async () => {
    const call = await fixture()
    const catalog = call<Schema<'CollectionTargetView'>[]>('GET', '/collection-targets').body
    const targets = call<Schema<'SiteTargetsView'>>('GET', brandA).body
    const { buildMonitoringMatrix, toMonitoringTargetsWrite } =
      await import('@/views/Team/monitoringMatrix')
    const { toggleAppDeep } = await import('@/views/Team/monitoringCards')
    const matrix = buildMonitoringMatrix(catalog, targets)
    const kept = call<Schema<'SiteTargetsView'>>(
      'PUT',
      brandA,
      toMonitoringTargetsWrite(matrix, targets.configVersion),
    )
    expect(kept.status).toBe(200)
    const cleared = call<Schema<'SiteTargetsView'>>(
      'PUT',
      brandA,
      toMonitoringTargetsWrite(
        toggleAppDeep(buildMonitoringMatrix(catalog, kept.body), 'app:tencent_yuanbao', false),
        kept.body.configVersion,
      ),
    )
    expect(cleared.status).toBe(200)
    expect(
      cleared.body.items.find((i) => i.channel === 'app' && i.engine === 'tencent_yuanbao')!
        .answerMode,
    ).toBe('fast')
    const again = call<{ error: { code: string } }>('POST', `${brandA}/estimate`, {
      targets: [{ ...target, engine: 'tencent_yuanbao', answerMode: 'deep' }],
    })
    expect(again.status).toBe(400)
    expect(again.body.error.code).toBe('ANSWER_MODE_UNSUPPORTED')
    // 未启用的深度目标照收（与后端一致）。
    expect(
      call('POST', `${brandA}/estimate`, {
        targets: [{ ...target, engine: 'kimi', answerMode: 'deep', enabled: false }],
      }).status,
    ).toBe(200)
  })

  it('团队默认：深度 App 单元格可保存并同步到跟随品牌；只提供快速的平台以深度保存返回 400', async () => {
    const call = await fixture()
    const deepCell = { ...appCell, answerMode: 'deep' }
    const estimate = (cells: unknown[]) =>
      call<Schema<'TeamMonitoringEstimateView'>>('POST', `${config}/estimate`, { cells }).body
    expect(
      Number(estimate([deepCell]).weeklyCredits) - Number(estimate([appCell]).weeklyCredits),
    ).toBeGreaterThan(0)
    const saved = call<Schema<'TeamMonitoringConfigView'>>('PUT', config, {
      expectedVersion: 1,
      cells: [deepCell],
    })
    expect(saved.status).toBe(200)
    expect(saved.body.cells.map((cell) => [cell.engine, cell.answerMode])).toEqual([
      ['doubao', 'deep'],
    ])
    expect(
      call<Schema<'SiteTargetsView'>>('GET', brandB)
        .body.items.filter((item) => item.channel === 'app' && item.enabled)
        .map((item) => [item.engine, item.answerMode]),
    ).toEqual([['doubao', 'deep']])
    const rejected = call<{ error: { code: string } }>('PUT', config, {
      expectedVersion: 2,
      cells: [{ ...deepCell, engine: 'kimi' }],
    })
    expect(rejected.status).toBe(400)
    expect(rejected.body.error.code).toBe('ANSWER_MODE_UNSUPPORTED')
  })
})

describe('目录仍返回安卓行（TEAM_FIXTURE_CLORO_ANDROID=1）时前端忽略', () => {
  async function androidFixture(channelClosed: boolean) {
    vi.stubEnv('TEAM_FIXTURE_CLORO_ANDROID', '1')
    vi.stubEnv('MODEL_FIXTURE_CHANNELS_DISABLED', channelClosed ? 'cloro_android' : '')
    const call = await fixture(false)
    const { handleModelConfig } = await import('./model-config-fixture.mjs')
    return { call, handleModelConfig }
  }
  const isAndroid = (item: { device?: string | null }) => item.device === 'android'

  it('目录与品牌目标都有安卓行：矩阵、卡片、平台范围都不出现，保存体与草稿签名不带 device', async () => {
    const { call } = await androidFixture(false)
    const catalog = call<Schema<'CollectionTargetView'>[]>('GET', '/collection-targets').body
    const targets = call<Schema<'SiteTargetsView'>>('GET', brandA).body
    expect(catalog.some(isAndroid)).toBe(true)
    expect(targets.items.some((item) => isAndroid(item) && item.enabled)).toBe(true)

    const { buildMonitoringMatrix, toMonitoringTargetsWrite, matrixSignature } =
      await import('@/views/Team/monitoringMatrix')
    const { toModelCards } = await import('@/views/Team/monitoringCards')
    const { scopeTargetsFrom } = await import('@/views/Prompts/create/logic')
    const matrix = buildMonitoringMatrix(catalog, targets)
    expect(matrix.every((row) => /^(api|app|web):[^:]+$/.test(row.rowKey))).toBe(true)
    const google = toModelCards(matrix).filter((card) => card.engine.startsWith('google-'))
    expect(google.map((card) => [card.group, card.lines.length])).toEqual([
      ['international', 1],
      ['international', 1],
    ])
    expect(google.flatMap((card) => card.lines.map((line) => line.label))).toEqual([
      '手机 App',
      '手机 App',
    ])
    const write = toMonitoringTargetsWrite(matrix, targets.configVersion)
    expect(write.targets.some((target) => 'device' in target)).toBe(false)
    expect(matrixSignature(matrix)).not.toContain('device')
    const androidKeys = targets.items.filter(isAndroid).map((item) => item.targetKey)
    expect(androidKeys.length).toBeGreaterThan(0)
    const scope = scopeTargetsFrom(targets.items)
    expect(scope.some((target) => androidKeys.includes(target.targetKey))).toBe(false)
  })

  it('「Cloro 手机 App（安卓）」渠道关闭后保存：前端省略的安卓目标保持原状，重新打开渠道仍启用', async () => {
    const { call, handleModelConfig } = await androidFixture(true)
    const catalog = call<Schema<'CollectionTargetView'>[]>('GET', '/collection-targets').body
    const targets = call<Schema<'SiteTargetsView'>>('GET', brandA).body
    const { buildMonitoringMatrix, toMonitoringTargetsWrite } =
      await import('@/views/Team/monitoringMatrix')
    const { toggleChip } = await import('@/views/Team/monitoringCards')
    const draft = toggleChip(
      buildMonitoringMatrix(catalog, targets),
      'api:deepseek',
      'deep',
      true,
      'daily',
    )
    const saved = call('PUT', brandA, toMonitoringTargetsWrite(draft, targets.configVersion))
    expect(saved.status).toBe(200)
    const reopened = handleModelConfig(
      'PUT',
      '/admin/collection-channels/cloro_android',
      { enabled: true },
      true,
    ) as { status: number }
    expect(reopened.status).toBe(200)
    const after = call<Schema<'SiteTargetsView'>>('GET', brandA).body
    expect(after.items.filter(isAndroid).map((item) => [item.engine, item.enabled])).toEqual([
      ['google-ai-overview', true],
    ])
  })
})

describe('监控配置网页端夹具（web_collector）', () => {
  it('目录有 7 个国内平台的网页端行（含文心）：全部可用、只有快速、可参与监控、channel = web；开关关闭时没有', async () => {
    const call = await fixture(false)
    const catalog = call<Schema<'CollectionTargetView'>[]>('GET', '/collection-targets').body
    const web = catalog.filter((row) => row.provider === 'web_collector')
    expect(web.map((row) => row.engine)).toEqual(WEB_ENGINES)
    for (const row of web)
      expect(row).toMatchObject({
        channel: 'web',
        monitoringEligible: true,
        availability: 'available',
        captureMode: 'consumer_web',
        country: 'CN',
        locale: 'zh-CN',
        supportedAnswerModes: ['fast'],
      })
    // 旧桌面网页采集仍不可监控。
    expect(
      catalog
        .filter((row) => row.provider === 'domestic_collector')
        .every((row) => !row.monitoringEligible),
    ).toBe(true)
    const off = await fixture(false, false, false, false, { off: true })
    const closedCatalog = off<Schema<'CollectionTargetView'>[]>('GET', '/collection-targets').body
    expect(closedCatalog.some((row) => row.provider === 'web_collector')).toBe(false)
    expect(
      off<Schema<'SiteTargetsView'>>('GET', brandA).body.items.some(
        (row) => row.provider === 'web_collector',
      ),
    ).toBe(false)
  })

  it('保存：深度 400 ANSWER_MODE_UNSUPPORTED，新启用不可用平台 400 TARGET_NOT_ALLOWED（未启用可提交），错误表面 400；只选网页端可以保存', async () => {
    const call = await fixture(false, false, false, false, { unavailable: 'kimi' })
    for (const [patch, code] of [
      [{ answerMode: 'deep' }, 'ANSWER_MODE_UNSUPPORTED'],
      [{ engine: 'kimi' }, 'TARGET_NOT_ALLOWED'],
      [{ captureMode: 'scraped' }, 'TARGET_NOT_ALLOWED'],
      [{ country: 'US' }, 'TARGET_NOT_ALLOWED'],
    ] as const) {
      const result = call<{ error: { code: string } }>('POST', `${brandA}/estimate`, {
        targets: [webTarget('doubao', patch)],
      })
      expect(result.status).toBe(400)
      expect(result.body.error.code).toBe(code)
    }
    const before = call<Schema<'SiteTargetsView'>>('GET', brandA).body
    const saved = call<Schema<'SiteTargetsView'>>('PUT', brandA, {
      expectedVersion: before.configVersion,
      scope: 'monitoring',
      targets: [webTarget('ernie'), webTarget('kimi', { enabled: false })],
    })
    expect(saved.status).toBe(200)
    expect(
      saved.body.items
        .filter((row) => row.enabled && row.monitoringEligible)
        .map((row) => [row.provider, row.engine, row.channel, row.answerMode]),
    ).toEqual([['web_collector', 'ernie', 'web', 'fast']])
  })

  it('预估：channels 含 api / app / web（没有 App 时为 0），cells 依次 API → App → 网页端；网页端 10 积分/次、人工排除不作用；只选网页端不报 MONITORING_TARGETS_REQUIRED', async () => {
    const call = await fixture()
    const chatgpt = {
      provider: 'cloro',
      engine: 'chatgpt',
      captureMode: 'scraped',
      country: 'US',
      locale: 'en-US',
      enabled: true,
    }
    const view = call<Schema<'MonitoringTargetsEstimateView'>>('POST', `${brandA}/estimate`, {
      targets: [webTarget('kimi'), target, chatgpt, webTarget('ernie', { frequency: 'weekly' })],
    }).body
    expect(view.cells.map((cell) => cell.channel)).toEqual(['api', 'app', 'web', 'web'])
    expect(view.cells.filter((cell) => cell.channel === 'web').map((cell) => cell.engine)).toEqual([
      'kimi',
      'ernie',
    ])
    // brand-a 7 条提问，1 条被运营排除只作用于 App：网页端需求 7。
    expect(view.channels!.web).toMatchObject({
      targets: 2,
      weeklyChecks: 56,
      weeklyCredits: 560,
      platforms: [
        { engine: 'kimi', weeklyCapacity: 10, weeklyDemand: 49, expectedUncollected: 39 },
        { engine: 'ernie', weeklyCapacity: 60, weeklyDemand: 7, expectedUncollected: 0 },
      ],
    })
    expect(Number(view.weeklyCredits)).toBe(
      Number(view.channels!.api.weeklyCredits) +
        Number(view.channels!.app.weeklyCredits) +
        Number(view.channels!.web.weeklyCredits),
    )
    const onlyWeb = call<Schema<'MonitoringTargetsEstimateView'>>('POST', `${brandA}/estimate`, {
      targets: [webTarget('ernie')],
    }).body
    expect(onlyWeb.blockers).toEqual([])
    expect(onlyWeb.channels).toMatchObject({
      api: { targets: 0, weeklyCredits: 0 },
      app: { targets: 0, weeklyCredits: 0, platforms: [] },
      web: { targets: 1, weeklyChecks: 49, weeklyCredits: 490 },
    })
  })

  it('真实夹具走一遍：网页端行进矩阵、文心卡片只有网页端，保存回显，开关关闭后保存不动已有网页端目标', async () => {
    const call = await fixture()
    const { buildMonitoringMatrix, toMonitoringTargetsWrite, withoutUnavailable } =
      await import('@/views/Team/monitoringMatrix')
    const { toModelCards, toggleChip } = await import('@/views/Team/monitoringCards')
    const catalog = call<Schema<'CollectionTargetView'>[]>('GET', '/collection-targets').body
    const targets = call<Schema<'SiteTargetsView'>>('GET', brandA).body
    const matrix = withoutUnavailable(buildMonitoringMatrix(catalog, targets))
    const ernie = toModelCards(matrix).find((card) => card.engine === 'ernie')!
    expect(ernie.lines.map((line) => line.rowKey)).toEqual(['web:ernie'])
    const deepseek = toModelCards(matrix).find((card) => card.engine === 'deepseek')!
    expect(deepseek.lines.map((line) => [line.source, line.chips[0]!.enabled])).toEqual([
      ['api', true],
      ['app', false],
      ['web', true],
    ])
    const draft = toggleChip(matrix, 'web:ernie', 'fast', true, 'weekly')
    const saved = call<Schema<'SiteTargetsView'>>(
      'PUT',
      brandA,
      toMonitoringTargetsWrite(draft, targets.configVersion),
    )
    expect(saved.status).toBe(200)
    expect(
      saved.body.items
        .filter((row) => row.provider === 'web_collector' && row.enabled)
        .map((row) => [row.engine, row.frequency]),
    ).toEqual([
      ['deepseek', 'daily'],
      ['ernie', 'weekly'],
    ])

    const off = await fixture(true, false, false, false, { off: true })
    const offCatalog = off<Schema<'CollectionTargetView'>[]>('GET', '/collection-targets').body
    const offTargets = off<Schema<'SiteTargetsView'>>('GET', brandA).body
    const offMatrix = withoutUnavailable(buildMonitoringMatrix(offCatalog, offTargets))
    expect(offMatrix.some((row) => row.channel === 'web')).toBe(false)
    const write = toMonitoringTargetsWrite(offMatrix, offTargets.configVersion)
    expect(write.targets.some((row) => row.provider === 'web_collector')).toBe(false)
    expect(off('PUT', brandA, write).status).toBe(200)
    // 开关关闭期间网页端目标隐藏且原样保留（夹具内存里 DeepSeek 网页端仍启用）。
    const { storedTargets } = await import('./team-fixture.mjs')
    expect(
      storedTargets('brand-a')
        .filter((row) => row.provider === 'web_collector')
        .map((row) => [row.engine, row.enabled]),
    ).toEqual([['deepseek', true]])
  })
})
