import type { Binding, Device, RuntimeSettings, Terminal } from '@/api/collectorDevices'
import type { TagTone } from '@/components/common/tag'
import { formatDate } from '@/utils/format'
import { resolveModelName } from '@/utils/modelName'

export type DeviceFilter = 'all' | Device['state']
export interface TerminalGroup {
  terminal: Terminal | null
  devices: Device[]
}
export type StateTagValue = { label: string; tone: TagTone }

/** 绑定渠道（迁移 090）：web = 网页节点的浏览器账号，其余（含 090 之前没有该字段）为手机 App 账号。 */
export function isWebBinding(binding: Pick<Binding, 'channel'>): boolean {
  return binding.channel?.trim().toLowerCase() === 'web'
}

/** 终端类型：App 模拟器或网页节点。后端不给出，按绑定推断；没有绑定或没读到时为 null。 */
export type TerminalKind = 'app' | 'web'
export const TERMINAL_KINDS: readonly { value: TerminalKind; label: string }[] = [
  { value: 'app', label: 'App 模拟器' },
  { value: 'web', label: '网页节点' },
]
/** 按绑定推断终端与设备的类型；只要有一条 App 绑定就算 App。 */
export function bindingKinds(
  bindings: readonly Pick<Binding, 'nodeId' | 'deviceId' | 'channel'>[],
) {
  const kinds = new Map<string, TerminalKind>()
  const deviceKey = (nodeId: string, deviceId: string) => `${nodeId}/${deviceId.toLowerCase()}`
  for (const binding of bindings) {
    const kind = isWebBinding(binding) ? 'web' : 'app'
    for (const key of [binding.nodeId, deviceKey(binding.nodeId, binding.deviceId)])
      if (kind === 'app' || !kinds.has(key)) kinds.set(key, kind)
  }
  return {
    node: (nodeId: string): TerminalKind | null => kinds.get(nodeId) ?? null,
    device: (nodeId: string, deviceId: string): TerminalKind | null =>
      kinds.get(deviceKey(nodeId, deviceId)) ?? null,
  }
}
export type BindingKinds = ReturnType<typeof bindingKinds>

export interface TerminalTerms {
  /** 终端上的一台设备。 */
  device: string
  /** 设备配额的名称与说明。 */
  quota: string
  quotaHint: string
  accountsHint: string
}
const TERMS: Record<TerminalKind | 'unknown', TerminalTerms> = {
  app: {
    device: '模拟器',
    quota: '模拟器台数',
    quotaHint: '填这台电脑上实际的模拟器台数；配额内的模拟器接入后自动生效。',
    accountsHint: '这台模拟器上登记的 App 账号，以及其中当前可以派发任务的数量',
  },
  web: {
    device: '浏览器',
    quota: '账号数',
    quotaHint:
      '填这台电脑上登录的平台账号数，每个账号使用一个独立的浏览器；配额内的账号接入后自动生效。',
    accountsHint: '这个浏览器登录的平台账号，以及其中当前可以派发任务的数量',
  },
  unknown: {
    device: '设备',
    quota: '设备数',
    quotaHint: '填这台电脑上实际的设备数；配额内的设备接入后自动生效。',
    accountsHint: '这台设备上登记的账号，以及其中当前可以派发任务的数量',
  },
}
/** 终端与设备的称呼：网页节点用「浏览器」「账号」，类型未知时用中性说法。 */
export const terminalTerms = (kind: TerminalKind | null): TerminalTerms => TERMS[kind ?? 'unknown']

const STOP_REASONS: Record<NonNullable<Binding['stopReason']>, string> = {
  login_required: '需要登录',
  challenge_required: '需要人工验证',
  device_offline: '模拟器掉线',
  contract_changed: '页面合同变更',
  contract_unverified: '页面合同待审阅',
  version_mismatch: '版本不匹配',
  emulator_rejected: 'App 拒绝模拟器',
  disabled_by_operator: '运营停用',
}
const WEB_STOP_REASONS: Partial<typeof STOP_REASONS> = {
  login_required: '账号需要登录',
  device_offline: '浏览器掉线',
  contract_changed: '网页结构变更',
  contract_unverified: '网页适配待审阅',
  version_mismatch: '浏览器版本不匹配',
  emulator_rejected: '平台拒绝该浏览器',
}
export function stopReasonText(binding: Pick<Binding, 'channel' | 'stopReason'>): string {
  const reason = binding.stopReason
  if (!reason) return ''
  return (isWebBinding(binding) && WEB_STOP_REASONS[reason]) || STOP_REASONS[reason] || reason
}

export function groupDevices(nodes: Terminal[], devices: Device[]): TerminalGroup[] {
  const grouped = new Map(
    nodes.map((terminal) => [terminal.nodeId, { terminal, devices: [] as Device[] }]),
  )
  const unassigned: TerminalGroup = { terminal: null, devices: [] }
  for (const device of devices) (grouped.get(device.nodeId) ?? unassigned).devices.push(device)
  const sorted: TerminalGroup[] = [...grouped.values()].sort((a, b) =>
    (a.terminal.name ?? a.terminal.nodeId).localeCompare(
      b.terminal.name ?? b.terminal.nodeId,
      'zh-CN',
    ),
  )
  if (unassigned.devices.length) sorted.push(unassigned)
  for (const group of sorted)
    group.devices.sort((a, b) => a.deviceId.localeCompare(b.deviceId, 'zh-CN'))
  return sorted
}
export function filterGroups(groups: TerminalGroup[], filter: DeviceFilter) {
  if (filter === 'all') return groups
  return groups
    .map((group) => ({
      ...group,
      devices: group.devices.filter((device) => device.state === filter),
    }))
    .filter((group) => group.devices.length)
}
export function summarize(groups: TerminalGroup[]) {
  const result = { terminals: 0, onlineTerminals: 0, devices: 0, online: 0, offline: 0, unknown: 0 }
  for (const group of groups) {
    if (group.terminal) {
      result.terminals++
      if (group.terminal.state === 'online') result.onlineTerminals++
    }
    for (const device of group.devices) {
      result.devices++
      result[device.state]++
    }
  }
  return result
}
const terminalTags: Record<NonNullable<Terminal['state']>, StateTagValue> = {
  pending_activation: { label: '待激活', tone: 'warn' },
  online: { label: '在线', tone: 'good' },
  offline: { label: '失联', tone: 'warn' },
  disabled: { label: '已停用', tone: 'neutral' },
  revoked: { label: '凭证已吊销', tone: 'bad' },
}
export function terminalStateTag(state: Terminal['state']): StateTagValue {
  return (state && terminalTags[state]) || { label: '状态未上报', tone: 'neutral' }
}
export const deviceCategories = [
  { value: 'online', label: '可采集' },
  { value: 'offline', label: '异常' },
  { value: 'unknown', label: '无法确认' },
] as const
export const deviceFields = {
  version: { label: '采集端版本', hint: '采集程序的构建版本' },
  contact: { label: '最近联系', hint: '服务端最后一次收到这台终端请求的时间' },
  ip: { label: '来源 IP', hint: '最后一次上报的来源地址' },
} as const

export function displayDate(value: string | null | undefined, empty: string) {
  return value && Number.isFinite(Date.parse(value)) ? formatDate(value) : empty
}

// 用服务器给出的联系间隔估算当前服务器时间，让浏览器时钟偏差不影响时长或冷却判定。
export function serverTime(node: Terminal | null, receivedAt: string, now: number) {
  const last = Date.parse(node?.lastActivityAt ?? '')
  const received = Date.parse(receivedAt)
  const age = node?.secondsSinceLastActivity
  if (
    age == null ||
    !Number.isFinite(Number(age)) ||
    !Number.isFinite(last) ||
    !Number.isFinite(received)
  )
    return now
  return last + Number(age) * 1000 + Math.max(0, now - received)
}

export function terminalDescription(node: Terminal, now: number) {
  const age = durationSince(node.lastActivityAt, now)
  switch (node.state) {
    case 'online': {
      const last = node.lastSeenAt
        ? `${durationSince(node.lastSeenAt, now)}前上报`
        : '尚未收到设备上报'
      return node.processStartedAt
        ? `${last}；采集程序已运行 ${durationSince(node.processStartedAt, now)}。`
        : `${last}；采集程序启动时间未上报。`
    }
    case 'offline': {
      const last = node.lastActivityAt
        ? `已 ${age} 没有联系，最后联系于 ${formatDate(node.lastActivityAt)}。`
        : '服务端尚未收到这台终端的联系。'
      return `${last}请确认采集程序正在运行、网络可达，并且连接的是本环境。`
    }
    case 'disabled':
      return '管理员已停用这台终端，已暂停派发任务；恢复后自动继续。'
    case 'pending_activation':
      return '等待采集终端使用授权码激活。'
    case 'revoked':
      return '需要重新授权后才能继续采集。'
    default:
      return '尚未收到终端状态。'
  }
}

const detailedStates = new Map<string, StateTagValue>([
  ['ready', { label: '已开机', tone: 'good' }],
  ['booting', { label: '开机中', tone: 'warn' }],
  ['not_running', { label: '未启动', tone: 'warn' }],
  ['ambiguous', { label: '标识冲突', tone: 'bad' }],
  ['adb_unavailable', { label: '检测不到（ADB 不可用）', tone: 'bad' }],
])
const unavailableReasons = {
  offline: ['终端失联', '失联前'],
  disabled: ['终端已停用', '停用前'],
  pending_activation: ['终端待激活', ''],
  revoked: ['终端凭证已吊销', '吊销前'],
} as const
function reportedTag(device: Device, legacy: boolean): StateTagValue {
  if (!legacy && device.detailState)
    return (
      detailedStates.get(device.detailState) ?? {
        label: `异常（${device.detailState}）`,
        tone: 'bad',
      }
    )
  return device.reportedOnline
    ? { label: '在线', tone: 'good' }
    : { label: '掉线（原因未上报）', tone: 'bad' }
}

export function deviceStatus(device: Device, node: Terminal | null, now: number) {
  const legacy = node?.deviceDetailSupported === false || !device.detailState
  const reported = reportedTag(device, legacy)
  if (device.state === 'unknown') {
    const terminal = device.terminalState ?? node?.state
    const [label, prefix] = (terminal && terminal !== 'online'
      ? unavailableReasons[terminal]
      : undefined) ?? ['终端状态无法确认', '']
    const when = displayDate(device.lastReportedAt, '时间未记录')
    return {
      label,
      tone: 'neutral' as const,
      note: `${prefix}最后上报：${reported.label}，${when}`,
    }
  }
  if (device.state === 'offline')
    return legacy
      ? { label: '掉线（原因未上报）', tone: 'bad' as const, note: '' }
      : { ...reported, note: '' }
  // 采集中 / 空闲由服务端按租约得出，与采集端版本无关；只有不返回 activity 的旧版 API 才退回粗状态。
  if (legacy && !device.activity) return { label: '在线', tone: 'good' as const, note: '' }
  if (device.activity === 'collecting')
    return {
      label: device.activityPlatformCode
        ? `采集中 · ${resolveModelName(device.activityPlatformCode)}`
        : '采集中',
      tone: 'good' as const,
      note: '',
    }
  const until = device.cooldownUntil
  return {
    label: '空闲',
    tone: 'good' as const,
    note: until && Date.parse(until) > now ? `${formatDate(until)} 后可领取` : '',
  }
}

/**
 * 「当前状态持续」列。采集中从这次租约的领取时间算；空闲的开始时间服务端不记录，所以写明是开机（或在线）以来的时长；
 * 掉线按详细状态的变化时间，旧版采集端没有详细状态时用在线标志的翻转时间。
 */
export function deviceDuration(device: Device, now: number) {
  if (device.state === 'unknown') return displayDate(device.lastReportedAt, '尚无上报时间')
  if (
    device.state === 'online' &&
    device.activity === 'collecting' &&
    validTime(device.activitySince)
  )
    return `本次采集 ${durationSince(device.activitySince, now)}`
  const detailed = !!device.detailState && validTime(device.detailChangedAt)
  const since = detailed ? device.detailChangedAt : device.stateChangedAt
  if (!validTime(since)) return '未记录状态变化时间'
  const span = durationSince(since, now)
  return device.state === 'online' ? `${detailed ? '已开机' : '已在线'} ${span}` : span
}
const validTime = (iso: string | null | undefined): iso is string =>
  !!iso && Number.isFinite(Date.parse(iso))
/** 只有接口明确说明终端最近的上报没带模拟器详细状态时，才提示升级采集端；不返回该字段的是旧版 API，不是旧版采集端。 */
export const legacyCollector = (node: Terminal) => node.deviceDetailSupported === false
export function skewText(seconds: Terminal['clockSkewSeconds']) {
  if (seconds == null) return '尚无时钟偏差数据'
  const n = Number(seconds)
  return n === 0
    ? '终端时钟与服务器一致'
    : `终端时钟比服务器${n > 0 ? '慢' : '快'} ${Math.abs(n)} 秒`
}
export function durationSince(iso: string | null | undefined, now: number) {
  const seconds = Math.floor((now - Date.parse(iso ?? '')) / 1000)
  if (!Number.isFinite(seconds)) return '—'
  if (seconds < 60) return `${Math.max(seconds, 0)} 秒`
  if (seconds < 3600) return `${Math.floor(seconds / 60)} 分钟`
  if (seconds < 86400) return `${Math.floor(seconds / 3600)} 小时`
  return `${Math.floor(seconds / 86400)} 天`
}
/** 剩余有效时间；expiresAt 可以是 ISO 时间，也可以是本机时刻（毫秒）。 */
export function remaining(expiresAt: string | number, now: number) {
  const deadline = typeof expiresAt === 'number' ? expiresAt : Date.parse(expiresAt)
  const seconds = Math.ceil((deadline - now) / 1000)
  if (!Number.isFinite(seconds)) return '—'
  if (seconds <= 0) return '已过期'
  if (seconds >= 3600)
    return `${Math.floor(seconds / 3600)} 小时 ${Math.floor((seconds % 3600) / 60)} 分`
  return `${Math.floor(seconds / 60)} 分 ${seconds % 60} 秒`
}
/**
 * 刚生成的授权码在本机的截止时刻：取服务端给出的有效时长，从本机收到结果的时刻起算。
 * 不拿本机时钟直接和服务端的到期时间比较，否则本机时钟偏快时刚生成的码会显示成已过期。
 */
export function localDeadline(createdAt: string, expiresAt: string, receivedAt: number) {
  const lifetime = Date.parse(expiresAt) - Date.parse(createdAt)
  return Number.isFinite(lifetime) && lifetime > 0 ? receivedAt + lifetime : Date.parse(expiresAt)
}
/** 激活命令：App 终端用参数传地址与授权码，网页节点按采集端约定用环境变量。 */
export function activationCommand(
  origin: string,
  code: string,
  kind: TerminalKind = 'app',
): string | null {
  if (
    !/^https?:\/\/(?:[a-z\d.-]+|\[[a-f\d:]+\])(?::\d{1,5})?\/?$/i.test(origin) ||
    !/^[0-9A-HJKMNP-TV-Z]{5}(-[0-9A-HJKMNP-TV-Z]{5}){2}$/.test(code)
  )
    return null
  try {
    const api = new URL(origin).origin
    // IPv6 字面量的方括号在 zsh 里是通配符，要加引号；上面的白名单保证地址里没有引号。
    const quoted = api.includes('[') ? `'${api}'` : api
    return kind === 'web'
      ? `JOGEOAI_API_URL=${quoted} WEB_NODE_ACTIVATION_CODE=${code} pnpm --silent collector:web:activate`
      : `pnpm --silent collector:app:activate --api ${quoted} ${code}`
  } catch {
    return null
  }
}
export function defaultApiOrigin(baseURL: string, location: { origin: string }) {
  try {
    return new URL(baseURL, location.origin).origin
  } catch {
    return location.origin
  }
}
export interface EnrollmentForm {
  name: string
  maxDevices: number
  ttlMinutes: number
  note: string
}
export function validateEnrollmentForm(form: EnrollmentForm, kind: TerminalKind = 'app') {
  const errors: Partial<Record<keyof EnrollmentForm, string>> = {}
  if (form.name.trim().length < 1 || form.name.trim().length > 64)
    errors.name = '终端名称须为 1–64 个字符。'
  if (!Number.isInteger(form.maxDevices) || form.maxDevices < 1 || form.maxDevices > 64)
    errors.maxDevices = `${terminalTerms(kind).quota}须为 1–64 之间的整数。`
  if (![10, 30, 120, 1440].includes(form.ttlMinutes)) errors.ttlMinutes = '请选择有效期。'
  if (form.note.length > 255) errors.note = '备注最多 255 个字符。'
  return errors
}

/** 旧版采集端固定的上报间隔（秒）；读不到当前设置时也按它推算。 */
export const LEGACY_HEARTBEAT_SECONDS = 60
const positiveSeconds = (value: unknown) => {
  const seconds = value == null || value === '' ? Number.NaN : Number(value)
  return Number.isFinite(seconds) && seconds > 0 ? seconds : null
}
/** 「近期未上报此设备」的阈值（毫秒）：max(90 秒, 3 × 心跳间隔)；心跳间隔取不到时按 60 秒。 */
export function staleReportThresholdMs(heartbeatSeconds: unknown) {
  return Math.max(90, 3 * (positiveSeconds(heartbeatSeconds) ?? LEGACY_HEARTBEAT_SECONDS)) * 1000
}
/** 终端最近一次上报比这台设备的最近上报晚出一个阈值以上：终端还在上报，但近期的上报里没有它。 */
export function deviceReportStale(
  terminalLastSeenAt: string | null | undefined,
  deviceLastReportedAt: string | null | undefined,
  heartbeatSeconds: unknown,
) {
  return (
    Date.parse(terminalLastSeenAt ?? '') - Date.parse(deviceLastReportedAt ?? '') >
    staleReportThresholdMs(heartbeatSeconds)
  )
}

export interface TerminalInterval {
  label: string
  /** 终端自报的、正在使用的间隔（秒）。 */
  seconds: number
  /** 当前设置（秒）；设置读不到时为 null。 */
  expected: number | null
  /** 自报值与当前设置不一致：新设置还没有在这台终端上生效。 */
  pending: boolean
}
/**
 * 终端头的间隔显示。终端没有自报间隔时：已经上报过且读得到当前设置的是旧版采集端；
 * 还没上报过，或设置读不到（后端未升级时所有终端都没有自报值）就不显示，避免把新终端说成旧版。
 */
export function terminalIntervals(
  node: Terminal,
  settings: RuntimeSettings | null,
): { legacy: boolean; items: TerminalInterval[] } | null {
  const item = (label: string, reported: unknown, current: unknown): TerminalInterval[] => {
    const seconds = positiveSeconds(reported)
    if (seconds == null) return []
    const expected = settings ? positiveSeconds(current) : null
    return [{ label, seconds, expected, pending: expected != null && expected !== seconds }]
  }
  const items = item('心跳间隔', node.reportedHeartbeatSeconds, settings?.heartbeatIntervalSeconds)
  if (items.length) return { legacy: false, items }
  return settings && node.lastSeenAt ? { legacy: true, items } : null
}

export interface RuntimeSettingsForm {
  heartbeat: string | number
}
/** 只接受十进制整数的写法；空、小数、负数和其他文字返回 null。 */
export function parseIntervalSeconds(value: string | number) {
  const text = String(value).trim()
  return /^\d+$/.test(text) ? Number(text) : null
}
const rangeOf = (range: RuntimeSettings['heartbeatIntervalRange']) => ({
  min: Number(range.min),
  max: Number(range.max),
  default: Number(range.default),
})
/** 输入框下方的范围说明，取自接口返回的范围。 */
export function intervalRangeText(range: RuntimeSettings['heartbeatIntervalRange']) {
  const { min, max, default: fallback } = rangeOf(range)
  return `范围 ${min}–${max} 秒，默认 ${fallback} 秒。`
}
/** 保存前的校验：心跳间隔必须是范围内的整数。通过时返回要提交的数值。 */
export function validateRuntimeSettingsForm(form: RuntimeSettingsForm, settings: RuntimeSettings) {
  const errors: Partial<Record<keyof RuntimeSettingsForm, string>> = {}
  const { min, max } = rangeOf(settings.heartbeatIntervalRange)
  const heartbeatIntervalSeconds = parseIntervalSeconds(form.heartbeat)
  if (
    heartbeatIntervalSeconds == null ||
    heartbeatIntervalSeconds < min ||
    heartbeatIntervalSeconds > max
  ) {
    errors.heartbeat = `心跳间隔须为 ${min}–${max} 之间的整数（秒）。`
    return { errors, values: null }
  }
  return { errors, values: { heartbeatIntervalSeconds } }
}
/** 弹窗里的「最后修改」一行。迁移时写入的初始行没有修改人。 */
export function runtimeSettingsUpdatedText(settings: RuntimeSettings) {
  if (!settings.updatedBy && !settings.updatedByName) return '尚未修改过，当前是初始设置。'
  return `最后修改：${settings.updatedByName || '未知用户'} · ${displayDate(settings.updatedAt, '时间未记录')}`
}
