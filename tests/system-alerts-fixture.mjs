// 后台系统告警浏览器冒烟夹具（内存），由 tests/dashboard-smoke-server.mjs 挂载，需 SUBSCRIPTION_FIXTURE_ADMIN=1。
// 契约按 Jogeoai.Api 的 AdminSystemAlertsController / SystemAlertStore 复刻：校验顺序、错误码、按最近发生时间与序号倒序、
// 状态没变时原样返回且不写审计、重新打开后保留上次处理信息。数据为测试夹具，不连接业务库。
//
// 种子：未处理 6 条（接口异常、503、报表 400 INVALID_FILTER、回答分析失败、处理后再次发生、团队已删除且没有错误码），
// 已处理 56 条（状态选「已处理」或「全部」时可以翻页）。团队与品牌取自租户夹具，链接能打开对应页面。
// 环境变量：SYSTEM_ALERTS_FIXTURE_UNMIGRATED=1   三个接口返回 503 SYSTEM_ALERT_SCHEMA_NOT_MIGRATED（模拟 095 未执行）
import { appendAuditRecord } from './subscription-fixture.mjs'

const BASE = '/admin/system-alerts'
const MINUTE = 60 * 1000
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR
const NOTE_MAX = 500
const GUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const guid = (prefix, n) => `${prefix}-0000-4000-8000-${String(n).padStart(12, '0')}`
const iso = (ms) => new Date(ms).toISOString()
const ok = (body) => ({ status: 200, body })
const fail = (status, code, message) => ({ status, body: { error: { code, message } } })

const ADMIN = { userId: 'user-qa', displayName: '夹具管理员', email: 'qa@example.test' }
const SCHROEDER = { lastTenantId: guid('7b000000', 2), lastTenantName: '施罗德工业' }
const ZHONGYI = { lastTenantId: guid('7b000000', 3), lastTenantName: '武汉中仪' }

/** @type {{ seq: number, view: any }[]} */
const rows = []
function add(now, { first, last, resolvedAgo = null, resolvedBy = ADMIN, note = null, ...rest }) {
  const seq = rows.length + 1
  rows.push({
    seq,
    view: {
      id: guid('9a000000', seq),
      source: 'api',
      severity: 'error',
      status: 'open',
      code: 'HTTP_500',
      message: null,
      httpMethod: null,
      route: null,
      httpStatus: null,
      exceptionType: null,
      occurrences: 1,
      firstSeenAt: iso(now - first),
      lastSeenAt: iso(now - last),
      lastTenantId: null,
      lastTenantName: null,
      lastSiteId: null,
      lastSiteName: null,
      resolvedAt: resolvedAgo === null ? null : iso(now - resolvedAgo),
      resolvedBy: resolvedAgo === null ? null : resolvedBy,
      resolutionNote: note,
      ...rest,
    },
  })
}

function seed() {
  if (rows.length) return
  const now = Date.now()
  add(now, {
    first: 3 * DAY,
    last: 4 * MINUTE,
    code: 'UNHANDLED_EXCEPTION',
    httpMethod: 'GET',
    route: 'api/v1/sites/{siteId:guid}/prompts',
    httpStatus: 500,
    exceptionType: 'MySqlException',
    occurrences: 1284,
    ...SCHROEDER,
    lastSiteId: guid('8c000000', 20),
    lastSiteName: '施罗德泵阀',
  })
  add(now, {
    first: 2 * HOUR,
    last: 12 * MINUTE,
    severity: 'warning',
    code: 'INVALID_FILTER',
    message: '派生快照需要新版渠道范围与父快照。',
    httpMethod: 'GET',
    route: 'api/v1/sites/{siteId:guid}/analytics/summary',
    httpStatus: 400,
    occurrences: 37,
    ...ZHONGYI,
    lastSiteId: guid('8c000000', 17),
    lastSiteName: '武汉中仪',
  })
  add(now, {
    first: 9 * HOUR,
    last: 50 * MINUTE,
    source: 'analysis',
    code: 'ANALYSIS_FAILED',
    message: '回答分析重试 5 次仍失败，该回答未计入指标。',
    occurrences: 6,
    ...SCHROEDER,
    lastSiteId: guid('8c000000', 20),
    lastSiteName: '施罗德泵阀',
  })
  add(now, {
    first: 1 * DAY,
    last: 3 * HOUR,
    code: 'CONTENT_SCHEMA_NOT_MIGRATED',
    message: '内容管理尚未迁移。',
    httpMethod: 'POST',
    route: 'api/v1/sites/{siteId:guid}/articles',
    httpStatus: 503,
    occurrences: 2,
    ...ZHONGYI,
  })
  // 处理后再次发生：状态回到未处理，保留上次处理信息与累计次数。
  add(now, {
    first: 12 * DAY,
    last: 5 * HOUR,
    code: 'PROVIDER_UNAVAILABLE',
    message: '模型服务暂不可用，请稍后重试。',
    httpMethod: 'POST',
    route: 'api/v1/brand-recognitions',
    httpStatus: 502,
    occurrences: 19,
    resolvedAgo: 6 * DAY,
    note: '已更换服务密钥，观察中。',
  })
  // 没有业务错误码；团队与品牌都已删除，只剩 ID。
  add(now, {
    first: 2 * DAY,
    last: 26 * HOUR,
    httpMethod: 'DELETE',
    route: 'api/v1/tags/{tagId:guid}',
    httpStatus: 500,
    lastTenantId: guid('7b000000', 4),
    lastSiteId: guid('8c000000', 903),
  })
  for (let i = 0; i < 56; i += 1)
    add(now, {
      first: (20 + i) * DAY,
      last: (3 + i) * DAY,
      status: 'resolved',
      severity: i % 4 === 3 ? 'warning' : 'error',
      source: i % 4 === 1 ? 'analysis' : 'api',
      code: i % 4 === 3 ? 'INVALID_RANGE' : i % 4 === 1 ? 'ANALYSIS_TIMEOUT' : 'HTTP_500',
      message: i % 4 === 3 ? '时间范围无效。' : null,
      ...(i % 4 === 1
        ? {}
        : {
            httpMethod: 'GET',
            route: `api/v1/sites/{siteId:guid}/analytics/example-${i + 1}`,
            httpStatus: i % 4 === 3 ? 400 : 500,
          }),
      occurrences: (i % 9) + 1,
      resolvedAgo: (2 + i) * DAY,
      // 处理人账号已删除。
      ...(i === 0
        ? { resolvedBy: { userId: guid('5a000000', 9999), displayName: null, email: null } }
        : {}),
      note: i % 3 === 0 ? '已修复并发布。' : null,
      ...(i % 2 ? SCHROEDER : ZHONGYI),
    })
}

const FILTERS = {
  status: ['open', 'resolved'],
  severity: ['error', 'warning'],
  source: ['api', 'analysis'],
}
const encodeCursor = (row) =>
  Buffer.from(`v1:${Date.parse(row.view.lastSeenAt)}:${row.seq}`).toString('base64url')
function decodeCursor(text) {
  const match = /^v1:(\d+):(\d+)$/.exec(Buffer.from(text, 'base64url').toString('latin1'))
  return match ? { seenAt: Number(match[1]), seq: Number(match[2]) } : null
}
const unmigrated = () =>
  process.env.SYSTEM_ALERTS_FIXTURE_UNMIGRATED === '1'
    ? fail(503, 'SYSTEM_ALERT_SCHEMA_NOT_MIGRATED', '系统告警尚未迁移（095），请先执行迁移。')
    : null

function list(url) {
  const q = url.searchParams
  const limit = Number(q.get('limit') ?? 50)
  if (!Number.isInteger(limit) || limit < 1 || limit > 100)
    return fail(400, 'INVALID_LIMIT', 'limit 必须在 1–100。')
  const wanted = {}
  for (const [key, values] of Object.entries(FILTERS)) {
    const value = q.get(key)?.trim()
    if (!value) continue
    if (!values.includes(value))
      return fail(400, 'INVALID_FILTER', `${key} 必须是 ${values.join(' 或 ')}。`)
    wanted[key] = value
  }
  const cursorText = q.get('cursor')?.trim()
  const after = cursorText ? decodeCursor(cursorText) : null
  if (cursorText && !after) return fail(400, 'INVALID_CURSOR', '告警列表游标无效。')
  const missing = unmigrated()
  if (missing) return missing
  const seen = (row) => Date.parse(row.view.lastSeenAt)
  const matched = rows
    .filter((row) => Object.entries(wanted).every(([key, value]) => row.view[key] === value))
    .filter(
      (row) =>
        !after || seen(row) < after.seenAt || (seen(row) === after.seenAt && row.seq < after.seq),
    )
    .sort((a, b) => seen(b) - seen(a) || b.seq - a.seq)
  const page = matched.slice(0, limit)
  return ok({
    items: page.map((row) => ({ ...row.view })),
    nextCursor: matched.length > limit ? encodeCursor(page.at(-1)) : null,
  })
}

function setStatus(id, body) {
  if (!body || typeof body !== 'object') return fail(400, 'INVALID_REQUEST', '请求体不能为空。')
  if (!FILTERS.status.includes(body.status))
    return fail(400, 'INVALID_ALERT_STATUS', 'status 必须是 open 或 resolved。')
  const note = typeof body.note === 'string' ? body.note.trim() || null : null
  if (note && note.length > NOTE_MAX)
    return fail(400, 'INVALID_REASON', `操作原因最多 ${NOTE_MAX} 字符。`)
  const missing = unmigrated()
  if (missing) return missing
  const row = rows.find((item) => item.view.id === id.toLowerCase())
  if (!row) return fail(404, 'SYSTEM_ALERT_NOT_FOUND', '告警不存在。')
  const { view } = row
  if (view.status === body.status) return ok({ ...view })
  const summary = () => ({ status: view.status, code: view.code, occurrences: view.occurrences })
  const before = summary()
  const resolve = body.status === 'resolved'
  view.status = body.status
  if (resolve) {
    view.resolvedAt = iso(Date.now())
    view.resolvedBy = ADMIN
    view.resolutionNote = note
  }
  appendAuditRecord({
    action: resolve ? 'system_alert.resolve' : 'system_alert.reopen',
    targetType: 'system_alert',
    targetId: view.id,
    reason: note,
    before,
    after: summary(),
  })
  return ok({ ...view })
}

export function handleSystemAlerts(method, path, url, body, { isAdmin }) {
  if (path !== BASE && !path.startsWith(`${BASE}/`)) return null
  const id = path.slice(BASE.length + 1)
  const route =
    method === 'GET' && !id
      ? () => list(url)
      : method === 'GET' && id === 'summary'
        ? () => {
            const open = rows.filter((row) => row.view.status === 'open')
            return (
              unmigrated() ??
              ok({
                openCount: open.length,
                openErrorCount: open.filter((row) => row.view.severity === 'error').length,
              })
            )
          }
        : method === 'PATCH' && GUID_RE.test(id)
          ? () => setStatus(id, body)
          : null
  if (!route) return null
  if (!isAdmin) return fail(403, 'ADMIN_REQUIRED', '需要系统管理员权限。')
  seed()
  return route()
}
