// 密码自助服务的内存夹具：设置新密码（/reset-password）、忘记密码（/forgot-password）与账号与安全页的修改密码。
// 不需要开关，新启动的夹具进程都带；重启进程恢复初始密码与计数。
//
// 1) POST /auth/password-reset/confirm（免登录）。按令牌选择场景（预览地址 /reset-password#token=<令牌>）：
// - fixture-expired：400 PASSWORD_RESET_TOKEN_INVALID（过期、已用、已作废在后端同一个错误码）
// - fixture-weak：400 INVALID_PASSWORD（模拟后端拒绝客户端已放行的密码；令牌仍可用）
// - fixture-limited：429 RATE_LIMITED
// - fixture-down：503 PASSWORD_RESET_SCHEMA_NOT_MIGRATED
// - 其他令牌：204，把夹具登录密码改成新密码并吊销全部夹具会话；同一令牌再用返回 PASSWORD_RESET_TOKEN_INVALID。
// 检查顺序与后端 PasswordResetStore.ConfirmAsync 一致：先令牌长度，再密码长度（8–128），最后查令牌。
//
// 2) POST /auth/password-reset/request（免登录）。按邮箱选择场景：
// - 格式不对（服务端同样只做格式检查）：400 INVALID_EMAIL
// - limited@example.test：429 RATE_LIMITED，Retry-After: 90
// - down@example.test：503 PASSWORD_RESET_NOT_CONFIGURED
// - unmigrated@example.test：503 PASSWORD_SELF_SERVICE_SCHEMA_NOT_MIGRATED
// - 其他任何邮箱（注册与否都一样）：202 { resendAfterSeconds: 60 }，不真正发信。
//
// 3) POST /auth/password/change（需要夹具会话；由 dashboard-smoke-server.mjs 在会话与只读视角判定之后调用）。
// 当前密码初始为夹具登录密码 FixturePassword2026!：
// - 新密码不是 8–128 个字符：400 INVALID_PASSWORD；与当前密码相同：400 PASSWORD_UNCHANGED（都在核对当前密码之前）
// - 当前密码错误：400 INVALID_CURRENT_PASSWORD；连续 5 次后锁定 120 秒，期间返回 429 RATE_LIMITED + Retry-After（剩余秒数）
// - 新密码 Conflict2026!：409 PASSWORD_CHANGED_CONCURRENTLY；Unmigrated2026!：503 PASSWORD_SELF_SERVICE_SCHEMA_NOT_MIGRATED
// - 其他：204，夹具登录密码改为新密码，保留当前会话、吊销其他夹具会话，清零失败计数。
export const INITIAL_FIXTURE_PASSWORD = 'FixturePassword2026!'
let password = INITIAL_FIXTURE_PASSWORD
const CHANGE_LOCK_AFTER = 5
const CHANGE_LOCK_SECONDS = 120
let changeFailures = 0
let changeLockedUntil = 0

/** 夹具登录（POST /auth/login）用它核对密码：改密或重置成功后旧密码失效。 */
export function checkFixturePassword(value) {
  return value === password
}

const used = new Set()
const failure = (status, code, message, headers) => ({
  status,
  body: { error: { code, message } },
  headers,
})
const tokenInvalid = () =>
  failure(400, 'PASSWORD_RESET_TOKEN_INVALID', '重置链接无效或已过期，请重新申请重置密码。')
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

export async function handlePasswordReset(method, path, body, sessions) {
  if (method !== 'POST') return null
  if (path === '/auth/password-reset/request') return requestReset(body)
  if (path !== '/auth/password-reset/confirm') return null
  // 留出时间在预览里看到提交中的按钮状态。
  await delay(600)
  const token = typeof body.token === 'string' ? body.token : ''
  const newPassword = typeof body.newPassword === 'string' ? body.newPassword : ''
  if (token === 'fixture-limited')
    return failure(429, 'RATE_LIMITED', '请求过于频繁，请稍后重试。', { 'Retry-After': '600' })
  if (token === 'fixture-down')
    return failure(503, 'PASSWORD_RESET_SCHEMA_NOT_MIGRATED', '密码重置尚未部署。')
  if (!token || token.length > 128) return tokenInvalid()
  if (token === 'fixture-weak' || newPassword.length < 8 || newPassword.length > 128)
    return failure(400, 'INVALID_PASSWORD', '密码长度必须为 8–128 个字符。')
  if (token === 'fixture-expired' || used.has(token)) return tokenInvalid()
  used.add(token)
  password = newPassword
  changeFailures = 0
  changeLockedUntil = 0
  sessions.clear()
  return { status: 204, body: null }
}

async function requestReset(body) {
  await delay(600)
  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : ''
  if (!email || email.length > 254 || !EMAIL_PATTERN.test(email))
    return failure(400, 'INVALID_EMAIL', '邮箱格式无效。')
  if (email === 'limited@example.test')
    return failure(429, 'RATE_LIMITED', '请求过于频繁，请稍后重试。', { 'Retry-After': '90' })
  if (email === 'down@example.test')
    return failure(503, 'PASSWORD_RESET_NOT_CONFIGURED', '密码重置站点地址未配置。')
  if (email === 'unmigrated@example.test')
    return failure(503, 'PASSWORD_SELF_SERVICE_SCHEMA_NOT_MIGRATED', '密码自助服务尚未部署。')
  return { status: 202, body: { resendAfterSeconds: 60 }, headers: { 'Cache-Control': 'no-store' } }
}

/** 已登录的修改密码；`token` 是当前夹具会话，调用方已核对它有效。 */
export async function handlePasswordChange(method, path, body, sessions, token) {
  if (method !== 'POST' || path !== '/auth/password/change') return null
  await delay(600)
  const current = typeof body.currentPassword === 'string' ? body.currentPassword : ''
  const next = typeof body.newPassword === 'string' ? body.newPassword : ''
  if (next.length < 8 || next.length > 128)
    return failure(400, 'INVALID_PASSWORD', '密码长度必须为 8–128 个字符。')
  if (next === current) return failure(400, 'PASSWORD_UNCHANGED', '新密码不能与当前密码相同。')
  if (next === 'Unmigrated2026!')
    return failure(503, 'PASSWORD_SELF_SERVICE_SCHEMA_NOT_MIGRATED', '密码自助服务尚未部署。')
  const remaining = Math.ceil((changeLockedUntil - Date.now()) / 1000)
  if (remaining > 0)
    return failure(429, 'RATE_LIMITED', '当前密码输错次数过多，请稍后再试。', {
      'Retry-After': String(remaining),
    })
  if (current !== password) {
    changeFailures += 1
    if (changeFailures >= CHANGE_LOCK_AFTER) {
      changeFailures = 0
      changeLockedUntil = Date.now() + CHANGE_LOCK_SECONDS * 1000
    }
    return failure(400, 'INVALID_CURRENT_PASSWORD', '当前密码不正确。')
  }
  if (next === 'Conflict2026!')
    return failure(409, 'PASSWORD_CHANGED_CONCURRENTLY', '密码已被其他请求修改，请重试。')
  password = next
  changeFailures = 0
  changeLockedUntil = 0
  for (const id of [...sessions]) if (id !== token) sessions.delete(id)
  return { status: 204, body: null }
}
