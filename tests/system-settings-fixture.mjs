// 后台「系统设置」每日监控时刻（迁移 087）的内存夹具，由 tests/dashboard-smoke-server.mjs 在只读视角判定之后、冻结拦截之前挂载。
// 契约按 Jogeoai.Api 已实现的代码复刻（2026-12-16 单轮方案抄录）：src/Jogeoai.Api/Controllers/MonitoringRoundTimesController.cs、
// src/Jogeoai.Domain/MonitoringRoundTimes.cs、docx/monitoring-round-times.md。数据为测试夹具，不连接业务库。
//
// - GET /monitoring/round-times（任何夹具会话）→ { mainLocalTime }；未迁移时返回默认值。每天只有一轮监控，只有这一个时刻。
// - GET / PUT /admin/system-settings/monitoring-round-times（需 SUBSCRIPTION_FIXTURE_ADMIN=1，否则 403 ADMIN_REQUIRED）：
//   PUT 顺序与后端一致：请求体为空 400 INVALID_REQUEST → 格式 400 MONITORING_ROUND_TIMES_INVALID → 未迁移 503 →
//   原因超长 400 INVALID_REASON → expectedUpdatedAt 不一致 409 MONITORING_ROUND_TIMES_CONFLICT → 值没变 200（计数 0，不写审计）→
//   保存并写一条审计。对齐计数为夹具值：2 个计划（主计划、App 计划）乘以夹具品牌数 2；调整 3 个 App 任务。
// - 团队夹具（tests/team-fixture.mjs）按这里的当前时刻计算下一轮时隙与 App 下一次时隙。
//
// 环境变量（在冒烟服务器进程上设置）：
//   SYSTEM_SETTINGS_FIXTURE_TIMES=10:30              初始每日监控时刻；缺省为默认值 12:01 且「尚未修改过」
//   SYSTEM_SETTINGS_FIXTURE_UNMIGRATED=1             模拟 087 未执行：后台两个接口 503，租户只读接口返回默认值
//   SYSTEM_SETTINGS_FIXTURE_CONFLICT=1               第一次 PUT 前模拟另一位管理员先改了时刻（11:00），返回 409
//   SYSTEM_SETTINGS_FIXTURE_LOCKED=1                 第一次 PUT 模拟与正在执行的计划冲突（值不变的 409），之后正常
//   SYSTEM_SETTINGS_FIXTURE_INVALID=1                第一次（通过了格式校验的）PUT 返回 400 MONITORING_ROUND_TIMES_INVALID，
//                                                    模拟前端预检之外的后端说明，之后正常
import { appendAuditRecord } from './subscription-fixture.mjs'

const env = process.env
const UNMIGRATED = env.SYSTEM_SETTINGS_FIXTURE_UNMIGRATED === '1'
const DEFAULTS = Object.freeze({ mainLocalTime: '12:01' })
const REASON_MAX = 500
const FIXTURE_BRANDS = 2
const OTHER_ADMIN = { id: '22222222-2222-2222-2222-222222222222', name: '另一位管理员' }
const SELF = { id: '11111111-1111-1111-1111-111111111111', name: '夹具管理员' }

const HH_MM = /^([01]\d|2[0-3]):([0-5]\d)$/
/** HH:mm → 分钟；格式不对返回 null。 */
export function minutesOf(value) {
  const match = HH_MM.exec(typeof value === 'string' ? value.trim() : '')
  return match ? Number(match[1]) * 60 + Number(match[2]) : null
}

function initialTimes() {
  // 只取第一个值（旧写法「主轮,凌晨轮,晚间轮」的后两项忽略）。
  const [main] = (env.SYSTEM_SETTINGS_FIXTURE_TIMES ?? '').split(',')
  return minutesOf(main) === null ? null : { mainLocalTime: main.trim() }
}
const configured = initialTimes()
const state = {
  times: configured ?? { ...DEFAULTS },
  // 后端 updatedAt 为 DATETIME(6)，这里同样带 6 位小数，便于核对 expectedUpdatedAt 原样回传。
  updatedAt: configured ? '2026-12-15T08:30:00.123456Z' : '2026-12-01T00:00:00.000000Z',
  updatedBy: configured ? OTHER_ADMIN : null,
}
let conflictPending = env.SYSTEM_SETTINGS_FIXTURE_CONFLICT === '1'
let lockedPending = env.SYSTEM_SETTINGS_FIXTURE_LOCKED === '1'
let invalidPending = env.SYSTEM_SETTINGS_FIXTURE_INVALID === '1'

/** 当前生效的每日监控时刻（未迁移时为默认值），供团队夹具计算时隙：分钟数。 */
export function fixtureRoundMinutes() {
  const times = UNMIGRATED ? DEFAULTS : state.times
  return { main: minutesOf(times.mainLocalTime) }
}

const fail = (status, code, message) => ({ status, body: { error: { code, message } } })
const ok = (body) => ({ status: 200, body })
const microsNow = () => new Date().toISOString().replace(/\.(\d{3})Z$/, '.$1000Z')

function settingsView() {
  return {
    ...state.times,
    updatedAt: state.updatedAt,
    updatedBy: state.updatedBy?.id ?? null,
    updatedByName: state.updatedBy?.name ?? null,
    defaults: { ...DEFAULTS },
  }
}

function save(body) {
  if (!body || typeof body !== 'object') return fail(400, 'INVALID_REQUEST', '请求体不能为空。')
  if (minutesOf(body.mainLocalTime) === null)
    return fail(
      400,
      'MONITORING_ROUND_TIMES_INVALID',
      '每日监控时刻必须是 HH:mm 格式（例如 12:01）。',
    )
  if (UNMIGRATED) return schemaNotMigrated()
  if (invalidPending) {
    invalidPending = false
    return fail(
      400,
      'MONITORING_ROUND_TIMES_INVALID',
      '（夹具）后端说明：时刻须为整分钟（HH:mm）。',
    )
  }
  const reason = typeof body.reason === 'string' ? body.reason.trim() : ''
  if (reason.length > REASON_MAX)
    return fail(400, 'INVALID_REASON', `原因最多 ${REASON_MAX} 个字符。`)
  if (conflictPending) {
    conflictPending = false
    state.times = { ...state.times, mainLocalTime: '11:00' }
    state.updatedAt = microsNow()
    state.updatedBy = OTHER_ADMIN
  }
  if (body.expectedUpdatedAt && body.expectedUpdatedAt !== state.updatedAt)
    return fail(409, 'MONITORING_ROUND_TIMES_CONFLICT', '设置已被其他管理员修改，请刷新后重试。')
  if (lockedPending) {
    lockedPending = false
    return fail(
      409,
      'MONITORING_ROUND_TIMES_CONFLICT',
      '与正在执行的采集计划冲突，没有做任何修改，请稍后重试。',
    )
  }
  const next = { mainLocalTime: body.mainLocalTime.trim() }
  const before = { ...state.times }
  if (next.mainLocalTime === before.mainLocalTime)
    return ok({ settings: settingsView(), alignedPlanCount: 0, adjustedTaskCount: 0 })
  const alignedPlanCount = 2 * FIXTURE_BRANDS
  const adjustedTaskCount = 3
  state.times = next
  state.updatedAt = microsNow()
  state.updatedBy = SELF
  appendAuditRecord({
    action: 'monitoring_round_times.update',
    targetType: 'feature_flag',
    targetId: 'monitoring_round_times',
    reason: reason || null,
    before,
    after: { ...next, alignedPlanCount, adjustedTaskCount },
  })
  return ok({ settings: settingsView(), alignedPlanCount, adjustedTaskCount })
}

const schemaNotMigrated = () =>
  fail(503, 'MONITORING_ROUND_TIMES_SCHEMA_NOT_MIGRATED', '每日监控时刻所需迁移 087 尚未部署。')

/** 不认识的路径返回 null。 */
export function handleSystemSettings(method, path, body, context) {
  if (path === '/monitoring/round-times') {
    if (method !== 'GET') return null
    return ok(UNMIGRATED ? { ...DEFAULTS } : { ...state.times })
  }
  if (path === '/admin/system-settings/monitoring-round-times') {
    if (!context.isAdmin) return fail(403, 'ADMIN_REQUIRED', '需要系统管理员权限。')
    if (method === 'GET') return UNMIGRATED ? schemaNotMigrated() : ok(settingsView())
    if (method === 'PUT') return save(body)
  }
  return null
}
