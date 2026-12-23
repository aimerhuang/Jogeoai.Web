// 谷歌账号登录的内存夹具（迁移 085），由 tests/dashboard-smoke-server.mjs 挂载。契约按 Jogeoai.Api 的 ExternalAuthController /
// AdminAuthProvidersController 复刻：发起与回调一律 302，失败落到 /login?authError=代码（绑定流程落到 /account/security?google=代码）。
// 不访问谷歌：发起地址 302 到本夹具的「模拟谷歌授权页」，页面上逐个列出结果，点哪个就按哪个结果回调。数据为测试夹具，不连接业务库。
//
// 1) 免登录（排在会话判定之前）：
// - GET /auth/providers → { google: { enabled } }，enabled = 生效配置可用（见 4）。
// - GET /auth/google/start?returnTo=&inviteCode= → 不可用时 302 /login?authError=GOOGLE_LOGIN_UNAVAILABLE；
//   否则 302 到 /api/v1/auth/google/fixture-consent?state=…（模拟授权页，HTML）。
//   跳过授权页：在发起地址上加 fixtureOutcome=<结果>，直接 302 到回调。
// - GET /auth/google/callback?state=&outcome= → state 不存在或已用过：GOOGLE_LOGIN_EXPIRED（刷新回调地址即可复现）。
//   登录流程的结果：
//     existing   已绑定的老账号登录：建夹具会话，302 到 returnTo（缺省 /overview）；夹具账号标记为已绑定 q***@gmail.com
//     new        新谷歌账号注册：建夹具会话，302 /onboarding；夹具账号变成「只用谷歌注册、没有密码」（hasPassword=false）
//     cancel     GOOGLE_LOGIN_CANCELLED
//     其他结果   原样作为错误码，例如 GOOGLE_LOGIN_FAILED、GOOGLE_EMAIL_UNVERIFIED、GOOGLE_ADMIN_LINK_REQUIRED、ACCOUNT_UNAVAILABLE、
//                GOOGLE_ALREADY_LINKED、GOOGLE_LOGIN_UNAVAILABLE
//   绑定流程的结果：linked（302 /account/security?google=linked）、cancel 与其他错误码（如 GOOGLE_ALREADY_LINKED_OTHER）。
//
// 2) 需要夹具会话（由冒烟服务器在会话与只读视角判定之后调用）：
// - POST /auth/google/link → 已绑定 409 GOOGLE_ALREADY_LINKED；不可用 503 GOOGLE_LOGIN_UNAVAILABLE；未迁移 503；
//   否则 200 { authorizationUrl }（指向模拟授权页）。
// - DELETE /auth/google/link → 未绑定 404 GOOGLE_NOT_LINKED；没有密码 409 GOOGLE_UNLINK_REQUIRES_PASSWORD；否则 204。
// - /auth/me 与登录响应里的 hasPassword、google 来自 accountView()；没有密码时密码登录返回 401 INVALID_CREDENTIALS。
//   「忘记密码」重置成功（tests/password-reset-fixture.mjs）后调用 markPasswordSet()，之后两种方式都能登录。
//
// 3) 后台（需 SUBSCRIPTION_FIXTURE_ADMIN=1，否则 403 ADMIN_REQUIRED）：GET / PUT /admin/auth-providers/google，
//    校验与后端一致：400 INVALID_REDIRECT_URI / INVALID_CLIENT_CREDENTIAL / INVALID_REASON；响应不含密钥，只有 ****末 4 位。
//
// 4) 生效配置 = 后台保存的值逐项覆盖「配置文件」的值。夹具的配置文件值：开关打开、客户端 ID 与密钥已配置、
//    回调地址 http://localhost:3003/api/v1/auth/google/callback（因此默认可用，登录页显示谷歌按钮）。
//
// 环境变量（在冒烟服务器进程上设置）：
//   GOOGLE_FIXTURE_DISABLED=1      配置文件的开关为关闭（不在后台打开时，按钮隐藏、发起地址回到 authError=GOOGLE_LOGIN_UNAVAILABLE）
//   GOOGLE_FIXTURE_UNMIGRATED=1    模拟 085 未执行：providers 为 false，后台两个接口与绑定 / 解绑 503 EXTERNAL_IDENTITY_SCHEMA_NOT_MIGRATED
//   GOOGLE_FIXTURE_ACCOUNT=linked | google-only   夹具账号初始为「有密码且已绑定」或「只用谷歌注册、没有密码」（缺省：有密码、未绑定）
import { randomUUID } from 'node:crypto'

const env = process.env
const CALLBACK_PATH = '/api/v1/auth/google/callback'
const UNMIGRATED = env.GOOGLE_FIXTURE_UNMIGRATED === '1'
const CONFIG = {
  enabled: env.GOOGLE_FIXTURE_DISABLED !== '1',
  clientId: 'fixture-client-123.apps.googleusercontent.com',
  secret: 'fixture-secret-9a7c',
  redirectUri: `http://localhost:3003${CALLBACK_PATH}`,
}
const LINKED_EMAIL = 'q***@gmail.com'

const account = {
  hasPassword: env.GOOGLE_FIXTURE_ACCOUNT !== 'google-only',
  google: ['linked', 'google-only'].includes(env.GOOGLE_FIXTURE_ACCOUNT)
    ? { linked: true, email: LINKED_EMAIL, linkedAt: new Date().toISOString() }
    : null,
}
/** 后台保存的行；null 表示从未保存。 */
let saved = null
/** state → { intent, returnTo, inviteCode, used } */
const flows = new Map()

const fail = (status, code, message) => ({ status, body: { error: { code, message } } })
const redirect = (location, headers = {}) => ({
  status: 302,
  body: '',
  raw: true,
  headers: { Location: location, 'Cache-Control': 'no-store', ...headers },
})
const schemaNotMigrated = () =>
  fail(503, 'EXTERNAL_IDENTITY_SCHEMA_NOT_MIGRATED', '谷歌登录所需迁移 085 尚未部署。')

/** /auth/me 与登录响应里的登录方式字段。 */
export function accountView() {
  return {
    hasPassword: account.hasPassword,
    google: account.google
      ? { linked: true, email: account.google.email }
      : { linked: false, email: null },
  }
}
export function fixtureHasPassword() {
  return account.hasPassword
}
/** 自助重置成功后调用：没有密码的账号从此有密码。 */
export function markPasswordSet() {
  account.hasPassword = true
}

// ---------- 配置 ----------

const visibleAscii = (value) => /^[\x21-\x7e]+$/.test(value)
const isLoopback = (host) => host === 'localhost' || host === '127.0.0.1'
function validRedirect(value) {
  const text = value.trim()
  if (!text || text.length > 512 || /[\s?#\\\x00-\x1f\x7f]/.test(text)) return false
  let url
  try {
    url = new URL(text)
  } catch {
    return false
  }
  if (url.username || url.password || !url.hostname) return false
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && isLoopback(url.hostname)))
    return false
  return url.pathname === CALLBACK_PATH && text.endsWith(CALLBACK_PATH)
}
const hint = (secret) => (secret.length <= 4 ? '****' : `****${secret.slice(-4)}`)

function effective() {
  const pick = (row, config) =>
    row
      ? { value: row, source: 'admin' }
      : config
        ? { value: config, source: 'config' }
        : { value: null, source: 'none' }
  const clientId = pick(saved?.clientId, CONFIG.clientId)
  const secret = pick(saved?.credential, CONFIG.secret)
  const redirectUri = pick(saved?.redirectUri, CONFIG.redirectUri)
  const enabled = saved ? saved.enabled : CONFIG.enabled
  const problems = []
  if (!enabled) problems.push({ code: 'DISABLED', message: '谷歌登录开关未打开。' })
  if (!clientId.value) problems.push({ code: 'CLIENT_ID_MISSING', message: '缺少客户端 ID。' })
  if (!secret.value) problems.push({ code: 'CLIENT_SECRET_MISSING', message: '缺少客户端密钥。' })
  if (!redirectUri.value) problems.push({ code: 'REDIRECT_URI_MISSING', message: '缺少回调地址。' })
  else if (!validRedirect(redirectUri.value))
    problems.push({
      code: 'REDIRECT_URI_INVALID',
      message: `回调地址必须是绝对地址、不带查询和片段、路径为 ${CALLBACK_PATH}，除 localhost / 127.0.0.1 外必须是 https。`,
    })
  return {
    enabled,
    enabledSource: saved ? 'admin' : 'config',
    clientIdConfigured: !!clientId.value,
    clientIdSource: clientId.source,
    credentialConfigured: !!secret.value,
    credentialSource: secret.source,
    redirectUri: redirectUri.value,
    redirectUriSource: redirectUri.source,
    usable: problems.length === 0,
    problems,
  }
}
const usable = () => !UNMIGRATED && effective().usable

function adminView() {
  return {
    saved: saved
      ? {
          enabled: saved.enabled,
          clientId: saved.clientId,
          credentialHint: saved.credential ? hint(saved.credential) : null,
          redirectUri: saved.redirectUri,
          updatedAt: saved.updatedAt,
        }
      : null,
    effective: effective(),
    expectedCallbackPath: CALLBACK_PATH,
  }
}

/** 省略或 null = 保留；空白 = 清除；否则校验。 */
function field(value, valid, code, message) {
  if (value === undefined || value === null) return { keep: true }
  const text = String(value).trim()
  if (!text) return { keep: false, value: null }
  if (!valid(text)) throw fail(400, code, message)
  return { keep: false, value: text }
}

function saveSettings(body) {
  const reason = typeof body.reason === 'string' ? body.reason.trim() : ''
  if (reason.length > 500) return fail(400, 'INVALID_REASON', '操作原因最多 500 字符。')
  let clientId, secret, redirectUri
  try {
    clientId = field(
      body.clientId,
      (text) => text.length <= 255 && visibleAscii(text),
      'INVALID_CLIENT_CREDENTIAL',
      '客户端 ID 须为 1–255 个可见 ASCII 字符。',
    )
    secret = field(
      body.clientSecret,
      (text) => text.length <= 512 && visibleAscii(text),
      'INVALID_CLIENT_CREDENTIAL',
      '客户端密钥须为 1–512 个可见 ASCII 字符。',
    )
    redirectUri = field(
      body.redirectUri,
      validRedirect,
      'INVALID_REDIRECT_URI',
      `回调地址必须是绝对地址、不带查询和片段、路径为 ${CALLBACK_PATH}；除 localhost / 127.0.0.1 外必须是 https。`,
    )
  } catch (failure) {
    return failure
  }
  const next = {
    enabled: typeof body.enabled === 'boolean' ? body.enabled : (saved?.enabled ?? CONFIG.enabled),
    clientId: clientId.keep ? (saved?.clientId ?? null) : clientId.value,
    credential: secret.keep ? (saved?.credential ?? null) : secret.value,
    redirectUri: redirectUri.keep ? (saved?.redirectUri ?? null) : redirectUri.value,
  }
  const same =
    saved &&
    saved.enabled === next.enabled &&
    saved.clientId === next.clientId &&
    saved.credential === next.credential &&
    saved.redirectUri === next.redirectUri
  if (!same) saved = { ...next, updatedAt: new Date().toISOString() }
  return { status: 200, body: adminView() }
}

// ---------- 授权流程 ----------

function safeReturnTo(value) {
  if (typeof value !== 'string' || !value || value.length > 512) return null
  if (!value.startsWith('/') || value.startsWith('//') || /[\\\x00-\x20\x7f]/.test(value))
    return null
  const path = value.split(/[?#]/)[0]
  return /^\/(login|register|session-unavailable|reset-password|forgot-password)\/?$/i.test(path)
    ? null
    : value
}

function newFlow(intent, url) {
  const state = randomUUID()
  flows.set(state, {
    intent,
    returnTo: intent === 'login' ? safeReturnTo(url?.searchParams.get('returnTo')) : null,
    inviteCode: url?.searchParams.get('inviteCode') ?? null,
    used: false,
  })
  return state
}

const LOGIN_OUTCOMES = [
  ['existing', '已绑定的老账号：登录成功，回到发起时的页面'],
  ['new', '新谷歌账号：注册成功，进入引导（账号变成没有密码）'],
  ['cancel', '用户取消授权（GOOGLE_LOGIN_CANCELLED）'],
  ['GOOGLE_LOGIN_FAILED', '令牌兑换或校验失败'],
  ['GOOGLE_EMAIL_UNVERIFIED', '谷歌邮箱未验证'],
  ['GOOGLE_ADMIN_LINK_REQUIRED', '同邮箱的账号是系统管理员'],
  ['ACCOUNT_UNAVAILABLE', '账号已禁用或未激活'],
  ['GOOGLE_ALREADY_LINKED', '同邮箱的账号已绑定别的谷歌账号'],
  ['GOOGLE_LOGIN_UNAVAILABLE', '暂时连不上谷歌'],
]
const LINK_OUTCOMES = [
  ['linked', '绑定成功'],
  ['cancel', '用户取消授权（GOOGLE_LOGIN_CANCELLED）'],
  ['GOOGLE_ALREADY_LINKED_OTHER', '这个谷歌账号已绑定其他用户'],
  ['GOOGLE_ALREADY_LINKED', '当前账号已经绑定了谷歌账号'],
  ['GOOGLE_LOGIN_FAILED', '令牌兑换或校验失败'],
]
const escapeHtml = (text) => String(text).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)

function consentPage(state) {
  const flow = flows.get(state)
  const outcomes = flow?.intent === 'link' ? LINK_OUTCOMES : LOGIN_OUTCOMES
  const links = outcomes
    .map(
      ([outcome, label]) =>
        `<li><a href="${CALLBACK_PATH}?state=${encodeURIComponent(state)}&amp;outcome=${encodeURIComponent(outcome)}">${escapeHtml(label)}</a> <code>${escapeHtml(outcome)}</code></li>`,
    )
    .join('')
  const html = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>模拟谷歌授权（夹具）</title>
<style>body{font:14px/1.6 system-ui,sans-serif;max-width:640px;margin:48px auto;padding:0 16px}li{margin:6px 0}code{color:#666}</style></head>
<body><h1>模拟谷歌授权页（夹具）</h1>
<p>${flow ? `流程：${flow.intent === 'link' ? '绑定谷歌账号' : '登录 / 注册'}；回跳：${escapeHtml(flow.returnTo ?? '（缺省）')}；邀请码：${escapeHtml(flow.inviteCode ?? '（无）')}` : '流程不存在：任何结果都会得到 GOOGLE_LOGIN_EXPIRED。'}</p>
<p>选择谷歌返回的结果：</p><ul>${links}</ul>
<p><a href="${CALLBACK_PATH}?state=expired-state&amp;outcome=existing">模拟流程过期或换了浏览器（GOOGLE_LOGIN_EXPIRED）</a></p>
</body></html>`
  return {
    status: 200,
    body: html,
    raw: true,
    headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' },
  }
}

function callback(url, createSession) {
  const state = url.searchParams.get('state') ?? ''
  const outcome = url.searchParams.get('outcome') ?? ''
  const flow = flows.get(state)
  if (!flow || flow.used) return redirect('/login?authError=GOOGLE_LOGIN_EXPIRED')
  flow.used = true
  const failTo = (code) =>
    redirect(
      flow.intent === 'link'
        ? `/account/security?google=${encodeURIComponent(code)}`
        : `/login?authError=${encodeURIComponent(code)}`,
    )
  if (outcome === 'cancel') return failTo('GOOGLE_LOGIN_CANCELLED')
  if (flow.intent === 'link') {
    if (outcome !== 'linked') return failTo(outcome || 'GOOGLE_LOGIN_FAILED')
    // 绑定时谷歌邮箱可以与登录邮箱不同。
    account.google = { linked: true, email: 'w***@gmail.com', linkedAt: new Date().toISOString() }
    return redirect('/account/security?google=linked')
  }
  if (outcome === 'existing' || outcome === 'new') {
    if (outcome === 'new') account.hasPassword = false
    if (!account.google)
      account.google = { linked: true, email: LINKED_EMAIL, linkedAt: new Date().toISOString() }
    const token = createSession()
    return redirect(outcome === 'new' ? '/onboarding' : (flow.returnTo ?? '/overview'), {
      'Set-Cookie': `dash_session=${token}; Path=/; HttpOnly`,
    })
  }
  return failTo(outcome || 'GOOGLE_LOGIN_FAILED')
}

/** 免登录的三个接口与模拟授权页；不认识的路径返回 null。createSession() 建一个夹具会话并返回令牌。 */
export function handleGoogleLoginAnonymous(method, path, url, createSession) {
  if (method !== 'GET') return null
  if (path === '/auth/providers')
    return {
      status: 200,
      body: { google: { enabled: usable() } },
      headers: { 'Cache-Control': 'no-store' },
    }
  if (path === '/auth/google/start') {
    if (!usable()) return redirect('/login?authError=GOOGLE_LOGIN_UNAVAILABLE')
    const state = newFlow('login', url)
    const outcome = url.searchParams.get('fixtureOutcome')
    return redirect(
      outcome
        ? `${CALLBACK_PATH}?state=${state}&outcome=${encodeURIComponent(outcome)}`
        : `/api/v1/auth/google/fixture-consent?state=${state}`,
    )
  }
  if (path === '/auth/google/fixture-consent')
    return consentPage(url.searchParams.get('state') ?? '')
  if (path === '/auth/google/callback') return callback(url, createSession)
  return null
}

/** 需要会话的绑定 / 解绑与后台配置；不认识的路径返回 null。 */
export function handleGoogleLogin(method, path, body, context) {
  if (path === '/auth/google/link') {
    if (method === 'POST') {
      if (UNMIGRATED) return schemaNotMigrated()
      if (!usable())
        return fail(503, 'GOOGLE_LOGIN_UNAVAILABLE', '谷歌登录暂不可用，请稍后再试或联系管理员。')
      if (account.google) return fail(409, 'GOOGLE_ALREADY_LINKED', '当前账号已经绑定了谷歌账号。')
      const state = newFlow('link', null)
      return {
        status: 200,
        body: { authorizationUrl: `/api/v1/auth/google/fixture-consent?state=${state}` },
      }
    }
    if (method === 'DELETE') {
      if (UNMIGRATED) return schemaNotMigrated()
      if (!account.google) return fail(404, 'GOOGLE_NOT_LINKED', '当前账号没有绑定谷歌账号。')
      if (!account.hasPassword)
        return fail(409, 'GOOGLE_UNLINK_REQUIRES_PASSWORD', '账号没有密码，不能解绑。')
      account.google = null
      return { status: 204, body: null }
    }
    return null
  }
  if (path === '/admin/auth-providers/google') {
    if (!context.isAdmin) return fail(403, 'ADMIN_REQUIRED', '需要系统管理员权限。')
    if (UNMIGRATED) return schemaNotMigrated()
    if (method === 'GET') return { status: 200, body: adminView() }
    if (method === 'PUT') return saveSettings(body ?? {})
  }
  return null
}
