import { describe, expect, it } from 'vitest'
import type { Device, Terminal } from '@/api/collectorDevices'
import {
  activationCommand,
  bindingKinds,
  defaultApiOrigin,
  deviceCategories,
  deviceDuration,
  deviceStatus,
  serverTime,
  terminalDescription,
  durationSince,
  filterGroups,
  groupDevices,
  isWebBinding,
  legacyCollector,
  localDeadline,
  remaining,
  skewText,
  stopReasonText,
  summarize,
  terminalStateTag,
  terminalTerms,
  validateEnrollmentForm,
} from '@/views/Admin/Devices/logic'

describe('绑定渠道', () => {
  it('channel=web 为网页节点账号，app 或缺字段（090 之前）为手机 App 账号', () => {
    expect(isWebBinding({ channel: 'web' })).toBe(true)
    expect(isWebBinding({ channel: ' WEB ' })).toBe(true)
    expect(isWebBinding({ channel: 'app' })).toBe(false)
    expect(isWebBinding({})).toBe(false)
  })
  it('按绑定推断终端与设备类型：只要有 App 绑定就算 App，没有绑定时未知', () => {
    const kinds = bindingKinds([
      { nodeId: 'mix', deviceId: 'qwen-01', channel: 'web' },
      { nodeId: 'mix', deviceId: 'Emulator-1', channel: 'app' },
      { nodeId: 'web', deviceId: 'kimi-01', channel: 'web' },
    ])
    expect(kinds.node('web')).toBe('web')
    expect(kinds.node('mix')).toBe('app')
    expect(kinds.node('new')).toBeNull()
    expect(kinds.device('mix', 'qwen-01')).toBe('web')
    expect(kinds.device('mix', 'emulator-1')).toBe('app')
    expect(kinds.device('web', 'emulator-1')).toBeNull()
  })
  it('停止原因与称呼按渠道区分，网页绑定不出现「模拟器」', () => {
    const reasons = [
      'login_required',
      'challenge_required',
      'device_offline',
      'contract_changed',
      'contract_unverified',
      'version_mismatch',
      'emulator_rejected',
      'disabled_by_operator',
    ] as const
    for (const stopReason of reasons) {
      expect(stopReasonText({ channel: 'web', stopReason })).toMatch(/^[^A-Za-z_]+$/)
      expect(stopReasonText({ channel: 'web', stopReason })).not.toContain('模拟器')
    }
    expect(stopReasonText({ channel: 'web', stopReason: 'device_offline' })).toBe('浏览器掉线')
    expect(stopReasonText({ channel: 'app', stopReason: 'device_offline' })).toBe('模拟器掉线')
    expect(stopReasonText({ channel: 'app', stopReason: null })).toBe('')
    expect(terminalTerms('web').quota).toBe('账号数')
    expect(terminalTerms('app').quota).toBe('模拟器台数')
    expect(terminalTerms(null).device).toBe('设备')
  })
})

const now = Date.parse('2026-11-28T01:00:00Z')
const terminal = (id: string, fields: Partial<Terminal> = {}): Terminal => ({
  nodeId: id,
  name: id,
  status: 'active',
  state: 'online',
  lastSeenAt: null,
  lastActivityAt: null,
  offline: false,
  collectorBuildRevision: null,
  activeBindings: 0,
  bindings: 0,
  createdAt: '',
  updatedAt: '',
  ...fields,
})
const device = (nodeId: string, id: string, state: Device['state']): Device => ({
  nodeId,
  nodeName: null,
  deviceId: id,
  state,
  reportedOnline: true,
  stateChangedAt: '',
  lastReportedAt: '',
  androidVersion: null,
  bindings: 1,
  activeBindings: 0,
  stoppedBindings: 0,
  lastSuccessAt: null,
  cooldownUntil: null,
})

describe('设备管理', () => {
  it('按名称分组排序，保留待激活终端及读取间出现的未归属设备', () => {
    const groups = groupDevices(
      [terminal('z', { name: 'B' }), terminal('a', { name: null, state: 'pending_activation' })],
      [device('z', 'b', 'offline'), device('z', 'a', 'online'), device('other', 'c', 'unknown')],
    )
    expect(groups.map((g) => g.terminal?.nodeId)).toEqual(['a', 'z', undefined])
    expect(groups[1]?.devices.map((d) => d.deviceId)).toEqual(['a', 'b'])
    expect(summarize(groups)).toEqual({
      terminals: 2,
      onlineTerminals: 1,
      devices: 3,
      online: 1,
      offline: 1,
      unknown: 1,
    })
    expect(filterGroups(groups, 'all')).toHaveLength(3)
    expect(filterGroups(groups, 'online').map((g) => g.devices.map((d) => d.deviceId))).toEqual([
      ['a'],
    ])
  })
  it('每张统计卡与该项筛选的模拟器行数相同，三类之和等于总数', () => {
    const groups = groupDevices(
      [terminal('x'), terminal('y', { state: 'offline' })],
      [
        device('x', '1', 'online'),
        device('x', '2', 'online'),
        device('x', '3', 'offline'),
        device('y', '4', 'unknown'),
        device('other', '5', 'unknown'),
      ],
    )
    const totals = summarize(groups)
    for (const { value } of deviceCategories)
      expect(filterGroups(groups, value).flatMap((g) => g.devices)).toHaveLength(totals[value])
    expect(totals.online + totals.offline + totals.unknown).toBe(totals.devices)
    expect(totals.onlineTerminals).toBe(1)
  })
  it('按详细状态对异常分类，对后续新增值保留原值', () => {
    const dev = { ...device('x', '1', 'offline'), reportedOnline: false }
    for (const [state, label, tone] of [
      ['booting', '开机中', 'warn'],
      ['not_running', '未启动', 'warn'],
      ['ambiguous', '标识冲突', 'bad'],
      ['adb_unavailable', '检测不到（ADB 不可用）', 'bad'],
    ] as const) {
      const response = { ...dev, detailState: state }
      expect(deviceStatus(response, null, now)).toEqual({ label, tone, note: '' })
    }
    // 来自比当前 OpenAPI 更新的服务端响应。
    const future: Device = { ...dev, ...JSON.parse('{"detailState":"future_status"}') }
    expect(deviceStatus(future, null, now)).toEqual({
      label: '异常（future_status）',
      tone: 'bad',
      note: '',
    })
  })
  it('已开机时展示租约平台、空闲和仍有效的冷却，旧采集端显示粗状态', () => {
    const online: Device = {
      ...device('x', '1', 'online'),
      detailState: 'ready',
      activity: 'idle',
      cooldownUntil: '2026-11-28T01:20:00Z',
    }
    expect(deviceStatus(online, null, now)).toMatchObject({
      label: '空闲',
      note: expect.stringContaining('后可领取'),
    })
    expect(deviceStatus(online, null, now + 1200_000).note).toBe('')
    for (const [code, expected] of [
      ['qwen', '千问'],
      ['future_platform', 'future_platform'],
    ])
      expect(
        deviceStatus({ ...online, activity: 'collecting', activityPlatformCode: code }, null, now),
      ).toEqual({ label: `采集中 · ${expected}`, tone: 'good', note: '' })
    // 旧版采集端：活动由服务端按租约得出，照样显示；只有不返回 activity 的旧版 API 才是粗状态。
    expect(deviceStatus(online, terminal('x', { deviceDetailSupported: false }), now).label).toBe(
      '空闲',
    )
    expect(
      deviceStatus(
        { ...online, detailState: null, activity: 'collecting', activityPlatformCode: 'qwen' },
        terminal('x', { deviceDetailSupported: false }),
        now,
      ).label,
    ).toBe('采集中 · 千问')
    expect(deviceStatus(device('x', '1', 'online'), terminal('x'), now).label).toBe('在线')
    expect(deviceStatus(device('x', '1', 'offline'), null, now).label).toBe('掉线（原因未上报）')
  })
  it('无法确认时展示原因、最后一次上报和对应时间，优先使用设备快照中的终端状态', () => {
    const iso = '2026-11-28T00:58:10Z'
    const dev: Device = {
      ...device('x', '1', 'unknown'),
      detailState: 'booting',
      lastReportedAt: iso,
    }
    for (const [state, label, prefix] of [
      ['offline', '终端失联', '失联前'],
      ['disabled', '终端已停用', '停用前'],
      ['pending_activation', '终端待激活', ''],
      ['revoked', '终端凭证已吊销', '吊销前'],
    ] as const) {
      const status = deviceStatus(
        { ...dev, terminalState: state },
        terminal('x', { state: 'online' }),
        now,
      )
      expect(status.label).toBe(label)
      expect(status.note).toContain(`${prefix}最后上报：开机中，`)
    }
    expect(
      deviceStatus({ ...dev, detailState: null }, terminal('x', { state: 'disabled' }), now).note,
    ).toContain('停用前最后上报：在线，')
    expect(deviceDuration(dev, now)).toBe(
      deviceDuration({ ...dev, stateChangedAt: '2001-01-01' }, now),
    )
    expect(deviceDuration({ ...dev, state: 'offline', detailChangedAt: iso }, now)).toBe('1 分钟')
    // 旧版采集端没有详细状态：用在线标志的翻转时间，不再丢掉掉线时长。
    expect(
      deviceDuration({ ...dev, state: 'offline', detailState: null, stateChangedAt: iso }, now),
    ).toBe('1 分钟')
    expect(deviceDuration({ ...dev, state: 'offline', detailState: null }, now)).toBe(
      '未记录状态变化时间',
    )
  })
  it('采集中从本次租约算时长，空闲写明是开机或在线以来的时长', () => {
    const online: Device = {
      ...device('x', '1', 'online'),
      detailState: 'ready',
      detailChangedAt: '2026-11-25T01:00:00Z',
      stateChangedAt: '2026-11-25T01:00:00Z',
      activity: 'idle',
    }
    expect(deviceDuration(online, now)).toBe('已开机 3 天')
    expect(
      deviceDuration(
        { ...online, activity: 'collecting', activitySince: '2026-11-28T00:58:00Z' },
        now,
      ),
    ).toBe('本次采集 2 分钟')
    expect(deviceDuration({ ...online, activity: 'collecting', activitySince: null }, now)).toBe(
      '已开机 3 天',
    )
    expect(deviceDuration({ ...online, detailState: null, detailChangedAt: null }, now)).toBe(
      '已在线 3 天',
    )
  })
  it('只有接口明确返回 deviceDetailSupported: false 时才提示采集端版本较旧', () => {
    expect(legacyCollector(terminal('x', { deviceDetailSupported: false }))).toBe(true)
    expect(legacyCollector(terminal('x', { deviceDetailSupported: true }))).toBe(false)
    // 旧版 API 不返回这个字段：不能让管理员去升级采集端。
    expect(legacyCollector(terminal('x'))).toBe(false)
  })
  it('按服务端联系间隔计时，进程重启更新时长，未联系或缺少字段有独立文案', () => {
    const node = terminal('x', {
      lastActivityAt: '2026-11-28T00:59:55Z',
      lastSeenAt: '2026-11-28T00:59:55Z',
      secondsSinceLastActivity: 5,
      processStartedAt: '2026-11-28T00:30:00Z',
    })
    const received = new Date(now + 67_000).toISOString()
    const time = serverTime(node, received, now + 70_000)
    expect(time).toBe(now + 3000)
    expect(terminalDescription(node, time)).toContain('8 秒前上报')
    expect(terminalDescription(node, time)).toContain('已运行 30 分钟')
    expect(
      terminalDescription({ ...node, processStartedAt: new Date(now).toISOString() }, time),
    ).toContain('已运行 3 秒')
    expect(
      terminalDescription({ ...node, state: 'offline', lastActivityAt: null }, time),
    ).toContain('尚未收到')
    expect(terminalDescription({ ...node, state: 'offline' }, time)).toMatch(
      /8 秒.*最后联系.*采集程序.*网络.*本环境/,
    )
    expect(terminalDescription({ ...node, state: 'disabled' }, time)).toContain('恢复后')
    expect(terminalDescription({ ...node, state: 'revoked' }, time)).toContain('重新授权')
    expect(terminalDescription({ ...node, state: 'pending_activation' }, time)).toContain('激活')
    expect(terminalDescription(terminal('x'), time)).toContain('启动时间未上报')
    expect(serverTime(null, received, now)).toBe(now)
  })
  it('准确展示时钟偏差和经过时间', () => {
    expect(terminalStateTag('revoked').label).toBe('凭证已吊销')
    expect(skewText(45)).toContain('慢 45 秒')
    expect(skewText(-67)).toContain('快 67 秒')
    expect(durationSince('2026-11-28T00:58:10Z', now)).toBe('1 分钟')
    expect(remaining('2026-11-28T01:01:14Z', now)).toBe('1 分 14 秒')
    expect(remaining('2026-11-28T01:00:00Z', now)).toBe('已过期')
  })
  it('长有效期按小时显示，刚生成的授权码不受本机时钟快慢影响', () => {
    expect(remaining('2026-11-29T01:00:00Z', now)).toBe('24 小时 0 分')
    expect(remaining('2026-11-28T02:59:30Z', now)).toBe('1 小时 59 分')
    expect(remaining('2026-11-28T01:59:59Z', now)).toBe('59 分 59 秒')
    expect(remaining(now + 61_000, now)).toBe('1 分 1 秒')
    // 服务端：00:50 生成、01:00 到期（10 分钟）。本机时钟快 11 分钟，收到结果时本机是 01:01。
    const received = Date.parse('2026-11-28T01:01:00Z')
    const deadline = localDeadline('2026-11-28T00:50:00Z', '2026-11-28T01:00:00Z', received)
    expect(remaining('2026-11-28T01:00:00Z', received)).toBe('已过期')
    expect(remaining(deadline, received)).toBe('10 分 0 秒')
    expect(remaining(deadline, received + 600_000)).toBe('已过期')
    // 时间字段不可用时退回服务端的到期时间。
    expect(localDeadline('', '2026-11-28T01:00:00Z', received)).toBe(
      Date.parse('2026-11-28T01:00:00Z'),
    )
  })
  it('仅拼接安全的 HTTP(S) 源和三段授权码', () => {
    const code = '7K3QX-M9P2D-HT4VW'
    expect(activationCommand('https://api.example.com:8443/', code)).toBe(
      `pnpm --silent collector:app:activate --api https://api.example.com:8443 ${code}`,
    )
    // IPv6 字面量加引号：方括号在 zsh 里是通配符。
    expect(activationCommand('http://[::1]:5260', code)).toBe(
      `pnpm --silent collector:app:activate --api 'http://[::1]:5260' ${code}`,
    )
    // 网页节点的采集端从环境变量读地址与授权码。
    expect(activationCommand('https://api.example.com', code, 'web')).toBe(
      `JOGEOAI_API_URL=https://api.example.com WEB_NODE_ACTIVATION_CODE=${code} pnpm --silent collector:web:activate`,
    )
    expect(activationCommand('http://[::1]:5260', code, 'web')).toContain(
      "JOGEOAI_API_URL='http://[::1]:5260' ",
    )
    expect(activationCommand('https://foo;id', code, 'web')).toBeNull()
    for (const origin of [
      'https://foo`id`',
      'https://foo&id',
      'https://foo|id',
      'https://x.test\nid',
      'https://x.test"',
      "http://[::1']",
      'https://foo;id',
      'https://foo$(id)',
      'https://x.test/?x=1',
      'https://user@x.test',
      "https://x.test/'",
      'https://x.test/a',
      'https://x.test x',
      'file:///etc',
    ])
      expect(activationCommand(origin, code)).toBeNull()
    expect(activationCommand('https://api.example.com', code + ';')).toBeNull()
    expect(defaultApiOrigin('/api/v1', { origin: 'https://web.test' })).toBe('https://web.test')
    expect(defaultApiOrigin('https://api.test:443/api/v1', { origin: 'https://web.test' })).toBe(
      'https://api.test',
    )
  })
  it('按完整范围校验授权表单', () => {
    const valid = { name: '一', maxDevices: 4, ttlMinutes: 30, note: '' }
    expect(validateEnrollmentForm(valid)).toEqual({})
    expect(
      validateEnrollmentForm({
        ...valid,
        name: ' x '.repeat(66),
        maxDevices: 1.5,
        ttlMinutes: 60,
        note: 'x'.repeat(256),
      }),
    ).toMatchObject({
      name: expect.any(String),
      maxDevices: expect.any(String),
      ttlMinutes: expect.any(String),
      note: expect.any(String),
    })
    expect(validateEnrollmentForm({ ...valid, name: '  ', maxDevices: 0 }).name).toBeTruthy()
    expect(validateEnrollmentForm({ ...valid, maxDevices: 0 }).maxDevices).toContain('模拟器台数')
    expect(validateEnrollmentForm({ ...valid, maxDevices: 0 }, 'web').maxDevices).toContain(
      '账号数',
    )
    for (const ttlMinutes of [10, 30, 120, 1440])
      expect(validateEnrollmentForm({ ...valid, maxDevices: 64, ttlMinutes })).toEqual({})
  })
})
