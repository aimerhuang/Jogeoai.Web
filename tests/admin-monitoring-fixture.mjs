// 后台任务监控浏览器冒烟夹具（内存），由 tests/dashboard-smoke-server.mjs 挂载；数据为测试夹具，不连接业务库。
// 契约按 Jogeoai.Api 的 AdminMonitoringController / AdminMonitoringModels.cs 复刻，平台分组、轮次渠道、备用补采数与采集容量
// 按 12-23-domestic-channel-unify-api design §9.5「任务监控」：
//   GET /admin/monitoring/overview           window=today|24h|7d、part=all|live、includeSystemTenants
//   GET /admin/monitoring/runs               state、status（重复键）、tenantId、siteId、platform、channel、backupOnly、provider、minFailureRate、stuckMinutes、from、to、cursor、limit
//   GET /admin/monitoring/schedule-slots     date、kind、outcome（重复键）、skipCode、problemOnly、tenantId、siteId、cursor、limit
//   GET /admin/monitoring/overdue-schedules  kind、tenantId、siteId、cursor、limit
//   POST /admin/monitoring/backfill-today    全局补采（2026-12-17）：Idempotency-Key 必填，可选 { reason }；结果见 admin-backfill-fixture.mjs
// 另接管顶部状态条的两个现有接口：GET /admin/collector-app/capacity，以及 GET /providers/cloro/pool
// （模型配置夹具 MODEL_CONFIG_FIXTURE=1 同时开启时，key 池交给模型配置夹具，除非要求它失败）。
// 权限先于一切（非管理员 403 ADMIN_REQUIRED）；需要 SUBSCRIPTION_FIXTURE_ADMIN=1。
// 参数错误：取值非法 400 INVALID_QUERY、limit 越界 400 INVALID_LIMIT、游标坏了 400 INVALID_CURSOR；
// GUID / 布尔 / 数字 / 时间无法解析时返回不带错误码的框架默认 400。互斥组合（minFailureRate + state=active、
// stuckMinutes + state=finished、两者同传）与跨度超过 7 天返回 INVALID_QUERY。显式传系统租户的 tenantId 时不受开关影响。
//
// 覆盖的情形：
//   - 概览：按平台、再按渠道（app / web / api）分组，国内平台有备用补采数；只有实时数据的渠道（Kimi 的 App，成功率为空）；
//     旧桌面网页采集只有采集任务失败；
//     失败原因含 failed 与 not_collected、多 Provider、UNKNOWN；打开系统租户开关后数字变化。窗口 24h、7d 为 today 的整数倍，合计严格相等。
//     实时数字每 15 秒变化一次，便于看轮询是否在跑。
//   - 轮次：80 个（两页），进行中 / 已结束各种状态，国内平台轮次（App 与网页端并存、含备用补采）、国外平台轮次、
//     历史的 App / 网页 / 桌面网页 / 官方接口轮次，2 天前创建仍在进行的国内平台轮次，系统租户轮次。
//   - 时隙：9 种执行结果、4 个正常跳过码、异常码（含 MONITORING_SELECTION_EMPTY、空原因码、未知新码）、
//     completed 时隙上的说明码（skipCode 筛选不匹配它）、国内平台即时时隙、错过的时隙；60 个填充团队使列表超过一页，
//     今天以外的日期里填充团队全部异常，使异常租户超过 50 个（汇总截断）。
//     凌晨、App、App 晚间、网页端四个计划已退役：只出现在今天以外的日期（历史时隙），时刻取时隙键；今天与逾期计划里不再出现。
//   - 逾期计划：3 个普通租户 + 1 个系统租户。
// 环境变量（在冒烟服务器进程上设置）：
//   MONITORING_FIXTURE_FAIL=pool,capacity,live,backfill   逗号分隔：key 池 / 采集容量返回 503，part=live 的轮询返回 500（看退避），
//                                                       全局补采返回 500（看失败与「重试」沿用同一个键）

import {
  createBackfillSession,
  FIRST_PASS,
  idempotencyKeyFailure,
} from './admin-backfill-fixture.mjs'

const MINUTE = 60_000
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR
const DEFAULT_LIMIT = 50
const MAX_LIMIT = 100
const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const NORMAL_SKIP_CODES = new Set([
  'MONITORING_NOT_DUE',
  'MONITORING_ALREADY_COLLECTED',
  'INITIAL_RUN_ALREADY_EXECUTED',
  'SCHEDULE_DISABLED',
  'PLAN_RETIRED',
])
const RUN_STATUSES = ['queued', 'running', 'succeeded', 'partial_failed', 'failed', 'cancelled']
const ACTIVE = ['queued', 'running']
const FINISHED = ['succeeded', 'partial_failed', 'failed', 'cancelled']
const PROVIDERS = [
  'cloro',
  'doubao_api',
  'deepseek_api',
  'packy_qwen',
  'packy_glm',
  'packy_kimi',
  'packy_yuanbao',
  'app_collector',
  'web_collector',
  'domestic_collector',
]
const OUTCOMES = [
  'pending',
  'overdue',
  'skipped',
  'running',
  'succeeded',
  'partial_failed',
  'failed',
  'not_collected',
  'completed',
]
const OUTCOME_KEYS = {
  pending: 'pending',
  overdue: 'overdue',
  skipped: 'skipped',
  running: 'running',
  succeeded: 'succeeded',
  partial_failed: 'partialFailed',
  failed: 'failed',
  not_collected: 'notCollected',
  completed: 'completed',
}
const KINDS = ['daily', 'domestic', 'app', 'web', 'custom']
const VARIANT_KIND = {
  main: 'daily',
  domestic: 'domestic',
  night: 'daily',
  app: 'app',
  app_evening: 'app',
  web: 'web',
  custom: 'custom',
}
const VARIANT_NAME = {
  main: 'jogeoai:auto-prompt-monitoring:v1',
  domestic: 'jogeoai:auto-prompt-monitoring:domestic:v1',
  night: 'jogeoai:auto-prompt-monitoring:night:v1',
  app: 'jogeoai:auto-prompt-monitoring:app:v1',
  app_evening: 'jogeoai:auto-prompt-monitoring:app-evening:v1',
  web: 'jogeoai:auto-prompt-monitoring:web:v1',
}

const failModes = new Set(
  (process.env.MONITORING_FIXTURE_FAIL || '')
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean),
)

// ---------- 租户与品牌 ----------

const pad = (value, length = 12) => String(value).padStart(length, '0')
const tenantGuid = (n) => `7b0f0000-0000-4000-8000-${pad(n)}`
const siteGuid = (n) => `7b0f5000-0000-4000-8000-${pad(n)}`
function tenant(n, name, status = 'active', system = false) {
  return {
    ref: { tenantId: tenantGuid(n), name, status, isSystemTenant: system },
    site: { siteId: siteGuid(n), name: `${name.replace(/（.*$/, '')}主品牌` },
  }
}
const T = {
  t1: tenant(1, '优联'),
  t2: tenant(2, '北辰传媒', 'frozen'),
  t3: tenant(3, '云帆科技'),
  t4: tenant(4, '瀚海咨询'),
  t5: tenant(5, '星火工作室'),
  t6: tenant(6, '启明教育'),
  s1: tenant(901, 'Jogeo Free Check (system)', 'active', true),
  s2: tenant(902, 'Jogeo Web Verification (system)', 'active', true),
  s3: tenant(903, 'Jogeo Public Rankings (system)', 'active', true),
}
T.t1.site.name = '优联科技'
T.t3.site.name = '云帆智能'
const FILLERS = Array.from({ length: 60 }, (_, index) =>
  tenant(100 + index, `填充团队 ${String(index + 1).padStart(2, '0')}`),
)
const REGULAR = [T.t1, T.t2, T.t3, T.t4, T.t5, T.t6]
const SYSTEM = [T.s1, T.s2, T.s3]

// ---------- 通用 ----------

const ok = (body) => ({ status: 200, body })
const fail = (status, code, message) => ({ status, body: { error: { code, message } } })
const invalid = (message) => fail(400, 'INVALID_QUERY', message)
/** 框架绑定失败：不带业务错误码的默认 400。 */
const bindingError = (name) => ({
  status: 400,
  body: {
    title: 'One or more validation errors occurred.',
    status: 400,
    errors: { [name]: [`The value is not valid for ${name}.`] },
  },
})
const iso = (ms) => new Date(ms).toISOString()
const dayFormat = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Shanghai' })
const beijingDate = (ms) => dayFormat.format(ms)
const dayStart = (date) => Date.parse(`${date}T00:00:00+08:00`)

/** 读取查询参数；返回 { value } 或 { error }。 */
function readBool(url, name) {
  const raw = url.searchParams.get(name)
  if (raw === null || raw === '') return { value: false }
  if (/^true$/i.test(raw)) return { value: true }
  if (/^false$/i.test(raw)) return { value: false }
  return { error: bindingError(name) }
}
function readGuid(url, name) {
  const raw = url.searchParams.get(name)
  if (raw === null || raw === '') return { value: null }
  return GUID.test(raw) ? { value: raw.toLowerCase() } : { error: bindingError(name) }
}
function readInt(url, name) {
  const raw = url.searchParams.get(name)
  if (raw === null || raw === '') return { value: null }
  return /^-?\d+$/.test(raw) ? { value: Number(raw) } : { error: bindingError(name) }
}
function readPage(url) {
  const limit = readInt(url, 'limit')
  if (limit.error) return limit
  if (limit.value !== null && (limit.value < 1 || limit.value > MAX_LIMIT))
    return { error: fail(400, 'INVALID_LIMIT', 'limit 必须在 1–100 之间。') }
  const raw = url.searchParams.get('cursor')
  let offset = 0
  if (raw) {
    try {
      const parsed = JSON.parse(Buffer.from(raw, 'base64url').toString())
      if (!Number.isInteger(parsed.o) || parsed.o < 0) throw new Error('bad')
      offset = parsed.o
    } catch {
      return { error: fail(400, 'INVALID_CURSOR', '游标无效，请从第一页重新加载。') }
    }
  }
  return { value: { limit: limit.value ?? DEFAULT_LIMIT, offset } }
}
function page(rows, { limit, offset }) {
  const items = rows.slice(offset, offset + limit)
  const next = offset + limit < rows.length
  return {
    items,
    nextCursor: next
      ? Buffer.from(JSON.stringify({ o: offset + limit })).toString('base64url')
      : null,
  }
}
// 检测上的 Provider → 渠道：网页端采集与桌面网页采集都属于 web。
const channelOf = (provider) =>
  provider === 'app_collector'
    ? 'app'
    : provider === 'web_collector' || provider === 'domestic_collector'
      ? 'web'
      : 'api'

// ---------- 概览 ----------

const LIVE_BASE = [
  ['cloro', 'chatgpt', 12, 3, 4 * MINUTE],
  ['cloro', 'gemini', 0, 2, null],
  ['app_collector', 'kimi', 3, 0, 6 * MINUTE], // 只有实时数据：窗口里没有这个渠道，合并后成功率为空
  ['app_collector', 'doubao', 37, 2, 2 * DAY + 3 * HOUR],
  ['app_collector', 'qwen', 8, 0, 20 * HOUR],
  ['web_collector', 'deepseek', 4, 1, 25 * MINUTE],
  ['web_collector', 'ernie', 2, 0, 15 * MINUTE],
  ['domestic_collector', 'doubao', 5, 1, 50 * MINUTE],
]
const LIVE_SYSTEM = [
  ['cloro', 'chatgpt', 2, 0, 9 * MINUTE],
  ['domestic_collector', 'kimi', 1, 0, 30 * MINUTE],
]
// [provider, engine, completed, failed, notCollected, collectorFailedTasks, backupTasks]
const WINDOW_BASE = [
  ['cloro', 'chatgpt', 120, 6, 0, null],
  ['cloro', 'gemini', 64, 0, 0, null],
  ['doubao_api', 'doubao', 88, 3, 0, null],
  ['deepseek_api', 'deepseek', 40, 12, 0, null],
  ['app_collector', 'doubao', 55, 2, 9, null, 0],
  ['app_collector', 'qwen', 12, 0, 4, null, 16], // 千问以网页端为主：App 上的都是备用补采
  ['web_collector', 'deepseek', 9, 0, 2, null, 11], // 网页端采集：终态失败计入未采集，没有「失败的采集任务」
  ['web_collector', 'ernie', 3, 0, 0, null, 0],
  ['domestic_collector', 'doubao', 0, 0, 0, 4], // 只有采集任务失败：成功率为空
  ['domestic_collector', 'kimi', 7, 0, 0, 1],
]
const WINDOW_SYSTEM = [['cloro', 'chatgpt', 5, 1, 0, null]]
// [code, category, provider, count]：与 WINDOW_BASE 的失败、未采集逐条相加相等。
const REASONS_BASE = [
  ['PROVIDER_TIMEOUT', 'failed', 'cloro', 4],
  ['PROVIDER_TIMEOUT', 'failed', 'deepseek_api', 6],
  ['RATE_LIMITED', 'failed', 'deepseek_api', 6],
  ['UNKNOWN', 'failed', 'doubao_api', 3],
  ['CLORO_UPSTREAM_ERROR', 'failed', 'cloro', 2],
  ['APP_SESSION_LOST', 'failed', 'app_collector', 2],
  ['APP_NOT_COLLECTED_CITATIONS', 'not_collected', 'app_collector', 6],
  ['APP_DEADLINE_EXCEEDED', 'not_collected', 'app_collector', 7],
  ['APP_DEADLINE_EXCEEDED', 'not_collected', 'web_collector', 2],
]
const REASONS_SYSTEM = [['CLORO_UPSTREAM_ERROR', 'failed', 'cloro', 1]]
const WINDOW_FACTOR = { today: 1, '24h': 2, '7d': 9 }
/** 按「平台 + 渠道」汇总的行 → platforms[]。 */
function byPlatform(rows) {
  const platforms = new Map()
  for (const { platformKey, ...channel } of rows) {
    const entry = platforms.get(platformKey) ?? { platformKey, channels: [] }
    entry.channels.push(channel)
    platforms.set(platformKey, entry)
  }
  return [...platforms.values()]
}
const rate = (completed, failed, notCollected) => {
  const denominator = completed + failed + notCollected
  return denominator > 0 ? Math.round((completed / denominator) * 10000) / 10000 : null
}

function liveView(now, includeSystem) {
  // 每 15 秒变化一次的小扰动：看得出轮询在刷新。
  const tick = Math.floor(now / 15_000) % 3
  const rows = new Map()
  for (const [provider, engine, queued, running, age] of [
    ...LIVE_BASE,
    ...(includeSystem ? LIVE_SYSTEM : []),
  ]) {
    const channel = channelOf(provider)
    const key = `${engine}|${channel}`
    const row = rows.get(key) ?? {
      platformKey: engine,
      channel,
      queued: 0,
      running: 0,
      oldestQueuedAt: null,
    }
    row.queued += queued + (provider === 'cloro' && engine === 'chatgpt' ? tick : 0)
    row.running += running
    if (age !== null) {
      const at = iso(now - age)
      if (!row.oldestQueuedAt || at < row.oldestQueuedAt) row.oldestQueuedAt = at
    }
    rows.set(key, row)
  }
  const groups = [...rows.values()].filter((row) => row.queued || row.running)
  const oldest =
    groups
      .map((row) => row.oldestQueuedAt)
      .filter(Boolean)
      .sort()[0] ?? null
  return {
    asOf: iso(now),
    queued: groups.reduce((sum, row) => sum + row.queued, 0),
    running: groups.reduce((sum, row) => sum + row.running, 0),
    analyzingMentions: 14 + tick,
    analyzingReputation: 6,
    activeRuns: includeSystem ? 20 : 18,
    activeTenants: includeSystem ? 7 : 5,
    oldestQueuedAt: oldest,
    platforms: byPlatform(groups),
  }
}

function windowRange(window, now) {
  if (window === '24h') return [now - DAY, now]
  if (window === '7d') return [now - 7 * DAY, now]
  const start = dayStart(beijingDate(now))
  return [start, start + DAY]
}

function windowView(window, now, includeSystem) {
  const factor = WINDOW_FACTOR[window]
  const rows = new Map()
  for (const [provider, engine, completed, failed, notCollected, collector, backup = 0] of [
    ...WINDOW_BASE,
    ...(includeSystem ? WINDOW_SYSTEM : []),
  ]) {
    const channel = channelOf(provider)
    const key = `${engine}|${channel}`
    const row = rows.get(key) ?? {
      platformKey: engine,
      channel,
      completed: 0,
      failed: 0,
      notCollected: 0,
      successRate: null,
      collectorFailedTasks: channel === 'web' ? 0 : null,
      backupTasks: 0,
    }
    row.completed += completed * factor
    row.failed += failed * factor
    row.notCollected += notCollected * factor
    row.backupTasks += backup * factor
    if (collector !== null) row.collectorFailedTasks += collector * factor
    rows.set(key, row)
  }
  const groups = [...rows.values()]
  for (const row of groups) row.successRate = rate(row.completed, row.failed, row.notCollected)
  const sum = (key) => groups.reduce((total, row) => total + (row[key] ?? 0), 0)
  const reasons = new Map()
  for (const [code, category, provider, count] of [
    ...REASONS_BASE,
    ...(includeSystem ? REASONS_SYSTEM : []),
  ]) {
    const key = `${code}|${category}`
    const reason = reasons.get(key) ?? { code, category, count: 0, providers: [] }
    reason.count += count * factor
    if (!reason.providers.includes(provider)) reason.providers.push(provider)
    reasons.set(key, reason)
  }
  const failureReasons = [...reasons.values()]
    .map((reason) => ({ ...reason, providers: [...reason.providers].sort() }))
    .sort((a, b) => b.count - a.count || (a.code < b.code ? -1 : a.code > b.code ? 1 : 0))
    .slice(0, 10)
  const [from, to] = windowRange(window, now)
  const completed = sum('completed')
  const failed = sum('failed')
  const notCollected = sum('notCollected')
  return {
    window,
    from: iso(from),
    to: iso(to),
    asOf: iso(now),
    completed,
    failed,
    notCollected,
    successRate: rate(completed, failed, notCollected),
    collectorFailedTasks: sum('collectorFailedTasks'),
    platforms: byPlatform(groups),
    failureReasons,
  }
}

function overview(url) {
  const window = url.searchParams.get('window') || 'today'
  const part = url.searchParams.get('part') || 'all'
  const system = readBool(url, 'includeSystemTenants')
  if (system.error) return system.error
  if (!(window in WINDOW_FACTOR)) return invalid('window 只能是 today、24h 或 7d。')
  if (part !== 'all' && part !== 'live') return invalid('part 只能是 all 或 live。')
  if (part === 'live' && failModes.has('live'))
    return fail(500, 'INTERNAL_ERROR', '夹具模拟：实时部分查询失败。')
  const now = Date.now()
  return ok({
    generatedAt: iso(now),
    includeSystemTenants: system.value,
    live: liveView(now, system.value),
    window: part === 'live' ? null : windowView(window, now, system.value),
  })
}

// ---------- 轮次 ----------

let runCache = null
function seedRuns() {
  const now = Date.now()
  if (runCache && now - runCache.at < 10 * MINUTE) return runCache.runs
  // [轮次目标的 Provider, 平台, 检测实际用到的渠道, 备用补采任务数]
  const runShapes = [
    [['cloro'], ['chatgpt', 'gemini'], ['api'], 0],
    [['domestic_platform'], ['doubao', 'deepseek'], ['app', 'web'], 3],
    [['domestic_platform'], ['qwen', 'kimi', 'ernie'], ['web'], 0],
    [['app_collector'], ['doubao'], ['app'], 0],
    [['web_collector'], ['deepseek'], ['web'], 0],
    [['domestic_collector'], ['doubao'], ['web'], 0],
    [['doubao_api', 'deepseek_api'], ['doubao', 'deepseek'], ['api'], 0],
  ]
  const finishedPattern = [
    'succeeded',
    'succeeded',
    'partial_failed',
    'failed',
    'succeeded',
    'cancelled',
  ]
  const errorCodes = [
    'PROVIDER_TIMEOUT',
    'RATE_LIMITED',
    null,
    'APP_DEADLINE_EXCEEDED',
    'CAPTCHA_REQUIRED',
  ]
  const runs = []
  for (let index = 0; index < 80; index++) {
    const owner = index % 13 === 7 ? SYSTEM[index % 3] : REGULAR[index % REGULAR.length]
    const [providers, engines, channels, backupTasks] = runShapes[index % runShapes.length]
    // 国内平台（含历史 App / 网页端计划）的检测截止未采到时为已取消。
    const cancellable = /^(domestic_platform|app_collector|web_collector)$/.test(providers[0])
    const createdAt = now - (index < 4 ? index * 3 * MINUTE : index * 23 * MINUTE)
    const active = index < 10
    let status = active
      ? index % 3 === 0
        ? 'queued'
        : 'running'
      : finishedPattern[index % finishedPattern.length]
    if (!cancellable && status === 'cancelled') status = 'failed'
    if (cancellable && !active && index % 4 === 2) status = 'cancelled'
    const total = 4 + (index % 9)
    let succeeded = total
    let failed = 0
    let notCollected = 0
    if (status === 'partial_failed') {
      failed = 1 + (index % 2)
      notCollected = cancellable ? 1 : 0
      succeeded = total - failed - notCollected
    } else if (status === 'failed') {
      failed = total
      succeeded = 0
    } else if (status === 'cancelled') {
      notCollected = total
      succeeded = 0
    } else if (active) {
      succeeded = Math.floor(total / 3)
      failed = providers[0] === 'domestic_collector' ? 1 : 0
    }
    const open = Math.max(0, total - succeeded - failed - notCollected)
    const durationSeconds = active
      ? Math.floor((now - createdAt) / 1000)
      : 300 + ((index * 137) % 3000)
    runs.push({
      runId: `a0000000-0000-4000-8000-${pad(index + 1)}`,
      tenant: owner.ref,
      site: owner.site,
      providers,
      engines,
      channels,
      backupTasks,
      fromSchedule: index % 4 !== 1,
      status,
      checks: { total, succeeded, failed, notCollected, open },
      createdAt: iso(createdAt),
      startedAt: status === 'queued' ? null : iso(createdAt + 20_000),
      completedAt: active ? null : iso(createdAt + durationSeconds * 1000),
      durationSeconds,
      failureRate:
        active || total === 0 ? null : Math.round(((total - succeeded) / total) * 10000) / 10000,
      topErrorCode:
        failed + notCollected > 0
          ? cancellable && notCollected
            ? 'APP_NOT_COLLECTED_CITATIONS'
            : (errorCodes[index % errorCodes.length] ?? 'UNKNOWN')
          : null,
    })
  }
  // 2 天前创建、仍在进行的国内平台轮次（state=active 不设时间范围时才看得到）。
  runs.push({
    runId: `a0000000-0000-4000-8000-${pad(999)}`,
    tenant: T.t1.ref,
    site: T.t1.site,
    providers: ['domestic_platform'],
    engines: ['doubao', 'zhipu_qingyan'],
    channels: ['app'],
    backupTasks: 0,
    fromSchedule: true,
    status: 'running',
    checks: { total: 30, succeeded: 18, failed: 0, notCollected: 0, open: 12 },
    createdAt: iso(now - 2 * DAY - 2 * HOUR),
    startedAt: iso(now - 2 * DAY - 2 * HOUR + 60_000),
    completedAt: null,
    durationSeconds: Math.floor((2 * DAY + 2 * HOUR) / 1000),
    failureRate: null,
    topErrorCode: null,
  })
  runs.sort((a, b) =>
    a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : a.runId < b.runId ? 1 : -1,
  )
  runCache = { at: now, runs }
  return runs
}

function listRuns(url) {
  const pageParams = readPage(url)
  if (pageParams.error) return pageParams.error
  const system = readBool(url, 'includeSystemTenants')
  if (system.error) return system.error
  const tenantId = readGuid(url, 'tenantId')
  if (tenantId.error) return tenantId.error
  const siteId = readGuid(url, 'siteId')
  if (siteId.error) return siteId.error
  const backupOnly = readBool(url, 'backupOnly')
  if (backupOnly.error) return backupOnly.error
  const stuck = readInt(url, 'stuckMinutes')
  if (stuck.error) return stuck.error
  const rateRaw = url.searchParams.get('minFailureRate')
  let minRate = null
  if (rateRaw !== null && rateRaw !== '') {
    if (!/^-?\d+(\.\d+)?$/.test(rateRaw)) return bindingError('minFailureRate')
    minRate = Number(rateRaw)
  }
  const times = {}
  for (const name of ['from', 'to']) {
    const raw = url.searchParams.get(name)
    if (raw === null || raw === '') continue
    const time = Date.parse(raw)
    if (Number.isNaN(time)) return bindingError(name)
    times[name] = time
  }
  const state = (url.searchParams.get('state') || 'active').trim().toLowerCase()
  if (!['active', 'finished', 'all'].includes(state))
    return invalid('state 只能是 active、finished 或 all。')
  const statuses = url.searchParams.getAll('status').map((value) => value.trim().toLowerCase())
  if (statuses.some((value) => !RUN_STATUSES.includes(value))) return invalid('status 取值不认识。')
  const providerRaw = url.searchParams.get('provider')
  const provider = providerRaw ? providerRaw.trim().toLowerCase() : null
  if (provider && !PROVIDERS.includes(provider)) return invalid('provider 取值不认识。')
  const platform = url.searchParams.get('platform')?.trim().toLowerCase() || null
  const channel = url.searchParams.get('channel')?.trim().toLowerCase() || null
  if (channel && !['api', 'app', 'web'].includes(channel))
    return invalid('channel 只能是 api、app 或 web。')
  if (minRate !== null && (minRate < 0 || minRate > 1))
    return invalid('minFailureRate 必须在 0–1 之间。')
  if (minRate !== null && state === 'active')
    return invalid('minFailureRate 只对已结束的轮次，不能与 state=active 同传。')
  if (stuck.value !== null && (stuck.value < 1 || stuck.value > 14_400))
    return invalid('stuckMinutes 必须在 1–14400 之间。')
  if (stuck.value !== null && state === 'finished')
    return invalid('stuckMinutes 只对进行中的轮次，不能与 state=finished 同传。')
  if (stuck.value !== null && minRate !== null)
    return invalid('minFailureRate 与 stuckMinutes 不能同传。')
  const now = Date.now()
  let from = times.from ?? null
  let to = times.to ?? null
  if (from !== null && to === null) to = Math.min(from + DAY, now)
  else if (to !== null && from === null) from = to - DAY
  else if (from === null && to === null && state !== 'active') {
    from = now - DAY
    to = now
  }
  if (from !== null && to !== null && (from >= to || to - from > 7 * DAY))
    return invalid('时间范围不合法：from 必须早于 to，跨度不超过 7 天。')

  let allowed = state === 'active' ? ACTIVE : state === 'finished' ? FINISHED : RUN_STATUSES
  if (statuses.length) allowed = allowed.filter((value) => statuses.includes(value))
  if (minRate !== null) allowed = allowed.filter((value) => FINISHED.includes(value))
  if (stuck.value !== null) allowed = allowed.filter((value) => ACTIVE.includes(value))
  const rows = seedRuns().filter((run) => {
    const created = Date.parse(run.createdAt)
    if (!allowed.includes(run.status)) return false
    if (tenantId.value) {
      if (run.tenant.tenantId !== tenantId.value) return false
    } else if (!system.value && run.tenant.isSystemTenant) return false
    if (siteId.value && run.site.siteId !== siteId.value) return false
    if (provider && !run.providers.includes(provider)) return false
    if (platform && !run.engines.includes(platform)) return false
    if (channel && !run.channels.includes(channel)) return false
    if (backupOnly.value && !run.backupTasks) return false
    if (from !== null && (created < from || created >= to)) return false
    if (minRate !== null) {
      const total = run.checks.total
      if (total <= 0 || (total - run.checks.succeeded) / total < minRate) return false
    }
    if (stuck.value !== null && created > now - stuck.value * MINUTE) return false
    return true
  })
  const view = page(rows, pageParams.value)
  return ok({ ...view, items: view.items.map(({ engines: _engines, ...run }) => run) })
}

// ---------- 计划时隙 ----------

const scheduleGuid = (tenantN, variantIndex) =>
  `5c4ed000-0000-4000-8000-${pad(tenantN * 10 + variantIndex)}`
const VARIANT_INDEX = {
  main: 1,
  night: 2,
  app: 3,
  app_evening: 4,
  custom: 5,
  web: 6,
  domestic: 7,
}
const CUSTOM_NAME = '周报竞品复核'
function schedule(owner, variant) {
  const n = Number(owner.ref.tenantId.slice(-12))
  return {
    scheduleId: scheduleGuid(n, VARIANT_INDEX[variant]),
    name: VARIANT_NAME[variant] ?? CUSTOM_NAME,
    kind: VARIANT_KIND[variant],
    variant,
  }
}

// [owner, variant, minuteOfDay, spec]；spec.run 为关联轮次状态；relative 为「今天」时距现在的分钟数（pending / overdue）。
const SLOT_SPECS = [
  [T.t1, 'main', 541, { status: 'completed', run: 'succeeded' }],
  [T.t1, 'night', 5, { status: 'completed', run: 'succeeded' }],
  [T.t1, 'app', 551, { status: 'completed', run: 'running' }],
  [T.t1, 'domestic', 541, { status: 'completed', run: 'running' }],
  [T.t1, 'domestic', 820, { status: 'pending', instant: true, relative: 5 }],
  [T.t1, 'custom', 600, { status: 'skipped', skip: 'SCHEDULE_DISABLED', message: '计划已暂停。' }],
  [T.t1, 'web', 541, { status: 'completed', run: 'succeeded' }],
  // 切换到国内平台计划时，旧计划还没处理的时隙。
  [T.t2, 'web', 541, { status: 'skipped', skip: 'PLAN_RETIRED', message: '计划已退役。' }],
  [
    T.t3,
    'domestic',
    541,
    {
      status: 'completed',
      run: 'partial_failed',
      note: 'CREDIT_PARTIAL',
      noteMessage: '其余 20 条积分不足。',
    },
  ],
  [
    T.t5,
    'domestic',
    541,
    { status: 'skipped', skip: 'CREDIT_INSUFFICIENT', message: '积分不足。' },
  ],
  [T.t2, 'main', 541, { status: 'skipped', skip: 'TENANT_FROZEN', message: '团队已被后台冻结。' }],
  [T.t2, 'night', 5, { status: 'skipped', skip: 'TENANT_FROZEN', message: '团队已被后台冻结。' }],
  [T.t3, 'main', 541, { status: 'completed', run: 'partial_failed' }],
  [T.t3, 'night', 5, { status: 'skipped', skip: 'INITIAL_RUN_ALREADY_EXECUTED' }],
  [T.t3, 'app_evening', 1271, { status: 'completed', run: 'cancelled' }],
  [T.t3, 'custom', 660, { status: 'completed', run: 'failed' }],
  [
    T.t4,
    'main',
    541,
    { status: 'skipped', skip: 'MONITORING_NOT_DUE', message: '本周期没有到期的问题与模型。' },
  ],
  [T.t4, 'night', 5, { status: 'skipped', skip: 'MONITORING_ALREADY_COLLECTED' }],
  [
    T.t4,
    'app',
    551,
    { status: 'skipped', skip: 'APP_CHANNEL_NOT_OPEN', message: '租户不在 App 开放名单内。' },
  ],
  [
    T.t4,
    'app_evening',
    1271,
    { status: 'skipped', skip: 'SOME_NEW_CODE_2027', message: '以后新增的原因码。' },
  ],
  [T.t5, 'main', 541, { status: 'skipped', skip: 'CREDIT_INSUFFICIENT', message: '积分不足。' }],
  [
    T.t5,
    'night',
    5,
    { status: 'skipped', skip: 'CLORO_KEY_POOL_EXHAUSTED', message: 'Cloro key 池耗尽。' },
  ],
  [
    T.t5,
    'app',
    551,
    {
      status: 'skipped',
      skip: 'MONITORING_SELECTION_EMPTY',
      message: '选不出任何问题与模型的组合。',
    },
  ],
  [T.t5, 'custom', 700, { status: 'skipped', skip: null }],
  [
    T.t6,
    'main',
    541,
    {
      status: 'completed',
      note: 'CHANNEL_TARGETS_SKIPPED',
      noteMessage: '部分目标因渠道开关被跳过，本时隙没有创建轮次。',
      missed: 2,
    },
  ],
  [T.t6, 'custom', 780, { status: 'pending', relative: 40 }],
  [
    T.t6,
    'app',
    551,
    {
      status: 'completed',
      run: 'succeeded',
      note: 'APP_SELECTION_TRIMMED',
      noteMessage: 'App 选择超过容量，已裁剪。',
    },
  ],
  // completed 时隙上的说明码与跳过码同名：skipCode=CREDIT_INSUFFICIENT 不应匹配它。
  [
    T.t6,
    'custom',
    720,
    {
      status: 'completed',
      run: 'succeeded',
      note: 'CREDIT_INSUFFICIENT',
      noteMessage: '部分目标因积分不足未创建。',
    },
  ],
  [T.s1, 'main', 541, { status: 'completed', run: 'succeeded' }],
  [
    T.s2,
    'main',
    541,
    { status: 'skipped', skip: 'MONITORING_ACTIVATION_PENDING', message: '首轮尚未完成。' },
  ],
  [T.s3, 'night', 5, { status: 'completed', run: 'failed' }],
]

function outcomeOf(slot, now) {
  if (slot.status === 'pending')
    return Date.parse(slot.createdAt) <= now - 15 * MINUTE ? 'overdue' : 'pending'
  if (slot.status === 'skipped') return 'skipped'
  if (!slot.run) return 'completed'
  if (ACTIVE.includes(slot.run.status)) return 'running'
  if (slot.run.status === 'cancelled') return 'not_collected'
  return ['succeeded', 'partial_failed', 'failed'].includes(slot.run.status)
    ? slot.run.status
    : 'completed'
}
const isProblem = (slot, outcome) =>
  ['overdue', 'failed', 'partial_failed', 'not_collected'].includes(outcome) ||
  (slot.status === 'skipped' && !NORMAL_SKIP_CODES.has(slot.skipCode ?? ''))

/** 已退役的计划：只在历史日期出现。 */
const RETIRED_VARIANTS = new Set(['night', 'app', 'app_evening', 'web'])
function slotsFor(date, now) {
  const start = dayStart(date)
  const today = date === beijingDate(now)
  const specs = SLOT_SPECS.filter(([, variant]) => !today || !RETIRED_VARIANTS.has(variant))
  FILLERS.forEach((owner) => {
    specs.push([owner, 'main', 541, { status: 'completed', run: 'succeeded' }])
    if (!today)
      specs.push([
        owner,
        'night',
        5,
        { status: 'skipped', skip: 'CREDIT_INSUFFICIENT', message: '积分不足。' },
      ])
  })
  const digits = date.replaceAll('-', '')
  const slots = specs.map(([owner, variant, minute, spec], index) => {
    let created = start + minute * MINUTE + (index % 7) * 1000
    if (today && spec.relative !== undefined) created = now - spec.relative * MINUTE
    else if (today) created = Math.min(created, now - (20 + index) * MINUTE)
    const local = new Date(created + 8 * HOUR)
    const key = `${digits}T${String(local.getUTCHours()).padStart(2, '0')}${String(local.getUTCMinutes()).padStart(2, '0')}`
    const total = 6 + (index % 5)
    const runStatus = spec.run
    const slot = {
      slotId: `${digits}-0000-4000-8000-${pad(index + 1)}`,
      tenant: owner.ref,
      site: owner.site,
      schedule: schedule(owner, variant),
      localSlotKey: spec.instant ? `${key}-instant` : key,
      timeZone: 'Asia/Shanghai',
      instant: Boolean(spec.instant),
      createdAt: iso(created),
      status: spec.status,
      outcome: '',
      problem: false,
      skipCode: spec.status === 'skipped' ? (spec.skip ?? null) : null,
      skipMessage: spec.status === 'skipped' ? (spec.message ?? null) : null,
      noteCode: spec.note ?? null,
      noteMessage: spec.noteMessage ?? null,
      missedSlots: spec.missed ?? 0,
      run: runStatus
        ? {
            runId: `b${digits.slice(1)}-0000-4000-8000-${pad(index + 1)}`,
            status: runStatus,
            checks: {
              total,
              succeeded:
                runStatus === 'succeeded'
                  ? total
                  : runStatus === 'partial_failed'
                    ? total - 2
                    : runStatus === 'running'
                      ? 2
                      : 0,
              failed: runStatus === 'failed' ? total : runStatus === 'partial_failed' ? 2 : 0,
            },
          }
        : null,
    }
    slot.outcome = outcomeOf(slot, now)
    slot.problem = isProblem(slot, slot.outcome)
    return slot
  })
  return slots.sort((a, b) =>
    a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : a.slotId < b.slotId ? 1 : -1,
  )
}

// 逾期计划：[owner, variant, 逾期分钟]
const OVERDUE_SPECS = [
  [T.t3, 'custom', 125],
  [T.t6, 'main', 40],
  [FILLERS[0], 'domestic', 25],
  [T.s2, 'main', 90],
]
function overdueRows(now, includeSystem, tenantId = null) {
  return OVERDUE_SPECS.filter(([owner]) =>
    tenantId ? owner.ref.tenantId === tenantId : includeSystem || !owner.ref.isSystemTenant,
  )
    .map(([owner, variant, minutes]) => ({
      ...schedule(owner, variant),
      tenant: owner.ref,
      site: owner.site,
      nextSlotAt: iso(now - minutes * MINUTE),
      overdueSeconds: minutes * 60,
      timeZone: 'Asia/Shanghai',
    }))
    .sort((a, b) => (a.nextSlotAt < b.nextSlotAt ? -1 : a.nextSlotAt > b.nextSlotAt ? 1 : 0))
}

function summaryOf(slots, now, includeSystem) {
  const scoped = slots.filter((slot) => includeSystem || !slot.tenant.isSystemTenant)
  const byKind = KINDS.map((kind) => {
    const rows = scoped.filter((slot) => slot.schedule.kind === kind)
    const outcomes = Object.fromEntries(OUTCOMES.map((outcome) => [OUTCOME_KEYS[outcome], 0]))
    for (const slot of rows) outcomes[OUTCOME_KEYS[slot.outcome]]++
    return {
      kind,
      total: rows.length,
      problem: rows.filter((slot) => slot.problem).length,
      outcomes,
    }
  })
  const reasons = new Map()
  for (const slot of scoped.filter((item) => item.status === 'skipped')) {
    const code = slot.skipCode || 'UNKNOWN'
    const reason = reasons.get(code) ?? {
      code,
      count: 0,
      tenants: new Set(),
      normal: NORMAL_SKIP_CODES.has(code),
    }
    reason.count++
    reason.tenants.add(slot.tenant.tenantId)
    reasons.set(code, reason)
  }
  const skipReasons = [...reasons.values()]
    .map((reason) => ({ ...reason, tenants: reason.tenants.size }))
    .sort((a, b) => b.count - a.count || (a.code < b.code ? -1 : a.code > b.code ? 1 : 0))
  const problems = new Map()
  for (const slot of scoped.filter((item) => item.problem)) {
    const entry = problems.get(slot.tenant.tenantId) ?? {
      tenant: slot.tenant,
      problemSlots: 0,
      reasons: new Map(),
    }
    entry.problemSlots++
    const reason = slot.status === 'skipped' ? slot.skipCode || 'UNKNOWN' : slot.outcome
    entry.reasons.set(reason, (entry.reasons.get(reason) ?? 0) + 1)
    problems.set(slot.tenant.tenantId, entry)
  }
  const problemTenants = [...problems.values()]
    .map((entry) => ({
      tenant: entry.tenant,
      problemSlots: entry.problemSlots,
      topReason: [...entry.reasons.entries()].sort(
        (a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0),
      )[0][0],
    }))
    .sort(
      (a, b) =>
        b.problemSlots - a.problemSlots ||
        a.tenant.name.localeCompare(b.tenant.name) ||
        (a.tenant.tenantId < b.tenant.tenantId ? -1 : 1),
    )
  return {
    byKind,
    skipReasons,
    problemTenants: problemTenants.slice(0, 50),
    problemTenantCount: problemTenants.length,
    overdueSchedules: overdueRows(now, includeSystem).length,
  }
}

function listSlots(url) {
  const pageParams = readPage(url)
  if (pageParams.error) return pageParams.error
  const system = readBool(url, 'includeSystemTenants')
  if (system.error) return system.error
  const problemOnly = readBool(url, 'problemOnly')
  if (problemOnly.error) return problemOnly.error
  const tenantId = readGuid(url, 'tenantId')
  if (tenantId.error) return tenantId.error
  const siteId = readGuid(url, 'siteId')
  if (siteId.error) return siteId.error
  const now = Date.now()
  const today = beijingDate(now)
  const date = url.searchParams.get('date') || today
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
    Number.isNaN(dayStart(date)) ||
    beijingDate(dayStart(date)) !== date
  )
    return invalid('date 必须是 yyyy-MM-dd。')
  if (dayStart(date) > dayStart(today)) return invalid('date 不能晚于今天。')
  if (dayStart(date) < dayStart(today) - 30 * DAY) return invalid('date 最早是 30 天前。')
  const kindRaw = url.searchParams.get('kind')
  const kind = kindRaw ? kindRaw.trim().toLowerCase() : null
  if (kind && !KINDS.includes(kind))
    return invalid('kind 只能是 daily、domestic、app、web 或 custom。')
  const outcomes = url.searchParams.getAll('outcome').map((value) => value.trim().toLowerCase())
  if (outcomes.some((value) => !OUTCOMES.includes(value))) return invalid('outcome 取值不认识。')
  const skipCode = url.searchParams.get('skipCode')
  if (skipCode !== null && (skipCode.length < 1 || skipCode.length > 64))
    return invalid('skipCode 长度必须在 1–64 之间。')
  const slots = slotsFor(date, now)
  const rows = slots.filter((slot) => {
    if (tenantId.value) {
      if (slot.tenant.tenantId !== tenantId.value) return false
    } else if (!system.value && slot.tenant.isSystemTenant) return false
    if (siteId.value && slot.site.siteId !== siteId.value) return false
    if (kind && slot.schedule.kind !== kind) return false
    if (outcomes.length && !outcomes.includes(slot.outcome)) return false
    if (skipCode && !(slot.status === 'skipped' && slot.skipCode === skipCode)) return false
    if (problemOnly.value && !slot.problem) return false
    return true
  })
  return ok({ date, summary: summaryOf(slots, now, system.value), ...page(rows, pageParams.value) })
}

function listOverdue(url) {
  const pageParams = readPage(url)
  if (pageParams.error) return pageParams.error
  const system = readBool(url, 'includeSystemTenants')
  if (system.error) return system.error
  const tenantId = readGuid(url, 'tenantId')
  if (tenantId.error) return tenantId.error
  const siteId = readGuid(url, 'siteId')
  if (siteId.error) return siteId.error
  const kindRaw = url.searchParams.get('kind')
  const kind = kindRaw ? kindRaw.trim().toLowerCase() : null
  if (kind && !KINDS.includes(kind))
    return invalid('kind 只能是 daily、domestic、app、web 或 custom。')
  const rows = overdueRows(Date.now(), system.value, tenantId.value).filter(
    (row) => (!kind || row.kind === kind) && (!siteId.value || row.site.siteId === siteId.value),
  )
  return ok(page(rows, pageParams.value))
}

// ---------- 顶部状态条的两个现有接口 ----------

function capacity() {
  if (failModes.has('capacity'))
    return fail(503, 'APP_CHANNEL_SCHEMA_NOT_MIGRATED', '夹具模拟：App 渠道迁移未部署。')
  const row = (code, channel, waiting, inProgress, weeklyCapacity, weeklyDemand, state = {}) => {
    const available = state.available ?? true
    return {
      platformKey: code,
      channel,
      paused: Boolean(state.pauseReason),
      pauseReason: state.pauseReason ?? null,
      capacity: {
        platform: code,
        available,
        activeBindings: available ? 3 : 0,
        expectedUncollected: Math.max(0, weeklyDemand - weeklyCapacity),
        measuredWeekly: available ? weeklyCapacity : null,
        medianTaskSeconds: available ? 96 : null,
        rateLimitWeekly: weeklyCapacity + 200,
        taskDurationSamples: available ? 42 : 0,
        weeklyCapacity,
        weeklyDemand,
      },
      queue: { platformCode: code, waiting, inProgress },
    }
  }
  return ok([
    row('doubao', 'app', 37, 2, 1800, 2100),
    row('doubao', 'web', 0, 0, 600, 0),
    row('deepseek', 'app', 0, 1, 900, 300),
    row('deepseek', 'web', 4, 1, 700, 0),
    row('qwen', 'web', 6, 1, 1200, 640),
    row('qwen', 'app', 8, 0, 900, 0, { pauseReason: 'challenge_required' }),
    row('ernie', 'web', 2, 0, 500, 150),
    row('ernie', 'app', 0, 0, 0, 0, { available: false }),
  ])
}
function pool(now) {
  if (failModes.has('pool'))
    return fail(503, 'CLORO_KEY_POOL_SCHEMA_NOT_MIGRATED', '夹具模拟：key 池迁移未部署。')
  return ok({
    totalKeys: 5,
    availableKeys: 2,
    coolingKeys: 1,
    exhaustedKeys: 1,
    invalidKeys: 1,
    status: 'low',
    knownCreditsRemaining: 1234.5,
    earliestCycleResetsAt: iso(now + 6 * DAY),
    nextAvailableAt: iso(now + 25 * MINUTE),
  })
}

// ---------- 全局补采（POST /admin/monitoring/backfill-today） ----------

// 品牌、团队与结果为虚构；第一次返回混合结果，换新键再查只剩当时还缺的，同一个键重试按重放返回（见 admin-backfill-fixture.mjs）。
const runGlobalBackfill = createBackfillSession(FIRST_PASS, 'd')
function globalBackfill(context) {
  // 权限先于其他校验（同后端）；之后缺键 / 键长度不符 400，原因超长 400。
  const keyFailure = idempotencyKeyFailure(context.idempotencyKey, true)
  if (keyFailure) return fail(400, keyFailure.code, keyFailure.message)
  const reason = context.body?.reason
  if (typeof reason === 'string' && reason.length > 500)
    return fail(400, 'INVALID_REASON', '操作原因不能超过 500 个字符。')
  if (failModes.has('backfill')) return fail(500, 'HTTP_500', '夹具模拟：全局补采失败。')
  return ok(runGlobalBackfill(context.idempotencyKey.trim()))
}

/**
 * 返回 { status, body }，不认识的路径返回 null 交给冒烟服务器继续处理。
 * context.isAdmin：会话是否为系统管理员（SUBSCRIPTION_FIXTURE_ADMIN=1）。
 */
export function handleAdminMonitoring(method, path, url, context) {
  const adminRequired = () => fail(403, 'ADMIN_REQUIRED', '需要系统管理员权限。')
  if (path === '/admin/collector-app/capacity' && method === 'GET')
    return context.isAdmin ? capacity() : adminRequired()
  if (path === '/providers/cloro/pool' && method === 'GET') {
    if (!failModes.has('pool') && process.env.MODEL_CONFIG_FIXTURE === '1') return null
    return context.isAdmin ? pool(Date.now()) : adminRequired()
  }
  if (path === '/admin/monitoring/backfill-today' && method === 'POST')
    return context.isAdmin ? globalBackfill(context) : adminRequired()
  const match = /^\/admin\/monitoring\/(overview|runs|schedule-slots|overdue-schedules)$/.exec(path)
  if (!match || method !== 'GET') return null
  if (!context.isAdmin) return adminRequired()
  switch (match[1]) {
    case 'overview':
      return overview(url)
    case 'runs':
      return listRuns(url)
    case 'schedule-slots':
      return listSlots(url)
    default:
      return listOverdue(url)
  }
}
