// 后台用户管理浏览器冒烟夹具（内存），由 tests/dashboard-smoke-server.mjs 挂载。
// 契约按 Jogeoai.Api 的 AdminUsersController / AdminUserStore / PasswordResetStore 复刻（docx/admin-user-management.md）：
// 校验顺序、错误码、无变化返回 changed=false、禁用时同时吊销会话与 MCP 令牌并作废未使用的重置链接、至少保留一个启用的系统管理员。
// 唯一有意偏差：夹具会话账号的 userId 是非 GUID 的 user-qa（与审计夹具一致），其路径照常接受。数据为测试夹具，不连接业务库。
//
// 夹具账号 user-qa 的会话就是浏览器登录产生的会话：踢下线自己会真的从冒烟服务器删除会话 Cookie，下一次请求 401 回到登录页。
//
// 只能由并发或服务端配置触发的错误，用以下种子账号模拟（邮箱前缀）：
//   race-last-admin@   启用的系统管理员；禁用或撤销时返回 409 LAST_SYSTEM_ADMIN（模拟两名管理员同时互相撤销、对方先提交）
//   race-disabled@     启用、非管理员；第一次写操作前先被「另一名管理员」禁用，授予管理员 / 发重置邮件返回 409 USER_NOT_ACTIVE
//   reset-superseded@  第一次发重置邮件返回 409 PASSWORD_RESET_SUPERSEDED（发送期间用户已用旧链接改了密码），之后可以正常重发
//   mail-fail@         发重置邮件返回 503 EMAIL_SEND_FAILED（不留新链接、不计入 60 秒间隔）
// 环境变量（在冒烟服务器进程上设置）：
//   ADMIN_USERS_FIXTURE_RESET_UNCONFIGURED=1   所有重置邮件返回 503 PASSWORD_RESET_NOT_CONFIGURED（缺 Auth:PasswordReset:SiteUrl）
import { createHash } from 'node:crypto'

const env = process.env
const SELF_ID = 'user-qa'
const MINUTE = 60 * 1000
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR
const SESSION_TTL = 14 * DAY
const RESET_TTL = 30 * MINUTE
const RESET_INTERVAL = 60 * 1000
const MAX_DETAIL_SESSIONS = 100
const GUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const iso = (ms) => new Date(ms).toISOString()
const fail = (status, code, message) => ({ status, body: { error: { code, message } } })
const ok = (body, status = 200) => ({ status, body })
const badRequest = (message) => ({
  status: 400,
  body: {
    type: 'https://tools.ietf.org/html/rfc9110#section-15.5.1',
    title: 'One or more validation errors occurred.',
    status: 400,
    errors: { _: [message] },
  },
})
const guid = (prefix, n) => `${prefix}-0000-4000-8000-${String(n).padStart(12, '0')}`
const userGuid = (n) => guid('5a000000', n)
const tenantGuid = (n) => guid('7b000000', n)
let sessionSeq = 0
const sessionGuid = () => guid('6c000000', ++sessionSeq)
/** 浏览器登录会话的 sessionId：由 Cookie 令牌派生（不回传令牌本身）。 */
const tokenSessionId = (token) => {
  const hex = createHash('sha256').update(token).digest('hex')
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-8${hex.slice(17, 20)}-${hex.slice(20, 32)}`
}

const UA_CHROME =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'
const UA_SAFARI =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1'
const UA_EDGE =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0'

const TENANTS = {
  a: { tenantId: 'tenant-a', tenantName: '优联', tenantStatus: 'active', tenantDeleted: false },
  b: {
    tenantId: tenantGuid(2),
    tenantName: '施罗德工业',
    tenantStatus: 'active',
    tenantDeleted: false,
  },
  c: {
    tenantId: tenantGuid(3),
    tenantName: '武汉中仪',
    tenantStatus: 'suspended',
    tenantDeleted: false,
  },
  d: {
    tenantId: tenantGuid(4),
    tenantName: '旧试用团队',
    tenantStatus: 'active',
    tenantDeleted: true,
  },
}

/** @type {Map<string, any>} */
const users = new Map()
/** 浏览器会话的登录时间（夹具会话 Set 只存令牌）。 */
const tokenCreatedAt = new Map()
let seeded = false

function session(now, { created, seen, ip, ua, revoked = false, expired = false }) {
  return {
    sessionId: sessionGuid(),
    createdAt: now - created,
    lastSeenAt: seen === null ? null : now - seen,
    expiresAt: expired ? now - HOUR : now - created + SESSION_TTL,
    createdIp: ip ?? null,
    userAgent: ua ?? null,
    revokedAt: revoked ? now - HOUR : null,
  }
}
function membership(tenant, role, memberStatus, joinedAgo, now) {
  return { ...tenant, role, memberStatus, joinedAt: now - joinedAgo }
}

function addUser(now, spec) {
  const user = {
    userId: spec.userId,
    email: spec.email,
    displayName: spec.displayName ?? null,
    status: spec.status ?? 'active',
    isSystemAdmin: spec.isSystemAdmin ?? false,
    emailVerifiedAt: spec.status === 'pending' ? null : now - (spec.createdAgo ?? 30 * DAY) + HOUR,
    createdAt: now - (spec.createdAgo ?? 30 * DAY),
    updatedAt: now - (spec.updatedAgo ?? 2 * DAY),
    memberships: spec.memberships ?? [],
    sessions: spec.sessions ?? [],
    mcpTokens: spec.mcpTokens ?? 0,
    throttle: spec.throttle ?? null,
    resets: spec.resets ?? [],
    lastResetAt: spec.resets?.length ? Math.max(...spec.resets.map((r) => r.createdAt)) : null,
  }
  users.set(user.userId, user)
  return user
}

function seed() {
  if (seeded) return
  seeded = true
  const now = Date.now()
  addUser(now, {
    userId: SELF_ID,
    email: 'qa@example.test',
    displayName: '夹具管理员',
    isSystemAdmin: true,
    createdAgo: 70 * DAY,
    memberships: [membership(TENANTS.a, 'owner', 'active', 70 * DAY, now)],
    sessions: [session(now, { created: 3 * DAY, seen: 5 * HOUR, ip: '10.8.0.12', ua: UA_SAFARI })],
    mcpTokens: 1,
  })
  addUser(now, {
    userId: userGuid(1),
    email: 'ops-admin@example.test',
    displayName: '运营管理员',
    isSystemAdmin: true,
    createdAgo: 65 * DAY,
    memberships: [membership(TENANTS.a, 'admin', 'active', 60 * DAY, now)],
    sessions: [
      session(now, { created: 2 * DAY, seen: 20 * MINUTE, ip: '10.8.0.21', ua: UA_CHROME }),
      session(now, { created: 6 * DAY, seen: 3 * DAY, ip: '172.16.4.9', ua: UA_EDGE }),
    ],
    mcpTokens: 2,
  })
  addUser(now, {
    userId: userGuid(2),
    email: 'race-last-admin@example.test',
    displayName: '并发撤销演示',
    isSystemAdmin: true,
    createdAgo: 50 * DAY,
    sessions: [session(now, { created: 1 * DAY, seen: 2 * HOUR, ip: '10.8.0.33', ua: UA_CHROME })],
  })
  addUser(now, {
    userId: userGuid(3),
    email: 'wangfang@example.com',
    displayName: '王芳',
    createdAgo: 40 * DAY,
    memberships: [
      membership(TENANTS.a, 'member', 'active', 39 * DAY, now),
      membership(TENANTS.b, 'owner', 'active', 30 * DAY, now),
      membership(TENANTS.c, 'viewer', 'suspended', 20 * DAY, now),
      membership(TENANTS.d, 'admin', 'active', 35 * DAY, now),
    ],
    sessions: [
      session(now, { created: 5 * HOUR, seen: 3 * MINUTE, ip: '183.14.22.7', ua: UA_CHROME }),
      session(now, { created: 4 * DAY, seen: 2 * DAY, ip: '183.14.22.7', ua: UA_SAFARI }),
      session(now, { created: 10 * DAY, seen: 9 * DAY, ip: null, ua: null, revoked: true }),
    ],
    mcpTokens: 3,
    resets: [
      {
        createdAt: now - 5 * DAY,
        expiresAt: now - 5 * DAY + RESET_TTL,
        consumedAt: now - 5 * DAY + 10 * MINUTE,
        voidedAt: null,
      },
    ],
  })
  addUser(now, {
    userId: userGuid(4),
    email: 'locked@example.com',
    displayName: '连续输错的用户',
    createdAgo: 25 * DAY,
    memberships: [membership(TENANTS.b, 'member', 'active', 24 * DAY, now)],
    sessions: [session(now, { created: 8 * DAY, seen: 6 * DAY, ip: '58.20.1.4', ua: UA_EDGE })],
    throttle: { consecutiveFailures: 6, lockedUntil: now + 12 * MINUTE },
  })
  addUser(now, {
    userId: userGuid(5),
    email: 'disabled@example.com',
    displayName: '已禁用的用户',
    status: 'disabled',
    createdAgo: 22 * DAY,
    memberships: [membership(TENANTS.b, 'member', 'active', 21 * DAY, now)],
    sessions: [
      session(now, {
        created: 15 * DAY,
        seen: 12 * DAY,
        ip: '58.20.1.8',
        ua: UA_CHROME,
        revoked: true,
      }),
    ],
    throttle: { consecutiveFailures: 2, lockedUntil: now - 3 * DAY },
    resets: [
      {
        createdAt: now - 13 * DAY,
        expiresAt: now - 13 * DAY + RESET_TTL,
        consumedAt: null,
        voidedAt: now - 12 * DAY,
      },
    ],
  })
  addUser(now, {
    userId: userGuid(6),
    email: 'pending@example.com',
    displayName: null,
    status: 'pending',
    createdAgo: 2 * DAY,
  })
  addUser(now, {
    userId: userGuid(7),
    email: 'race-disabled@example.test',
    displayName: '并发禁用演示',
    createdAgo: 18 * DAY,
    sessions: [
      session(now, { created: 1 * DAY, seen: 40 * MINUTE, ip: '10.8.0.44', ua: UA_CHROME }),
    ],
    mcpTokens: 1,
  })
  addUser(now, {
    userId: userGuid(8),
    email: 'reset-superseded@example.test',
    displayName: '重置被取代演示',
    createdAgo: 16 * DAY,
    resets: [
      {
        createdAt: now - 10 * MINUTE,
        expiresAt: now + 20 * MINUTE,
        consumedAt: null,
        voidedAt: null,
      },
    ],
  })
  addUser(now, {
    userId: userGuid(9),
    email: 'mail-fail@example.test',
    displayName: '发信失败演示',
    createdAgo: 15 * DAY,
  })
  // 有效会话超过 100 个：详情只列 100 个，另给总数。
  const many = []
  for (let i = 0; i < 120; i += 1)
    many.push(
      session(now, {
        created: (i + 1) * HOUR,
        seen: i * 10 * MINUTE + MINUTE,
        ip: `10.9.${Math.floor(i / 50)}.${(i % 50) + 1}`,
        ua: i % 2 ? UA_CHROME : UA_SAFARI,
      }),
    )
  addUser(now, {
    userId: userGuid(10),
    email: 'api-bot@example.com',
    displayName: '会话很多的集成账号',
    createdAgo: 12 * DAY,
    memberships: [membership(TENANTS.a, 'member', 'active', 11 * DAY, now)],
    sessions: many,
    mcpTokens: 5,
  })
  // 填充：让「加载更多」有第二页（每页 50）。
  for (let i = 0; i < 48; i += 1) {
    const n = 100 + i
    addUser(now, {
      userId: userGuid(n),
      email: `member${String(i + 1).padStart(2, '0')}@example.org`,
      displayName: i % 3 === 0 ? null : `成员 ${i + 1}`,
      status: i % 11 === 5 ? 'disabled' : 'active',
      createdAgo: (i + 1) * 9 * HOUR + 30 * MINUTE,
      memberships:
        i % 4 === 0 ? [] : [membership(TENANTS.b, 'member', 'active', (i + 1) * 9 * HOUR, now)],
      sessions:
        i % 5 === 0
          ? []
          : [
              session(now, {
                created: (i + 1) * 3 * HOUR,
                seen: (i + 1) * 2 * HOUR,
                ip: `36.110.4.${i + 1}`,
                ua: UA_CHROME,
              }),
            ],
    })
  }
}

// ---------- 读 ----------

const isLocked = (user, now) => !!user.throttle?.lockedUntil && user.throttle.lockedUntil > now

/** 夹具账号的会话 = 种子会话 + 冒烟服务器上的浏览器会话。 */
function sessionsOf(user, context) {
  if (user.userId !== SELF_ID) return user.sessions
  const now = Date.now()
  const live = [...context.sessions].map((token) => {
    if (!tokenCreatedAt.has(token)) tokenCreatedAt.set(token, now)
    const createdAt = tokenCreatedAt.get(token)
    return {
      sessionId: tokenSessionId(token),
      createdAt,
      lastSeenAt: now,
      expiresAt: createdAt + SESSION_TTL,
      createdIp: '127.0.0.1',
      userAgent: context.userAgent ?? null,
      revokedAt: null,
      token,
    }
  })
  return [...live, ...user.sessions]
}
const activeSessions = (list, now) => list.filter((item) => !item.revokedAt && item.expiresAt > now)

function listItem(user, context, now) {
  const seen = sessionsOf(user, context)
    .map((item) => item.lastSeenAt)
    .filter((value) => value !== null)
  return {
    userId: user.userId,
    email: user.email,
    displayName: user.displayName,
    status: user.status,
    isSystemAdmin: user.isSystemAdmin,
    tenantCount: user.memberships.filter((item) => !item.tenantDeleted).length,
    createdAt: iso(user.createdAt),
    lastActiveAt: seen.length ? iso(Math.max(...seen)) : null,
    isLoginLocked: isLocked(user, now),
  }
}

function resetStatus(row, now) {
  if (row.consumedAt) return 'used'
  if (row.voidedAt) return 'voided'
  return row.expiresAt <= now ? 'expired' : 'pending'
}

function detailView(user, context, now) {
  const active = activeSessions(sessionsOf(user, context), now).sort(
    (a, b) => (b.lastSeenAt ?? -Infinity) - (a.lastSeenAt ?? -Infinity),
  )
  const latest = [...user.resets].sort((a, b) => b.createdAt - a.createdAt)[0]
  return {
    userId: user.userId,
    email: user.email,
    displayName: user.displayName,
    status: user.status,
    isSystemAdmin: user.isSystemAdmin,
    emailVerifiedAt: user.emailVerifiedAt === null ? null : iso(user.emailVerifiedAt),
    createdAt: iso(user.createdAt),
    updatedAt: iso(user.updatedAt),
    memberships: [...user.memberships]
      .sort((a, b) => a.joinedAt - b.joinedAt)
      .map((item) => ({ ...item, joinedAt: iso(item.joinedAt) })),
    sessions: active.slice(0, MAX_DETAIL_SESSIONS).map((item) => ({
      sessionId: item.sessionId,
      createdAt: iso(item.createdAt),
      lastSeenAt: item.lastSeenAt === null ? null : iso(item.lastSeenAt),
      expiresAt: iso(item.expiresAt),
      createdIp: item.createdIp,
      userAgent: item.userAgent,
      isCurrent: !!item.token && item.token === context.token,
    })),
    activeSessionCount: active.length,
    loginThrottle: {
      consecutiveFailures: user.throttle?.consecutiveFailures ?? 0,
      isLocked: isLocked(user, now),
      lockedUntil: user.throttle?.lockedUntil ? iso(user.throttle.lockedUntil) : null,
    },
    activeMcpTokenCount: user.mcpTokens,
    passwordReset: latest
      ? {
          requestedAt: iso(latest.createdAt),
          expiresAt: iso(latest.expiresAt),
          status: resetStatus(latest, now),
        }
      : null,
  }
}

const base64Url = (text) => Buffer.from(text, 'utf8').toString('base64url')
function decodeCursor(cursor) {
  try {
    if (!/^[A-Za-z0-9_-]+$/.test(cursor)) return null
    const match = /^v1:(\d{1,15}):(.+)$/.exec(Buffer.from(cursor, 'base64url').toString('utf8'))
    return match ? { createdAt: Number(match[1]), userId: match[2] } : null
  } catch {
    return null
  }
}
/** 注册时间倒序，同一时间按 userId 倒序。 */
const before = (user, cursor) =>
  user.createdAt < cursor.createdAt ||
  (user.createdAt === cursor.createdAt && user.userId < cursor.userId)

function list(url, context) {
  const q = url.searchParams
  const limitText = q.get('limit')
  if (limitText && !/^-?\d+$/.test(limitText))
    return badRequest('The value is not valid for limit.')
  const admin = q.get('isSystemAdmin')
  if (admin !== null && !/^(true|false)$/i.test(admin))
    return badRequest(`The value '${admin}' is not valid for isSystemAdmin.`)
  const status = q.get('status')
  if (status && !['active', 'disabled', 'pending'].includes(status))
    return fail(400, 'INVALID_STATUS', 'status 只能是 active、disabled 或 pending。')
  const term = (q.get('q') ?? '').trim()
  if ([...term].length > 200) return fail(400, 'INVALID_QUERY', '搜索词最多 200 个字符。')
  const limit = limitText ? Number(limitText) : 50
  if (limit < 1 || limit > 100) return fail(400, 'INVALID_LIMIT', 'limit 范围 1–100。')
  const cursorText = q.get('cursor')
  const cursor = cursorText ? decodeCursor(cursorText) : null
  if (cursorText && !cursor) return fail(400, 'INVALID_CURSOR', '游标无效。')
  const needle = term.toLowerCase()
  const now = Date.now()
  const rows = [...users.values()]
    .filter(
      (user) =>
        (!cursor || before(user, cursor)) &&
        (!status || user.status === status) &&
        (admin === null || user.isSystemAdmin === (admin.toLowerCase() === 'true')) &&
        (!needle ||
          user.email.toLowerCase().includes(needle) ||
          (user.displayName ?? '').toLowerCase().includes(needle)),
    )
    .sort((a, b) => b.createdAt - a.createdAt || (a.userId < b.userId ? 1 : -1))
  const page = rows.slice(0, limit)
  const last = page[page.length - 1]
  return ok({
    items: page.map((user) => listItem(user, context, now)),
    nextCursor: rows.length > limit ? base64Url(`v1:${last.createdAt}:${last.userId}`) : null,
  })
}

// ---------- 写 ----------

function reasonOf(body, required) {
  const raw = body?.reason
  if (raw !== undefined && raw !== null && typeof raw !== 'string') return { error: true }
  const value = typeof raw === 'string' ? raw.trim() : ''
  if ((required && !value) || [...value].length > 500) return { error: true }
  return { value: value || null }
}
const invalidReason = () =>
  fail(400, 'INVALID_REASON', '原因必填时为 1–500 个字符，选填时最多 500 个字符。')
const userNotActive = () => fail(409, 'USER_NOT_ACTIVE', '账号不是启用状态。')
const lastAdmin = () => fail(409, 'LAST_SYSTEM_ADMIN', '操作后将没有启用状态的系统管理员。')
const touch = (user) => {
  user.updatedAt = Date.now()
}

/** 「另一名管理员」在第一次写操作之前禁用了 race-disabled@（只发生一次，之后可以正常启用）。 */
function concurrentChanges(user, context) {
  if (user.email.startsWith('race-disabled@') && user.status === 'active' && !user.raced) {
    user.raced = true
    disableNow(user, context)
  }
}
function disableNow(user, context) {
  const now = Date.now()
  user.status = 'disabled'
  let revoked = 0
  for (const item of activeSessions(sessionsOf(user, context), now)) {
    if (item.token) context.sessions.delete(item.token)
    else item.revokedAt = now
    revoked += 1
  }
  const tokens = user.mcpTokens
  user.mcpTokens = 0
  for (const row of user.resets) if (!row.consumedAt && !row.voidedAt) row.voidedAt = now
  touch(user)
  return { revoked, tokens }
}
/** 除目标外仍有启用状态的系统管理员（race-last-admin@ 模拟对方先提交了对夹具账号的撤销）。 */
function ensureAnotherAdmin(user) {
  if (user.status !== 'active' || !user.isSystemAdmin) return null
  if (user.email.startsWith('race-last-admin@')) return lastAdmin()
  const others = [...users.values()].some(
    (item) => item.userId !== user.userId && item.status === 'active' && item.isSystemAdmin,
  )
  return others ? null : lastAdmin()
}

function setStatus(user, body, context) {
  const target = typeof body?.status === 'string' ? body.status.trim() : null
  if (target !== 'active' && target !== 'disabled')
    return fail(400, 'INVALID_STATUS', 'status 只能是 active 或 disabled。')
  const reason = reasonOf(body, true)
  if (reason.error) return invalidReason()
  if (target === 'disabled' && user.userId === SELF_ID)
    return fail(409, 'CANNOT_MODIFY_SELF', '不能禁用自己的账号。')
  concurrentChanges(user, context)
  if (user.status === 'pending')
    return fail(409, 'USER_STATUS_NOT_SWITCHABLE', '待激活账号不能通过此接口切换状态。')
  if (user.status === target)
    return ok({
      userId: user.userId,
      status: user.status,
      changed: false,
      revokedSessionCount: 0,
      revokedMcpTokenCount: 0,
    })
  if (target === 'disabled') {
    const blocked = ensureAnotherAdmin(user)
    if (blocked) return blocked
    const { revoked, tokens } = disableNow(user, context)
    return ok({
      userId: user.userId,
      status: 'disabled',
      changed: true,
      revokedSessionCount: revoked,
      revokedMcpTokenCount: tokens,
    })
  }
  user.status = 'active'
  touch(user)
  return ok({
    userId: user.userId,
    status: 'active',
    changed: true,
    revokedSessionCount: 0,
    revokedMcpTokenCount: 0,
  })
}

function revokeSessions(user, body, context) {
  const scope = typeof body?.scope === 'string' ? body.scope.trim() : null
  if (scope !== 'all' && scope !== 'session')
    return fail(400, 'INVALID_SCOPE', 'scope 只能是 all 或 session。')
  if (scope === 'session' && !body.sessionId)
    return fail(400, 'SESSION_ID_REQUIRED', 'scope 为 session 时必须提供 sessionId。')
  if (scope === 'all' && body.sessionId)
    return fail(400, 'INVALID_SCOPE', 'scope 为 all 时不能提供 sessionId。')
  if (scope === 'session' && !GUID_RE.test(body.sessionId))
    return badRequest('sessionId 不是合法的 GUID。')
  if (reasonOf(body, false).error) return invalidReason()
  concurrentChanges(user, context)
  const now = Date.now()
  const all = sessionsOf(user, context)
  if (scope === 'session' && !all.some((item) => item.sessionId === body.sessionId))
    return fail(404, 'SESSION_NOT_FOUND', '该用户没有这个会话。')
  let revoked = 0
  for (const item of activeSessions(all, now)) {
    if (scope === 'session' && item.sessionId !== body.sessionId) continue
    if (item.token) context.sessions.delete(item.token)
    else item.revokedAt = now
    revoked += 1
  }
  return ok({ revokedSessionCount: revoked })
}

function unlock(user, body, context) {
  if (reasonOf(body, false).error) return invalidReason()
  concurrentChanges(user, context)
  const throttle = user.throttle
  if (!throttle || (!throttle.consecutiveFailures && !throttle.lockedUntil))
    return ok({ changed: false })
  user.throttle = { consecutiveFailures: 0, lockedUntil: null }
  return ok({ changed: true })
}

function sendReset(user, body, context) {
  if (reasonOf(body, false).error) return invalidReason()
  if (env.ADMIN_USERS_FIXTURE_RESET_UNCONFIGURED === '1')
    return fail(503, 'PASSWORD_RESET_NOT_CONFIGURED', '未配置 Auth:PasswordReset:SiteUrl。')
  concurrentChanges(user, context)
  if (user.status !== 'active') return userNotActive()
  const now = Date.now()
  if (user.lastResetAt && now - user.lastResetAt < RESET_INTERVAL)
    return fail(
      429,
      'PASSWORD_RESET_RATE_LIMITED',
      '同一用户 60 秒内只能发送一次重置链接，请稍后再试。',
    )
  if (user.email.startsWith('mail-fail@')) return fail(503, 'EMAIL_SEND_FAILED', '邮件发送失败。')
  if (user.email.startsWith('reset-superseded@') && !user.superseded) {
    user.superseded = true
    // 发送期间用户用旧链接改了密码：旧链接已使用，新行作废；不写审计，可以立即重发。
    for (const row of user.resets) if (!row.consumedAt && !row.voidedAt) row.consumedAt = now
    return fail(409, 'PASSWORD_RESET_SUPERSEDED', '发送期间链接已被取代，请重新发送。')
  }
  for (const row of user.resets) if (!row.consumedAt && !row.voidedAt) row.voidedAt = now
  user.resets.push({ createdAt: now, expiresAt: now + RESET_TTL, consumedAt: null, voidedAt: null })
  user.lastResetAt = now
  return ok({ expiresAt: iso(now + RESET_TTL) })
}

function setSystemAdmin(user, body, context) {
  if (typeof body?.isSystemAdmin !== 'boolean')
    return fail(400, 'IS_SYSTEM_ADMIN_REQUIRED', '必须提供 isSystemAdmin。')
  if (reasonOf(body, true).error) return invalidReason()
  const grant = body.isSystemAdmin
  if (!grant && user.userId === SELF_ID)
    return fail(409, 'CANNOT_MODIFY_SELF', '不能撤销自己的系统管理员权限。')
  concurrentChanges(user, context)
  if (user.isSystemAdmin === grant)
    return ok({ userId: user.userId, isSystemAdmin: grant, changed: false })
  if (grant && user.status !== 'active') return userNotActive()
  if (!grant) {
    const blocked = ensureAnotherAdmin(user)
    if (blocked) return blocked
  }
  user.isSystemAdmin = grant
  touch(user)
  return ok({ userId: user.userId, isSystemAdmin: grant, changed: true })
}

/**
 * 只读导出，供后台租户夹具（tests/admin-tenants-fixture.mjs）复用同一批账号：每个账号当前的 userId、邮箱、显示名、账号状态，
 * 以及种子里的成员关系。每次调用返回新对象，调用方改不到本夹具的状态；租户夹具的成员写操作也不会回写到这里。
 */
export function adminUserDirectory() {
  seed()
  return [...users.values()].map((user) => ({
    userId: user.userId,
    email: user.email,
    displayName: user.displayName,
    status: user.status,
    memberships: user.memberships.map((item) => ({ ...item })),
  }))
}

/**
 * 返回 { status, body } 或 null（不属于本夹具的路径）。
 * context：{ isAdmin, sessions（冒烟服务器的会话 Set）, token（当前 Cookie 令牌）, userAgent }。
 */
export function handleAdminUsers(method, path, url, body, context) {
  if (!path.startsWith('/admin/users')) return null
  const match = /^\/admin\/users(?:\/([^/]+)(\/[a-z-]+(?:\/revoke)?)?)?$/.exec(path)
  if (!match) return null
  if (!context.isAdmin) return fail(403, 'ADMIN_REQUIRED', '需要系统管理员权限。')
  seed()
  const [, id, action] = match
  if (!id) return method === 'GET' ? list(url, context) : null
  if (id !== SELF_ID && !GUID_RE.test(id)) return badRequest(`The value '${id}' is not valid.`)
  const user = users.get(id.toLowerCase()) ?? users.get(id)
  const route = `${method} ${action ?? ''}`
  const known = [
    'GET ',
    'PUT /status',
    'POST /sessions/revoke',
    'POST /unlock-login',
    'POST /password-reset',
    'PUT /system-admin',
  ]
  if (!known.includes(route)) return null
  if (!user) return fail(404, 'USER_NOT_FOUND', '用户不存在。')
  switch (route) {
    case 'GET ':
      return ok(detailView(user, context, Date.now()))
    case 'PUT /status':
      return setStatus(user, body, context)
    case 'POST /sessions/revoke':
      return revokeSessions(user, body, context)
    case 'POST /unlock-login':
      return unlock(user, body, context)
    case 'POST /password-reset':
      return sendReset(user, body, context)
    case 'PUT /system-admin':
      return setSystemAdmin(user, body, context)
  }
  return null
}
