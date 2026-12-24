import { readFileSync } from 'node:fs'
import { effectScope, createSSRApp, h } from 'vue'
import { renderToString } from 'vue/server-renderer'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { toast } from 'vue-sonner'
import type { PlatformRouteList, PlatformRouteMetricsView } from '@/api/platformRoutes'
import { platformRoutesApi } from '@/api/platformRoutes'
import request, { ApiError } from '@/utils/request'
import { customRangeError } from '@/views/Insights/logic'
import RouteCard from '@/views/Admin/ModelConfig/components/RouteCard.vue'
import { modelConfigError } from '@/views/Admin/ModelConfig/logic'
import {
  backupText,
  buildRouteBody,
  capacityGapsAfter,
  capacityWarning,
  channelStats,
  citationChecksQuery,
  defaultCheckFilters,
  displayedText,
  emptyChecksText,
  parseSwitchHours,
  platformMetrics,
  rateText,
  routeDraft,
  routeModified,
  routeOptions,
  routeSelectionLabel,
  routeSummary,
  totalsMissing,
  unavailableText,
  checkVerdictTag,
  verdictTag,
  withPrimary,
} from '@/views/Admin/ModelConfig/routes'
import { useCitationChecks } from '@/views/Admin/ModelConfig/useCitationChecks'
import { useModelConfigPage } from '@/views/Admin/ModelConfig/useModelConfigPage'
import { initialRoutes } from './platform-routes-data'

vi.mock('vue-sonner', () => ({ toast: { success: vi.fn(), warning: vi.fn() } }))

let scope: ReturnType<typeof effectScope>
beforeEach(() => {
  scope = effectScope()
})
afterEach(() => {
  scope.stop()
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
  vi.clearAllMocks()
})

/** 把 HTTP 客户端接到内存夹具；env 在夹具模块加载前设置。 */
async function routeToFixture(env: Record<string, string> = {}) {
  for (const [key, value] of Object.entries(env)) vi.stubEnv(key, value)
  vi.resetModules()
  const fixture = await import('./model-config-fixture.mjs')
  const send = (method: string, path: string, body: unknown = {}, params: object = {}) => {
    const search = new URLSearchParams()
    for (const [key, value] of Object.entries(params))
      if (value !== undefined) search.set(key, String(value))
    const result = fixture.handleModelConfig(
      method,
      path,
      structuredClone(body),
      true,
      undefined,
      search,
    )
    if (!result) throw new ApiError('fixture', 404, 'HTTP_404')
    if (result.status >= 400)
      throw new ApiError('raw text', result.status, result.body.error?.code ?? 'HTTP')
    return structuredClone(result.body)
  }
  const get = vi
    .spyOn(request, 'get')
    .mockImplementation(async (url, config) => send('GET', url, {}, config?.params) as never)
  const put = vi
    .spyOn(request, 'put')
    .mockImplementation(async (url, body) => send('PUT', url, body) as never)
  return { get, put, send, fixture }
}
async function loadedPage() {
  const page = scope.run(useModelConfigPage)!
  await vi.waitFor(() => {
    expect(page.routes.loading).toBe(false)
    expect(page.routeMetrics.loading).toBe(false)
  })
  return page
}
const routeOf = (page: Awaited<ReturnType<typeof loadedPage>>, key: string) =>
  page.routes.data!.platforms.find((item) => item.platformKey === key)!

const byKey = (key: string) => initialRoutes().find((item) => item.platformKey === key)!
const ernie = () => byKey('ernie')
const doubao = () => byKey('doubao')

describe('主备设置的表单规则', () => {
  it('摘要、渠道状态与最后修改', () => {
    expect(routeSummary(byKey('qwen'))).toBe('主：网页端 · 备：App')
    expect(routeSummary(ernie())).toBe('主：网页端 · 备：无')
    const [app, web] = ernie().channels
    expect(unavailableText(app)).toBe('入口已停用（读取不到回答内容）')
    expect(unavailableText(web)).toBe('')
    expect(
      unavailableText({ ...app!, unavailableReason: 'no_account', unavailableDetail: null }),
    ).toBe('没有可用账号')
    expect(routeModified(doubao())).toContain('尚未修改')
    const changed = { ...doubao(), changedBy: { userId: 'u', name: '张三' } }
    expect(routeModified(changed)).toMatch(/^最后修改：张三 · /)
  })
  it('备用排除已选的主渠道；换主渠道时原备用换成原主渠道，不能选时不设置', () => {
    const route = doubao()
    const options = routeOptions(route, routeDraft(route), 'backup')
    expect(options.map((item) => [item.channel, item.disabled])).toEqual([
      ['app', true],
      ['web', false],
    ])
    expect(options[0]!.note).toBe('已是主渠道')
    expect(withPrimary(route, routeDraft(route), 'web')).toEqual({
      primaryChannel: 'web',
      backupChannel: 'app',
      trial: true,
    })
    route.channels[0] = { ...route.channels[0]!, available: false, unavailableReason: 'switch_off' }
    expect(withPrimary(route, routeDraft(route), 'web').backupChannel).toBeNull()
  })
  it('对调主备后，收起的下拉框显示当前渠道名，不带「已是主渠道」之类的备注', () => {
    const route = doubao()
    const swapped = withPrimary(route, routeDraft(route), 'web')
    expect(routeSelectionLabel(swapped.primaryChannel)).toBe('网页端')
    expect(routeSelectionLabel(swapped.backupChannel)).toBe('App')
    const back = withPrimary(route, swapped, 'app')
    expect(routeSelectionLabel(back.backupChannel)).toBe('网页端')
    expect(routeSelectionLabel(null)).toBe('不设置')
    // 收起的文字由草稿给出，不沿用选项更新前的文字。
    const dialog = readFileSync(
      'src/views/Admin/ModelConfig/components/RouteDialog.vue',
      'utf8',
    ).replace(/\s+/g, '')
    for (const field of ['primaryChannel', 'backupChannel'])
      expect(dialog).toContain(`<SelectValue>{{routeSelectionLabel(form.${field})}}</SelectValue>`)
  })
  it('文心一言备用不能选入口停用的 App；开关关闭的渠道不能新选，已在用的可以原样保存', () => {
    const [app] = routeOptions(ernie(), routeDraft(ernie()), 'backup')
    expect(app).toMatchObject({ disabled: true, note: '入口已停用（读取不到回答内容）' })
    const closed = (key: string) => {
      const route = byKey(key)
      route.channels[1] = {
        ...route.channels[1]!,
        available: false,
        unavailableReason: 'switch_off',
      }
      return route
    }
    const kimi = closed('kimi')
    const primary = routeOptions(kimi, routeDraft(kimi), 'primary')
    expect(primary.find((item) => item.channel === 'web')).toMatchObject({
      disabled: false,
      note: '开关已关闭',
    })
    const route = closed('doubao')
    expect(
      routeOptions(route, routeDraft(route), 'primary').find((item) => item.channel === 'web'),
    ).toMatchObject({ disabled: true, note: '开关已关闭' })
    // 没有账号只提示，不限制选择。
    route.channels[1]!.unavailableReason = 'no_account'
    expect(
      routeOptions(route, routeDraft(route), 'primary').find((item) => item.channel === 'web'),
    ).toMatchObject({ disabled: false, note: '没有可用账号' })
  })
  it('修改请求只含四个字段', () => {
    expect(buildRouteBody({ ...doubao(), version: '3' }, routeDraft(doubao()))).toEqual({
      expectedVersion: 3,
      primaryChannel: 'app',
      backupChannel: 'web',
      trial: true,
    })
  })
  it('切换时刻只接受 1–12 的整数', () => {
    for (const value of ['0', '13', 0, 13, '', '1.5', '-1', 'x'])
      expect(parseSwitchHours(value)).toBeNull()
    expect([1, '12', ' 6 '].map(parseSwitchHours)).toEqual([1, 12, 6])
  })
})

const metrics = (): PlatformRouteMetricsView => ({
  windowDays: 7,
  platforms: [
    {
      platformKey: 'doubao',
      capacityBeforeSwitch: 320,
      maxRoundTasks: '300',
      backup: {
        tasks: 146,
        total: 281,
        share: 0.52,
        reasons: [
          { reason: 'switch_due', count: 18 },
          { reason: 'citation_unqualified', count: '125' },
          { reason: 'brand_new', count: 1 },
          { reason: 'lease_lost', count: 0 },
        ],
      },
      channels: [
        {
          channel: 'app',
          attempts: 230,
          succeeded: 87,
          successRate: 0.38,
          citationJudged: 212,
          citationRate: 0.41,
          noCitations: 90,
          belowMinimum: 35,
          totalsNotReported: 23,
          lowCitationAlert: true,
          duplicateSends: 2,
        },
      ],
    },
    {
      platformKey: 'ernie',
      capacityBeforeSwitch: 10,
      maxRoundTasks: 60,
      backup: { tasks: 0, total: 0, share: null, reasons: [] },
      channels: [],
    },
  ],
})

describe('观察指标', () => {
  it('没有样本显示「暂无样本」，不显示 0%；真正的 0 照常显示', () => {
    expect(rateText(null)).toBe('暂无样本')
    expect(rateText(0)).toBe('0%')
    const row = platformMetrics(metrics(), 'doubao')
    expect(channelStats(row, 'app')).toEqual({
      success: '38%（230 次）',
      citation: '41%',
      lowCitation: true,
      citationDetail: '无引用 90 · 不足 80% 35',
      totalsNote: '23 条未上报条数，合格率可能不准',
      duplicates: '2',
    })
    expect(channelStats(row, 'web')).toMatchObject({
      success: '暂无样本',
      citation: '暂无样本',
      lowCitation: false,
      citationDetail: '',
      duplicates: '暂无样本',
    })
    expect(channelStats(null, 'app').success).toBe('暂无样本')
  })
  it('备用补采占比与原因按次数排列，未知原因归入「其他」', () => {
    expect(backupText(platformMetrics(metrics(), 'doubao'))).toBe(
      '52% · 引用不合格 125、到切换时刻 18、其他 1',
    )
    expect(backupText(platformMetrics(metrics(), 'ernie'))).toBe('暂无样本')
  })
  it('产能不足只提示：有备用转备用，没有备用由主渠道继续采', () => {
    const row = platformMetrics(metrics(), 'doubao')!
    expect(capacityWarning(doubao(), row)).toBe('')
    expect(capacityWarning(doubao(), { ...row, capacityBeforeSwitch: 120 })).toBe(
      '主渠道切换前约可完成 120 条，单轮最多 300 条，其余会转到备用渠道',
    )
    expect(capacityWarning(ernie(), platformMetrics(metrics(), 'ernie'))).toContain('没有备用渠道')
    expect(capacityWarning(doubao(), { ...row, capacityBeforeSwitch: null })).toBe('')
  })
  it('调小切换时刻时按小时数等比估算；调大、没有备用或没有数据的平台不列', () => {
    const routes = initialRoutes()
    expect(capacityGapsAfter(routes, metrics(), 6, 3)).toEqual([
      { name: '豆包', capacity: 160, tasks: 300 },
    ])
    expect(capacityGapsAfter(routes, metrics(), 6, 6)).toEqual([])
    expect(capacityGapsAfter(routes, metrics(), 6, 8)).toEqual([])
    expect(capacityGapsAfter(routes, null, 6, 3)).toEqual([])
  })
})

describe('采集方式卡片', () => {
  const list = (): PlatformRouteList => ({
    settings: { version: 1, switchAfterHours: 6, changedAt: null, changedBy: null },
    platforms: initialRoutes(),
  })
  const ready = <T>(data: T) => ({ data, error: '', loading: false })
  const loading = { data: null, error: '', loading: true }
  const render = async (props: Record<string, unknown>) =>
    (await renderToString(createSSRApp({ render: () => h(RouteCard, props as never) })))
      .replace(/<!--.*?-->/g, '')
      .replace(/<[^>]+>/g, ' ')
      .replace(/\s+/g, ' ')
  const routes = () => ready({ migrated: true, ...list() })

  it('显示主备、账号、指标、占比与切换时刻', async () => {
    const text = await render({
      platformKey: 'doubao',
      routes: routes(),
      metrics: ready(metrics()),
    })
    for (const part of [
      '试运行',
      '可用账号 2',
      '重复发题 2',
      '近 7 天成功率 38%（230 次）',
      '引用合格率 41%',
      '偏低',
      '无引用 90 · 不足 80% 35',
      '23 条未上报条数',
      '备用补采占比 52%',
      '主渠道任务生成后 6 小时',
      '修改从下一轮开始生效',
    ])
      expect(text, part).toContain(part)
    expect(text).not.toMatch(/达标|门槛/)
  })
  it('没有备用时写明后果；没有样本不显示 0%', async () => {
    const text = await render({ platformKey: 'ernie', routes: routes(), metrics: ready(metrics()) })
    expect(text).toContain('未设置备用，主渠道采不到即记为未采集')
    expect(text).toContain('暂无样本')
    expect(text).not.toContain('0%（')
    expect(text).not.toContain('备用补采占比')
  })
  it('加载、读取失败、未迁移分别显示，都没有修改入口', async () => {
    const pending = await render({ platformKey: 'doubao', routes: loading, metrics: loading })
    expect(pending).toContain('正在读取采集方式')
    const failed = await render({
      platformKey: 'doubao',
      routes: { data: null, error: '请求失败（HTTP 500）', loading: false },
      metrics: loading,
    })
    expect(failed).toContain('采集方式读取失败：请求失败（HTTP 500）')
    expect(failed).toContain('重试')
    const unmigrated = await render({
      platformKey: 'doubao',
      routes: ready({ migrated: false, settings: null, platforms: [] }),
      metrics: loading,
    })
    expect(unmigrated).toContain('需要先执行迁移 093')
    for (const text of [pending, failed, unmigrated]) expect(text).not.toMatch(/修改|无引用|0%/)
  })
  it('指标单独失败时设置照常显示和修改', async () => {
    const text = await render({
      platformKey: 'doubao',
      routes: routes(),
      metrics: { data: null, error: 'HTTP 500', loading: false },
    })
    expect(text).toContain('指标读取失败：HTTP 500')
    expect(text).toContain('可用账号 2')
    expect(text).toContain('修改')
    expect(text).not.toMatch(/暂无样本|重复发题/)
  })
})

describe('读取与保存', () => {
  it('夹具的初始设置同父 PRD 5.1；未迁移与指标失败互不影响', async () => {
    await routeToFixture({ MODEL_FIXTURE_ROUTES_FAIL: 'metrics' })
    const page = await loadedPage()
    expect(
      page.routes.data!.platforms.map((item) => [
        item.platformKey,
        item.primaryChannel,
        item.backupChannel,
        item.trial,
      ]),
    ).toEqual(
      initialRoutes().map((item) => [
        item.platformKey,
        item.primaryChannel,
        item.backupChannel,
        item.trial,
      ]),
    )
    expect(page.routes.error).toBe('')
    expect(page.routeMetrics.error).toContain('500')
    scope.stop()
    scope = effectScope()
    await routeToFixture({ MODEL_FIXTURE_ROUTES_UNMIGRATED: '1' })
    const unmigrated = await loadedPage()
    expect(unmigrated.routes.data).toEqual({ migrated: false, settings: null, platforms: [] })
    expect(unmigrated.routes.error).toBe('')
    expect(unmigrated.routeMetrics.error).toBe('')
    expect(await unmigrated.saveRoute('doubao', routeDraft(doubao()))).toBe('failed')
  })
  it('保存成功只替换该平台并重读指标', async () => {
    const { get, put } = await routeToFixture()
    const page = await loadedPage()
    const reads = (path: string) => get.mock.calls.filter(([url]) => url === path).length
    const draft = withPrimary(routeOf(page, 'doubao'), routeDraft(routeOf(page, 'doubao')), 'web')
    expect(await page.saveRoute('doubao', draft)).toBe('saved')
    expect(put).toHaveBeenCalledWith(
      '/admin/platform-routes/doubao',
      { expectedVersion: 1, primaryChannel: 'web', backupChannel: 'app', trial: true },
      expect.anything(),
    )
    expect(routeOf(page, 'doubao')).toMatchObject({ version: 2, primaryChannel: 'web' })
    expect(routeOf(page, 'kimi').version).toBe(1)
    expect(reads('/admin/platform-routes')).toBe(1)
    await vi.waitFor(() => expect(reads('/admin/platform-routes/metrics')).toBe(2))
    expect(toast.success).toHaveBeenCalledWith(expect.stringContaining('下一轮开始生效'))
  })
  it('产能不足的平台照样可以保存；已在用但开关关闭的渠道可以原样保存', async () => {
    await routeToFixture({ MODEL_FIXTURE_CHANNELS_DISABLED: 'web' })
    const page = await loadedPage()
    const route = routeOf(page, 'doubao')
    expect(capacityWarning(route, platformMetrics(page.routeMetrics.data, 'doubao'))).not.toBe('')
    expect(await page.saveRoute('doubao', { ...routeDraft(route), trial: false })).toBe('saved')
    const kimi = routeDraft(routeOf(page, 'kimi'))
    expect(await page.saveRoute('kimi', { ...kimi, trial: true })).toBe('saved')
    // 新选关闭的渠道由服务端拒绝，表单保留。
    const web = { primaryChannel: 'web', backupChannel: null, trial: false } as const
    expect(await page.saveRoute('doubao', web)).toBe('failed')
    expect(page.feedback('routes')).toContain('紧急开关已关闭')
    expect(
      await page.saveRoute('ernie', {
        ...routeDraft(routeOf(page, 'ernie')),
        backupChannel: 'app',
      }),
    ).toBe('failed')
    expect(page.feedback('routes')).toContain('入口已停用')
  })
  it('409 后读回最新值、不自动重试；再次确认后用新版本保存', async () => {
    const { put } = await routeToFixture({ MODEL_FIXTURE_ROUTES_CONFLICT: '1' })
    const page = await loadedPage()
    const before = routeOf(page, 'doubao')
    expect(await page.saveRoute('doubao', routeDraft(before))).toBe('conflict')
    expect(put).toHaveBeenCalledTimes(1)
    expect(page.feedback('routes')).toBe('已被其他管理员修改，已读取最新设置，请确认后再保存。')
    const latest = routeOf(page, 'doubao')
    expect(latest).toMatchObject({ version: 2, trial: false })
    expect(await page.saveRoute('doubao', routeDraft(latest))).toBe('saved')
    expect(put.mock.calls[1]![1]).toMatchObject({ expectedVersion: 2, trial: false })
  })
  it('冲突后读不回最新值、平台不存在时关闭弹窗并提示', async () => {
    const { put } = await routeToFixture()
    const page = await loadedPage()
    const draft = routeDraft(routeOf(page, 'doubao'))
    put.mockRejectedValueOnce(new ApiError('raw', 404, 'PLATFORM_NOT_FOUND'))
    expect(await page.saveRoute('doubao', draft)).toBe('closed')
    expect(toast.warning).toHaveBeenLastCalledWith(expect.stringContaining('没有采集方式设置'))
    put.mockRejectedValueOnce(new ApiError('raw', 409, 'PLATFORM_ROUTE_CONFLICT'))
    vi.spyOn(platformRoutesApi, 'list').mockRejectedValueOnce(new ApiError('raw', 500, 'HTTP_500'))
    expect(await page.saveRoute('doubao', draft)).toBe('closed')
    expect(toast.warning).toHaveBeenLastCalledWith(expect.stringContaining('最新设置读取失败'))
    expect(page.routes.error).toContain('500')
  })
  it('切换时刻：0 与 13 不发请求；保存带设置的版本号，冲突时读回', async () => {
    const { put } = await routeToFixture({ MODEL_FIXTURE_ROUTES_CONFLICT: '1' })
    const page = await loadedPage()
    for (const value of [0, 13]) expect(await page.saveSwitchHours(value)).toBe('failed')
    expect(page.feedback('routes')).toContain('1–12')
    expect(put).not.toHaveBeenCalled()
    expect(await page.saveSwitchHours(3)).toBe('conflict')
    expect(page.routes.data!.settings).toMatchObject({ version: 2, switchAfterHours: 8 })
    expect(await page.saveSwitchHours(3)).toBe('saved')
    expect(put).toHaveBeenLastCalledWith(
      '/admin/platform-routes/settings',
      { expectedVersion: 2, switchAfterHours: 3 },
      expect.anything(),
    )
    expect(page.routes.data!.settings).toMatchObject({ version: 3, switchAfterHours: 3 })
  })
  it('切换紧急开关后重读渠道状态', async () => {
    await routeToFixture()
    const page = await loadedPage()
    await vi.waitFor(() => expect(page.channels.data).not.toBeNull())
    expect(await page.setChannel('web', false)).toBe(true)
    await vi.waitFor(() =>
      expect(routeOf(page, 'qwen').channels[1]!.unavailableReason).toBe('switch_off'),
    )
  })
  it('错误码只显示固定提示', () => {
    for (const [code, text] of [
      ['PLATFORM_ROUTE_SCHEMA_NOT_MIGRATED', '093'],
      ['ROUTE_CHANNEL_SAME', '不能相同'],
      ['INVALID_SWITCH_HOURS', '1–12'],
    ] as const) {
      expect(modelConfigError(new ApiError('raw', 400, code))).toContain(text)
      expect(modelConfigError(new ApiError('raw', 400, code))).not.toContain('raw')
    }
  })
})

describe('引用判定明细', () => {
  const open = (platformKey: string, channel: 'app' | 'web' | null = null) =>
    scope.run(() => useCitationChecks(platformKey, channel))!
  const settled = (sheet: ReturnType<typeof open>) =>
    vi.waitFor(() => expect(sheet.list.loading.value).toBe(false))

  it('默认只查不合格的近 7 天，带入点开的渠道；翻页沿用同一区间', async () => {
    const { get } = await routeToFixture()
    const sheet = open('doubao', 'app')
    await settled(sheet)
    const params = () => get.mock.lastCall![1]!.params as Record<string, string>
    expect(params()).toMatchObject({ platformKey: 'doubao', channel: 'app', limit: 20 })
    expect(params()).not.toHaveProperty('verdict')
    const days = (Date.parse(params().to!) - Date.parse(params().from!)) / 86_400_000
    expect(days).toBeGreaterThanOrEqual(7)
    expect(days).toBeLessThanOrEqual(8)
    expect(sheet.list.items.value.length).toBeGreaterThan(0)
    for (const item of sheet.list.items.value) {
      expect(item.channel).toBe('app')
      expect(item.verdict).not.toBe('qualified')
      // 转备用后仍看得到主渠道那次。
      expect(item.transferredToBackup).toBe(true)
    }
  })
  it('改结果与日期后从第一页重查；加载更多追加下一页', async () => {
    const { get } = await routeToFixture()
    const sheet = open('doubao')
    await settled(sheet)
    const first = get.mock.lastCall![1]!.params as Record<string, string>
    expect(sheet.list.items.value).toHaveLength(20)
    await sheet.list.loadMore()
    expect(sheet.list.items.value.length).toBeGreaterThan(20)
    const second = get.mock.lastCall![1]!.params as Record<string, string>
    expect(second).toMatchObject({ cursor: '20', from: first.from, to: first.to })
    sheet.update({ verdict: 'qualified', range: { preset: '30d' } })
    await settled(sheet)
    const params = get.mock.lastCall![1]!.params as Record<string, string>
    expect(params.verdict).toBe('qualified')
    expect(params.cursor).toBeUndefined()
    expect((Date.parse(params.to!) - Date.parse(params.from!)) / 86_400_000).toBeLessThanOrEqual(31)
    expect(sheet.list.items.value.every((item) => item.verdict === 'qualified')).toBe(true)
  })
  it('空列表与读取失败分开；失败显示固定文案并可重试', async () => {
    const { get } = await routeToFixture()
    const empty = open('kimi')
    await settled(empty)
    expect(empty.loaded.value).toBe(true)
    expect(empty.list.items.value).toEqual([])
    expect(emptyChecksText(empty.filters.value)).toBe('没有不合格的回答')
    get.mockRejectedValueOnce(new ApiError('raw text', 500, 'HTTP_500'))
    const failed = open('doubao')
    await settled(failed)
    expect(failed.loaded.value).toBe(false)
    expect(failed.error.value).toContain('500')
    expect(failed.error.value).not.toContain('raw')
    await failed.retry()
    expect(failed.error.value).toBe('')
    expect(failed.list.items.value.length).toBeGreaterThan(0)
  })
  it('展示条数为空显示「未上报」，旧采集端的提交条数单独标明', () => {
    expect(displayedText({ citationsDisplayed: null })).toBe('未上报')
    expect(displayedText({ citationsDisplayed: 0 })).toBe('0')
    expect(totalsMissing({ basis: 'submitted_partial' })).toBe(true)
    expect(totalsMissing({ basis: 'reported' })).toBe(false)
    // 旧采集端没有给出条数：不能说成「不足 80%」。
    const old = { verdict: 'below_minimum', basis: 'collector', citationsDisplayed: null } as const
    expect(checkVerdictTag(old).label).toBe('未上报条数')
    expect(checkVerdictTag({ ...old, citationsDisplayed: 10 }).label).toBe('不足 80%')
    expect(checkVerdictTag({ ...old, basis: 'submitted' }).label).toBe('不足 80%')
    expect(['none', 'below_minimum', 'qualified'].map((item) => verdictTag(item).label)).toEqual([
      '无引用',
      '不足 80%',
      '合格',
    ])
  })
  it('日期跨度最多 31 天', () => {
    expect(customRangeError('2026-12-01', '2026-12-31', 31)).toBeNull()
    expect(customRangeError('2026-11-30', '2026-12-31', 31)).toContain('31 天')
    expect(customRangeError('2026-01-01', '2026-12-31')).toBeNull()
    const query = citationChecksQuery('doubao', {
      ...defaultCheckFilters(null),
      range: { from: '2026-12-01', to: '2026-12-02' },
    })
    expect(query).toEqual({
      platformKey: 'doubao',
      from: '2026-12-01T00:00:00+08:00',
      to: '2026-12-03T00:00:00+08:00',
    })
  })
})
