// 专用于 MODEL_CONFIG_FIXTURE=1 的内存预览。MODEL_FIXTURE_EMPTY=1 可模拟 12 个模型全部不可用。
// MODEL_FIXTURE_KEY_IN_USE=1 模拟归档冲突，MODEL_FIXTURE_TEST_FAIL=1 模拟 Provider 测试超时。
// 全系统显示开关：MODEL_FIXTURE_DISABLED=ernie,gemini 预置已禁用的模型（目录随之剔除），
// MODEL_FIXTURE_VISIBILITY_UNMIGRATED=1 模拟迁移 057 未执行（开关接口 503，其余照常）。
// 采集渠道开关（/admin/collection-channels）：MODEL_FIXTURE_CHANNELS_DISABLED=api,app,web 预置已关闭的渠道
// （目录随之剔除国内 API / App / 网页端目标，Cloro 与旧桌面网页不受影响），MODEL_FIXTURE_CHANNELS_UNMIGRATED=1 模拟迁移 060 未执行，
// MODEL_FIXTURE_WEB_UNMIGRATED=1 模拟迁移 091 未执行（不返回网页采集行）。
// 采集方式（/admin/platform-routes）：7 个国内平台的主备设置、指标与引用判定明细，初始设置同父 PRD 5.1；渠道可用性随上面的开关变化。
// MODEL_FIXTURE_ROUTES_UNMIGRATED=1 模拟迁移 093 未执行；MODEL_FIXTURE_ROUTES_FAIL=list,metrics,checks 让对应读取返回 500；
// MODEL_FIXTURE_ROUTES_CONFLICT=1 让第一次保存遇到其他管理员的修改（409），第二次成功。
// 文章写作模型（/admin/article-models）：预置迁移 058 的种子行；MODEL_FIXTURE_ARTICLE_EMPTY=1 从空列表开始，
// MODEL_FIXTURE_ARTICLE_UNMIGRATED=1 模拟迁移 058 未执行（四个接口均 503）。
// 补采今日（POST /admin/model-visibility/{engine}/backfill-today，可选 Idempotency-Key）：affectedBrands > 0 的模型返回 8 个品牌的混合结果，
// 换新键再查只剩当时还缺的，同一个键重试按重放返回；MODEL_FIXTURE_BACKFILL_FAIL=<错误码> 模拟失败（如 MODEL_DISABLED、HTTP_500）。
import { createHash, randomUUID } from 'node:crypto'
import {
  brandsForEngine,
  createBackfillSession,
  idempotencyKeyFailure,
} from './admin-backfill-fixture.mjs'

const now = () => new Date().toISOString()
const ok = (body, status = 200) => ({ status, body })
const fail = (status, code, message) => ({
  status,
  body: { error: message ? { code, message } : { code } },
})
const hint = (value) => (value.length > 4 ? `****${value.slice(-4)}` : '****')
const keyHash = (value) => createHash('sha256').update(value).digest('hex')
const empty = process.env.MODEL_FIXTURE_EMPTY === '1'
const cloro = { apiUrl: null, enabled: false, updatedAt: null }
const keys = new Map()
const keyHashes = new Set()
const answer = new Map(
  [
    ['doubao', 'doubao_api', 'doubao', 'doubao-seed-2-1-pro-260915', 180, 3],
    ['deepseek', 'deepseek_api', 'deepseek', 'deepseek-flash', 180, 5],
    ['packy/qwen', 'packy_qwen', 'qwen', 'qwen3.8-flash', 540, 5],
    ['packy/glm', 'packy_glm', 'zhipu_qingyan', 'glm-5.2', 240, 5],
    ['packy/kimi', 'packy_kimi', 'kimi', 'kimi-k3', 240, 1],
    ['packy/yuanbao', 'packy_yuanbao', 'tencent_yuanbao', 'hy4', 540, 3],
  ].map(([path, provider, engine, model, timeoutSeconds, maxToolCalls]) => {
    const doubao = path === 'doubao'
    const configured = doubao && !empty
    const resource = ['kimi', 'deepseek'].includes(engine) ? 'messages' : 'responses'
    return [
      path,
      {
        engine,
        settings: {
          provider,
          model,
          timeoutSeconds,
          apiUrl: `https://${engine}.example.test/v1/${resource}`,
          enabled: configured || (!empty && engine === 'kimi'),
          configured,
          credentialHint: configured ? '****DEMO' : null,
          updatedAt: now(),
          options: {
            requestMode: 'web_search',
            sources: doubao ? ['doubao'] : [],
            maxToolCalls,
            thinking: doubao ? null : 'disabled',
            reasoningEffort: engine === 'zhipu_qingyan' ? 'low' : null,
          },
        },
      },
    ]
  }),
)
const research = new Map(
  ['openai-compatible', 'openai-api'].map((provider, index) => [
    provider,
    {
      provider,
      model: 'gpt-6-luna',
      apiUrl: 'https://research.example.test/v1/chat/completions',
      enabled: true,
      priority: index === 0 ? 17 : 31,
      webSearchEnabled: false,
      timeoutSeconds: 90,
      credentialConfigured: true,
      credentialHint: '****DEMO',
      updatedAt: now(),
    },
  ]),
)

// 与后端 ModelCatalog 同序；affectedBrands 为夹具固定值。
const visibilitySeedAt = '2026-11-30T00:00:00.000Z'
const initiallyDisabled = new Set(
  (process.env.MODEL_FIXTURE_DISABLED ?? '')
    .split(',')
    .map((engine) => engine.trim())
    .filter(Boolean),
)
const visibility = new Map(
  [
    ['doubao', '豆包', 'domestic', 2],
    ['deepseek', 'DeepSeek', 'domestic', 1],
    ['qwen', '千问', 'domestic', 0],
    ['zhipu_qingyan', '智谱清言', 'domestic', 0],
    ['kimi', 'Kimi', 'domestic', 1],
    ['tencent_yuanbao', '腾讯元宝', 'domestic', 0],
    ['ernie', '文心一言', 'domestic', 1],
    ['chatgpt', 'ChatGPT', 'international', 2],
    ['perplexity', 'Perplexity', 'international', 1],
    ['copilot', 'Copilot', 'international', 0],
    ['gemini', 'Gemini', 'international', 0],
    ['google-ai-mode', 'Google AI Mode', 'international', 0],
    ['google-ai-overview', 'Google AI Overview', 'international', 0],
  ].map(([engine, displayName, group, affectedBrands], index) => [
    engine,
    {
      engine,
      displayName,
      group,
      order: index + 1,
      enabled: !initiallyDisabled.has(engine),
      affectedBrands,
      updatedAt: visibilitySeedAt,
      updatedBy: null,
      updatedByName: null,
    },
  ]),
)
/** 已在全系统禁用的引擎代码；其他夹具可据此剔除目录或目标。 */
export const disabledEngines = () =>
  new Set([...visibility.values()].filter((row) => !row.enabled).map((row) => row.engine))

// 补采今日夹具：品牌与团队均为虚构，结果与「全局补采」夹具共用（tests/admin-backfill-fixture.mjs）。
// 2026-12-17 起不限次数：每个模型一份会话，换新键按当时状态再查（上次下发的再次重新下发），
// 同一个键重试按重放返回；平台明细只有该模型自己。
const backfillSessions = new Map()
function backfillView(row, key) {
  if (!(Number(row.affectedBrands) > 0)) return { engine: row.engine, items: [] }
  let session = backfillSessions.get(row.engine)
  if (!session)
    backfillSessions.set(row.engine, (session = createBackfillSession(brandsForEngine(row.engine))))
  return { engine: row.engine, ...session(key) }
}

function visibilityOperation(method, path, body, idempotencyKey) {
  if (process.env.MODEL_FIXTURE_VISIBILITY_UNMIGRATED === '1')
    return fail(503, 'MODEL_VISIBILITY_SCHEMA_NOT_MIGRATED')
  if (path === '/admin/model-visibility' && method === 'GET')
    return ok({ items: [...visibility.values()] })
  const backfill = /^\/admin\/model-visibility\/([^/]+)\/backfill-today$/.exec(path)
  if (backfill && method === 'POST') {
    const row = visibility.get(decodeURIComponent(backfill[1]).trim().toLowerCase())
    if (!row) return fail(404, 'MODEL_NOT_FOUND')
    if (!row.enabled) return fail(400, 'MODEL_DISABLED', '模型当前已停用。')
    if (typeof body?.reason === 'string' && body.reason.length > 500)
      return fail(400, 'INVALID_REASON')
    const keyFailure = idempotencyKeyFailure(idempotencyKey, false)
    if (keyFailure) return fail(400, keyFailure.code, keyFailure.message)
    const failure = process.env.MODEL_FIXTURE_BACKFILL_FAIL
    if (failure) return fail(failure.startsWith('HTTP_') ? Number(failure.slice(5)) : 400, failure)
    // 不带键时服务端为本次调用生成一个（每次都是新的一次）。
    return ok(backfillView(row, idempotencyKey || randomUUID()))
  }
  const match = /^\/admin\/model-visibility\/([^/]+)$/.exec(path)
  if (!match || method !== 'PUT') return null
  if (typeof body?.enabled !== 'boolean') return fail(400, 'INVALID_REQUEST')
  const row = visibility.get(decodeURIComponent(match[1]).trim().toLowerCase())
  if (!row) return fail(404, 'MODEL_NOT_FOUND')
  if (body.expectedUpdatedAt && Date.parse(body.expectedUpdatedAt) !== Date.parse(row.updatedAt))
    return fail(409, 'MODEL_VISIBILITY_CONFLICT')
  Object.assign(row, {
    enabled: body.enabled,
    updatedAt: now(),
    updatedBy: '00000000-0000-0000-0000-00000000a001',
    updatedByName: '夹具管理员',
  })
  return ok(row)
}

// 镜像后端 CollectionChannelsController：api / app / web 三行；TEAM_FIXTURE_CLORO_ANDROID=1 时加后端仍会返回的
// 遗留 cloro_android 行（页面不展示，只用来核对过滤与其他夹具的目录剔除）。affectedBrands 为夹具固定值。
// web（网页采集，迁移 091）在后端种子为关闭；夹具预置为「已被管理员打开」（带修改人），方便其他夹具展示网页端行，
// MODEL_FIXTURE_CHANNELS_DISABLED 含 web 时回到种子状态（关闭、无修改人）；MODEL_FIXTURE_WEB_UNMIGRATED=1 模拟 091 未执行
// （列表不返回 web 行，写入 web 503 WEB_CHANNEL_SCHEMA_NOT_MIGRATED）。
const channelSeedAt = '2026-12-02T00:00:00.000Z'
const initiallyClosed = new Set(
  (process.env.MODEL_FIXTURE_CHANNELS_DISABLED ?? '')
    .split(',')
    .map((channel) => channel.trim())
    .filter(Boolean),
)
const webUnmigrated = () => process.env.MODEL_FIXTURE_WEB_UNMIGRATED === '1'
const channelSwitches = new Map(
  [
    ['api', '国内 API 提问', 3],
    ['app', 'App 采集', 1],
    ['web', '网页采集', 2],
    ...(process.env.TEAM_FIXTURE_CLORO_ANDROID === '1'
      ? [['cloro_android', 'Cloro 手机 App（安卓）', 1]]
      : []),
  ].map(([channel, displayName, affectedBrands]) => {
    const enabled = !initiallyClosed.has(channel)
    // 只有 web 的种子是关闭的：开着的 web 行视为管理员打开过。
    const opened = channel === 'web' && enabled
    return [
      channel,
      {
        channel,
        displayName,
        enabled,
        updatedAt: opened ? '2026-12-21T04:00:00.000Z' : channelSeedAt,
        updatedBy: opened ? '00000000-0000-0000-0000-00000000a001' : null,
        updatedByName: opened ? '夹具管理员' : null,
        affectedBrands,
      },
    ]
  }),
)
/** 已关闭的渠道代码（api / app / web）；其他夹具可据此剔除目录或目标。091 未执行时 web 按关闭。 */
export const disabledChannels = () => {
  const closed = new Set(
    [...channelSwitches.values()].filter((row) => !row.enabled).map((row) => row.channel),
  )
  if (webUnmigrated()) closed.add('web')
  return closed
}

// 镜像后端设计 §9.5「后台采集方式」。每行：平台、名称、主、备、试运行、App 账号、网页账号。
const ROUTE_ADMIN = { userId: '00000000-0000-0000-0000-00000000a001', name: '夹具管理员' }
const routeRows = new Map(
  [
    ['doubao', '豆包', 'app', 'web', true, 4, 1],
    ['deepseek', 'DeepSeek', 'app', 'web', true, 3, 0],
    ['qwen', '千问', 'web', 'app', false, 2, 2],
    ['zhipu_qingyan', '智谱清言', 'app', 'web', true, 3, 1],
    ['kimi', 'Kimi', 'web', 'app', false, 2, 0],
    ['tencent_yuanbao', '腾讯元宝', 'app', 'web', true, 2, 1],
    ['ernie', '文心一言', 'web', null, false, 0, 1],
  ].map(([platformKey, displayName, primaryChannel, backupChannel, trial, app, web]) => [
    platformKey,
    {
      platformKey,
      displayName,
      version: 1,
      trial,
      primaryChannel,
      backupChannel,
      changedAt: '2026-12-23T08:00:00.000Z',
      changedBy: null,
      accounts: { app, web },
    },
  ]),
)
let routeSettings = {
  version: 1,
  switchAfterHours: 6,
  changedAt: '2026-12-23T08:00:00.000Z',
  changedBy: null,
}
let routeConflictPending = process.env.MODEL_FIXTURE_ROUTES_CONFLICT === '1'
const routesFail = (part) =>
  (process.env.MODEL_FIXTURE_ROUTES_FAIL ?? '').split(',').includes(part)
    ? fail(500, 'HTTP_500')
    : null

/** 渠道此刻的状态；原因按 入口停用 → 开关关闭 → 没有账号 取第一个。 */
function routeChannelState(row, channel) {
  const reason =
    row.platformKey === 'ernie' && channel === 'app'
      ? 'entry_disabled'
      : disabledChannels().has(channel)
        ? 'switch_off'
        : row.accounts[channel] < 1
          ? 'no_account'
          : null
  return {
    channel,
    available: !reason,
    unavailableReason: reason,
    unavailableDetail: reason === 'entry_disabled' ? 'APP_CONTENT_UNREADABLE' : null,
    accounts: row.accounts[channel],
  }
}
const routeView = ({ accounts: _accounts, ...row }) => ({
  ...row,
  channels: ['app', 'web'].map((channel) =>
    routeChannelState(routeRows.get(row.platformKey), channel),
  ),
})
/** 该平台主备渠道是否至少有一个可用；没有采集方式的平台按可用处理。 */
function routeUsable(platformKey) {
  const row = routeRows.get(platformKey)
  return (
    !row ||
    [row.primaryChannel, row.backupChannel].some(
      (channel) => channel && routeChannelState(row, channel).available,
    )
  )
}

/** 尝试数、成功数、有判定数、无引用、不足 80%、未上报总数、重复发题。 */
function channelMetrics(
  channel,
  [attempts, succeeded, judged, none, below, unreported, duplicates],
) {
  const qualified = judged - none - below
  return {
    channel,
    attempts,
    succeeded,
    successRate: attempts ? succeeded / attempts : null,
    citationJudged: judged,
    citationRate: judged ? qualified / judged : null,
    noCitations: none,
    belowMinimum: below,
    totalsNotReported: unreported,
    lowCitationAlert: judged >= 10 && qualified / judged < 0.5,
    duplicateSends: duplicates,
  }
}
const NO_ATTEMPTS = [0, 0, 0, 0, 0, 0, 0]
/** 平台 → 切换前产能（6 小时）、单轮任务、App 与网页端的计数、备用补采数与原因；其余平台没有样本。 */
const ROUTE_METRICS = {
  doubao: [
    120,
    300,
    [230, 87, 212, 90, 35, 0, 2],
    [146, 104, 132, 12, 17, 23, 0],
    [146, 281, { citation_unqualified: 125, switch_due: 18, primary_unavailable: 3 }],
  ],
  qwen: [320, 300, NO_ATTEMPTS, [280, 260, 270, 4, 6, 0, 0], [0, 280, {}]],
  ernie: [40, 60, NO_ATTEMPTS, [35, 30, 32, 1, 1, 0, 0], [0, 35, {}]],
}
function routeMetrics() {
  return {
    windowDays: 7,
    platforms: [...routeRows.keys()].map((platformKey) => {
      const [capacity, tasks, app, web, [used, total, reasons]] = ROUTE_METRICS[platformKey] ?? [
        200,
        150,
        NO_ATTEMPTS,
        NO_ATTEMPTS,
        [0, 0, {}],
      ]
      return {
        platformKey,
        capacityBeforeSwitch: Math.floor((capacity * routeSettings.switchAfterHours) / 6),
        maxRoundTasks: tasks,
        backup: {
          tasks: used,
          total,
          share: total ? used / total : null,
          reasons: Object.entries(reasons).map(([reason, count]) => ({ reason, count })),
        },
        channels: [channelMetrics('app', app), channelMetrics('web', web)],
      }
    }),
  }
}

/** 引用判定明细：豆包 60 条（两个渠道、三种结果），千问 2 条，其余平台为空；时间倒序。 */
const CHECK_KINDS = [
  { verdict: 'none', citationsDisplayed: 0, citationsUsable: 0, basis: 'reported' },
  { verdict: 'below_minimum', citationsDisplayed: 10, citationsUsable: 7, basis: 'reported' },
  { verdict: 'below_minimum', citationsDisplayed: null, citationsUsable: 0, basis: 'submitted' },
  { verdict: 'qualified', citationsDisplayed: 6, citationsUsable: 6, basis: 'submitted_partial' },
  { verdict: 'qualified', citationsDisplayed: 10, citationsUsable: 8, basis: 'reported' },
]
const citationCheckRows = [...Array.from({ length: 60 }, () => 'doubao'), 'qwen', 'qwen'].map(
  (platformKey, index) => {
    const kind = CHECK_KINDS[index % CHECK_KINDS.length]
    const channel = platformKey === 'qwen' || index % 3 === 2 ? 'web' : 'app'
    return {
      taskId: `task-${index}`,
      checkId: `check-${index}`,
      tenant: { id: 'tenant-a', name: '夹具团队' },
      site: { id: 'brand-a', name: index % 2 ? '示例品牌乙' : '示例品牌甲' },
      promptId: `p${(index % 6) + 1}`,
      promptText: `有哪些适合中小企业的方案，第 ${index + 1} 个示例提问`,
      platformKey,
      channel,
      leasedAt: new Date(Date.now() - (index + 1) * 4 * 3600_000).toISOString(),
      ...kind,
      transferredToBackup: channel === 'app' && kind.verdict !== 'qualified',
      checkStatus: kind.verdict === 'qualified' ? 'succeeded' : 'pending',
    }
  },
)
function citationChecks(params) {
  const platformKey = params.get('platformKey')
  if (!platformKey) return fail(400, 'INVALID_QUERY')
  const to = Date.parse(params.get('to') ?? '') || Date.now()
  const from = Date.parse(params.get('from') ?? '') || to - 7 * 86_400_000
  if (to - from > 31 * 86_400_000) return fail(400, 'INVALID_QUERY')
  const offset = Number(params.get('cursor') ?? 0)
  if (!Number.isInteger(offset) || offset < 0) return fail(400, 'INVALID_CURSOR')
  const limit = Number(params.get('limit') ?? 20)
  const [channel, verdict] = [params.get('channel'), params.get('verdict')]
  const rows = citationCheckRows.filter((row) => {
    const at = Date.parse(row.leasedAt)
    return (
      row.platformKey === platformKey &&
      at >= from &&
      at < to &&
      (!channel || row.channel === channel) &&
      (verdict ? row.verdict === verdict : row.verdict !== 'qualified')
    )
  })
  return ok({
    items: rows.slice(offset, offset + limit),
    nextCursor: offset + limit < rows.length ? String(offset + limit) : null,
  })
}

function routeOperation(method, path, body, params) {
  if (process.env.MODEL_FIXTURE_ROUTES_UNMIGRATED === '1')
    return fail(503, 'PLATFORM_ROUTE_SCHEMA_NOT_MIGRATED')
  const rest = path.slice('/admin/platform-routes'.length).replace(/^\//, '')
  if (method === 'GET') {
    if (!rest)
      return (
        routesFail('list') ??
        ok({ settings: routeSettings, platforms: [...routeRows.values()].map(routeView) })
      )
    if (rest === 'metrics') return routesFail('metrics') ?? ok(routeMetrics())
    if (rest === 'citation-checks') return routesFail('checks') ?? citationChecks(params)
    return null
  }
  if (method !== 'PUT' || !rest) return null
  const row = routeRows.get(decodeURIComponent(rest))
  if (rest !== 'settings' && !row) return fail(404, 'PLATFORM_NOT_FOUND')
  if (routeConflictPending) {
    routeConflictPending = false
    const other = { changedAt: now(), changedBy: { ...ROUTE_ADMIN, name: '另一位管理员' } }
    if (row) Object.assign(row, { version: row.version + 1, trial: !row.trial, ...other })
    else routeSettings = { version: routeSettings.version + 1, switchAfterHours: 8, ...other }
  }
  const current = row ?? routeSettings
  if (body.expectedVersion !== current.version) return fail(409, 'PLATFORM_ROUTE_CONFLICT')
  const changed = { version: current.version + 1, changedAt: now(), changedBy: ROUTE_ADMIN }
  if (!row) {
    const hours = body.switchAfterHours
    if (!Number.isInteger(hours) || hours < 1 || hours > 12)
      return fail(400, 'INVALID_SWITCH_HOURS')
    routeSettings = { switchAfterHours: hours, ...changed }
    return ok(routeSettings)
  }
  const { primaryChannel, backupChannel = null, trial = false } = body
  if (primaryChannel === backupChannel) return fail(400, 'ROUTE_CHANNEL_SAME')
  // 只校验改变的渠道：已经在用的可以原样保存。
  for (const [next, previous] of [
    [primaryChannel, row.primaryChannel],
    [backupChannel, row.backupChannel],
  ]) {
    if (!next || next === previous) continue
    const { unavailableReason } = routeChannelState(row, next)
    if (unavailableReason === 'entry_disabled') return fail(400, 'ROUTE_ENTRY_DISABLED')
    if (unavailableReason === 'switch_off') return fail(400, 'ROUTE_CHANNEL_SWITCH_OFF')
  }
  Object.assign(row, { primaryChannel, backupChannel, trial, ...changed })
  return ok(routeView(row))
}

function channelOperation(method, path, body) {
  if (process.env.MODEL_FIXTURE_CHANNELS_UNMIGRATED === '1')
    return fail(503, 'COLLECTION_CHANNEL_SCHEMA_NOT_MIGRATED')
  if (path === '/admin/collection-channels' && method === 'GET')
    return ok({
      items: [...channelSwitches.values()].filter(
        (row) => !(webUnmigrated() && row.channel === 'web'),
      ),
    })
  const match = /^\/admin\/collection-channels\/([^/]+)$/.exec(path)
  if (!match || method !== 'PUT') return null
  if (typeof body?.enabled !== 'boolean') return fail(400, 'INVALID_REQUEST')
  const code = decodeURIComponent(match[1]).trim().toLowerCase()
  if (code === 'web' && webUnmigrated())
    return fail(503, 'WEB_CHANNEL_SCHEMA_NOT_MIGRATED', '网页采集开关所需的迁移 091 尚未部署。')
  const row = channelSwitches.get(code)
  if (!row) return fail(404, 'CHANNEL_NOT_FOUND')
  if (body.expectedUpdatedAt && Date.parse(body.expectedUpdatedAt) !== Date.parse(row.updatedAt))
    return fail(409, 'COLLECTION_CHANNEL_CONFLICT')
  Object.assign(row, {
    enabled: body.enabled,
    updatedAt: now(),
    updatedBy: '00000000-0000-0000-0000-00000000a001',
    updatedByName: '夹具管理员',
  })
  return ok(row)
}

// 镜像后端 ArticleModelStore / ArticleModelRules：上限 10、名称大小写不敏感唯一、Key 只回 ****末4位、
// 修改时 Key 留空保留原值；缺少 name / apiUrl / model 时与 ASP.NET 一样返回 ProblemDetails 400。
const articleModels = new Map()
let articleSequence = 0
function addArticleModel(row) {
  const id = randomUUID()
  articleModels.set(id, { ...row, id, createdOrder: ++articleSequence, updatedAt: now() })
  return articleModels.get(id)
}
if (process.env.MODEL_FIXTURE_ARTICLE_EMPTY !== '1')
  addArticleModel({
    name: 'DeepSeek（默认）',
    apiUrl: 'https://api.deepseek.com/chat/completions',
    model: 'deepseek-flash',
    credential: 'fixture-deepseek-key-DEMO',
    priority: 10,
    enabled: true,
    disableThinking: true,
    timeoutSeconds: 600,
  })
const articleView = ({ credential, createdOrder: _order, ...row }) => ({
  ...row,
  credentialConfigured: Boolean(credential),
  credentialHint: credential ? hint(credential) : null,
})
const articleList = () =>
  [...articleModels.values()]
    .sort((a, b) => a.priority - b.priority || a.createdOrder - b.createdOrder)
    .map(articleView)
const invalidArticle = (message) => fail(400, 'INVALID_ARTICLE_MODEL', message)
function normalizeArticle(body, creating) {
  const missing = ['name', 'apiUrl', 'model'].filter((field) => typeof body?.[field] !== 'string')
  if (missing.length)
    return {
      error: {
        status: 400,
        body: {
          type: 'https://tools.ietf.org/html/rfc9110#section-15.5.1',
          title: 'One or more validation errors occurred.',
          status: 400,
          errors: Object.fromEntries(
            missing.map((field) => [field, [`The ${field} field is required.`]]),
          ),
        },
      },
    }
  const control = /\p{Cc}/u
  const name = body.name.trim()
  if (name.length < 1 || name.length > 64 || control.test(name))
    return { error: invalidArticle('名称需为 1–64 个字符，且不能包含控制字符。') }
  let url = null
  try {
    url = new URL(body.apiUrl.trim())
  } catch {
    url = null
  }
  if (
    !url ||
    !['http:', 'https:'].includes(url.protocol) ||
    !url.hostname ||
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    /[?#]/.test(body.apiUrl) ||
    body.apiUrl.trim().length > 2048
  )
    return {
      error: invalidArticle(
        '接口地址需为绝对 http/https 地址，不含账号信息、查询串与片段，且不超过 2048 个字符。',
      ),
    }
  const model = body.model.trim()
  if (model.length < 1 || model.length > 128 || control.test(model))
    return { error: invalidArticle('模型名需为 1–128 个字符，且不能包含控制字符。') }
  const credential = typeof body.credential === 'string' ? body.credential.trim() : ''
  if (credential && (credential.length > 4096 || /[\s\p{Cc}]/u.test(credential)))
    return { error: invalidArticle('API Key 不能超过 4096 个字符，且不能包含空白或控制字符。') }
  if (!credential && creating) return { error: invalidArticle('新增模型需要填写 API Key。') }
  const priority = body.priority ?? 0
  if (!Number.isInteger(priority) || priority < 1 || priority > 999)
    return { error: invalidArticle('优先级需为 1–999 的整数。') }
  const timeoutSeconds = body.timeoutSeconds ?? 300
  if (!Number.isInteger(timeoutSeconds) || timeoutSeconds < 30 || timeoutSeconds > 900)
    return { error: invalidArticle('超时需为 30–900 秒。') }
  return {
    value: {
      name,
      apiUrl: body.apiUrl.trim().replace(/\/+$/, ''),
      model,
      credential: credential || null,
      priority,
      enabled: body.enabled ?? true,
      disableThinking: body.disableThinking ?? false,
      timeoutSeconds,
    },
  }
}
function articleModelOperation(method, path, body) {
  if (process.env.MODEL_FIXTURE_ARTICLE_UNMIGRATED === '1')
    return fail(503, 'ARTICLE_MODEL_SCHEMA_NOT_MIGRATED', '文章模型列表所需的迁移 058 尚未部署。')
  const match = /^\/admin\/article-models(?:\/([^/]+))?$/.exec(path)
  if (!match) return null
  const id = match[1] && decodeURIComponent(match[1])
  if (!id && method === 'GET') return ok(articleList())
  const nameTaken = (name, self) =>
    [...articleModels.values()].some(
      (row) => row.id !== self && row.name.toLowerCase() === name.toLowerCase(),
    )
  if (!id && method === 'POST') {
    const { value, error } = normalizeArticle(body, true)
    if (error) return error
    if (articleModels.size >= 10)
      return fail(409, 'ARTICLE_MODEL_LIMIT_REACHED', '文章模型最多配置 10 个。')
    if (nameTaken(value.name)) return fail(409, 'ARTICLE_MODEL_NAME_EXISTS', '已有同名的文章模型。')
    return ok(articleView(addArticleModel(value)), 201)
  }
  if (!id) return null
  if (method === 'PUT') {
    const { value, error } = normalizeArticle(body, false)
    if (error) return error
    const row = articleModels.get(id)
    if (!row) return fail(404, 'ARTICLE_MODEL_NOT_FOUND', '文章模型不存在。')
    if (nameTaken(value.name, id))
      return fail(409, 'ARTICLE_MODEL_NAME_EXISTS', '已有同名的文章模型。')
    Object.assign(row, {
      ...value,
      credential: value.credential ?? row.credential,
      updatedAt: now(),
    })
    return ok(articleView(row))
  }
  if (method === 'DELETE') {
    if (!articleModels.delete(id)) return fail(404, 'ARTICLE_MODEL_NOT_FOUND', '文章模型不存在。')
    return ok(null, 204)
  }
  return null
}

const listedKeys = () => [...keys.values()].filter((key) => !key.archivedAt)
function cloroSettings() {
  const enabledKeys = [...keys.values()].filter((key) => key.enabled).length
  return {
    ...cloro,
    enabledKeys,
    availableKeys: enabledKeys,
    configured: Boolean(cloro.enabled && cloro.apiUrl && enabledKeys),
  }
}

/** 平台目录随后台设置变化：全系统禁用的模型不返回；国外取决于 Cloro 是否可用，国内在主备渠道都不可用时不可用。 */
export function modelFixtureCatalog(platforms) {
  const disabled = disabledEngines()
  const international = cloroSettings().configured
  return platforms
    .filter((platform) => !disabled.has(platform.platformKey))
    .map((platform) => {
      const usable = platform.group === 'global' ? international : routeUsable(platform.platformKey)
      const available = platform.available && usable
      return { ...platform, available, unavailableMessage: available ? null : '该平台暂不可用' }
    })
}

function pool() {
  const active = [...keys.values()].filter((key) => key.available)
  return {
    totalKeys: listedKeys().length,
    availableKeys: active.length,
    exhaustedKeys: 0,
    coolingKeys: 0,
    invalidKeys: 0,
    status: active.length ? 'healthy' : 'exhausted',
    knownCreditsRemaining: active.length
      ? active.reduce((sum, key) => sum + key.creditsRemaining, 0)
      : null,
    earliestCycleResetsAt: null,
    nextAvailableAt: null,
  }
}

function refresh(key) {
  key.creditsCheckedAt = now()
  key.updatedAt = key.creditsCheckedAt
  return key
}

function keyOperation(method, path, body) {
  if (path === '/pool' && method === 'GET') return ok(pool())
  if (path === '/keys' && method === 'GET') return ok(listedKeys())
  if (path === '/keys' && method === 'POST') {
    const { apiKey = '', accountLabel = '', enabled = true, priority = 100 } = body
    if (!accountLabel || !/^\S{8,1024}$/u.test(apiKey)) return fail(400, 'INVALID_CLORO_KEY')
    const fingerprint = keyHash(apiKey)
    if (
      keyHashes.has(fingerprint) ||
      [...keys.values()].some(
        (key) => key.accountLabel.toLowerCase() === accountLabel.toLowerCase(),
      )
    )
      return fail(409, 'CLORO_KEY_DUPLICATE')
    if (!cloro.apiUrl) return fail(503, 'CLORO_NOT_CONFIGURED')
    const timestamp = now()
    const key = {
      id: randomUUID(),
      accountLabel,
      keyHint: apiKey.length > 8 ? apiKey.slice(-4) : '****',
      priority,
      enabled,
      available: enabled,
      status: 'active',
      creditsRemaining: 120,
      creditsPerCycle: 200,
      cycleResetsAt: null,
      creditsCheckedAt: timestamp,
      cooldownUntil: null,
      lastUsedAt: null,
      lastErrorCode: null,
      lastErrorAt: null,
      inFlightTaskCount: 0,
      archivedAt: null,
      createdAt: timestamp,
      updatedAt: timestamp,
    }
    keyHashes.add(fingerprint)
    keys.set(key.id, key)
    return ok(key, 201)
  }
  if (path === '/keys/refresh-credits' && method === 'POST') {
    const rows = listedKeys()
    rows
      .filter((key) => key.enabled)
      .sort(
        (a, b) => a.creditsCheckedAt.localeCompare(b.creditsCheckedAt) || a.id.localeCompare(b.id),
      )
      .slice(0, 100)
      .forEach(refresh)
    return ok(rows)
  }
  const match = /^\/keys\/([^/]+)(\/refresh-credits)?$/.exec(path)
  if (!match) return null
  const key = keys.get(match[1])
  if (!key) return fail(404, 'RESOURCE_NOT_FOUND')
  if (key.archivedAt) return method === 'DELETE' ? ok(null, 204) : fail(404, 'RESOURCE_NOT_FOUND')
  if (match[2] && method === 'POST') return ok(refresh(key))
  if (method === 'PATCH') {
    key.enabled = body.enabled ?? key.enabled
    key.available = key.enabled
    key.updatedAt = now()
    return ok(key)
  }
  if (method === 'DELETE') {
    if (process.env.MODEL_FIXTURE_KEY_IN_USE === '1') return fail(409, 'CLORO_KEY_IN_USE')
    Object.assign(key, { archivedAt: now(), enabled: false, available: false })
    return ok(null, 204)
  }
  return null
}

function testResponse(body, entry) {
  const isCloro = !entry
  if (process.env.MODEL_FIXTURE_TEST_FAIL === '1')
    return isCloro
      ? { status: 504, body: { status: 504, code: 'CLORO_POLL_TIMEOUT' } }
      : fail(504, 'PROVIDER_TIMEOUT')
  if (!(isCloro ? cloroSettings().configured : entry.settings.configured))
    return fail(503, isCloro ? 'CLORO_NOT_CONFIGURED' : 'PROVIDER_NOT_CONFIGURED')
  const result = { textContent: '连接测试成功。', citations: [], webQueries: [], capturedAt: now() }
  return isCloro
    ? ok({
        ...result,
        taskId: randomUUID(),
        model: body.model,
        rawOutput: {},
        accountLabel: null,
        keyHint: null,
      })
    : ok({
        ...result,
        provider: entry.settings.provider,
        engine: entry.engine,
        modelVersion: entry.settings.model,
        modelVersionProvided: true,
        answerPresent: true,
        queryAvailability: 'empty',
        resultQuality: null,
        usage: null,
      })
}

/** idempotencyKey：请求头 Idempotency-Key（只有按模型「补采今日」使用，可省略）；params：查询参数（只有引用判定明细使用）。 */
export function handleModelConfig(
  method,
  path,
  body,
  isAdmin,
  idempotencyKey,
  params = new URLSearchParams(),
) {
  const admin = /^\/admin\/model-visibility(?:\/|$)/.test(path)
  const channel = /^\/admin\/collection-channels(?:\/|$)/.test(path)
  const article = /^\/admin\/article-models(?:\/|$)/.test(path)
  const route = /^\/admin\/platform-routes(?:\/|$)/.test(path)
  if (
    !admin &&
    !channel &&
    !article &&
    !route &&
    !path.startsWith('/providers/') &&
    !/^\/research\/providers(?:\/|$)/.test(path)
  )
    return null
  if (!isAdmin) return fail(403, 'ADMIN_REQUIRED')
  if (admin) return visibilityOperation(method, path, body, idempotencyKey)
  if (channel) return channelOperation(method, path, body)
  if (article) return articleModelOperation(method, path, body)
  if (route) return routeOperation(method, path, body, params)
  if (path === '/research/providers' && method === 'GET')
    return ok([...research.values()].sort((a, b) => a.priority - b.priority))
  const resource = /^\/research\/providers\/(openai-compatible|deepseek-article)$/.exec(path)
  if (resource && method === 'PUT') {
    const provider = resource[1]
    // Omitted fields reset to the SaveResearchProviderSettingsRequest record defaults, as on the backend.
    const {
      apiUrl,
      model,
      priority = 100,
      enabled = true,
      webSearchEnabled = true,
      timeoutSeconds = 90,
    } = body
    const credentialHint = body.credential
      ? hint(body.credential)
      : (research.get(provider)?.credentialHint ?? null)
    research.set(provider, {
      provider,
      apiUrl,
      model,
      priority,
      enabled,
      webSearchEnabled,
      timeoutSeconds,
      credentialHint,
      credentialConfigured: Boolean(credentialHint),
      updatedAt: now(),
    })
    return ok(null, 204)
  }
  if (path === '/providers/cloro/settings') {
    if (method === 'PUT')
      Object.assign(cloro, { apiUrl: body.apiUrl, enabled: body.enabled ?? true, updatedAt: now() })
    return ok(cloroSettings())
  }
  if (path === '/providers/cloro/test' && method === 'POST') return testResponse(body)
  if (path.startsWith('/providers/cloro/'))
    return keyOperation(method, path.slice('/providers/cloro'.length), body)
  const match = /^\/providers\/(.+)\/(settings|test)$/.exec(path)
  const entry = match && answer.get(match[1])
  if (!entry) return null
  if (match[2] === 'test' && method === 'POST') return testResponse(body, entry)
  if (match[2] !== 'settings') return null
  if (method === 'PUT') {
    const { apiUrl, model, enabled = false, timeoutSeconds = 180 } = body
    // The backend normalizes `request.Options ?? new()`, so omitted options reset to defaults.
    const doubao = entry.engine === 'doubao'
    const options = body.options ?? {
      requestMode: 'web_search',
      sources: doubao ? ['doubao'] : [],
      maxToolCalls: 3,
      thinking: doubao ? null : 'disabled',
      reasoningEffort: null,
    }
    if (entry.engine === 'kimi' && Number(options.maxToolCalls) !== 1)
      return fail(400, 'INVALID_PROVIDER_SETTINGS')
    const credentialHint = body.credential ? hint(body.credential) : entry.settings.credentialHint
    Object.assign(entry.settings, {
      apiUrl,
      model,
      enabled,
      timeoutSeconds,
      options,
      credentialHint,
      configured: enabled && Boolean(credentialHint),
      updatedAt: now(),
    })
  }
  return ok(entry.settings)
}
