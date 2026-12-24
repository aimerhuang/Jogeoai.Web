// 设备管理页的内存夹具（DEVICES_FIXTURE=1，配合 SUBSCRIPTION_FIXTURE_ADMIN=1 以系统管理员身份走查）。
// 覆盖：终端与设备列表（GET /admin/collector-app/nodes、/devices、/bindings）、生成 / 重新授权（授权码固定）与头部「采集参数」
// （GET / PUT /admin/collector-runtime-settings）。安卓网页采集已于 2026-12-11 下线，原 web-collection-fixture.mjs 里的
// 绑定矩阵、网页账号、派单与运行进度都已删除；这里只保留原生 App 渠道仍在使用的部分。
// 采集参数：三台在线终端分别演示自报间隔跟随设置（保存 15 秒后改用新值）、固定 45 秒（「尚未生效」）和旧版采集端（不自报）；
// 第四台终端离线；第五台是网页节点（绑定 channel=web，设备是浏览器账号，不上报模拟器状态），第六台待激活、没有绑定。
//DEVICES_FIXTURE_RUNTIME_CONFLICT=1 让第一次保存之前先被「另一位管理员」改掉（409）；
// DEVICES_FIXTURE_RUNTIME_UNMIGRATED=1 模拟后端未执行迁移 068（两个接口 503，终端不带自报值）。
// 对照后端 CollectorRuntimeSettingsController / CollectorRuntimeSettingsStore，只模拟心跳间隔；
// 后端响应里的网页探测间隔是兼容字段，前端不读、不提交，夹具不再返回。

const RUNTIME_UNMIGRATED = process.env.DEVICES_FIXTURE_RUNTIME_UNMIGRATED === '1'
let runtimeConflictPending = process.env.DEVICES_FIXTURE_RUNTIME_CONFLICT === '1'

const ok = (body, status = 200) => ({ status, body })
const fail = (status, code, message) => ({ status, body: { error: { code, message } } })
const at = (minutes) => new Date(Date.now() + minutes * 60000).toISOString()

// ---------- 采集参数（collector-runtime-settings） ----------
const HEARTBEAT_RANGE = { min: 15, max: 300, default: 60 }
/** 跟随设置的终端在保存后多久改用新值（模拟「下一个周期起生效」）。 */
const RUNTIME_ADOPT_MS = 15_000
// 初始行由迁移写入：没有修改人。previous / changedAt 只供「跟随设置」的终端推算它还在用的旧值。
const runtime = {
  heartbeatIntervalSeconds: HEARTBEAT_RANGE.default,
  updatedAt: at(-60 * 24),
  updatedBy: null,
  updatedByName: null,
  previous: null,
  changedAt: 0,
}
const runtimeView = () => ({
  heartbeatIntervalSeconds: runtime.heartbeatIntervalSeconds,
  heartbeatIntervalRange: HEARTBEAT_RANGE,
  updatedAt: runtime.updatedAt,
  updatedBy: runtime.updatedBy,
  updatedByName: runtime.updatedByName,
})
function writeRuntime(heartbeat, updatedBy, updatedByName) {
  runtime.previous = { heartbeat: runtime.heartbeatIntervalSeconds }
  runtime.changedAt = Date.now()
  runtime.heartbeatIntervalSeconds = heartbeat
  runtime.updatedBy = updatedBy
  runtime.updatedByName = updatedByName
  // 最后修改时间必须变化，否则并发保护认不出这次修改。
  runtime.updatedAt = new Date(
    Math.max(Date.now(), Date.parse(runtime.updatedAt) + 1),
  ).toISOString()
}
const inRange = (value, range) =>
  Number.isInteger(value) && value >= range.min && value <= range.max
/**
 * 判定顺序与后端一致：范围（400）先于结构检查（503），再是并发保护（409）；值没变时不写、不换修改人和时间。
 */
function saveRuntime(body) {
  const heartbeat = body?.heartbeatIntervalSeconds ?? null
  // 写成字符串或布尔值是框架的 400，不带业务错误码。
  if (heartbeat !== null && typeof heartbeat !== 'number')
    return { status: 400, body: { title: 'One or more validation errors occurred.', status: 400 } }
  if (!inRange(heartbeat, HEARTBEAT_RANGE))
    return fail(
      400,
      'INVALID_RUNTIME_SETTINGS',
      `心跳间隔须为 ${HEARTBEAT_RANGE.min}–${HEARTBEAT_RANGE.max} 秒的整数。`,
    )
  if (RUNTIME_UNMIGRATED) return runtimeUnmigrated()
  if (runtimeConflictPending) {
    runtimeConflictPending = false
    writeRuntime(
      runtime.heartbeatIntervalSeconds === 45 ? 50 : 45,
      '00000000-0000-4000-8000-0000000000b2',
      '另一位管理员',
    )
  }
  const expected = body?.expectedUpdatedAt
  if (expected != null && Date.parse(expected) !== Date.parse(runtime.updatedAt))
    return fail(
      409,
      'COLLECTOR_RUNTIME_SETTINGS_CONFLICT',
      '采集参数已被其他管理员修改，请刷新后重试。',
    )
  if (heartbeat !== runtime.heartbeatIntervalSeconds)
    writeRuntime(heartbeat, '00000000-0000-4000-8000-0000000000a1', '夹具管理员')
  return ok(runtimeView())
}
const runtimeUnmigrated = () =>
  fail(503, 'COLLECTOR_RUNTIME_SCHEMA_NOT_MIGRATED', '采集端运行参数所需的迁移 068 尚未部署。')
/** 终端自报的、正在使用的心跳间隔；旧版采集端或未执行 068 时为空。 */
function reportedIntervals(node) {
  if (RUNTIME_UNMIGRATED || !node.intervals) return { heartbeat: null }
  if (node.intervals !== 'follow') return node.intervals
  return runtime.previous && Date.now() - runtime.changedAt < RUNTIME_ADOPT_MS
    ? runtime.previous
    : { heartbeat: runtime.heartbeatIntervalSeconds }
}

// ---------- 终端与设备（collector-app） ----------
// intervals：'follow' 跟随采集参数；固定值与默认设置不一致（页面标「尚未生效」）；没有该字段是旧版采集端。
const nodes = [
  { nodeId: 'node-sh-01', name: '上海机房 1', online: true, intervals: 'follow' },
  {
    nodeId: 'node-sh-02',
    name: '上海机房 2',
    online: true,
    intervals: { heartbeat: 45 },
  },
  { nodeId: 'node-sh-03', name: '上海机房 3（旧版采集端）', online: true },
  { nodeId: 'node-sh-04', name: '上海机房 4（离线）', online: false },
  { nodeId: 'node-web-01', name: '网页节点 1', online: true, web: true },
  { nodeId: 'node-new-01', name: '新终端（待激活）', online: false, pending: true },
]
// reportLagMinutes：这台模拟器的最近上报比终端的最近上报早多少分钟（演示「近期未上报此模拟器」的阈值）。
const devices = [
  { nodeId: 'node-sh-01', deviceId: 'emulator-5554', online: true },
  { nodeId: 'node-sh-01', deviceId: 'emulator-5556', online: true },
  { nodeId: 'node-sh-02', deviceId: 'emulator-5558', online: true },
  { nodeId: 'node-sh-02', deviceId: 'emulator-5560', online: false },
  { nodeId: 'node-sh-02', deviceId: 'emulator-5568', online: true },
  { nodeId: 'node-sh-03', deviceId: 'emulator-5562', online: true, reportLagMinutes: 2 },
  { nodeId: 'node-sh-04', deviceId: 'emulator-5564', online: false },
  { nodeId: 'node-web-01', deviceId: 'qwen-01', online: true, web: true },
  { nodeId: 'node-web-01', deviceId: 'deepseek-01', online: true, web: true },
]
// [终端, 设备, 平台, 停止原因]
const bindings = [
  ['node-sh-01', 'emulator-5554', 'doubao', null],
  ['node-sh-01', 'emulator-5554', 'kimi', 'emulator_rejected'],
  ['node-sh-01', 'emulator-5556', 'zhipu_qingyan', null],
  ['node-sh-02', 'emulator-5558', 'tencent_yuanbao', null],
  ['node-sh-02', 'emulator-5560', 'doubao', 'device_offline'],
  ['node-sh-03', 'emulator-5562', 'deepseek', null],
  ['node-sh-04', 'emulator-5564', 'doubao', 'login_required'],
  ['node-web-01', 'qwen-01', 'qwen', null],
  ['node-web-01', 'deepseek-01', 'deepseek', 'login_required'],
].map(([nodeId, deviceId, platformCode, stopReason], index) => ({
  id: `b1d00000-0000-4000-8000-${String(index + 1).padStart(12, '0')}`,
  nodeId,
  deviceId,
  platformCode,
  accountLabel: `账号 ${index + 1}`,
  channel: nodeId === 'node-web-01' ? 'web' : 'app',
  status: stopReason ? 'stopped' : 'active',
  stopReason,
  stoppedAt: stopReason ? at(-90) : null,
  approvalPending: false,
  lastLeasedAt: at(-30),
  lastSuccessAt: at(-90),
}))
const bindingCounts = (rows) => {
  const active = rows.filter((row) => row.status === 'active').length
  return { bindings: rows.length, activeBindings: active }
}
const nodeView = (node) => {
  const own = devices.filter((device) => device.nodeId === node.nodeId)
  const reported = reportedIntervals(node)
  return {
    nodeId: node.nodeId,
    name: node.name,
    hostname: `${node.nodeId}.lan`,
    status: 'active',
    state: node.pending ? 'pending_activation' : node.online ? 'online' : 'offline',
    offline: !node.online,
    activatedAt: node.pending ? null : '2026-11-20T02:00:00Z',
    createdAt: '2026-11-20T01:00:00Z',
    updatedAt: at(-1),
    lastSeenAt: node.pending ? null : at(-1),
    lastActivityAt: node.pending ? null : at(-1),
    secondsSinceLastActivity: node.pending ? null : 60,
    collectorBuildRevision: 'app-channel-v1',
    ...bindingCounts(bindings.filter((row) => row.nodeId === node.nodeId)),
    devices: own.length,
    onlineDevices: own.filter((device) => device.online).length,
    maxDevices: 4,
    deviceDetailSupported: !node.web,
    pendingCode: null,
    reportedHeartbeatSeconds: reported.heartbeat,
  }
}
const deviceView = (device) => {
  const node = nodes.find((item) => item.nodeId === device.nodeId)
  const own = bindings.filter(
    (row) => row.nodeId === device.nodeId && row.deviceId === device.deviceId,
  )
  return {
    nodeId: device.nodeId,
    nodeName: node?.name ?? null,
    deviceId: device.deviceId,
    androidVersion: device.web ? 'macOS' : '12',
    state: device.online ? 'online' : 'offline',
    reportedOnline: device.online,
    terminalState: node?.online ? 'online' : 'offline',
    detailState: device.web ? null : device.online ? 'ready' : 'not_running',
    detailChangedAt: device.web ? null : at(-30),
    stateChangedAt: at(device.online ? -120 : -40),
    lastReportedAt: device.online ? at(-1 - (device.reportLagMinutes ?? 0)) : at(-40),
    lastSuccessAt: at(-90),
    cooldownUntil: null,
    ...bindingCounts(own),
    stoppedBindings: own.filter((row) => row.stopReason && row.stopReason !== 'device_offline')
      .length,
    activity: 'idle',
    activityPlatformCode: null,
    activitySince: null,
  }
}

/** 生成 / 重新授权：授权码固定、有效期按请求，不改夹具里的终端。 */
function enroll(body, node) {
  return ok({
    id: 'e0000000-0000-4000-8000-000000000001',
    code: '7K3QX-M9P2D-HT4VW',
    nodeId: node?.nodeId ?? 'node-created',
    name: node?.name ?? body?.name ?? '',
    maxDevices: body?.maxDevices ?? 4,
    purpose: node?.pending || !node ? 'enroll' : 'reauthorize',
    createdAt: at(0),
    expiresAt: at(body?.ttlMinutes ?? 30),
  })
}

/**
 * 处理设备管理页的终端、模拟器与采集参数路由；不匹配时返回 null。
 * @param {{ isAdmin: boolean, query?: URLSearchParams }} context
 */
export function handleDevices(method, path, body, context) {
  // 采集参数（设备管理页头部的「采集参数」弹窗）。
  if (path === '/admin/collector-runtime-settings') {
    if (!context.isAdmin) return fail(403, 'ADMIN_REQUIRED', '仅系统管理员可访问。')
    if (method === 'GET') return RUNTIME_UNMIGRATED ? runtimeUnmigrated() : ok(runtimeView())
    if (method === 'PUT') return saveRuntime(body)
    return null
  }
  // 终端与设备。
  if (path.startsWith('/admin/collector-app/')) {
    if (!context.isAdmin) return fail(403, 'ADMIN_REQUIRED', '仅系统管理员可访问。')
    if (method === 'GET' && path === '/admin/collector-app/nodes') return ok(nodes.map(nodeView))
    if (method === 'GET' && path === '/admin/collector-app/devices')
      return ok(devices.map(deviceView))
    if (method === 'GET' && path === '/admin/collector-app/bindings') {
      const nodeId = context.query?.get('nodeId')
      return ok(bindings.filter((row) => !nodeId || row.nodeId === nodeId))
    }
    if (path === '/admin/collector-app/enrollment-codes')
      return method === 'GET' ? ok([]) : method === 'POST' ? enroll(body) : null
    const target = /^\/admin\/collector-app\/nodes\/([^/]+)\/enrollment-codes$/.exec(path)
    const node = target && nodes.find((item) => item.nodeId === decodeURIComponent(target[1]))
    if (method === 'POST' && node) return enroll(body, node)
    return null
  }
  return null
}
