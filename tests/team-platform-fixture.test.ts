import { afterEach, describe, expect, it, vi } from 'vitest'
import type {
  CollectionPlatformCatalogWire,
  CreditUsage,
  SitePlatformWrite,
  SiteTargetsWire,
  TargetsEstimateWire,
  TeamMonitoringConfig,
  TeamMonitoringEstimate,
  TeamSummary,
} from '@/api/platformContract'

import { withModelGroups } from '@/api/platformContract'
import {
  buildMonitoringMatrix,
  estimateBreakdown,
  estimateCredits,
  matrixSignature,
  matrixSummary,
  setPlatformEnabled,
  toMonitoringTargetsWrite,
  toPlatformWrites,
} from '@/views/Team/monitoringMatrix'

const config = '/team/monitoring-config'
const brandA = '/sites/brand-a/targets'
const brandB = '/sites/brand-b/targets'
type Failure = { error: { code: string } }

afterEach(() => vi.unstubAllEnvs())
async function fixture(env: Record<string, string> = {}) {
  for (const [key, value] of Object.entries(env)) vi.stubEnv(`TEAM_FIXTURE_${key}`, value)
  vi.resetModules()
  const { handleTeam } = await import('./team-fixture.mjs')
  return function call<T>(method: string, path: string, body: unknown = {}) {
    return handleTeam<T>(method, path, new URL(`http://fixture.test${path}`), body)
  }
}
/** 读到的配置原样写回（页面保存提交全部平台；从未保存过的按默认频率）。 */
const writeBack = (view: SiteTargetsWire): SitePlatformWrite[] =>
  view.platforms.map(({ platformKey, enabled, frequency }) => ({
    platformKey,
    enabled,
    frequency: frequency ?? 'daily',
  }))
const withPlatform = (view: SiteTargetsWire, platformKey: string, patch: object) =>
  writeBack(view).map((item) => (item.platformKey === platformKey ? { ...item, ...patch } : item))
const find = (view: SiteTargetsWire, platformKey: string) =>
  view.platforms.find((item) => item.platformKey === platformKey)!
const enabledKeys = (view: SiteTargetsWire) =>
  view.platforms.filter((item) => item.enabled).map((item) => item.platformKey)
const CHANNEL_FIELDS =
  /"(provider|captureMode|channel|channels|targetKey|device|devices|answerMode|supportedAnswerModes|evidenceClass|cells|items)"/

describe('平台级监控配置夹具', () => {
  it('目录：7 个国内 + 6 个国外平台各一项，不可用的也返回并带中性说明；响应没有渠道字段', async () => {
    const call = await fixture()
    const { platforms } = call<CollectionPlatformCatalogWire>('GET', '/collection-targets').body
    expect(platforms.filter((item) => item.group === 'domestic').map((i) => i.platformKey)).toEqual(
      ['doubao', 'deepseek', 'qwen', 'zhipu_qingyan', 'kimi', 'tencent_yuanbao', 'ernie'],
    )
    expect(platforms.filter((item) => item.group === 'global')).toHaveLength(6)
    expect(new Set(platforms.map((item) => item.platformKey)).size).toBe(13)
    expect(
      platforms.filter((item) => !item.available).map((i) => [i.platformKey, i.unavailableMessage]),
    ).toEqual([
      ['ernie', '该平台暂不可用'],
      ['copilot', '该平台暂不可用'],
    ])
    for (const [method, path] of [
      ['GET', '/collection-targets'],
      ['GET', brandA],
      ['GET', config],
      ['GET', '/team/summary'],
    ] as const)
      expect(JSON.stringify(call(method, path).body), path).not.toMatch(CHANNEL_FIELDS)
  })

  it('品牌配置：checksPerPrompt 随设备行变化，从未保存的平台频率为空', async () => {
    const call = await fixture()
    const view = call<SiteTargetsWire>('GET', brandA).body
    expect(find(view, 'doubao')).toMatchObject({
      enabled: true,
      frequency: 'daily',
      checksPerPrompt: 1,
      creditsPerAnswer: 10,
    })
    expect(find(view, 'google-ai-overview').checksPerPrompt).toBe(2)
    expect(find(view, 'google-ai-mode').checksPerPrompt).toBe(1)
    expect(find(view, 'qwen')).toMatchObject({
      enabled: false,
      frequency: null,
      checksPerPrompt: 1,
    })
  })

  it('已启用但不可用：带 enabled:true 或省略都保持启用并接受频率修改，enabled:false 才停用；新启用返回 400', async () => {
    const call = await fixture()
    const save = (platforms: SitePlatformWrite[]) =>
      call<SiteTargetsWire>('PUT', brandA, {
        expectedVersion: call<SiteTargetsWire>('GET', brandA).body.configVersion,
        platforms,
      })
    const view = call<SiteTargetsWire>('GET', brandA).body
    expect(find(view, 'ernie')).toMatchObject({ enabled: true, available: false })
    const weekly = save(withPlatform(view, 'ernie', { frequency: 'weekly' }))
    expect(find(weekly.body, 'ernie')).toMatchObject({ enabled: true, frequency: 'weekly' })
    // 省略的可用平台停用，省略的不可用平台不动。
    const omitted = save([{ platformKey: 'doubao', enabled: true, frequency: 'daily' }])
    expect(enabledKeys(omitted.body)).toEqual(['doubao', 'ernie'])
    const off = save(withPlatform(omitted.body, 'ernie', { enabled: false }))
    expect(enabledKeys(off.body)).toEqual(['doubao'])
    const rejected = call<Failure>('PUT', brandA, {
      expectedVersion: off.body.configVersion,
      platforms: withPlatform(off.body, 'copilot', { enabled: true }),
    })
    expect(rejected.status).toBe(400)
    expect(rejected.body.error.code).toBe('PLATFORM_UNAVAILABLE')
  })

  it('国外平台只启用安卓行：原样保存不补启桌面；停用再启用后为桌面行', async () => {
    const call = await fixture()
    const { storedTargets } = await import('./team-fixture.mjs')
    const devices = () =>
      storedTargets('brand-a').find((row) => row.platformKey === 'google-ai-mode')!.devices
    expect(devices()).toEqual(['android'])
    const save = (platforms: SitePlatformWrite[], view: SiteTargetsWire) =>
      call<SiteTargetsWire>('PUT', brandA, { expectedVersion: view.configVersion, platforms }).body
    const view = call<SiteTargetsWire>('GET', brandA).body
    const kept = save(writeBack(view), view)
    expect(devices()).toEqual(['android'])
    expect(find(kept, 'google-ai-overview').checksPerPrompt).toBe(2)
    const off = save(withPlatform(kept, 'google-ai-mode', { enabled: false }), kept)
    save(withPlatform(off, 'google-ai-mode', { enabled: true }), off)
    expect(devices()).toEqual(['desktop'])
  })

  it('保存带回立即采集结果：只含新启用的国内平台，积分不足时部分采集；没有新增或品牌未开始监控时不返回', async () => {
    const call = await fixture()
    const view = call<SiteTargetsWire>('GET', brandA).body
    expect(
      call<SiteTargetsWire>('PUT', brandA, {
        expectedVersion: view.configVersion,
        platforms: writeBack(view),
      }).body,
    ).not.toHaveProperty('instantCollection')
    const added = call<SiteTargetsWire>('PUT', brandA, {
      expectedVersion: 2,
      platforms: writeBack(view).map((item) =>
        find(view, item.platformKey).available ? { ...item, enabled: true } : item,
      ),
    }).body.instantCollection!
    // 新启用千问、智谱（各 3 条）；同时启用的 Perplexity 从下一轮开始，不计入。
    expect(added).toMatchObject({ status: 'started', checkCount: 6, estimatedCredits: 60 })
    expect(added).toMatchObject({ skippedForCredits: 0, shortfall: null, reasonCode: null })
    const fresh = call<SiteTargetsWire>('PUT', brandB, {
      expectedVersion: 1,
      platforms: [{ platformKey: 'kimi', enabled: true, frequency: 'daily' }],
    })
    expect(fresh.status).toBe(200)
    expect(fresh.body).not.toHaveProperty('instantCollection')
  })

  it('保存失败：旧格式与模拟的旧页面 409，数据转换未完成 503，版本冲突与非法输入', async () => {
    const platforms = [{ platformKey: 'doubao', enabled: true, frequency: 'daily' }]
    const code = (result: { body: Failure }) => result.body.error.code
    const call = await fixture()
    for (const [method, path, body] of [
      ['PUT', brandA, { expectedVersion: 1, targets: [] }],
      ['POST', `${brandA}/estimate`, { targets: [] }],
      ['PUT', config, { expectedVersion: 1, cells: [] }],
      ['POST', `${config}/estimate`, { cells: [] }],
    ] as const) {
      const result = call<Failure>(method, path, body)
      expect([result.status, code(result)], path).toEqual([409, 'CONFIG_FORMAT_CHANGED'])
    }
    const stale = call<Failure>('PUT', brandA, { expectedVersion: 9, platforms })
    expect([stale.status, code(stale)]).toEqual([409, 'CONFIG_VERSION_CONFLICT'])
    for (const [patch, expected] of [
      [{ platformKey: 'app:doubao' }, 'TARGET_NOT_ALLOWED'],
      [{ frequency: 'twice_daily' }, 'FREQUENCY_INVALID'],
    ] as const) {
      const result = call<Failure>('PUT', brandA, {
        expectedVersion: 1,
        platforms: [{ ...platforms[0], ...patch }],
      })
      expect([result.status, code(result)]).toEqual([400, expected])
    }
    const old = await fixture({ FORMAT_CHANGED: '1' })
    expect(code(old('PUT', brandA, { expectedVersion: 1, platforms }))).toBe(
      'CONFIG_FORMAT_CHANGED',
    )
    expect(old('PUT', brandA, { expectedVersion: 1, platforms }).status).toBe(200)
    vi.unstubAllEnvs()
    const pending = await fixture({ CONVERSION_PENDING: '1' })
    const blocked = pending<Failure>('PUT', brandA, { expectedVersion: 1, platforms })
    expect([blocked.status, code(blocked)]).toEqual([503, 'PLATFORM_CONVERSION_PENDING'])
    expect(pending('GET', brandA).status).toBe(200)
  })

  it('预估：各平台之和等于合计；排除提问只影响国内；不可用的平台不计入、不报错；产能不足有条数', async () => {
    const call = await fixture()
    const view = call<SiteTargetsWire>('GET', brandA).body
    const estimate = (platforms: SitePlatformWrite[]) =>
      call<TargetsEstimateWire>('POST', `${brandA}/estimate`, { platforms }).body
    const all = estimate(writeBack(view))
    const row = (key: string) => all.platforms.find((item) => item.platformKey === key)!
    // 7 条提问，3 条不采国内；另 1 条只采豆包与 ChatGPT。
    expect(all).toMatchObject({
      promptCount: 7,
      scopeLimitedPrompts: 1,
      blockers: [],
      excludedPrompts: {
        total: 3,
        byReason: [
          { reasonCode: 'TOO_LONG', count: 2 },
          { reasonCode: 'CONTAINS_URL', count: 1 },
        ],
      },
    })
    expect(row('doubao')).toMatchObject({ promptCount: 4, weeklyChecks: 28, weeklyCredits: 280 })
    expect(row('kimi')).toMatchObject({ promptCount: 3, weeklyChecks: 21, expectedUncollected: 11 })
    expect(row('chatgpt')).toMatchObject({ promptCount: 7, group: 'global', weeklyChecks: 49 })
    expect(row('google-ai-overview').weeklyChecks).toBe(84)
    expect(row('ernie')).toMatchObject({ available: false, weeklyCredits: 0 })
    for (const key of ['weeklyChecks', 'weeklyCredits'] as const)
      expect(all[key]).toBeCloseTo(
        all.platforms.reduce((sum, item) => sum + Number(item[key]), 0),
        2,
      )
    expect(Date.parse(all.nextSlotAt!)).toBeGreaterThan(Date.now())
    // 只选国外平台时没有「不采国内」的提问。
    expect(estimate([{ platformKey: 'chatgpt', enabled: true, frequency: 'daily' }])).toMatchObject(
      { weeklyChecks: 49, excludedPrompts: { total: 0, byReason: [] } },
    )
    expect(estimate([]).blockers).toEqual(['MONITORING_TARGETS_REQUIRED'])
  })

  it('团队默认：保存同步跟随品牌、恢复跟随、从未保存时取主品牌或系统基线', async () => {
    const call = await fixture()
    const platforms = [
      { platformKey: 'kimi', enabled: true, frequency: 'weekly' },
      { platformKey: 'doubao', enabled: false, frequency: 'daily' },
    ]
    expect(
      call<TeamMonitoringEstimate>('POST', `${config}/estimate`, { platforms }).body,
    ).toMatchObject({ weeklyChecks: 2, weeklyCredits: 20, unitPrice: 10 })
    const saved = call<TeamMonitoringConfig>('PUT', config, { expectedVersion: 1, platforms })
    expect(saved.status).toBe(200)
    expect(saved.body.platforms).toEqual([
      {
        platformKey: 'kimi',
        displayName: 'Kimi',
        group: 'domestic',
        available: true,
        enabled: true,
        frequency: 'weekly',
      },
    ])
    const brand = (siteId: string) => saved.body.brands.find((item) => item.siteId === siteId)!
    expect(brand('brand-b').platforms).toEqual(saved.body.platforms)
    expect(brand('brand-a').platforms.length).toBeGreaterThan(1)
    const followed = call<SiteTargetsWire>('POST', `${brandA}/follow-default`, {
      expectedVersion: 1,
    })
    expect(followed.body.followsTeamDefault).toBe(true)
    expect(enabledKeys(followed.body)).toEqual(['kimi'])

    const unsaved = await fixture({ MONITORING_UNSAVED: '1' })
    expect(unsaved<TeamMonitoringConfig>('GET', config).body).toMatchObject({
      configVersion: 0,
      defaultSource: 'main_brand',
      mainBrandSiteId: 'brand-a',
    })
    const empty = await fixture({ MONITORING_UNSAVED: '1', NO_SELECTED: '1' })
    const baseline = empty<TeamMonitoringConfig>('GET', config).body
    expect(baseline.defaultSource).toBe('baseline')
    // 全部可用平台各一份。
    expect(baseline.platforms).toHaveLength(11)
  })

  it('团队汇总的平台按 platformKey 去重；积分用量按「类型 + 平台」分条，合计一致', async () => {
    const call = await fixture()
    const summary = call<TeamSummary>('GET', '/team/summary').body
    const keys = summary.enabledEngines.map((item) => item.platformKey)
    expect(new Set(keys).size).toBe(keys.length)
    expect(summary.totals.enabledEngineCount).toBe(keys.length)
    const usage = call<CreditUsage>('GET', '/credits/usage').body
    const monitoring = usage.totals.filter((item) => item.type === 'prompt_monitoring')
    expect(monitoring.map((item) => item.platformKey).sort()).toEqual(['deepseek', 'doubao', null])
    expect(usage.totals.reduce((sum, item) => sum + Number(item.credits), 0)).toBe(
      usage.totalCredits,
    )
    expect(
      usage.totals.filter((item) => item.type !== 'prompt_monitoring').map((i) => i.platformKey),
    ).toEqual([null])
  })
})

describe('监控配置页：读取 → 修改 → 保存', () => {
  async function open() {
    const call = await fixture()
    const read = () => {
      const catalog = call<CollectionPlatformCatalogWire>('GET', '/collection-targets').body
      const view = call<SiteTargetsWire>('GET', brandA).body
      return {
        view,
        matrix: buildMonitoringMatrix(withModelGroups(catalog.platforms), {
          platforms: withModelGroups(view.platforms),
        }),
      }
    }
    return { call, read }
  }

  it('每个平台一行；停用 ChatGPT 后保存，暂不可用的文心一言与其余平台不变', async () => {
    const { call, read } = await open()
    const { view, matrix } = read()
    expect(matrix).toHaveLength(13)
    expect(new Set(matrix.map((row) => row.platformKey)).size).toBe(13)
    const draft = setPlatformEnabled(matrix, 'chatgpt', false, 'daily')
    const saved = call<SiteTargetsWire>(
      'PUT',
      brandA,
      toMonitoringTargetsWrite(draft, view.configVersion),
    )
    expect(saved.status).toBe(200)
    expect(enabledKeys(saved.body)).toEqual(enabledKeys(view).filter((key) => key !== 'chatgpt'))
    expect(find(saved.body, 'ernie').enabled).toBe(true)
    expect(matrixSignature(read().matrix)).toBe(matrixSignature(draft))
  })

  it('不改直接保存：提交的频率与读取值相同，国外平台的设备行不变，不提示有改动', async () => {
    const { call, read } = await open()
    const { storedTargets } = await import('./team-fixture.mjs')
    const before = storedTargets('brand-a')
    const { view, matrix } = read()
    const write = toMonitoringTargetsWrite(matrix, view.configVersion)
    for (const item of view.platforms.filter((platform) => platform.enabled))
      expect(write.platforms).toContainEqual({
        platformKey: item.platformKey,
        enabled: true,
        frequency: item.frequency,
      })
    expect(call('PUT', brandA, write).status).toBe(200)
    expect(storedTargets('brand-a')).toEqual(before)
    expect(matrixSignature(read().matrix)).toBe(matrixSignature(matrix))
  })

  it('预估明细之和等于合计；检测次数取自品牌配置', async () => {
    const { call, read } = await open()
    const { matrix } = read()
    const wire = call<TargetsEstimateWire>('POST', `${brandA}/estimate`, {
      platforms: toPlatformWrites(matrix),
    }).body
    const estimate = { ...wire, platforms: withModelGroups(wire.platforms) }
    const rows = estimateBreakdown(estimate)
    expect(rows.map((row) => row.label)).toEqual(['国内大模型', '国外大模型'])
    expect(rows.reduce((sum, row) => sum + row.weekly, 0)).toBeCloseTo(
      estimateCredits(estimate).weeklyCredits,
      1,
    )
    const overview = matrix.filter((row) => row.platformKey === 'google-ai-overview')
    expect(overview[0]!.checksPerPrompt).toBe(2)
    expect(matrixSummary(overview).weeklyRunsPerPrompt).toBe(14)
  })
})
