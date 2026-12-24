import { createSSRApp, effectScope, h, nextTick, ref } from 'vue'
import { renderToString } from 'vue/server-renderer'
import { createPinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { toast } from 'vue-sonner'
import {
  collectorDevicesApi,
  type Device,
  type RuntimeSettings,
  type Terminal,
} from '@/api/collectorDevices'
import { useUserStore } from '@/stores/user'
import { formatDate } from '@/utils/format'
import { ApiError } from '@/utils/request'
import {
  bindingKinds,
  deviceReportStale,
  intervalRangeText,
  parseIntervalSeconds,
  runtimeSettingsUpdatedText,
  staleReportThresholdMs,
  terminalIntervals,
  validateRuntimeSettingsForm,
} from '@/views/Admin/Devices/logic'
import TerminalGroup from '@/views/Admin/Devices/components/TerminalGroup.vue'
import DevicesPage from '@/views/Admin/Devices/index.vue'
import { useRuntimeSettingsDialog } from '@/views/Admin/Devices/useRuntimeSettingsDialog'
import { deferred, userFixture } from './fixtures'

// 设备管理页的「采集参数」：心跳间隔的校验、弹窗的读取与保存、终端头的间隔显示、
// 「近期未上报此模拟器」的阈值，以及预览夹具里对应的两个接口和终端的自报字段。

vi.mock('vue-sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }))
vi.mock('@/api/collectorDevices', () => ({
  collectorDevicesApi: { runtimeSettings: vi.fn(), saveRuntimeSettings: vi.fn() },
}))

const settings = (patch: Partial<RuntimeSettings> = {}): RuntimeSettings => ({
  heartbeatIntervalSeconds: 60,
  heartbeatIntervalRange: { min: 15, max: 300, default: 60 },
  updatedAt: '2026-12-09T02:00:00Z',
  updatedBy: null,
  updatedByName: null,
  ...patch,
})
const terminal = (patch: Partial<Terminal> = {}): Terminal => ({
  nodeId: 'node-1',
  name: '终端 1',
  status: 'active',
  state: 'online',
  lastSeenAt: '2026-12-09T03:00:00Z',
  lastActivityAt: '2026-12-09T03:00:00Z',
  offline: false,
  collectorBuildRevision: null,
  activeBindings: 0,
  bindings: 0,
  createdAt: '',
  updatedAt: '',
  ...patch,
})

describe('「近期未上报此模拟器」的阈值', () => {
  it('取 max(90 秒, 3 × 心跳间隔)，心跳间隔读不到时按 60 秒', () => {
    expect(staleReportThresholdMs(60)).toBe(180_000)
    expect(staleReportThresholdMs(300)).toBe(900_000)
    expect(staleReportThresholdMs(30)).toBe(90_000)
    expect(staleReportThresholdMs(15)).toBe(90_000)
    expect(staleReportThresholdMs('45')).toBe(135_000)
    for (const missing of [undefined, null, '', 0, -5, Number.NaN, 'abc'])
      expect(staleReportThresholdMs(missing)).toBe(180_000)
  })

  it('终端的最近上报比模拟器的最近上报晚出阈值以上才提示', () => {
    const seen = '2026-12-09T03:00:00Z'
    // 相差 120 秒：默认 60 秒心跳下阈值是 180 秒，不提示；心跳 30 秒时阈值回到 90 秒，提示。
    expect(deviceReportStale(seen, '2026-12-09T02:58:00Z', 60)).toBe(false)
    expect(deviceReportStale(seen, '2026-12-09T02:58:00Z', undefined)).toBe(false)
    expect(deviceReportStale(seen, '2026-12-09T02:58:00Z', 30)).toBe(true)
    // 恰好等于阈值不提示。
    expect(deviceReportStale(seen, '2026-12-09T02:57:00Z', 60)).toBe(false)
    expect(deviceReportStale(seen, '2026-12-09T02:56:59Z', 60)).toBe(true)
    // 心跳 300 秒时 10 分钟内没出现在上报里仍属正常。
    expect(deviceReportStale(seen, '2026-12-09T02:50:00Z', 300)).toBe(false)
    // 终端没有上报过，或模拟器没有上报时间，都不提示。
    expect(deviceReportStale(null, '2026-12-09T02:00:00Z', 60)).toBe(false)
    expect(deviceReportStale(seen, '', 60)).toBe(false)
  })
})

describe('终端头的间隔显示', () => {
  it('自报值与当前设置一致时只显示数值，不一致时标出尚未生效', () => {
    expect(terminalIntervals(terminal({ reportedHeartbeatSeconds: 60 }), settings())).toEqual({
      legacy: false,
      items: [{ label: '心跳间隔', seconds: 60, expected: 60, pending: false }],
    })
    expect(
      terminalIntervals(
        terminal({ reportedHeartbeatSeconds: '60' }),
        settings({ heartbeatIntervalSeconds: 30 }),
      )?.items,
    ).toEqual([{ label: '心跳间隔', seconds: 60, expected: 30, pending: true }])
  })

  it('设置读不到时只显示自报的心跳间隔，不判断是否生效', () => {
    expect(terminalIntervals(terminal({ reportedHeartbeatSeconds: 45 }), null)).toEqual({
      legacy: false,
      items: [{ label: '心跳间隔', seconds: 45, expected: null, pending: false }],
    })
  })

  it('没有自报值：上报过且读得到设置的是旧版采集端，否则不显示', () => {
    const legacy = terminal({ reportedHeartbeatSeconds: null })
    expect(terminalIntervals(legacy, settings())).toEqual({ legacy: true, items: [] })
    // 旧版 API 不返回自报字段。
    expect(terminalIntervals(terminal(), settings())).toEqual({ legacy: true, items: [] })
    // 设置读不到（例如后端未执行迁移 068，此时所有终端都没有自报值）：不把终端说成旧版。
    expect(terminalIntervals(legacy, null)).toBeNull()
    // 还没上报过的终端（待激活）。
    expect(
      terminalIntervals(terminal({ lastSeenAt: null, state: 'pending_activation' }), settings()),
    ).toBeNull()
  })
})

describe('采集参数表单', () => {
  it('只把十进制整数当作有效输入', () => {
    expect(parseIntervalSeconds('30')).toBe(30)
    expect(parseIntervalSeconds(' 120 ')).toBe(120)
    expect(parseIntervalSeconds(45)).toBe(45)
    for (const invalid of ['', '  ', '30.5', 30.5, '-30', '3e2', '六十', '30 秒'])
      expect(parseIntervalSeconds(invalid)).toBeNull()
  })

  it('范围内的整数通过并给出要提交的数值', () => {
    expect(validateRuntimeSettingsForm({ heartbeat: '15' }, settings())).toEqual({
      errors: {},
      values: { heartbeatIntervalSeconds: 15 },
    })
    expect(validateRuntimeSettingsForm({ heartbeat: 300 }, settings()).values).toEqual({
      heartbeatIntervalSeconds: 300,
    })
  })

  it('越界、小数和空值按接口给出的范围提示，不给出提交值', () => {
    for (const heartbeat of ['14', '301', 30.5, ''])
      expect(validateRuntimeSettingsForm({ heartbeat }, settings())).toEqual({
        errors: { heartbeat: '心跳间隔须为 15–300 之间的整数（秒）。' },
        values: null,
      })
  })

  it('范围说明和校验都取接口返回的范围，不写死', () => {
    const custom = settings({
      heartbeatIntervalRange: { min: '10', max: '600', default: '45' },
    })
    expect(intervalRangeText(custom.heartbeatIntervalRange)).toBe('范围 10–600 秒，默认 45 秒。')
    expect(validateRuntimeSettingsForm({ heartbeat: '600' }, custom)).toEqual({
      errors: {},
      values: { heartbeatIntervalSeconds: 600 },
    })
    expect(validateRuntimeSettingsForm({ heartbeat: '601' }, custom)).toEqual({
      errors: { heartbeat: '心跳间隔须为 10–600 之间的整数（秒）。' },
      values: null,
    })
  })

  it('最后修改一行：初始设置、有显示名、用户已不存在', () => {
    expect(runtimeSettingsUpdatedText(settings())).toBe('尚未修改过，当前是初始设置。')
    expect(
      runtimeSettingsUpdatedText(settings({ updatedBy: 'user-1', updatedByName: '张三' })),
    ).toBe(`最后修改：张三 · ${formatDate('2026-12-09T02:00:00Z')}`)
    expect(runtimeSettingsUpdatedText(settings({ updatedBy: 'user-1' }))).toBe(
      `最后修改：未知用户 · ${formatDate('2026-12-09T02:00:00Z')}`,
    )
  })
})

describe('useRuntimeSettingsDialog', () => {
  const scopes: ReturnType<typeof effectScope>[] = []
  const flush = async () => {
    for (let i = 0; i < 8; i++) await nextTick()
  }
  beforeEach(() => vi.resetAllMocks())
  afterEach(() => {
    while (scopes.length) scopes.pop()!.stop()
  })
  function dialog(initiallyOpen = true) {
    const open = ref(initiallyOpen)
    const saved = vi.fn()
    const scope = effectScope()
    scopes.push(scope)
    const state = scope.run(() =>
      useRuntimeSettingsDialog({
        open: () => open.value,
        close: () => (open.value = false),
        saved,
      }),
    )!
    return { open, saved, state }
  }

  it('打开时读取并填入当前值；关闭后清空，再打开重新读取', async () => {
    vi.mocked(collectorDevicesApi.runtimeSettings).mockResolvedValue(
      settings({ heartbeatIntervalSeconds: 30 }),
    )
    const { open, state } = dialog(false)
    expect(collectorDevicesApi.runtimeSettings).not.toHaveBeenCalled()
    open.value = true
    expect(state.loading.value).toBe(true)
    await flush()
    expect(state.loading.value).toBe(false)
    expect(state.form.value).toEqual({ heartbeat: '30' })
    open.value = false
    expect(state.settings.value).toBeNull()
    expect(state.form.value).toEqual({ heartbeat: '' })
    open.value = true
    await flush()
    expect(collectorDevicesApi.runtimeSettings).toHaveBeenCalledTimes(2)
  })

  it('越界或非整数在前端拦下，不发保存请求', async () => {
    vi.mocked(collectorDevicesApi.runtimeSettings).mockResolvedValue(settings())
    const { state } = dialog()
    await flush()
    for (const heartbeat of ['10', '30.5']) {
      state.form.value = { heartbeat }
      await state.save()
      expect(collectorDevicesApi.saveRuntimeSettings).not.toHaveBeenCalled()
      expect(state.errors.value).toEqual({ heartbeat: '心跳间隔须为 15–300 之间的整数（秒）。' })
    }
  })

  it('保存只提交心跳间隔并带上读取到的最后修改时间；成功后交回新设置并关闭', async () => {
    const next = settings({
      heartbeatIntervalSeconds: 30,
      updatedAt: '2026-12-09T03:00:00Z',
      updatedByName: '张三',
    })
    // 真实后端的时间带微秒和 +00:00，并按微秒比较：必须原样传回，重新格式化（只剩毫秒）会每次都 409。
    const readAt = '2026-12-09T02:00:00.123456+00:00'
    vi.mocked(collectorDevicesApi.runtimeSettings).mockResolvedValue(
      settings({ updatedAt: readAt }),
    )
    vi.mocked(collectorDevicesApi.saveRuntimeSettings).mockResolvedValue(next)
    const { open, saved, state } = dialog()
    await flush()
    state.form.value = { heartbeat: 30 }
    await state.save()
    // 只提交这两个字段（toHaveBeenCalledWith 按深度相等比较，多出的字段会让断言失败）。
    expect(collectorDevicesApi.saveRuntimeSettings).toHaveBeenCalledWith({
      heartbeatIntervalSeconds: 30,
      expectedUpdatedAt: readAt,
    })
    expect(saved).toHaveBeenCalledWith(next)
    expect(toast.success).toHaveBeenCalledWith('采集参数已保存。')
    expect(open.value).toBe(false)
  })

  it('409：提示已被其他人修改并重新读取，表单换成最新值，弹窗不关闭', async () => {
    const latest = settings({
      heartbeatIntervalSeconds: 45,
      updatedAt: '2026-12-09T02:30:00Z',
      updatedByName: '另一位管理员',
    })
    vi.mocked(collectorDevicesApi.runtimeSettings)
      .mockResolvedValueOnce(settings())
      .mockResolvedValueOnce(latest)
    vi.mocked(collectorDevicesApi.saveRuntimeSettings).mockRejectedValue(
      new ApiError(
        '采集参数已被其他管理员修改，请刷新后重试。',
        409,
        'COLLECTOR_RUNTIME_SETTINGS_CONFLICT',
      ),
    )
    const { open, saved, state } = dialog()
    await flush()
    state.form.value = { heartbeat: '30' }
    await state.save()
    await flush()
    expect(state.notice.value).toContain('设置已被其他人修改')
    expect(collectorDevicesApi.runtimeSettings).toHaveBeenCalledTimes(2)
    expect(state.settings.value).toEqual(latest)
    expect(state.form.value).toEqual({ heartbeat: '45' })
    expect(open.value).toBe(true)
    expect(saved).not.toHaveBeenCalled()
    expect(toast.error).not.toHaveBeenCalled()
    // 再保存时带的是重新读到的最后修改时间。
    vi.mocked(collectorDevicesApi.saveRuntimeSettings).mockResolvedValue(latest)
    await state.save()
    expect(vi.mocked(collectorDevicesApi.saveRuntimeSettings).mock.calls[1][0]).toEqual({
      heartbeatIntervalSeconds: 45,
      expectedUpdatedAt: '2026-12-09T02:30:00Z',
    })
  })

  it('503 未迁移：读取和保存都显示后端尚未完成升级，可以重试', async () => {
    const missing = new ApiError(
      '采集端运行参数所需的迁移 068 尚未部署。',
      503,
      'COLLECTOR_RUNTIME_SCHEMA_NOT_MIGRATED',
    )
    vi.mocked(collectorDevicesApi.runtimeSettings).mockRejectedValueOnce(missing)
    const { state } = dialog()
    await flush()
    expect(state.notMigrated.value).toBe(true)
    expect(state.loadError.value).toBe('')
    vi.mocked(collectorDevicesApi.runtimeSettings).mockResolvedValue(settings())
    await state.load()
    expect(state.notMigrated.value).toBe(false)
    expect(state.form.value).toEqual({ heartbeat: '60' })
    vi.mocked(collectorDevicesApi.saveRuntimeSettings).mockRejectedValue(missing)
    state.form.value = { heartbeat: '30' }
    await state.save()
    expect(state.notMigrated.value).toBe(true)
    expect(toast.error).not.toHaveBeenCalled()
  })

  it('其他错误：读取失败显示原因并可重试；保存失败用 toast，保留输入', async () => {
    vi.mocked(collectorDevicesApi.runtimeSettings).mockRejectedValueOnce(
      new ApiError('服务暂时不可用，请稍后重试。', 500, 'HTTP_500'),
    )
    const { open, state } = dialog()
    await flush()
    expect(state.loadError.value).toBe('服务暂时不可用，请稍后重试。')
    expect(state.notMigrated.value).toBe(false)
    vi.mocked(collectorDevicesApi.runtimeSettings).mockResolvedValue(settings())
    await state.load()
    expect(state.loadError.value).toBe('')
    vi.mocked(collectorDevicesApi.saveRuntimeSettings).mockRejectedValue(
      new ApiError('仅系统管理员可访问。', 403, 'ADMIN_REQUIRED'),
    )
    state.form.value = { heartbeat: '30' }
    await state.save()
    expect(toast.error).toHaveBeenCalledWith('仅系统管理员可访问。')
    expect(state.form.value).toEqual({ heartbeat: '30' })
    expect(state.saving.value).toBe(false)
    expect(open.value).toBe(true)
  })

  it('保存进行中不能关闭，也不会重复提交；关闭后迟到的读取结果被丢弃', async () => {
    const pending = deferred<RuntimeSettings>()
    vi.mocked(collectorDevicesApi.runtimeSettings).mockResolvedValue(settings())
    vi.mocked(collectorDevicesApi.saveRuntimeSettings).mockReturnValue(pending.promise)
    const { open, state } = dialog()
    await flush()
    state.form.value = { heartbeat: '30' }
    const first = state.save()
    void state.save()
    state.close()
    expect(open.value).toBe(true)
    expect(collectorDevicesApi.saveRuntimeSettings).toHaveBeenCalledTimes(1)
    pending.resolve(settings({ heartbeatIntervalSeconds: 30 }))
    await first
    expect(open.value).toBe(false)

    const late = deferred<RuntimeSettings>()
    vi.mocked(collectorDevicesApi.runtimeSettings).mockReturnValue(late.promise)
    open.value = true
    open.value = false
    late.resolve(settings({ heartbeatIntervalSeconds: 99 }))
    await flush()
    expect(state.settings.value).toBeNull()
  })
})

describe('页面渲染', () => {
  afterEach(() => vi.unstubAllGlobals())
  const device = (lastReportedAt: string): Device => ({
    nodeId: 'node-1',
    nodeName: null,
    deviceId: 'emulator-5554',
    state: 'online',
    reportedOnline: true,
    stateChangedAt: '2026-12-09T01:00:00Z',
    lastReportedAt,
    androidVersion: null,
    bindings: 1,
    activeBindings: 1,
    stoppedBindings: 0,
    lastSuccessAt: null,
    cooldownUntil: null,
  })
  const appKinds = bindingKinds([{ nodeId: 'node-1', deviceId: 'emulator-5554', channel: 'app' }])
  const renderGroup = (
    node: Terminal,
    current: RuntimeSettings | null,
    devices: Device[] = [],
    kinds = appKinds,
  ) => {
    const app = createSSRApp({
      render: () =>
        h(TerminalGroup, {
          group: { terminal: node, devices },
          now: Date.parse('2026-12-09T03:00:30Z'),
          receivedAt: '2026-12-09T03:00:30Z',
          settings: current,
          kinds,
        }),
    })
    return renderToString(app.use(createPinia()))
  }

  it('终端头显示自报的间隔：与设置一致时不强调，不一致的那一项标「尚未生效」', async () => {
    const node = terminal({ reportedHeartbeatSeconds: 60 })
    const same = await renderGroup(node, settings())
    expect(same).toContain('心跳间隔 60 秒')
    expect(same).not.toContain('尚未生效')
    expect(same).not.toContain('旧版采集端')
    const pending = await renderGroup(node, settings({ heartbeatIntervalSeconds: 30 }))
    expect(pending.match(/尚未生效/g)).toHaveLength(1)
    expect(pending).toContain('当前设置为 30 秒')
  })

  it('旧版采集端显示按 60 秒上报；设置读不到时不显示这一句', async () => {
    const node = terminal({ reportedHeartbeatSeconds: null })
    expect(await renderGroup(node, settings())).toContain('旧版采集端，按 60 秒上报')
    expect(await renderGroup(node, null)).not.toContain('旧版采集端')
  })

  it('「近期未上报此模拟器」按当前设置的心跳间隔判断，设置读不到时按 60 秒', async () => {
    const node = terminal({ reportedHeartbeatSeconds: 60 })
    // 模拟器的最近上报比终端早 120 秒。
    const lagging = [device('2026-12-09T02:58:00Z')]
    const note = '近期未上报此模拟器'
    expect(await renderGroup(node, settings(), lagging)).not.toContain(note)
    expect(await renderGroup(node, null, lagging)).not.toContain(note)
    expect(await renderGroup(node, settings({ heartbeatIntervalSeconds: 30 }), lagging)).toContain(
      note,
    )
  })

  it('网页节点用「浏览器」「账号」的说法，不提示旧版采集端；类型未知时用中性说法', async () => {
    const node = terminal({ reportedHeartbeatSeconds: null, deviceDetailSupported: false })
    const rows = [
      { ...device('2026-12-09T03:00:00Z'), deviceId: 'qwen-01', androidVersion: 'macOS' },
    ]
    const web = await renderGroup(
      node,
      settings(),
      rows,
      bindingKinds([{ nodeId: 'node-1', deviceId: 'qwen-01', channel: 'web' }]),
    )
    expect(web).toContain('浏览器数 / 上限')
    expect(web).toContain('macOS')
    expect(web).not.toMatch(/模拟器|Android|旧版采集端|采集端版本较旧/)
    const unknown = await renderGroup(node, settings(), rows, bindingKinds([]))
    expect(unknown).toContain('设备数 / 上限')
    expect(unknown).not.toMatch(/模拟器|浏览器/)
  })

  it('「采集参数」入口只对系统管理员显示', async () => {
    vi.stubGlobal('window', { location: { origin: 'http://localhost:3000' } })
    const render = (isSystemAdmin: boolean) => {
      const pinia = createPinia()
      useUserStore(pinia).userInfo = { ...userFixture, isSystemAdmin }
      return renderToString(createSSRApp({ render: () => h(DevicesPage) }).use(pinia))
    }
    const admin = await render(true)
    expect(admin).toContain('采集参数')
    expect(admin).toContain('生成授权码')
    // 安卓网页采集已下线：页面只剩「终端与设备」「授权码记录」两个页签。
    expect(admin).toContain('终端与设备')
    expect(admin).toContain('授权码记录')
    expect(admin).not.toContain('网页采集')
    const member = await render(false)
    expect(member).not.toContain('采集参数')
    expect(member).toContain('生成授权码')
  })
})

describe('预览夹具（devices-fixture.mjs）', () => {
  const path = '/admin/collector-runtime-settings'
  type Result<T> = { status: number; body: T }
  type Failure = { error: { code: string; message: string } }
  afterEach(() => {
    vi.unstubAllEnvs()
    vi.useRealTimers()
  })
  async function fixture(env: Record<string, string> = {}) {
    for (const [name, value] of Object.entries(env)) vi.stubEnv(name, value)
    vi.resetModules()
    const { handleDevices } = await import('./devices-fixture.mjs')
    return function call<T>(method: string, target: string, body: unknown = {}, isAdmin = true) {
      return handleDevices(method, target, body, { isAdmin }) as Result<T>
    }
  }
  const nodes = (call: Awaited<ReturnType<typeof fixture>>) =>
    Object.fromEntries(
      // 只看 App 终端：网页节点与待激活终端不参与间隔演示。
      call<Terminal[]>('GET', '/admin/collector-app/nodes')
        .body.filter((node) => node.nodeId.startsWith('node-sh-'))
        .map((node) => [node.nodeId, node.reportedHeartbeatSeconds]),
    )

  it('管理员读取到心跳间隔、范围与默认值；非管理员读取和保存都是 403', async () => {
    const call = await fixture()
    const read = call<RuntimeSettings>('GET', path)
    expect(read.status).toBe(200)
    expect(read.body).toMatchObject({
      heartbeatIntervalSeconds: 60,
      heartbeatIntervalRange: { min: 15, max: 300, default: 60 },
      updatedBy: null,
      updatedByName: null,
    })
    expect(Number.isFinite(Date.parse(read.body.updatedAt ?? ''))).toBe(true)
    for (const method of ['GET', 'PUT'])
      expect(call<Failure>(method, path, {}, false)).toMatchObject({
        status: 403,
        body: { error: { code: 'ADMIN_REQUIRED' } },
      })
  })

  it('心跳间隔越界、小数或缺失，返回 400 INVALID_RUNTIME_SETTINGS，不改设置', async () => {
    const call = await fixture()
    for (const body of [
      { heartbeatIntervalSeconds: 14 },
      { heartbeatIntervalSeconds: 301 },
      { heartbeatIntervalSeconds: 30.5 },
      {},
    ])
      expect(call<Failure>('PUT', path, body)).toMatchObject({
        status: 400,
        body: { error: { code: 'INVALID_RUNTIME_SETTINGS' } },
      })
    // 写成字符串是框架的 400，不带业务错误码。
    const framework = call<Record<string, unknown>>('PUT', path, { heartbeatIntervalSeconds: '60' })
    expect(framework.status).toBe(400)
    expect(framework.body.error).toBeUndefined()
    expect(call<RuntimeSettings>('GET', path).body.heartbeatIntervalSeconds).toBe(60)
  })

  it('保存心跳间隔：成功换修改人和时间；旧的最后修改时间 409；值没变时不换时间', async () => {
    const call = await fixture()
    const before = call<RuntimeSettings>('GET', path).body
    const saved = call<RuntimeSettings>('PUT', path, {
      heartbeatIntervalSeconds: 30,
      expectedUpdatedAt: before.updatedAt,
    })
    expect(saved.status).toBe(200)
    expect(saved.body).toMatchObject({
      heartbeatIntervalSeconds: 30,
      updatedByName: '夹具管理员',
    })
    expect(saved.body.updatedAt).not.toBe(before.updatedAt)
    expect(
      call<Failure>('PUT', path, {
        heartbeatIntervalSeconds: 45,
        expectedUpdatedAt: before.updatedAt,
      }),
    ).toMatchObject({
      status: 409,
      body: { error: { code: 'COLLECTOR_RUNTIME_SETTINGS_CONFLICT' } },
    })
    // 值没变时不写。
    const same = call<RuntimeSettings>('PUT', path, {
      heartbeatIntervalSeconds: 30,
      expectedUpdatedAt: saved.body.updatedAt,
    })
    expect(same.body.updatedAt).toBe(saved.body.updatedAt)
  })

  it('终端：跟随设置（保存 15 秒后改用新值）、固定 45 秒、旧版采集端与离线终端不自报', async () => {
    // 只接管时钟：夹具按 Date.now() 判断终端是否已经改用新值。
    const start = Date.parse('2026-12-09T03:00:00Z')
    vi.useFakeTimers({ now: start, toFake: ['Date'] })
    const call = await fixture()
    expect(nodes(call)).toEqual({
      'node-sh-01': 60,
      'node-sh-02': 45,
      'node-sh-03': null,
      'node-sh-04': null,
    })
    call('PUT', path, { heartbeatIntervalSeconds: 30 })
    // 刚保存：跟随的终端还在用旧值，页面标「尚未生效」。
    expect(nodes(call)['node-sh-01']).toBe(60)
    vi.setSystemTime(start + 15_000)
    expect(nodes(call)).toEqual({
      'node-sh-01': 30,
      'node-sh-02': 45,
      'node-sh-03': null,
      'node-sh-04': null,
    })
  })

  it('旧版终端的模拟器比终端晚 2 分钟没上报：默认设置下不提示，心跳 30 秒时提示', async () => {
    const call = await fixture()
    const node = call<Terminal[]>('GET', '/admin/collector-app/nodes').body.find(
      (item) => item.nodeId === 'node-sh-03',
    )!
    const device = call<{ deviceId: string; lastReportedAt: string }[]>(
      'GET',
      '/admin/collector-app/devices',
    ).body.find((item) => item.deviceId === 'emulator-5562')!
    expect(deviceReportStale(node.lastSeenAt, device.lastReportedAt, 60)).toBe(false)
    expect(deviceReportStale(node.lastSeenAt, device.lastReportedAt, 30)).toBe(true)
  })

  it('DEVICES_FIXTURE_RUNTIME_CONFLICT=1：第一次保存遇到别人先改（409），重新读取后再保存成功', async () => {
    const call = await fixture({ DEVICES_FIXTURE_RUNTIME_CONFLICT: '1' })
    const before = call<RuntimeSettings>('GET', path).body
    const body = { heartbeatIntervalSeconds: 30 }
    expect(
      call<Failure>('PUT', path, { ...body, expectedUpdatedAt: before.updatedAt }).status,
    ).toBe(409)
    const latest = call<RuntimeSettings>('GET', path).body
    expect(latest).toMatchObject({ heartbeatIntervalSeconds: 45, updatedByName: '另一位管理员' })
    expect(
      call<RuntimeSettings>('PUT', path, { ...body, expectedUpdatedAt: latest.updatedAt }).body,
    ).toMatchObject({ heartbeatIntervalSeconds: 30, updatedByName: '夹具管理员' })
  })

  it('DEVICES_FIXTURE_RUNTIME_UNMIGRATED=1：两个接口 503，越界仍是 400，终端不带自报值', async () => {
    const call = await fixture({ DEVICES_FIXTURE_RUNTIME_UNMIGRATED: '1' })
    const missing = {
      status: 503,
      body: { error: { code: 'COLLECTOR_RUNTIME_SCHEMA_NOT_MIGRATED' } },
    }
    expect(call<Failure>('GET', path)).toMatchObject(missing)
    expect(call<Failure>('PUT', path, { heartbeatIntervalSeconds: 30 })).toMatchObject(missing)
    expect(call<Failure>('PUT', path, { heartbeatIntervalSeconds: 5 })).toMatchObject({
      status: 400,
      body: { error: { code: 'INVALID_RUNTIME_SETTINGS' } },
    })
    expect(nodes(call)).toEqual({
      'node-sh-01': null,
      'node-sh-02': null,
      'node-sh-03': null,
      'node-sh-04': null,
    })
  })
})
