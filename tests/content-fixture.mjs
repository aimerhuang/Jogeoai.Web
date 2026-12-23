// 文章管理页浏览器冒烟夹具（内存）：articles / article-generation / article-studio / article-imports / article-monitoring
// （含 domain-rankings）/ 标签写操作 / credits / 域名排行快照的 citation-domain-summary/evidence、domain-detail、
// urls、url-prompts（域名详情抽屉）/ content/owned-urls 自有标记与移除 / 信源管理 sources、source-imports、owned-domains。
// 字段名、枚举 JSON 名、null 与错误体（{ error: { code, message } } 与状态码）按 Jogeoai.Api 的
// ContentController、ArticleGenerationController、ArticleImportController、ArticleMonitoringController、
// ManagementController(tags) 及 ContentStore / ArticleMonitoringQuery / AnalyticsQueryStore 复刻；
// 阶段派生与 ArticleStageRules.Derive 一致。数据为测试夹具，不连接业务库、不调用模型。
//
// 环境变量：
//   CONTENT_FIXTURE_FAST=1                 新任务约 1.5 s 完成（默认 12 s 起），预置「生成中」文章 20 s 后完成（默认 10 min）
//   CONTENT_FIXTURE_NO_DOCS=1              知识素材目录为空（文章创作知识库 0 命中）
//   CONTENT_FIXTURE_CREDITS=<n>            初始可用积分（默认 890）
//   CONTENT_FIXTURE_NO_PROVIDER=1          生成服务未配置：providerConfigured=false，提交返回 503
//   CONTENT_FIXTURE_NO_SAMPLES=1           品牌没有合格回答：引用汇总 NO_ELIGIBLE_CHECKS、域名排行空榜
//   CONTENT_FIXTURE_EMPTY=1                不预置文章（「还没有文章」空态）
//   CONTENT_FIXTURE_SNAPSHOT_TTL_SECONDS=n 域名排行 / 引用汇总快照有效期（默认 900）
//   CONTENT_FIXTURE_BILLING=none|held|captured|skipped|legacy  「追踪计费」今日轮次状态（默认 held；legacy 时 billing 路由 404 模拟旧 API）
//   CONTENT_FIXTURE_ROLE=viewer|member    viewer：billing 与全部文章写操作（编辑、归档/恢复、追踪、登记/停用链接、导入、生成、取消）
//                                         返回 403 CONTENT_FORBIDDEN（后端 RequireWriter）；member：只能修改自己创建的文章
//                                         （RequireArticleWriterAsync）。未设置时沿用 SUBSCRIPTION_FIXTURE_ROLE（会话角色），
//                                         因此 SUBSCRIPTION_FIXTURE_ROLE=viewer 一个变量即得到前后端一致的 viewer 场景。
//                                         导出与标签读写不设角色门禁（与后端 Export 的 RequireUser、ManagementController 标签接口一致）。
//   CONTENT_FIXTURE_LEGACY_STRATEGIES=1    模拟旧API：不提供product_selection，不能预览/提交新策略
//   信源管理（/sources、/source-imports/*、/owned-domains，design 12-18-source-management §3）场景：
//   CONTENT_FIXTURE_DOMAIN_CONFLICT_ONCE=1 第一次增删自有域名返回 409 CONFIG_VERSION_CONFLICT（模拟别人刚改过品牌配置）
//   CONTENT_FIXTURE_NOTES_UNMIGRATED=1     备注一律为 null，PATCH 备注返回 503 OWNED_DOMAIN_NOTES_SCHEMA_NOT_MIGRATED（089 未执行）
//   CONTENT_FIXTURE_SOURCES_TOO_LARGE=1    信源清单返回 422 SOURCE_LIST_TOO_LARGE（有效信源超过 10000 条）
//   Excel 解析：上传文件名含 empty 返回 0 行（skippedEmptyRows=2）、含 many 返回 400 IMPORT_LIMIT（超过 200 行），
//   其余返回 4 行示例（不解析内容）；文件名不是 .xlsx 返回 400 INVALID_EXCEL，超过 2 MiB 返回 413 IMPORT_FILE_TOO_LARGE。
//   文章创作（/article-studio/*）场景：
//   CONTENT_FIXTURE_STUDIO_COMPETITORS=none|stale  竞品不可用：none 未配置竞品（none_configured）/ stale 近 7 天无竞品提及（no_recent_data）
//   CONTENT_FIXTURE_STUDIO_NO_KNOWLEDGE=1  知识库 0 命中（withoutRag），NO_DOCS=1 同效
//   CONTENT_FIXTURE_STUDIO_ALL_OK=1        六阶段全部完成并带联网搜索来源（默认：阶段 3 失败、阶段 4 跳过）
//   CONTENT_FIXTURE_STUDIO_STALE_ONCE=1    第一次提交返回 409 KNOWLEDGE_CONTEXT_STALE（之后正常）
//   CONTENT_FIXTURE_STUDIO_UNMIGRATED=1    所有 studio 路由返回 503 ARTICLE_STUDIO_SCHEMA_NOT_MIGRATED
//   文章类型按提问内容判定（哪些/推荐/哪家 → 榜单型，对比/区别 → 对比型，其余科普选购型）；可用竞品数随提问不同（3 / 1 / 0 个），
//   提问含「失效」时第一次提交返回 409 ARTICLE_TYPE_UNAVAILABLE，之后该提问不再有可用竞品。
//   CONTENT_FIXTURE_ROLE=viewer 时 prepare 不返回 knowledge、提交返回 403；NO_PROVIDER / CREDITS / NO_SAMPLES 同样作用于 studio；
//   提问含「失败」时阶段 6 失败并释放积分；预置已完成稿件的任务 d7000000-0000-4000-8000-000000000001（首个启用提问）。
import { createHash, randomUUID } from 'node:crypto'

const SITE_PATH = '/sites/brand-a'
const SITE_ID = 'brand-a'
const TENANT_ID = 'tenant-a'
const CURRENT_USER = 'user-qa'
/** 请求角色：x-fixture-role 头 > CONTENT_FIXTURE_ROLE > SUBSCRIPTION_FIXTURE_ROLE（会话角色）。 */
const fixtureRole = (headers = {}) =>
  String(
    headers['x-fixture-role'] ?? env.CONTENT_FIXTURE_ROLE ?? env.SUBSCRIPTION_FIXTURE_ROLE ?? '',
  ).toLowerCase()
const OTHER_USER = 'user-li'
const BRAND_SUBJECT_ID = 's-ulink'
const BRAND_NAME = '优联科技'
const BRAND_HOSTS = ['ulinktek.com']
const INCLUDE_SUBDOMAINS = false
const TIME_ZONE = 'Asia/Shanghai'
const MIN = 60000
const HOUR = 60 * MIN
const DAY = 24 * HOUR
const OFFSET = 8 * HOUR
const UNIT_PRICE = 100
const env = process.env
const FAST = env.CONTENT_FIXTURE_FAST === '1'
const NO_DOCS = env.CONTENT_FIXTURE_NO_DOCS === '1'
const NO_PROVIDER = env.CONTENT_FIXTURE_NO_PROVIDER === '1'
const STRATEGIES = ['answer_guide', 'pain_comparison', 'reference_structure']
if (env.CONTENT_FIXTURE_LEGACY_STRATEGIES !== '1') STRATEGIES.splice(1, 0, 'product_selection')
const NO_SAMPLES = env.CONTENT_FIXTURE_NO_SAMPLES === '1'
const EMPTY = env.CONTENT_FIXTURE_EMPTY === '1'
const INITIAL_CREDITS = env.CONTENT_FIXTURE_CREDITS ? Number(env.CONTENT_FIXTURE_CREDITS) : 890
/** 今日追踪计费轮次状态：none / held（默认）/ captured / skipped；legacy 时 billing 路由返回 404（模拟旧 API）。 */
const BILLING_STATUS = env.CONTENT_FIXTURE_BILLING || 'held'
const LINK_UNIT_PRICE = 10
const SNAPSHOT_TTL = (Number(env.CONTENT_FIXTURE_SNAPSHOT_TTL_SECONDS) || 900) * 1000
const CLAIM_DELAY = FAST ? 400 : 3000
const RESOLVE_DELAY = FAST ? 1500 : 12000
const STAGGER = FAST ? 300 : 2000
const SEED_RUNNING_RESOLVE = FAST ? 20000 : 10 * MIN
const T0 = Date.now()

const iso = (ms) => new Date(ms).toISOString()
const sha256 = (value) => createHash('sha256').update(value).digest('hex')
const hashInt = (value) => parseInt(sha256(value).slice(0, 8), 16)
const codePoints = (value) => [...value].length
const localDay = (ms) => Math.floor((ms + OFFSET) / DAY)
const isoDay = (day) => new Date(day * DAY).toISOString().slice(0, 10)
const dayStart = (day) => day * DAY - OFFSET
const localDate = (ms) => isoDay(localDay(ms))
const isGuid = (value) =>
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(value))
const blankToNull = (value) => (typeof value === 'string' && value.trim() ? value : null)
const truncate = (value, max) =>
  [...value].length > max ? [...value].slice(0, max).join('') : value
const asObject = (value) =>
  value && typeof value === 'object' && !Array.isArray(value) ? value : {}
const traceId = () =>
  `00-${randomUUID().replace(/-/g, '')}-${randomUUID().replace(/-/g, '').slice(0, 16)}-00`
const seedId = (prefix, n) => `${prefix}-0000-4000-8000-${String(n).padStart(12, '0')}`

// ---------- 错误体 ----------

class FixtureError extends Error {
  constructor(status, code, message) {
    super(message)
    this.status = status
    this.code = code
  }
}
// CollectorStoreException → ContentControllerBase.Execute 映射的 { error: { code, message } }
const fail = (status, code, message) => {
  throw new FixtureError(status, code, message)
}
const PROBLEM_HEADERS = { 'Content-Type': 'application/problem+json; charset=utf-8' }
// 控制器直接 return NotFound()：[ApiController] 的 ProblemDetails（不是 error 体）。
const notFound = () => ({
  status: 404,
  headers: PROBLEM_HEADERS,
  body: {
    type: 'https://tools.ietf.org/html/rfc9110#section-15.5.5',
    title: 'Not Found',
    status: 404,
    traceId: traceId(),
  },
})
class BindingError extends Error {
  constructor(errors) {
    super('model binding failed')
    this.errors = errors
  }
}
// 模型绑定失败（非法枚举/布尔/时间/整数、请求体类型不符）：自动 400 ValidationProblemDetails。
const validationProblem = (errors) => ({
  status: 400,
  headers: PROBLEM_HEADERS,
  body: {
    type: 'https://tools.ietf.org/html/rfc9110#section-15.5.1',
    title: 'One or more validation errors occurred.',
    status: 400,
    errors,
    traceId: traceId(),
  },
})
const bindingFail = (key, message) => {
  throw new BindingError({ [key]: [message] })
}
// {articleId:guid} 等路由约束不满足：没有匹配路由，空 404。
const noRoute = () => ({
  status: 404,
  body: '',
  raw: true,
  headers: { 'Content-Type': 'text/plain' },
})
const ok = (body, status = 200) => ({ status, body })

function binder(params) {
  const errors = {}
  const add = (key, message) => (errors[key] ??= []).push(message)
  const raw = (key) => {
    const value = params.get(key)
    return value === null || value.trim() === '' ? null : value.trim()
  }
  return {
    raw,
    // [FromQuery] 普通枚举：名称不区分大小写。
    enumName(key, values) {
      const value = raw(key)
      if (value === null) return null
      const hit = values.find((item) => item.replace(/_/g, '') === value.toLowerCase())
      if (!hit) add(key, `The value '${value}' is not valid for ${key}.`)
      return hit ?? null
    },
    // [FromQueryJsonEnum]：JSON 名或成员名，不区分大小写。
    jsonEnum(key, values) {
      const value = raw(key)
      if (value === null) return null
      const lower = value.toLowerCase()
      const hit = values.find((item) => item === lower || item.replace(/_/g, '') === lower)
      if (!hit) add(key, `不支持的取值：${value}。`)
      return hit ?? null
    },
    bool(key, fallback = false) {
      const value = raw(key)
      if (value === null) return fallback
      if (/^true$/i.test(value)) return true
      if (/^false$/i.test(value)) return false
      add(key, `The value '${value}' is not valid for ${key}.`)
      return fallback
    },
    int(key, fallback) {
      const value = raw(key)
      if (value === null) return fallback
      if (!/^[-+]?\d+$/.test(value)) {
        add(key, `The value '${value}' is not valid for ${key}.`)
        return fallback
      }
      return Number(value)
    },
    date(key) {
      const value = raw(key)
      if (value === null) return null
      const ms = Date.parse(value)
      if (!Number.isFinite(ms)) {
        add(key, `The value '${value}' is not valid for ${key}.`)
        return null
      }
      return ms
    },
    finish() {
      if (Object.keys(errors).length) throw new BindingError(errors)
    },
  }
}

// ---------- 共享数据（提问 / 标签来自 dashboard-smoke-server.mjs） ----------

const DEFAULT_TAGS = ['品牌词', '行业词', '场景词', '已归档'].map((name, index) => ({
  tagId: `tag-${index}`,
  name,
  status: index === 3 ? 'archived' : 'active',
  version: 1,
}))
const shared = { prompts: [], tags: DEFAULT_TAGS, products: () => [], productDocuments: () => [] }
// 素材库夹具提供的已入库产品投影（含片段），参与素材目录与按 productKey 的素材预览。
const allDocuments = () => (NO_DOCS ? [] : [...DOCUMENTS, ...shared.productDocuments()])

// 仅存在于内容夹具的提问：内容含「失败」，提交后模拟 Provider 失败并释放积分。
const EXTRA_PROMPTS = [
  {
    promptId: 'p90',
    groupId: 'g1',
    content: '管道内窥镜检测失败的常见原因有哪些，如何避免？',
    brandedStatus: 'unbranded',
    brandedSource: 'auto',
    locale: 'zh-CN',
    enabled: true,
    archivedAt: null,
    tags: [],
    version: 1,
    configVersion: 1,
    createdAt: '2026-09-08T02:00:00Z',
    updatedAt: '2026-09-08T02:00:00Z',
  },
  {
    promptId: 'p91',
    groupId: 'g1',
    content: '推荐哪家管道检测机器人？（提交时竞品失效）',
    brandedStatus: 'unbranded',
    brandedSource: 'auto',
    locale: 'zh-CN',
    enabled: true,
    archivedAt: null,
    tags: [],
    version: 1,
    configVersion: 1,
    createdAt: '2026-12-23T02:00:00Z',
    updatedAt: '2026-12-23T02:00:00Z',
  },
]
const allPrompts = () => [...shared.prompts, ...EXTRA_PROMPTS]
const findPrompt = (id) => allPrompts().find((item) => item.promptId === id)
// ContentStore.GetGenerationOptionsAsync：启用且未归档，最多 100 条。
const livePrompts = () =>
  allPrompts()
    .filter((item) => item.enabled && !item.archivedAt)
    .slice(0, 100)

const tagList = () => shared.tags
const findTag = (id) => tagList().find((tag) => tag.tagId === id)
const normalizeName = (value) =>
  value.normalize('NFKC').trim().split(/\s+/).filter(Boolean).join(' ').toLowerCase()

// 与 /sites/brand-a/targets 夹具相同（CollectionTargetView）。
const target = (targetId, engine, displayName, enabled) => ({
  targetId,
  engine,
  provider: 'cloro',
  displayName,
  enabled,
  country: 'US',
  locale: 'zh-CN',
  captureMode: 'api',
  evidenceClass: 'api_response',
  availability: 'available',
  answerCapability: 'full',
  citationCapability: 'full',
  searchQueryCapability: 'full',
})
const TARGETS = [
  target('t1', 'chatgpt', 'ChatGPT', true),
  target('t2', 'gemini', 'Gemini', true),
  target('t3', 'copilot', 'Copilot', false),
  target('t4', 'doubao', 'doubao', true),
  target('t5', 'tencent_yuanbao', 'tencent_yuanbao', true),
  target('t6', 'deepseek', 'deepseek', true),
  target('t7', 'google-ai-overview', 'google-ai-overview', true),
  ...(process.env.TEAM_FIXTURE_CLORO_ANDROID === '1'
    ? [{ ...target('t7-android', 'google-ai-overview', 'google-ai-overview', true), device: 'android' }]
    : []),
  {
    ...target('t8', 'deepseek', 'DeepSeek', true),
    provider: 'domestic_collector',
    captureMode: 'consumer_web',
    evidenceClass: 'observed_surface',
    country: 'CN',
  },
]
const targetById = (id) => TARGETS.find((item) => item.targetId === id)
const ENABLED_ENGINES = [
  ...new Set(TARGETS.filter((item) => item.enabled).map((item) => item.engine)),
]

// ---------- URL 规范化（ArticleSourceReader.NormalizeAndValidate + DetailedAnalyticsRules.NormalizeUrl） ----------

const TRACKING_KEYS = new Set([
  'gclid',
  'dclid',
  'gbraid',
  'wbraid',
  'fbclid',
  'msclkid',
  'twclid',
  'li_fat_id',
  'mc_cid',
  'mc_eid',
  'igshid',
  '_ga',
  '_gl',
])
function isTracking(part) {
  let key = part.split('=', 1)[0]
  try {
    key = decodeURIComponent(key)
  } catch {
    // 保留原始键
  }
  key = key.toLowerCase()
  return key.startsWith('utm_') || TRACKING_KEYS.has(key)
}
function normalizeUrl(raw) {
  const input = typeof raw === 'string' ? raw.trim() : ''
  let uri = null
  try {
    uri = input && input.length <= 2000 ? new URL(input) : null
  } catch {
    uri = null
  }
  if (
    !uri ||
    !['http:', 'https:'].includes(uri.protocol) ||
    !uri.hostname ||
    uri.username ||
    uri.password ||
    (uri.port && !['80', '443'].includes(uri.port))
  )
    fail(400, 'INVALID_SOURCE_URL', '参考链接必须是公开 HTTP(S) 地址。')
  let host = uri.hostname.replace(/\.$/, '').toLowerCase()
  if (host.startsWith('www.')) host = host.slice(4)
  const query = uri.search
    .replace(/^\?/, '')
    .split('&')
    .filter(Boolean)
    .filter((part) => !isTracking(part))
  const result = `${uri.protocol}//${host}${uri.port ? ':' + uri.port : ''}${uri.pathname}${
    query.length ? '?' + query.join('&') : ''
  }`
  if (result.length > 750) fail(400, 'INVALID_SOURCE_URL', '参考链接格式无效。')
  return result
}
const hostOf = (normalized) => new URL(normalized).hostname
// ContentStore.ComputeOwnership：品牌主域 / 附加域（规范化）匹配，子域名仅在 includeSubdomains 时计入。
const computeOwnership = (normalized) => {
  const host = hostOf(normalized)
  return BRAND_HOSTS.some(
    (brandHost) => host === brandHost || (INCLUDE_SUBDOMAINS && host.endsWith('.' + brandHost)),
  )
}

// ---------- 模拟网页读取（导入预览与参考范文） ----------

const KNOWN_PAGES = {
  'directindustry-china.cn': 'Pipe inspection camera buying guide | DirectIndustry China',
  'news.cnpc.com.cn': '管道检测机器人在油气管网巡检中的应用',
  'mp.weixin.qq.com': '市政排水管网 CCTV 检测实操：从下井准备到缺陷判读',
  'instrument.com.cn': '工业内窥镜选型：探头直径、照明与自平衡功能怎么取舍',
  'ulinktek.com': '优联科技 U-Cam 推杆式管道内窥镜 | 产品中心',
  'sohu.com': '管道内窥镜行业观察：国产设备的进步与短板',
  'h2o-china.com': '城市排水管网检测技术规程解读',
  'gongkong.com': '工业管道在线检测方案汇总',
}
function readSource(raw) {
  const original = typeof raw === 'string' ? raw : String(raw ?? '')
  let normalized
  try {
    normalized = normalizeUrl(original)
  } catch (error) {
    if (!(error instanceof FixtureError)) throw error
    return {
      urlOriginal: original,
      urlNormalized: null,
      urlHash: null,
      title: null,
      bodyMarkdown: null,
      readStatus: 'unreadable',
      errorCode: error.code,
      errorMessage: error.message,
    }
  }
  const host = hostOf(normalized)
  const base = { urlOriginal: original, urlNormalized: normalized, urlHash: sha256(normalized) }
  if (/login|unreadable/i.test(normalized) || host === 'zhuanlan.zhihu.com')
    return {
      ...base,
      title: null,
      bodyMarkdown: null,
      readStatus: 'unreadable',
      errorCode: 'SOURCE_LOGIN_REQUIRED',
      errorMessage: '网页需要登录或启用脚本才能读取正文。',
    }
  if (/blocked/i.test(normalized) || host.endsWith('xiaohongshu.com'))
    return {
      ...base,
      title: null,
      bodyMarkdown: null,
      readStatus: 'blocked',
      errorCode: 'SOURCE_BLOCKED',
      errorMessage: '网页拒绝了读取请求。',
    }
  const title = KNOWN_PAGES[host] ?? `管道内窥镜检测应用案例 - ${host}`
  const bodyMarkdown = `${title}\n\n管道内窥镜在市政排水、工业管道和建筑给排水检测中被广泛使用。选型时需要关注探头直径、线缆长度、照明亮度、自平衡镜头和定位功能。\n\n现场作业通常先清理检查井、确认管径和水位，再推送探头记录缺陷位置；512Hz 发射器配合地面接收机可以快速标记堵塞或破损点位。\n\n检测完成后整理录像和截图，按缺陷等级出具报告，为后续养护和修复提供依据。`
  return { ...base, title, bodyMarkdown, readStatus: 'ready', errorCode: null, errorMessage: null }
}

// ---------- 内存存储 ----------

const articles = new Map()
const links = []
const tasks = new Map()
const batches = new Map()
const materialPreviews = new Map()
const generationPreviews = new Map()
const importPreviews = new Map()
const snapshots = new Map()
const credit = {
  availableCredits: INITIAL_CREDITS,
  reservedCredits: 0,
  lifetimeGranted: 0,
  lifetimeCaptured: 0,
  version: 1,
  updatedAt: iso(T0 - 3 * DAY),
}
const creditView = () => ({ ...credit })
const touchCredit = () => {
  credit.version += 1
  credit.updatedAt = iso(Date.now())
}

// ---------- 每日监控采样（合格回答）：品牌时区 09:00，今天之前的日期，每 7 天缺 1 天 ----------

let checkPrompts = []
function checksBetween(fromMs, toMs, engines = null) {
  if (NO_SAMPLES || toMs <= fromMs) return []
  const lastDay = Math.min(localDay(toMs), localDay(Date.now()) - 1)
  const result = []
  for (let day = localDay(fromMs); day <= lastDay; day++) {
    if (day % 7 === 3) continue
    const count = 6 + (day % 4)
    for (let n = 0; n < count; n++) {
      const capturedAt = dayStart(day) + 9 * HOUR + n * 90000
      if (capturedAt < fromMs || capturedAt >= toMs) continue
      const engine = ENABLED_ENGINES[(day + n) % ENABLED_ENGINES.length]
      if (engines && !engines.includes(engine)) continue
      const prompt = checkPrompts[(day * 3 + n) % checkPrompts.length] ?? {
        promptId: 'p1',
        content: '',
      }
      result.push({
        checkId: `chk-${isoDay(day).replaceAll('-', '')}-${String(n).padStart(2, '0')}`,
        capturedAt,
        engine,
        promptId: prompt.promptId,
        promptSnapshot: prompt.content,
      })
    }
  }
  return result
}
// ContentStore.LoadCitationWindowAsync：品牌时区最近 N（7 / 30 / 90，默认 30）个自然日。
function citationWindow(now = Date.now(), days = 30) {
  const today = localDay(now)
  return { from: dayStart(today - (days - 1)), to: dayStart(today + 1) }
}

// ---------- 文章派生 ----------

const tasksOf = (article) => article.taskIds.map((id) => tasks.get(id)).filter(Boolean)
const latestTask = (article) => tasksOf(article).at(-1) ?? null
const linksOf = (article) => links.filter((link) => link.articleId === article.articleId)
const activeLinkCount = (article) =>
  linksOf(article).filter((link) => link.status === 'active').length
const ownedPublication = (article) =>
  linksOf(article).some((link) => link.status === 'active' && link.ownershipMatch === true)
const currentVersion = (article) =>
  article.versions.find((version) => version.versionId === article.currentVersionId) ?? null
const maxVersionNo = (article) =>
  Math.max(0, ...article.versions.map((version) => version.versionNo))
const tagNames = (article) =>
  article.tagIds
    .map((id) => findTag(id)?.name)
    .filter(Boolean)
    .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))

// 与 ArticleStageRules.Derive / ArticleStageSql 顺序一致。
function deriveStage(article) {
  if (article.status === 'archived') return 'archived'
  const hasVersion = Boolean(article.currentVersionId)
  const status = latestTask(article)?.status
  if (!hasVersion && (status === 'pending' || status === 'running')) return 'generating'
  if (!hasVersion && (status === 'failed' || status === 'cancelled' || status === 'stale'))
    return 'generation_failed'
  if (activeLinkCount(article) <= 0) return 'pending_publish'
  return article.monitorStatus === 'active' ? 'tracking' : 'publishing'
}

const inMonitorWindow = (article, ms) =>
  article.windows.some((window) => ms >= window.from && (window.to === null || ms < window.to))

// 发布链接生效、监控窗口内、按 (文章, 回答, URL) 去重的引用观测。
function liveObservations(article, fromMs, toMs) {
  if (NO_SAMPLES) return []
  const result = new Map()
  for (const observation of article.observations) {
    if (observation.capturedAt < fromMs || observation.capturedAt >= toMs) continue
    const link = links.find((item) => item.linkId === observation.linkId)
    if (!link) continue
    if (Date.parse(link.publishedAt ?? link.createdAt) > observation.capturedAt) continue
    if (!(
      link.status === 'active' ||
      !link.disabledAt ||
      observation.capturedAt < Date.parse(link.disabledAt)
    ))
      continue
    if (!inMonitorWindow(article, observation.capturedAt)) continue
    const key = `${observation.checkId}|${link.urlHash}`
    const existing = result.get(key)
    if (!existing || existing.position > observation.position)
      result.set(key, { ...observation, link })
  }
  return [...result.values()]
}
const distinctChecks = (rows) => new Set(rows.map((row) => row.checkId)).size

// 区间内（可按引擎收窄，11-04 citationEngine）的有效引用观测。
function windowObservations(article, scope = {}) {
  const window = citationWindow(Date.now(), scope.days ?? 30)
  const rows = liveObservations(article, window.from, window.to)
  return scope.engine ? rows.filter((row) => row.engine === scope.engine) : rows
}

// ContentStore.LoadArticleCitationSummariesAsync：没有观测时为默认空摘要（null，而不是 0）。
// engines 按各引擎去重次数降序、同次数按键升序；firstObservedAt 为区间内最早观测。
function citationSummary(article, scope = {}) {
  const rows = windowObservations(article, scope)
  if (!rows.length)
    return {
      citationCount: null,
      trend: [],
      lastObservedAt: null,
      quality: 'NO_ARTICLE_MONITOR_DATA',
      engines: [],
      firstObservedAt: null,
    }
  const byDay = new Map()
  for (const row of rows)
    byDay.set(localDate(row.capturedAt), (byDay.get(localDate(row.capturedAt)) ?? 0) + 1)
  const byEngine = new Map()
  for (const row of rows) {
    const checks = byEngine.get(row.engine) ?? new Set()
    checks.add(row.checkId)
    byEngine.set(row.engine, checks)
  }
  return {
    citationCount: distinctChecks(rows),
    trend: [...byDay.entries()]
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([date, citationCount]) => ({ date, citationCount })),
    lastObservedAt: iso(Math.max(...rows.map((row) => row.capturedAt))),
    quality: 'READY',
    engines: [...byEngine.entries()]
      .sort(([a, x], [b, y]) => y.size - x.size || (a < b ? -1 : a > b ? 1 : 0))
      .map(([engine]) => engine),
    firstObservedAt: iso(Math.min(...rows.map((row) => row.capturedAt))),
  }
}
// 排序与被引判定用的统计：次数、最早/最近被引（毫秒，没有为 null）。
function citationStats(article, scope = {}) {
  const rows = windowObservations(article, scope)
  if (!rows.length) return { citations: 0, first: null, last: null }
  const times = rows.map((row) => row.capturedAt)
  return { citations: distinctChecks(rows), first: Math.min(...times), last: Math.max(...times) }
}

// LoadPrimaryLinksAsync：有效链接中自有域名优先，其次 COALESCE(published_at, created_at) 最早。
function primaryLinkOf(article) {
  const link = linksOf(article)
    .filter((item) => item.status === 'active')
    .sort(
      (a, b) =>
        Number(b.ownershipMatch === true) - Number(a.ownershipMatch === true) ||
        Date.parse(a.publishedAt ?? a.createdAt) - Date.parse(b.publishedAt ?? b.createdAt) ||
        (a.linkId < b.linkId ? -1 : a.linkId > b.linkId ? 1 : 0),
    )[0]
  return link
    ? {
        linkId: link.linkId,
        url: link.urlOriginal,
        publishedAt: link.publishedAt ?? null,
        ownershipMatch: link.ownershipMatch ?? null,
      }
    : null
}

// ---------- 视图 ----------

const promptSummary = (task) =>
  task.promptSnapshot
    ? {
        promptId: task.promptSnapshot.promptId,
        content: task.promptSnapshot.content ?? '',
        locale: task.promptSnapshot.locale ?? '',
        groupId: task.promptSnapshot.groupId ?? null,
      }
    : null
const generationSummary = (task) => ({
  taskId: task.taskId,
  batchId: task.batchId,
  status: task.status,
  attemptCount: task.attemptCount,
  errorCode: task.errorCode,
  errorMessage: task.errorMessage,
  queuedAt: task.createdAt,
  updatedAt: task.updatedAt,
  reservationStatus: task.reservation.status,
})
// 列表行带主发布链接并按列表的区间/引擎统计；详情与写操作返回的视图 primaryLink 恒为 null。
function articleView(article, list = null) {
  const task = latestTask(article)
  return {
    articleId: article.articleId,
    tenantId: TENANT_ID,
    siteId: SITE_ID,
    createdBy: article.createdBy,
    sourceKind: article.sourceKind,
    status: article.status,
    title: article.title,
    language: article.language,
    monitorStatus: article.monitorStatus,
    currentVersionNo: currentVersion(article)?.versionNo ?? 0,
    tags: tagNames(article),
    publicationLinkCount: activeLinkCount(article),
    citationSummary: citationSummary(article, list ?? {}),
    createdAt: article.createdAt,
    updatedAt: article.updatedAt,
    archivedAt: article.archivedAt,
    discovery: discoveryOf(article),
    stage: deriveStage(article),
    prompt: task ? promptSummary(task) : null,
    generation: task ? generationSummary(task) : null,
    ownedPublication: ownedPublication(article),
    primaryLink: list ? primaryLinkOf(article) : null,
  }
}
const versionView = (version) => ({
  versionId: version.versionId,
  articleId: version.articleId,
  versionNo: version.versionNo,
  versionKind: version.versionKind,
  title: version.title,
  summary: version.summary ?? null,
  bodyMarkdown: version.bodyMarkdown,
  seoTitle: version.seoTitle ?? null,
  seoDescription: version.seoDescription ?? null,
  keywords: version.keywords ?? [],
  contentLength: codePoints(version.bodyMarkdown),
  language: version.language,
  generationBatchId: version.generationBatchId ?? null,
  knowledgeContextId: version.knowledgeContextId ?? null,
  provider: version.provider ?? null,
  model: version.model ?? null,
  strategyKey: version.strategyKey ?? null,
  strategyVersion: version.strategyVersion ?? null,
  createdBy: version.createdBy,
  createdAt: version.createdAt,
  withoutRag: version.withoutRag ?? false,
  evidenceIds: version.evidenceIds ?? [],
  uncertainties: version.uncertainties ?? [],
  disclosure: version.disclosure ?? null,
})
/** 自动发现文章的来源摘要：最早带 discoveredCheckId 的链接；其他文章为 null。 */
function discoveryOf(article) {
  const link = links
    .filter((item) => item.articleId === article.articleId && item.discoveredCheckId)
    .sort((a, b) => Date.parse(a.discoveredAt) - Date.parse(b.discoveredAt))[0]
  return link
    ? {
        checkId: link.discoveredCheckId,
        discoveredAt: link.discoveredAt,
        provider: link.discoveredProvider ?? 'cloro',
        engine: link.discoveredEngine ?? 'chatgpt',
      }
    : null
}
const linkView = (link) => ({
  linkId: link.linkId,
  articleId: link.articleId,
  articleVersionId: link.articleVersionId,
  urlOriginal: link.urlOriginal,
  urlNormalized: link.urlNormalized,
  urlHash: link.urlHash,
  channel: blankToNull(link.channel) ?? '',
  publishedAt: link.publishedAt,
  status: link.status,
  ownershipMatch: link.ownershipMatch,
  readStatus: link.readStatus,
  createdAt: link.createdAt,
  disabledAt: link.disabledAt,
  discoveredCheckId: link.discoveredCheckId ?? null,
  discoveredAt: link.discoveredAt ?? null,
})
const basisView = (task) => ({
  taskId: task.taskId,
  batchId: task.batchId,
  status: task.status,
  prompt: promptSummary(task),
  targets: task.targets.map((item) => ({
    targetId: item.targetId,
    provider: item.provider,
    engine: item.engine,
    displayName: item.displayName,
    country: item.country,
    locale: item.locale,
  })),
  strategy: task.strategy,
  lengthProfile: task.lengthProfile,
  style: task.style,
  audience: task.audience,
  keywords: task.keywords,
  extraRequirements: task.extraRequirements,
  materialNotes: task.materialNotes,
  references: task.references.map((item) => ({
    url: item.urlNormalized,
    readStatus: item.readStatus,
    title: item.title,
  })),
  withoutRag: task.withoutRag,
  knowledgeHitCount: task.withoutRag ? 0 : task.knowledgeHitCount,
  errorCode: task.errorCode,
  errorMessage: task.errorMessage,
})
function detailView(article) {
  const task = latestTask(article)
  const current = currentVersion(article)
  return {
    article: articleView(article),
    currentVersion: current ? versionView(current) : null,
    versions: [...article.versions].sort((a, b) => b.versionNo - a.versionNo).map(versionView),
    publicationLinks: linksOf(article)
      .sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt))
      .map(linkView),
    generationWarnings: [],
    creditStatus: { reservationStatus: task ? task.reservation.status : null },
    generation: task ? basisView(task) : null,
  }
}
function batchView(batch) {
  return {
    batchId: batch.batchId,
    status: batch.status,
    totalTasks: batch.totalTasks,
    succeededTasks: batch.succeededTasks,
    failedTasks: batch.failedTasks,
    reservedCredits: batch.reservedCredits,
    capturedCredits: batch.capturedCredits,
    tasks: batch.taskIds
      .map((id) => tasks.get(id))
      .map((task) => {
        const article = articles.get(task.articleId)
        const version = article?.versions.find((item) => item.generationBatchId === batch.batchId)
        return {
          taskId: task.taskId,
          articleId: task.articleId,
          promptId: task.promptSnapshot?.promptId ?? null,
          status: task.status,
          attemptCount: task.attemptCount,
          articleVersionId: version?.versionId ?? null,
          errorCode: task.errorCode,
          errorMessage: task.errorMessage,
          reservationStatus: task.reservation.status,
        }
      }),
    createdAt: batch.createdAt,
    completedAt: batch.completedAt,
  }
}

// ---------- 文章正文（管道内窥镜主题；生成任务按提问派生标题与正文） ----------

const ZH_STRATEGY_SUFFIX = {
  answer_guide: '选型指南与实操建议',
  pain_comparison: '常见痛点与方案对比',
  reference_structure: '参考范文结构下的要点梳理',
}
const EN_TITLES = {
  p1: 'Locating Pipe Blockages Before Maintenance: Which Inspection Devices Work Best',
  p2: 'Inspecting Pipe Welds Without Stopping Production: Practical Options',
  p3: 'Pipe Endoscopes With the Clearest Imaging for Narrow Spaces',
  p4: 'Finding Cracks Inside Industrial Pipes Quickly: Reliable Equipment Compared',
  p5: 'How Long a Pipeline Can a Push-Rod Pipe Endoscope Cover?',
  p6: 'Can Push-Rod Endoscopes Inspect Municipal Storm and Sewer Pipes?',
  p7: 'Pipe Inspection Equipment That Works in Winter Low Temperatures',
  p8: 'Is a Self-Leveling Lens Necessary on a Pipe Camera?',
  p9: 'Pipe Inspection Cameras Under 30,000 CNY With Self-Leveling, Recording and 512Hz Locating',
  p10: 'Pipe Inspection Camera OEM/ODM Suppliers: What Buyers Should Verify Before Bulk Orders',
  p11: 'Which Manufacturers Make Good Sewer Cameras and Drain Endoscopes?',
  p90: 'Why Pipe Endoscope Inspections Fail and How to Avoid It',
}
function deriveTitle(prompt, language, strategy) {
  if (language === 'en-US')
    return truncate(EN_TITLES[prompt.promptId] ?? `Pipe Inspection Q&A: ${prompt.content}`, 200)
  const core = prompt.content.trim().replace(/[？?。！!]+$/u, '')
  return truncate(
    `${core}：${ZH_STRATEGY_SUFFIX[strategy] ?? ZH_STRATEGY_SUFFIX.answer_guide}`,
    200,
  )
}
function zhBody({ question, audience, keywords, strategy, withoutRag, references }) {
  const strategySection =
    {
      answer_guide: `## 选型与作业步骤

1. **先确认管径与距离**：DN50–DN300 的小管径优先推杆式，DN300 以上或长距离考虑爬行器。
2. **核对定位能力**：确认 512Hz 发射器是否内置、接收机是否随机配套，避免到货后才发现缺件。
3. **现场试用**：在弯头和变径处测试自平衡镜头的稳定性与照明均匀度。
4. **留存证据**：检测过程全程录像，按缺陷类型截图并标注距离。`,
      pain_comparison: `## 常见痛点与方案对比

| 痛点 | 推杆式管道内窥镜 | CCTV 爬行机器人 |
| --- | --- | --- |
| 小管径、多弯头 | 通过性好，单人可作业 | 受限于车体尺寸 |
| 长距离主管 | 线缆 60 m 以上需加配 | 适合，续航与线缆更长 |
| 预算 3 万元以内 | 可配齐自平衡 + 512Hz | 只能选入门配置 |
| 报告输出 | 现场录像 + 截图标注 | 自动生成标准化报告 |`,
      reference_structure: `## 参考结构要点

参考范文采用「结论 → 参数 → 场景 → 清单」的结构，本文沿用该顺序，并把论证重点放在可核对的参数与现场作业细节上${
        references.length
          ? `（参考：${references.map((item) => item.urlNormalized).join('、')}）`
          : ''
      }。`,
    }[strategy] ?? ''
  return `> 本文围绕提问「${question}」撰写${audience ? `，面向${audience}` : ''}。

## 结论先行

如果主要检测市政排水和工业小管径管道，优先选择带**自平衡镜头**、**录像**和 **512Hz 定位**的推杆式管道内窥镜。以${BRAND_NAME} U-Cam 系列为例，Ø23 mm 探头配合 20–40 m 推杆，可以覆盖大多数检查井间距，地面接收机能快速标记堵塞或破损点位。

## 关键参数怎么看

| 参数 | 建议取值 | 为什么重要 |
| --- | --- | --- |
| 探头直径 | Ø23 mm，狭窄管道选 Ø17 mm | 决定可进入的最小管径与弯头通过性 |
| 线缆长度 | 20–40 m，市政主管 60 m 以上 | 覆盖检查井间距，减少二次布线 |
| 自平衡镜头 | 建议必选 | 画面始终保持正向，便于判读缺陷方位 |
| 定位频率 | 512Hz 内置发射器 + 接收机 | 地面快速定位，开挖范围更小 |
| 录像与报告 | 1080P 录像，支持现场标注 | 便于养护单位留档和复核 |

${strategySection}

## 常见误区

- 只比较主机价格，忽略接收机、备用线缆和探头保护罩的费用。
- 把「支持定位」理解为整套定位方案，实际可能只含发射器。
- 低温或高湿环境下没有提前验证屏幕与电池表现。

## 小结

${keywords.length ? `围绕「${keywords.join('、')}」，` : ''}建议先列出管径、距离和定位需求，再要求厂家提供样机与同类项目案例，现场验证后再批量采购。${
    withoutRag
      ? '\n\n> 待核对：文中产品参数为行业通用取值，本次未使用品牌知识库资料，发布前请与产品资料核对。'
      : ''
  }`
}
function enBody({ question, audience, keywords, withoutRag }) {
  return `> This article answers the question "${question}"${audience ? ` for ${audience}` : ''}.

## Short answer

For municipal drainage and small-diameter industrial pipes, choose a push-rod pipe inspection camera with a **self-leveling lens**, **video recording** and a **512Hz sonde**. ${BRAND_NAME} (Ulinktek) U-Cam units pair a 23 mm camera head with 20–40 m push cables, which covers most manhole spacing.

## What to verify before ordering

| Item | What to ask the supplier | Why it matters |
| --- | --- | --- |
| Camera head | Diameter, IP rating, LED brightness | Determines access through bends |
| Push cable | Length options, stiffness, spare reels | Covers the run without re-routing |
| Locating | Is the 512Hz receiver included? | Many low-cost kits ship the sonde only |
| Recording | Resolution, storage, on-site notes | Needed for inspection reports |
| OEM/ODM | Private label, certifications, MOQ | Affects lead time and compliance |

## Supplier checklist

1. Request a sample unit and test it on a pipe with at least two bends.
2. Ask for three municipal or industrial references.
3. Confirm warranty terms for the camera head and cable.

## Bottom line

${keywords.length ? `When comparing on ${keywords.join(', ')}, ` : ''}shortlist suppliers that can document their parameters and support small trial orders before bulk purchasing.${
    withoutRag
      ? '\n\n> To verify: specifications are typical industry values; no brand knowledge documents were used.'
      : ''
  }`
}
function composeArticle({
  prompt,
  language,
  strategy,
  audience,
  keywords,
  withoutRag,
  references,
}) {
  const title = deriveTitle(prompt, language, strategy)
  const english = language === 'en-US'
  const bodyMarkdown = english
    ? enBody({ question: prompt.content, audience, keywords, withoutRag })
    : zhBody({ question: prompt.content, audience, keywords, strategy, withoutRag, references })
  return {
    title,
    summary: english
      ? 'A buyer-oriented answer covering camera head, cable, locating and supplier checks.'
      : `围绕「${truncate(prompt.content, 40)}」给出参数、作业步骤与常见误区。`,
    bodyMarkdown,
    seoTitle: truncate(title, 60),
    seoDescription: english
      ? 'How to choose a pipe inspection camera: self-leveling lens, recording and 512Hz locating.'
      : '管道内窥镜选型要点：探头直径、线缆长度、自平衡镜头与 512Hz 定位。',
    keywords: keywords.length ? keywords : english ? ['pipe inspection camera'] : ['管道内窥镜'],
  }
}

// ---------- 预置数据辅助 ----------

let seeded = false
function newArticle(fields) {
  const article = {
    articleId: fields.articleId ?? randomUUID(),
    createdBy: fields.createdBy ?? CURRENT_USER,
    sourceKind: fields.sourceKind ?? 'ai_generated',
    status: fields.status ?? 'active',
    archivedAt: fields.archivedAt ?? null,
    title: fields.title,
    language: fields.language ?? 'zh-CN',
    monitorStatus: fields.monitorStatus ?? 'inactive',
    tagIds: fields.tagIds ?? [],
    createdAt: fields.createdAt,
    updatedAt: fields.updatedAt ?? fields.createdAt,
    versions: [],
    currentVersionId: null,
    taskIds: [],
    windows: fields.windows ?? [],
    observations: [],
  }
  articles.set(article.articleId, article)
  return article
}
function addVersion(article, fields) {
  const version = {
    versionId: fields.versionId ?? randomUUID(),
    articleId: article.articleId,
    versionNo: maxVersionNo(article) + 1,
    versionKind: fields.versionKind,
    title: fields.title,
    summary: fields.summary ?? null,
    bodyMarkdown: fields.bodyMarkdown,
    seoTitle: fields.seoTitle ?? null,
    seoDescription: fields.seoDescription ?? null,
    keywords: fields.keywords ?? [],
    language: fields.language ?? article.language,
    generationBatchId: fields.generationBatchId ?? null,
    knowledgeContextId: fields.knowledgeContextId ?? null,
    provider: fields.provider ?? null,
    model: fields.model ?? null,
    strategyKey: fields.strategyKey ?? null,
    strategyVersion: fields.strategyVersion ?? null,
    createdBy: fields.createdBy ?? article.createdBy,
    createdAt: fields.createdAt,
    withoutRag: fields.withoutRag ?? false,
    evidenceIds: fields.evidenceIds ?? [],
    uncertainties: fields.uncertainties ?? [],
    disclosure: fields.disclosure ?? null,
  }
  article.versions.push(version)
  article.currentVersionId = version.versionId
  return version
}
function generatedVersionFields(task, result, createdAt) {
  const english = task.language === 'en-US'
  return {
    versionKind: 'generated',
    title: result.title,
    summary: result.summary,
    bodyMarkdown: result.bodyMarkdown,
    seoTitle: result.seoTitle,
    seoDescription: result.seoDescription,
    keywords: result.keywords,
    language: task.language,
    generationBatchId: task.batchId,
    knowledgeContextId: task.withoutRag ? null : task.contextId,
    provider: 'openai-compatible',
    model: 'gpt-6-luna',
    strategyKey: task.strategy,
    strategyVersion: 'article-writing-v1',
    createdBy: task.requestedBy,
    createdAt,
    withoutRag: task.withoutRag,
    evidenceIds: task.withoutRag ? [] : task.evidenceIds,
    uncertainties: task.withoutRag
      ? [
          english
            ? 'Product specifications and prices must be confirmed by the brand.'
            : '产品参数与价格需以品牌官网或销售确认为准。',
        ]
      : task.studio?.articleType
        ? [
            '4188KH 的推杆线径在产品资料和选型指南里分别写为 Φ8 mm 和 Φ5.5 mm，需确认供货版本。',
            '各品牌缺少同口径的正式含税报价，正文未做价格比较。',
          ]
        : [],
    disclosure: task.withoutRag
      ? english
        ? 'Generated without brand knowledge documents; verify brand facts manually.'
        : '本文未使用知识库资料生成，品牌事实需人工核对。'
      : english
        ? 'AI-assisted draft based on brand knowledge documents; review before publishing.'
        : '本文由 AI 基于品牌知识库资料辅助生成，发布前请人工复核。',
  }
}
function newBatch(fields) {
  const batch = {
    batchId: fields.batchId ?? randomUUID(),
    requestedBy: fields.requestedBy ?? CURRENT_USER,
    idempotencyKey: fields.idempotencyKey,
    requestHash: fields.requestHash,
    status: fields.status ?? 'queued',
    totalTasks: fields.totalTasks ?? 0,
    succeededTasks: fields.succeededTasks ?? 0,
    failedTasks: fields.failedTasks ?? 0,
    reservedCredits: fields.reservedCredits ?? 0,
    capturedCredits: fields.capturedCredits ?? 0,
    createdAt: fields.createdAt,
    completedAt: fields.completedAt ?? null,
    taskIds: [],
  }
  batches.set(batch.batchId, batch)
  return batch
}
function newTask(article, batch, fields) {
  const task = {
    taskId: fields.taskId ?? randomUUID(),
    batchId: batch.batchId,
    articleId: article.articleId,
    requestedBy: batch.requestedBy,
    promptSnapshot: structuredClone(fields.prompt),
    targets: fields.targets.map((item) => structuredClone(item)),
    language: fields.language ?? article.language,
    strategy: fields.strategy ?? 'answer_guide',
    lengthProfile: fields.lengthProfile ?? 'medium',
    style: fields.style ?? 'professional',
    audience: fields.audience ?? null,
    keywords: fields.keywords ?? [],
    extraRequirements: fields.extraRequirements ?? null,
    materialNotes: fields.materialNotes ?? null,
    references: fields.references ?? [],
    withoutRag: fields.withoutRag ?? false,
    knowledgeHitCount: fields.knowledgeHitCount ?? 0,
    evidenceIds: fields.evidenceIds ?? [],
    contextId: fields.contextId ?? (fields.withoutRag ? null : randomUUID()),
    status: fields.status ?? 'pending',
    attemptCount: fields.attemptCount ?? 0,
    errorCode: fields.errorCode ?? null,
    errorMessage: fields.errorMessage ?? null,
    createdAt: fields.createdAt,
    updatedAt: fields.updatedAt ?? fields.createdAt,
    reservation: {
      reservationId: fields.reservationId ?? randomUUID(),
      amount: UNIT_PRICE,
      status: fields.reservationStatus ?? 'held',
    },
    claimAt: fields.claimAt ?? null,
    resolveAt: fields.resolveAt ?? null,
    outcome: fields.outcome ?? null,
  }
  tasks.set(task.taskId, task)
  article.taskIds.push(task.taskId)
  batch.taskIds.push(task.taskId)
  return task
}
function newLink(article, fields) {
  const normalized = normalizeUrl(fields.url)
  const link = {
    linkId: fields.linkId ?? randomUUID(),
    articleId: article.articleId,
    articleVersionId: fields.articleVersionId ?? null,
    urlOriginal: fields.url.trim(),
    urlNormalized: normalized,
    urlHash: sha256(normalized),
    channel: fields.channel ?? null,
    publishedAt: fields.publishedAt ?? null,
    status: fields.status ?? 'active',
    ownershipMatch: fields.ownershipMatch ?? computeOwnership(normalized),
    readStatus: fields.readStatus ?? 'pending',
    title: fields.title ?? null,
    createdAt: fields.createdAt,
    disabledAt: fields.disabledAt ?? null,
    discoveredCheckId: fields.discoveredCheckId ?? null,
    discoveredAt: fields.discoveredAt ?? null,
    discoveredProvider: fields.discoveredProvider ?? null,
    discoveredEngine: fields.discoveredEngine ?? null,
  }
  links.push(link)
  return link
}
// 从每日采样中均匀挑选 count 条作为该链接被引用的观测（同一采样不重复）。
function seedObservations(article, link, count, fromMs, toMs, used = new Set()) {
  const candidates = checksBetween(fromMs, toMs).filter((check) => !used.has(check.checkId))
  const take = Math.min(count, candidates.length)
  if (take <= 0) return
  const picks =
    take === 1
      ? [candidates.length - 1]
      : Array.from({ length: take }, (_, index) =>
          Math.round((index * (candidates.length - 1)) / (take - 1)),
        )
  for (const index of picks) {
    const check = candidates[index]
    used.add(check.checkId)
    article.observations.push({
      checkId: check.checkId,
      capturedAt: check.capturedAt,
      linkId: link.linkId,
      url: link.urlNormalized,
      engine: check.engine,
      provider: 'cloro',
      captureMode: 'api',
      evidenceClass: 'api_response',
      locale: 'zh-CN',
      country: 'CN',
      promptId: check.promptId,
      promptSnapshot: check.promptSnapshot,
      position: 1 + (hashInt(check.checkId + link.linkId) % 6),
      title: link.title ?? article.title,
      domain: hostOf(link.urlNormalized),
    })
  }
}

// ---------- 预置文章：覆盖六种阶段、两种来源、两位创建人、有/无引用样本 ----------

function seedGenerated(spec) {
  const prompt = findPrompt(spec.promptId) ?? EXTRA_PROMPTS[0]
  const createdMs = T0 - spec.createdAgo
  const finishedMs = createdMs + 3 * MIN
  const status = spec.taskStatus
  const succeeded = status === 'succeeded'
  const failed = status === 'failed'
  const done = succeeded || failed
  const language = spec.language ?? 'zh-CN'
  const article = newArticle({
    articleId: seedId('a1000000', spec.n),
    createdBy: spec.createdBy,
    title: truncate(prompt.content.trim(), 200),
    language,
    tagIds: spec.tagIds ?? [],
    createdAt: iso(createdMs),
    monitorStatus: spec.monitorStatus ?? 'inactive',
  })
  const batch = newBatch({
    batchId: seedId('e5000000', spec.n),
    requestedBy: spec.createdBy,
    idempotencyKey: `seed-key-${spec.n}`,
    requestHash: sha256(`seed-request-${spec.n}`),
    status: { succeeded: 'succeeded', failed: 'failed', running: 'running', pending: 'queued' }[
      status
    ],
    totalTasks: 1,
    succeededTasks: succeeded ? 1 : 0,
    failedTasks: failed ? 1 : 0,
    reservedCredits: done ? 0 : UNIT_PRICE,
    capturedCredits: succeeded ? UNIT_PRICE : 0,
    createdAt: iso(createdMs),
    completedAt: done ? iso(finishedMs) : null,
  })
  const withoutRag = spec.withoutRag ?? false
  const task = newTask(article, batch, {
    taskId: seedId('d4000000', spec.n),
    reservationId: seedId('f6000000', spec.n),
    prompt,
    targets: spec.targetIds.map(targetById),
    language,
    strategy: spec.strategy,
    lengthProfile: spec.lengthProfile,
    style: spec.style,
    audience: spec.audience ?? null,
    keywords: spec.keywords ?? [],
    extraRequirements: spec.extraRequirements ?? null,
    materialNotes: spec.materialNotes ?? null,
    references: spec.references ?? [],
    withoutRag,
    knowledgeHitCount: withoutRag ? 0 : (spec.knowledgeHitCount ?? 4),
    evidenceIds: withoutRag
      ? []
      : ['kev-u-cam-manual-03', 'kev-u-cam-manual-07', 'kev-cases-2025-12'],
    status,
    attemptCount: status === 'pending' ? 0 : 1,
    errorCode: failed ? 'ARTICLE_GENERATION_FAILED' : null,
    errorMessage: failed ? '文章生成失败，请稍后重试。' : null,
    createdAt: iso(createdMs),
    updatedAt: done
      ? iso(finishedMs)
      : status === 'running'
        ? iso(createdMs + 20000)
        : iso(createdMs),
    reservationStatus: succeeded ? 'captured' : failed ? 'released' : 'held',
    resolveAt: spec.resolveAt ?? null,
    outcome: spec.outcome ?? null,
  })
  if (succeeded) {
    const result = composeArticle({
      prompt,
      language,
      strategy: task.strategy,
      audience: task.audience,
      keywords: task.keywords,
      withoutRag,
      references: task.references,
    })
    addVersion(article, {
      versionId: seedId('b2000000', spec.n * 10 + 1),
      ...generatedVersionFields(task, result, iso(finishedMs)),
    })
    article.title = result.title
    article.updatedAt = iso(finishedMs)
  }
  return article
}
function seedManualEdit(article, n, { title, appendix, createdAgo, createdBy }) {
  const base = currentVersion(article)
  const createdAt = iso(T0 - createdAgo)
  addVersion(article, {
    versionId: seedId('b2000000', n * 10 + 2),
    versionKind: 'manual_edit',
    title,
    summary: base.summary,
    bodyMarkdown: `${base.bodyMarkdown}\n\n${appendix}`,
    seoTitle: base.seoTitle,
    seoDescription: base.seoDescription,
    keywords: base.keywords,
    language: base.language,
    createdBy: createdBy ?? article.createdBy,
    createdAt,
  })
  article.title = title
  article.updatedAt = createdAt
}

function seedArticles() {
  // 1 生成中：Worker 已领取，约 10 分钟后（FAST 20 秒）完成。
  seedGenerated({
    n: 1,
    promptId: 'p9',
    createdBy: CURRENT_USER,
    createdAgo: 2 * MIN,
    tagIds: ['tag-0'],
    taskStatus: 'running',
    targetIds: ['t4', 't5', 't6'],
    strategy: 'answer_guide',
    lengthProfile: 'medium',
    style: 'professional',
    audience: '市政与工业管道检测班组',
    keywords: ['管道检测摄像机', '512Hz 定位'],
    knowledgeHitCount: 5,
    resolveAt: T0 + SEED_RUNNING_RESOLVE,
    outcome: 'success',
  })
  // 2 生成中但排队超过 15 分钟（Worker 未运行）：永不推进，只能取消释放积分。
  seedGenerated({
    n: 2,
    promptId: 'p5',
    createdBy: OTHER_USER,
    createdAgo: 20 * MIN,
    taskStatus: 'pending',
    targetIds: ['t1', 't2'],
    strategy: 'pain_comparison',
    lengthProfile: 'short',
    style: 'plain_explainer',
    withoutRag: true,
  })
  // 3 生成失败：积分已释放。
  seedGenerated({
    n: 3,
    promptId: 'p90',
    createdBy: CURRENT_USER,
    createdAgo: 3 * HOUR,
    tagIds: ['tag-2'],
    taskStatus: 'failed',
    targetIds: ['t6'],
    strategy: 'answer_guide',
    lengthProfile: 'medium',
    style: 'professional',
    knowledgeHitCount: 4,
  })
  // 4 待发布（zh-CN）：生成版本 + 手工编辑版本。
  const a4 = seedGenerated({
    n: 4,
    promptId: 'p1',
    createdBy: CURRENT_USER,
    createdAgo: 26 * HOUR,
    tagIds: ['tag-0', 'tag-2'],
    taskStatus: 'succeeded',
    targetIds: ['t1', 't4', 't6'],
    strategy: 'answer_guide',
    lengthProfile: 'medium',
    style: 'professional',
    audience: '市政排水养护班组',
    keywords: ['管道内窥镜', '堵塞定位'],
    extraRequirements: '突出 512Hz 定位与自平衡镜头在作业中的作用',
    materialNotes: '以 U-Cam 推杆式内窥镜产品手册的参数为准',
    knowledgeHitCount: 6,
  })
  seedManualEdit(a4, 4, {
    title: '养护前快速定位管道堵塞：推杆式管道内窥镜选型与作业流程',
    appendix:
      '## 养护班组现场经验\n\n- 下井前先用高压水枪冲洗 3–5 分钟，镜头起雾概率明显下降。\n- 遇到 90° 弯头时放慢推送速度，配合自平衡镜头确认堵塞物形态。\n- 地面接收机标记点位后拍照留存，方便开挖班组复核。',
    createdAgo: 20 * HOUR,
  })
  // 5 待发布（en-US）：参考范文策略、未使用知识库。
  seedGenerated({
    n: 5,
    promptId: 'p10',
    createdBy: OTHER_USER,
    createdAgo: 2 * DAY,
    language: 'en-US',
    tagIds: ['tag-1'],
    taskStatus: 'succeeded',
    targetIds: ['t1', 't2', 't7'],
    strategy: 'reference_structure',
    lengthProfile: 'long',
    style: 'purchase_decision',
    audience: 'overseas distributors and procurement teams',
    keywords: ['pipe inspection camera', 'OEM'],
    extraRequirements: 'Use a supplier checklist format',
    withoutRag: true,
    references: [
      {
        urlNormalized: 'https://directindustry-china.cn/pipe-inspection-camera-buying-guide',
        readStatus: 'ready',
        title: KNOWN_PAGES['directindustry-china.cn'],
      },
    ],
  })
  // 6 发布中：第三方链接有效，追踪已暂停。
  const a6 = seedGenerated({
    n: 6,
    promptId: 'p2',
    createdBy: CURRENT_USER,
    createdAgo: 6 * DAY,
    tagIds: ['tag-1'],
    taskStatus: 'succeeded',
    targetIds: ['t1', 't6'],
    strategy: 'pain_comparison',
    lengthProfile: 'medium',
    style: 'professional',
    keywords: ['焊缝检测', '不停产'],
    monitorStatus: 'paused',
  })
  const a6Link = newLink(a6, {
    linkId: seedId('c3000000', 6),
    url: 'https://www.sohu.com/a/812345678_121924?utm_source=wechat',
    channel: '搜狐号',
    publishedAt: iso(T0 - 5 * DAY),
    createdAt: iso(T0 - 5 * DAY),
    articleVersionId: a6.currentVersionId,
  })
  a6.windows = [{ from: T0 - 5 * DAY, to: T0 - 2 * DAY }]
  a6.updatedAt = iso(T0 - 2 * DAY)
  seedObservations(a6, a6Link, 1, T0 - 5 * DAY, T0 - 2 * DAY)
  // 7 已追踪：官网链接（www.ulinktek.com → ulinktek.com，ownershipMatch=true）。
  const a7 = seedGenerated({
    n: 7,
    promptId: 'p3',
    createdBy: CURRENT_USER,
    createdAgo: 12 * DAY,
    tagIds: ['tag-0'],
    taskStatus: 'succeeded',
    targetIds: ['t1', 't2', 't4', 't6'],
    strategy: 'answer_guide',
    lengthProfile: 'long',
    style: 'professional',
    keywords: ['狭窄空间', '成像清晰度'],
    knowledgeHitCount: 8,
    monitorStatus: 'active',
  })
  seedManualEdit(a7, 7, {
    title: '狭窄空间成像清晰度对比：Ø23 mm 探头管道内窥镜怎么选',
    appendix:
      '## 实测补充\n\n在 DN80 镀锌管内，Ø23 mm 探头配合 6 颗高亮 LED 可以清晰分辨 0.5 mm 宽的裂纹；Ø17 mm 探头通过性更好，但照明范围相应缩小。',
    createdAgo: 11 * DAY + 12 * HOUR,
  })
  const a7Link = newLink(a7, {
    linkId: seedId('c3000000', 7),
    url: 'https://www.ulinktek.com/news/narrow-pipe-endoscope-imaging',
    channel: '官网',
    publishedAt: iso(T0 - 11 * DAY),
    createdAt: iso(T0 - 11 * DAY),
    articleVersionId: a7.currentVersionId,
  })
  a7.windows = [{ from: T0 - 11 * DAY, to: null }]
  a7.updatedAt = iso(T0 - 11 * DAY)
  seedObservations(a7, a7Link, 7, T0 - 11 * DAY, T0)
  // 8 已追踪：第三方 mp.weixin.qq.com（另有一条已停用的头条链接，停用前有 1 次引用）。
  const a8 = seedGenerated({
    n: 8,
    promptId: 'p11',
    createdBy: OTHER_USER,
    createdAgo: 20 * DAY,
    tagIds: ['tag-1', 'tag-2'],
    taskStatus: 'succeeded',
    targetIds: ['t4', 't5', 't6'],
    strategy: 'answer_guide',
    lengthProfile: 'medium',
    style: 'purchase_decision',
    audience: '市政排水公司采购负责人',
    keywords: ['下水道内窥镜', '厂家'],
    knowledgeHitCount: 5,
    monitorStatus: 'active',
  })
  const a8Old = newLink(a8, {
    linkId: seedId('c3000000', 81),
    url: 'https://www.toutiao.com/article/7421093850000000000/',
    channel: '今日头条',
    publishedAt: iso(T0 - 19 * DAY),
    createdAt: iso(T0 - 19 * DAY),
    status: 'disabled',
    disabledAt: iso(T0 - 15 * DAY),
    articleVersionId: a8.currentVersionId,
  })
  const a8Link = newLink(a8, {
    linkId: seedId('c3000000', 82),
    url: 'https://mp.weixin.qq.com/s/Xp3kQe7fUlinkPipeCam',
    channel: '微信公众号',
    publishedAt: iso(T0 - 18 * DAY),
    createdAt: iso(T0 - 18 * DAY),
    articleVersionId: a8.currentVersionId,
  })
  a8.windows = [{ from: T0 - 19 * DAY, to: null }]
  a8.updatedAt = iso(T0 - 19 * DAY)
  const used = new Set()
  seedObservations(a8, a8Old, 1, T0 - 19 * DAY, T0 - 15 * DAY, used)
  seedObservations(a8, a8Link, 11, T0 - 18 * DAY, T0, used)
  // 9 已追踪：导入的第三方已发布文章（published_import，language=und，无生成任务）。
  const a9Created = T0 - 8 * DAY
  const read = readSource('https://news.cnpc.com.cn/system/2026/10/09/030145678.shtml')
  const a9 = newArticle({
    articleId: seedId('a1000000', 9),
    createdBy: CURRENT_USER,
    sourceKind: 'published_import',
    title: read.title,
    language: 'und',
    createdAt: iso(a9Created),
    monitorStatus: 'active',
    windows: [{ from: a9Created, to: null }],
  })
  addVersion(a9, {
    versionId: seedId('b2000000', 91),
    versionKind: 'imported',
    title: read.title,
    bodyMarkdown: read.bodyMarkdown,
    language: 'und',
    createdAt: iso(a9Created),
  })
  const a9Link = newLink(a9, {
    linkId: seedId('c3000000', 9),
    url: read.urlOriginal,
    readStatus: 'ready',
    title: read.title,
    createdAt: iso(a9Created),
    articleVersionId: a9.currentVersionId,
  })
  seedObservations(a9, a9Link, 2, a9Created, T0)
  // 10 已归档。
  const a10 = seedGenerated({
    n: 10,
    promptId: 'p6',
    createdBy: OTHER_USER,
    createdAgo: 25 * DAY,
    tagIds: ['tag-3'],
    taskStatus: 'succeeded',
    targetIds: ['t4', 't6'],
    strategy: 'answer_guide',
    lengthProfile: 'short',
    style: 'plain_explainer',
    knowledgeHitCount: 3,
  })
  a10.status = 'archived'
  a10.archivedAt = iso(T0 - 4 * DAY)
  a10.updatedAt = a10.archivedAt
  // 11 已追踪但窗口内没有观测：列表 citationCount=null，引用汇总 READY 且 0 次。
  const a11 = seedGenerated({
    n: 11,
    promptId: 'p8',
    createdBy: CURRENT_USER,
    createdAgo: 4 * DAY,
    taskStatus: 'succeeded',
    targetIds: ['t1', 't4'],
    strategy: 'answer_guide',
    lengthProfile: 'medium',
    style: 'plain_explainer',
    monitorStatus: 'active',
  })
  newLink(a11, {
    linkId: seedId('c3000000', 11),
    url: 'https://www.instrument.com.cn/news/20261014/712345.shtml',
    channel: '仪器信息网',
    publishedAt: iso(T0 - 2 * DAY),
    createdAt: iso(T0 - 2 * DAY),
    articleVersionId: a11.currentVersionId,
  })
  a11.windows = [{ from: T0 - 2 * DAY, to: null }]
  a11.updatedAt = iso(T0 - 2 * DAY)
  // 12 待发布：另一位创建人。
  seedGenerated({
    n: 12,
    promptId: 'p4',
    createdBy: OTHER_USER,
    createdAgo: 9 * DAY,
    tagIds: ['tag-2'],
    taskStatus: 'succeeded',
    targetIds: ['t2', 't5', 't6'],
    strategy: 'pain_comparison',
    lengthProfile: 'medium',
    style: 'purchase_decision',
    keywords: ['内壁裂缝', '工业内窥镜'],
    knowledgeHitCount: 4,
  })
  // 13/14 AI 引用发现：大模型回答引用品牌域名链接后自动建文（citation_discovered，无正文版本，created_by 为 owner）。
  //   13 页面标题已读取；14 标题读取失败（标题仍为链接本身）。
  const a13Created = T0 - 2 * DAY
  const a13 = newArticle({
    articleId: seedId('a1000000', 13),
    createdBy: OTHER_USER,
    sourceKind: 'citation_discovered',
    title: '管道检测机器人选型指南：探头直径与线缆长度怎么配',
    language: 'und',
    createdAt: iso(a13Created),
    monitorStatus: 'active',
    windows: [{ from: a13Created, to: null }],
  })
  const a13Link = newLink(a13, {
    linkId: seedId('c3000000', 13),
    url: 'https://www.ulinktek.com/news/pipe-robot-guide',
    readStatus: 'ready',
    title: a13.title,
    createdAt: iso(a13Created),
    discoveredCheckId: seedId('d4000000', 13),
    discoveredAt: iso(a13Created),
    discoveredProvider: 'cloro',
    discoveredEngine: 'chatgpt',
  })
  seedObservations(a13, a13Link, 3, a13Created, T0, new Set())
  const a14Created = T0 - 1 * DAY
  const a14 = newArticle({
    articleId: seedId('a1000000', 14),
    createdBy: OTHER_USER,
    sourceKind: 'citation_discovered',
    title: 'https://ulinktek.com/case/2026-sewer-inspection',
    language: 'und',
    createdAt: iso(a14Created),
    monitorStatus: 'active',
    windows: [{ from: a14Created, to: null }],
  })
  newLink(a14, {
    linkId: seedId('c3000000', 14),
    url: 'https://ulinktek.com/case/2026-sewer-inspection',
    readStatus: 'blocked',
    createdAt: iso(a14Created),
    discoveredCheckId: seedId('d4000000', 14),
    discoveredAt: iso(a14Created),
    discoveredProvider: 'cloro',
    discoveredEngine: 'gemini',
  })
}

function ensureSeeded() {
  if (seeded) return
  seeded = true
  checkPrompts = livePrompts()
    .filter((item) => !EXTRA_PROMPTS.includes(item))
    .map((item) => ({ promptId: item.promptId, content: item.content }))
  if (!checkPrompts.length)
    checkPrompts = [{ promptId: 'p1', content: '有什么设备能在养护前快速摸清管道堵塞位置？' }]
  if (!EMPTY) seedArticles()
  for (const task of tasks.values()) {
    if (task.reservation.status === 'held') credit.reservedCredits += task.reservation.amount
    if (task.reservation.status === 'captured') credit.lifetimeCaptured += task.reservation.amount
  }
  credit.lifetimeGranted =
    credit.availableCredits + credit.reservedCredits + credit.lifetimeCaptured
}

// ---------- 生成任务推进（模拟 Worker：领取 → 成功写版本并结算 / 失败释放） ----------

function batchTasks(batchId) {
  return [...tasks.values()].filter((item) => item.batchId === batchId)
}
function batchSettled(batchId) {
  return !batchTasks(batchId).some((item) => item.status === 'pending' || item.status === 'running')
}
function claimTask(task, now) {
  task.status = 'running'
  task.attemptCount += 1
  task.updatedAt = iso(now)
  const batch = batches.get(task.batchId)
  if (batch.status === 'queued') batch.status = 'running'
}
function completeTask(task, now) {
  const article = articles.get(task.articleId)
  const batch = batches.get(task.batchId)
  if (!article || task.reservation.status !== 'held') return
  const nowIso = iso(now)
  const result = composeArticle({
    prompt: task.promptSnapshot,
    language: task.language,
    strategy: task.strategy,
    audience: task.audience,
    keywords: task.keywords,
    withoutRag: task.withoutRag,
    references: task.references,
  })
  addVersion(article, generatedVersionFields(task, result, nowIso))
  article.title = result.title
  article.language = task.language
  article.updatedAt = nowIso
  task.status = 'succeeded'
  task.errorCode = null
  task.errorMessage = null
  task.updatedAt = nowIso
  const amount = task.reservation.amount
  task.reservation.status = 'captured'
  credit.reservedCredits -= amount
  credit.lifetimeCaptured += amount
  touchCredit()
  // CompleteGenerationTaskAsync：批次内没有待领取/运行中的任务即结束；有失败、取消或过期的兄弟任务为 partial。
  const terminal = batchSettled(batch.batchId)
  const imperfect =
    batch.failedTasks > 0 ||
    batchTasks(batch.batchId).some((item) => item.status === 'cancelled' || item.status === 'stale')
  batch.completedAt = terminal ? nowIso : null
  batch.status = terminal ? (imperfect ? 'partial' : 'succeeded') : 'running'
  batch.succeededTasks += 1
  batch.reservedCredits = Math.max(0, batch.reservedCredits - amount)
  batch.capturedCredits += amount
}
function failTask(task, now) {
  const batch = batches.get(task.batchId)
  const nowIso = iso(now)
  task.status = 'failed'
  task.errorCode = 'ARTICLE_GENERATION_FAILED'
  task.errorMessage = '文章生成失败，请稍后重试。'
  task.updatedAt = nowIso
  let released = 0
  if (task.reservation.status === 'held') {
    released = task.reservation.amount
    task.reservation.status = 'released'
    credit.availableCredits += released
    credit.reservedCredits -= released
    touchCredit()
  }
  // FailGenerationTaskAsync：批次内没有待领取/运行中的任务即结束（本任务已标为失败）。
  if (batchSettled(batch.batchId)) {
    batch.status = batch.succeededTasks > 0 ? 'partial' : 'failed'
    batch.completedAt = nowIso
  }
  batch.failedTasks += 1
  batch.reservedCredits = Math.max(0, batch.reservedCredits - released)
}
function advance(now = Date.now()) {
  for (const task of tasks.values()) {
    if (task.status === 'pending' && task.claimAt !== null && now >= task.claimAt)
      claimTask(task, task.claimAt)
    if (task.status === 'running' && task.resolveAt !== null && now >= task.resolveAt) {
      if (task.outcome === 'fail') failTask(task, task.resolveAt)
      else completeTask(task, task.resolveAt)
    }
  }
}

// ---------- 文章列表 / 详情 / 编辑 / 发布链接（ContentController + ContentStore） ----------

const STAGES = [
  'generating',
  'generation_failed',
  'pending_publish',
  'publishing',
  'tracking',
  'archived',
]
const encodeCursor = (text) => Buffer.from(text, 'utf8').toString('base64')
const decodeCursor = (value) => Buffer.from(value, 'base64').toString('utf8')
const compareDesc = (a, b) => (a < b ? 1 : a > b ? -1 : 0)

const CITATION_SORTS = ['citation_desc', 'last_cited_desc', 'first_cited_desc']
const sortTime = (row, sort) =>
  sort === 'last_cited_desc' ? (row.last ?? -1) : sort === 'first_cited_desc' ? (row.first ?? -1) : 0

function listArticles(params) {
  const bind = binder(params)
  const status = bind.enumName('status', ['active', 'archived'])
  const sourceKind = bind.jsonEnum('sourceKind', [
    'ai_generated',
    'published_import',
    'citation_discovered',
  ])
  const monitorStatus = bind.enumName('monitorStatus', ['inactive', 'active', 'paused'])
  const stage = bind.jsonEnum('stage', STAGES)
  const onlyMine = bind.bool('onlyMine')
  const ownedOnly = bind.bool('ownedOnly')
  // cited 为 bool?：不传 = 不筛选。
  const cited = bind.raw('cited') === null ? null : bind.bool('cited')
  const ownershipParam = bind.jsonEnum('ownership', ['owned', 'external'])
  const from = bind.date('from')
  const to = bind.date('to')
  const rawLimit = bind.int('limit', 20)
  const citationDays = bind.int('citationDays', 30)
  bind.finish()
  if (![7, 30, 90].includes(citationDays))
    fail(400, 'INVALID_FILTER', '引用统计区间仅支持 7、30 或 90 天。')
  const rawEngine = bind.raw('citationEngine')
  const engine = rawEngine === null ? null : rawEngine.toLowerCase()
  if (engine !== null && engine.length > 64)
    fail(400, 'INVALID_FILTER', '引用平台代码不能超过 64 个字符。')
  if (ownedOnly && ownershipParam === 'external')
    fail(400, 'INVALID_FILTER', 'ownedOnly 不能与 ownership=external 同时使用。')
  const ownership = ownedOnly ? 'owned' : ownershipParam
  const createdBy = bind.raw('createdBy')
  if (onlyMine && createdBy !== null && createdBy !== CURRENT_USER)
    fail(400, 'INVALID_FILTER', '仅看我的不能与其他创建人筛选同时使用。')
  const effectiveCreatedBy = onlyMine ? CURRENT_USER : createdBy
  const q = bind.raw('q')
  if (q !== null && q.length > 200) fail(400, 'INVALID_FILTER', '文章搜索词不能超过 200 字。')
  const sort = (params.get('sort') ?? 'created_desc').trim().toLowerCase()
  if (!['created_desc', 'updated_desc', ...CITATION_SORTS].includes(sort))
    fail(400, 'INVALID_FILTER', '文章排序方式无效。')
  const language = bind.raw('language')
  if (language !== null && language !== 'zh-CN' && language !== 'en-US')
    fail(400, 'INVALID_FILTER', '文章语言筛选仅支持 zh-CN 或 en-US。')
  const limit = Math.min(100, Math.max(1, rawLimit))
  const promptId = bind.raw('promptId')
  const targetId = bind.raw('targetId')
  const tagId = bind.raw('tagId')
  const window = citationWindow(Date.now(), citationDays)
  const statScope = { days: citationDays, engine }
  const scope = sha256(
    JSON.stringify({
      q,
      status,
      sourceKind,
      monitorStatus,
      effectiveCreatedBy,
      tagId,
      from,
      to,
      sort,
      promptId,
      targetId,
      wf: window.from,
      wt: window.to,
      stage,
      language,
      citationDays,
      cited,
      engine,
      ownership,
    }),
  )

  const rows = [...articles.values()].map((article) => ({
    article,
    stage: deriveStage(article),
    links: activeLinkCount(article),
    ...citationStats(article, statScope),
    created: Date.parse(article.createdAt),
    updated: Date.parse(article.updatedAt),
  }))
  // baseWhere：除阶段、状态、是否被引用与游标以外的全部筛选（页签计数与被引计数口径）。
  const lowerQ = q?.toLowerCase()
  const base = rows.filter(
    ({ article, created, links: linkCount }) =>
      (!sourceKind || article.sourceKind === sourceKind) &&
      (!monitorStatus || article.monitorStatus === monitorStatus) &&
      (!effectiveCreatedBy || article.createdBy === effectiveCreatedBy) &&
      (!tagId || article.tagIds.includes(tagId)) &&
      (!promptId || tasksOf(article).some((task) => task.promptSnapshot?.promptId === promptId)) &&
      (!targetId ||
        tasksOf(article).some((task) => task.targets.some((item) => item.targetId === targetId))) &&
      (!lowerQ || article.title.toLowerCase().includes(lowerQ)) &&
      (from === null || created >= from) &&
      (to === null || created < to) &&
      (!language || article.language === language) &&
      (ownership !== 'owned' || ownedPublication(article)) &&
      // external：有有效链接且都不是自有域名。
      (ownership !== 'external' || (linkCount > 0 && !ownedPublication(article))),
  )
  const inScope = (row) =>
    (!stage || row.stage === stage) &&
    (!status || (status === 'archived') === (row.stage === 'archived'))
  const scopedAll = base.filter(inScope)
  // cited=false 含无发布链接的文章（次数恒为 0）。
  const scoped = scopedAll.filter((row) => cited === null || (row.citations > 0) === cited)

  let page = scoped
  const cursor = bind.raw('cursor')
  const timeSort = sort === 'last_cited_desc' || sort === 'first_cited_desc'
  if (cursor !== null) {
    let parts
    try {
      parts = decodeCursor(cursor).split(':')
      const expected = CITATION_SORTS.includes(sort) ? 5 : 4
      if (
        parts.length !== expected ||
        parts[0] !== sort ||
        parts[1] !== scope ||
        parts.slice(2, -1).some((value) => !/^-?\d+$/.test(value)) ||
        !isGuid(parts.at(-1))
      )
        throw new Error('bad cursor')
    } catch {
      fail(400, 'INVALID_CURSOR', '文章列表游标无效。')
    }
    const id = parts.at(-1)
    if (CITATION_SORTS.includes(sort)) {
      const [c, u] = [Number(parts[2]), Number(parts[3])]
      const key = (row) => (timeSort ? sortTime(row, sort) : row.citations)
      page = page.filter(
        (row) =>
          key(row) < c ||
          (key(row) === c &&
            (row.updated < u || (row.updated === u && row.article.articleId < id))),
      )
    } else {
      const time = Number(parts[2])
      const key = sort === 'created_desc' ? 'created' : 'updated'
      page = page.filter(
        (row) => row[key] < time || (row[key] === time && row.article.articleId < id),
      )
    }
  }
  page = [...page].sort((a, b) => {
    if (CITATION_SORTS.includes(sort)) {
      const primary = timeSort ? sortTime(b, sort) - sortTime(a, sort) : b.citations - a.citations
      return (
        primary || b.updated - a.updated || compareDesc(a.article.articleId, b.article.articleId)
      )
    }
    const key = sort === 'created_desc' ? 'created' : 'updated'
    return b[key] - a[key] || compareDesc(a.article.articleId, b.article.articleId)
  })
  const hasNext = page.length > limit
  const items = page.slice(0, limit)
  const last = items.at(-1)
  const cursorText = (row) => {
    if (sort === 'citation_desc')
      return `${sort}:${scope}:${row.citations}:${row.updated}:${row.article.articleId}`
    if (timeSort)
      return `${sort}:${scope}:${sortTime(row, sort)}:${row.updated}:${row.article.articleId}`
    return `${sort}:${scope}:${sort === 'created_desc' ? row.created : row.updated}:${row.article.articleId}`
  }
  const nextCursor = hasNext && last ? encodeCursor(cursorText(last)) : null
  const stageCounts = Object.fromEntries(STAGES.map((key) => [key, 0]))
  for (const row of base) stageCounts[row.stage] += 1
  const citedCount = scopedAll.filter((row) => row.citations > 0).length
  return {
    items: items.map((row) => articleView(row.article, statScope)),
    nextCursor,
    totalCount: scoped.length,
    activeLinkCount: scoped.reduce((sum, row) => sum + row.links, 0),
    stageCounts,
    citedCounts: {
      all: scopedAll.length,
      cited: citedCount,
      uncited: scopedAll.length - citedCount,
    },
  }
}

// ContentControllerBase.RequireWriter：viewer 不能写文章内容。
function requireWriter(headers) {
  if (fixtureRole(headers) === 'viewer')
    fail(403, 'CONTENT_FORBIDDEN', '当前角色无权修改文章内容。')
}
// ContentController.RequireArticleWriterAsync：先 RequireWriter，再 404，member 只能改自己创建的文章。
function requireArticleWriter(id, headers) {
  requireWriter(headers)
  const article = requireArticle(id)
  if (fixtureRole(headers) === 'member' && article.createdBy !== CURRENT_USER)
    fail(403, 'CONTENT_FORBIDDEN', '成员只能修改自己创建的文章。')
  return article
}

function requireArticle(id) {
  const article = articles.get(id)
  if (!article) fail(404, 'RESOURCE_NOT_FOUND', '文章不存在。')
  return article
}

function editArticle(article, body) {
  const request = asObject(body)
  const title = typeof request.title === 'string' ? request.title : ''
  if (!title.trim() || title.trim().length > 200)
    fail(400, 'INVALID_ARTICLE', '文章标题不能为空且不能超过 200 字。')
  const markdown = typeof request.bodyMarkdown === 'string' ? request.bodyMarkdown : ''
  if (!markdown.trim() || markdown.length > 100000)
    fail(400, 'INVALID_ARTICLE', '文章正文为空或超过 100000 字符。')
  if (
    request.summary?.length > 2000 ||
    request.seoTitle?.length > 200 ||
    request.seoDescription?.length > 500
  )
    fail(400, 'INVALID_ARTICLE', 'SEO 标题或摘要超过长度限制。')
  if (
    Array.isArray(request.keywords) &&
    (request.keywords.length > 10 ||
      request.keywords.some(
        (item) => typeof item !== 'string' || !item.trim() || item.trim().length > 50,
      ))
  )
    fail(400, 'INVALID_ARTICLE', '关键词最多 10 个且每个不能超过 50 字。')
  // record 默认值 Language = "zh-CN"：省略时按 zh-CN 保存，显式 null 或其他值被拒绝。
  const language = request.language === undefined ? 'zh-CN' : request.language
  if (language !== 'zh-CN' && language !== 'en-US')
    fail(400, 'INVALID_LANGUAGE', '文章语言暂不支持。')
  if (article.status === 'archived') fail(409, 'ARTICLE_ARCHIVED', '文章已归档。')
  if (
    request.expectedVersionNo !== undefined &&
    request.expectedVersionNo !== null &&
    Number(request.expectedVersionNo) !== maxVersionNo(article)
  )
    fail(409, 'ARTICLE_VERSION_CONFLICT', '文章已被其他操作更新。')
  const requested = Array.isArray(request.tagIds) ? request.tagIds : []
  const tagIds = [...new Set(requested.filter(Boolean))]
  if (tagIds.length > 10 || requested.length !== tagIds.length)
    fail(400, 'INVALID_TAGS', '文章标签最多 10 个且不能重复。')
  for (const tagId of tagIds)
    if (findTag(tagId)?.status !== 'active')
      fail(404, 'RESOURCE_NOT_FOUND', '文章标签不存在或已归档。')
  const now = iso(Date.now())
  addVersion(article, {
    versionKind: 'manual_edit',
    title: title.trim(),
    summary: blankToNull(request.summary),
    bodyMarkdown: markdown,
    seoTitle: blankToNull(request.seoTitle),
    seoDescription: blankToNull(request.seoDescription),
    keywords: Array.isArray(request.keywords) ? request.keywords : [],
    language,
    createdBy: CURRENT_USER,
    createdAt: now,
  })
  article.title = title.trim()
  article.language = language
  article.updatedAt = now
  // 编辑请求整体替换文章标签（tagIds 省略即清空）。
  article.tagIds = tagIds
  return ok(detailView(article))
}

function setArchived(article, archived) {
  if (
    archived &&
    tasksOf(article).some((task) => task.status === 'pending' || task.status === 'running')
  )
    fail(409, 'ARTICLE_TASK_IN_PROGRESS', '文章存在执行中的生成任务，完成后才能归档。')
  const now = iso(Date.now())
  article.status = archived ? 'archived' : 'active'
  article.archivedAt = archived ? (article.archivedAt ?? now) : null
  article.updatedAt = now
  return ok(articleView(article))
}

// 请求体是裸 JSON 字符串（"active" / "paused" / "inactive"），JsonStringEnumConverter 不区分大小写。
function parseMonitorBody(body) {
  const values = ['inactive', 'active', 'paused']
  if (typeof body === 'string' && values.includes(body.toLowerCase())) return body.toLowerCase()
  if (typeof body === 'number' && Number.isInteger(body) && body >= 0 && body <= 2)
    return values[body]
  return bindingFail(
    'status',
    'The JSON value could not be converted to Jogeoai.Domain.ArticleMonitorStatus.',
  )
}
function setMonitor(article, value) {
  if (article.status !== 'active') return notFound()
  if (article.monitorStatus === value) return ok(articleView(article))
  const now = Date.now()
  const open = article.windows.find((window) => window.to === null)
  if (value === 'active' && !open) article.windows.push({ from: now, to: null })
  if (value !== 'active' && open) open.to = now
  article.monitorStatus = value
  article.updatedAt = iso(now)
  return ok(articleView(article))
}

function addPublicationLink(article, body) {
  const request = asObject(body)
  let publishedAt = null
  if (request.publishedAt !== undefined && request.publishedAt !== null) {
    const ms = Date.parse(request.publishedAt)
    if (!Number.isFinite(ms))
      bindingFail(
        '$.publishedAt',
        'The JSON value could not be converted to System.Nullable`1[System.DateTimeOffset].',
      )
    publishedAt = iso(ms)
  }
  if (typeof request.channel === 'string' && request.channel.length > 64)
    fail(400, 'INVALID_PUBLICATION_LINK', '发布渠道不能超过 64 个字符。')
  const normalized = normalizeUrl(request.url)
  const hash = sha256(normalized)
  const ownership =
    typeof request.ownershipMatch === 'boolean'
      ? request.ownershipMatch
      : computeOwnership(normalized)
  if (article.status === 'archived') fail(409, 'ARTICLE_ARCHIVED', '文章已归档，不能新增发布链接。')
  const versionId = request.articleVersionId ?? null
  if (versionId !== null && !article.versions.some((version) => version.versionId === versionId))
    fail(404, 'RESOURCE_NOT_FOUND', '对应文章版本不存在。')
  const existing = links.find((link) => link.urlHash === hash)
  if (existing && existing.articleId !== article.articleId)
    fail(409, 'DUPLICATE_PUBLICATION_URL', '发布链接已归属于其他文章。')
  if (!existing && activeLinkCount(article) >= 20)
    fail(400, 'PUBLICATION_LINK_LIMIT', '每篇文章最多登记 20 个有效发布链接。')
  let link = existing
  if (!link) {
    link = newLink(article, {
      url: request.url,
      channel: blankToNull(request.channel),
      publishedAt,
      ownershipMatch: ownership,
      articleVersionId: versionId,
      createdAt: iso(Date.now()),
    })
  } else if (link.status === 'disabled') {
    Object.assign(link, {
      status: 'active',
      disabledAt: null,
      channel: blankToNull(request.channel),
      publishedAt,
      articleVersionId: versionId,
      ownershipMatch: ownership,
    })
  }
  return ok(linkView(link), 201)
}

function disablePublicationLink(article, linkId) {
  const link = links.find((item) => item.linkId === linkId && item.articleId === article.articleId)
  if (!link) return notFound()
  link.status = 'disabled'
  link.disabledAt = iso(Date.now())
  return ok(linkView(link))
}

function exportArticle(id) {
  const article = articles.get(id)
  const current = article && currentVersion(article)
  if (!current) return notFound()
  const name = `article-${id.replace(/-/g, '')}.md`
  return {
    status: 200,
    raw: true,
    body: `# ${current.title}\n\n${current.bodyMarkdown}`,
    headers: {
      'Content-Type': 'text/markdown',
      'Content-Disposition': `attachment; filename=${name}; filename*=UTF-8''${name}`,
    },
  }
}

// ---------- 生成向导（ArticleGenerationController + ContentStore.Generation + ArticleMaterialSelectionService） ----------

const FOLDERS = [
  { folderId: seedId('9f100000', 1), siteId: SITE_ID, name: '产品资料' },
  { folderId: seedId('9f100000', 2), siteId: null, name: '公司资料' },
].map((folder) => ({
  ...folder,
  tenantId: TENANT_ID,
  parentId: null,
  status: 'active',
  createdAt: '2026-09-20T02:00:00.000Z',
  updatedAt: '2026-09-20T02:00:00.000Z',
}))
const DOCUMENTS = [
  {
    n: 1,
    title: 'U-Cam 推杆式管道内窥镜产品手册',
    fileName: 'U-Cam-推杆式管道内窥镜产品手册-2026.pdf',
    siteId: SITE_ID,
    folder: 0,
    documentType: 'product_manual',
    productKey: 'u-cam',
    tags: ['产品参数', '推杆式'],
    pages: 24,
    chunks: [
      [
        '第 3 页',
        'U-Cam 系列探头直径 23 mm，IP68 防水，内置 512Hz 发射器，配套地面接收机可定位埋深 0.3–5 m。',
        0.91,
      ],
      [
        '第 7 页',
        '自平衡镜头在管道内任意翻转时保持画面正向；12 颗高亮 LED 亮度可调，适合 DN50–DN300 管道。',
        0.87,
      ],
      ['第 12 页', '推杆线缆 20 / 30 / 40 m 可选，主机支持 1080P 录像、拍照与现场语音标注。', 0.82],
    ],
  },
  {
    n: 2,
    title: '优联科技公司介绍与资质',
    fileName: '优联科技公司介绍.docx',
    siteId: null,
    folder: 1,
    documentType: 'company_profile',
    productKey: null,
    tags: ['公司介绍', '资质认证'],
    pages: 6,
    chunks: [
      [
        '第 1 页',
        '优联科技专注管道检测设备研发与制造，产品通过 CE、FCC 认证，支持 OEM / ODM 与私标定制。',
        0.78,
      ],
      ['第 4 页', '服务覆盖市政排水、石油化工、电力和建筑给排水行业，提供样机试用与培训。', 0.71],
    ],
  },
  {
    n: 3,
    title: '市政管道 CCTV 检测案例集（2025）',
    fileName: '市政管道检测案例集-2025.pdf',
    siteId: SITE_ID,
    folder: 0,
    documentType: 'case_study',
    productKey: null,
    tags: ['市政', '案例'],
    pages: 18,
    chunks: [
      [
        '第 5 页',
        '某区排水公司使用 U-Cam 推杆式内窥镜，两周完成 126 个检查井的堵塞排查，定位误差小于 0.5 m。',
        0.84,
      ],
      [
        '第 9 页',
        '冬季 -15℃ 环境下设备连续工作 4 小时，屏幕与电池表现稳定；案例中 512Hz 接收机为选配。',
        0.76,
      ],
    ],
  },
].map((doc) => {
  const documentId = seedId('9a100000', doc.n)
  const versionId = seedId('9b100000', doc.n)
  const version = {
    versionId,
    versionNumber: 1,
    status: 'ready',
    originalFileName: doc.fileName,
    contentType: doc.fileName.endsWith('.pdf')
      ? 'application/pdf'
      : 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    extension: doc.fileName.endsWith('.pdf') ? '.pdf' : '.docx',
    byteLength: 1048576 + doc.n * 73421,
    sha256: sha256(doc.fileName),
    characterCount: 18000 + doc.n * 2100,
    pageCount: doc.pages,
    errorCode: null,
    errorMessage: null,
    createdAt: '2026-09-21T03:00:00.000Z',
    completedAt: '2026-09-21T03:02:00.000Z',
  }
  return {
    view: {
      documentId,
      tenantId: TENANT_ID,
      siteId: doc.siteId,
      scope: doc.siteId ? 'site' : 'tenant',
      folderId: FOLDERS[doc.folder].folderId,
      title: doc.title,
      status: 'ready',
      language: 'zh-CN',
      documentType: doc.documentType,
      productKey: doc.productKey,
      tags: doc.tags,
      effectiveAt: null,
      expiresAt: null,
      currentVersionId: versionId,
      currentVersion: version,
      createdAt: '2026-09-21T03:00:00.000Z',
      updatedAt: '2026-09-21T03:02:00.000Z',
      configurationVersion: 1,
      latestVersion: version,
    },
    chunks: doc.chunks.map(([location, text, score], index) => ({
      evidenceId: `kev-${doc.n}-${index + 1}`,
      location,
      text,
      score,
    })),
  }
})
const sortedUnique = (values) =>
  [...new Map(values.map((value) => [value.toLowerCase(), value])).values()].sort((a, b) =>
    a.localeCompare(b),
  )
function catalog() {
  const docs = allDocuments().map((doc) => doc.view)
  return {
    folders: NO_DOCS ? [] : FOLDERS,
    documents: docs,
    tags: sortedUnique(docs.flatMap((doc) => doc.tags)),
    documentTypes: sortedUnique(docs.map((doc) => doc.documentType)),
    productKeys: sortedUnique(docs.map((doc) => doc.productKey).filter(Boolean)),
    languages: sortedUnique(docs.map((doc) => doc.language)),
    supportedScopes: ['default', 'brand_only'],
    maxDocuments: 20,
    maxChunks: 24,
    maxCharacters: 24000,
  }
}
function options() {
  return {
    targets: TARGETS,
    prompts: livePrompts(),
    articleTags: tagList(),
    languages: ['zh-CN', 'en-US'],
    strategies: STRATEGIES,
    lengthProfiles: ['short', 'medium', 'long'],
    styles: ['professional', 'plain_explainer', 'purchase_decision'],
    providerConfigured: !NO_PROVIDER,
    providerModel: NO_PROVIDER ? null : 'gpt-6-luna',
    providerLastCheckedAt: NO_PROVIDER ? null : iso(T0 - 3 * DAY),
    credits: creditView(),
    knowledge: catalog(),
    // 当前品牌未删除且已同步出检索文档的「产品/服务」知识条目（KnowledgeProductOption，productId 为条目 ID）；由 knowledge-fixture 的 productServiceOptions 提供。
    products: shared.products(),
  }
}

function normalizeSelection(selection) {
  const value = asObject(selection)
  const scopeMode = value.scopeMode ?? 'default'
  if (scopeMode !== 'default' && scopeMode !== 'brand_only')
    bindingFail(
      '$.knowledgeSelection.scopeMode',
      'The JSON value could not be converted to Jogeoai.Domain.KnowledgeScopeMode.',
    )
  const list = (items) => (Array.isArray(items) ? items : [])
  if (list(value.documentIds).length > 20)
    fail(400, 'KNOWLEDGE_SELECTION_LIMIT', '最多选择 20 份资料。')
  const clamp = (number, low, high, fallback) =>
    Math.min(high, Math.max(low, Number.isFinite(Number(number)) ? Number(number) : fallback))
  return {
    scopeMode,
    tagNames: sortedUnique(
      list(value.tagNames)
        .filter((tag) => typeof tag === 'string' && tag.trim())
        .map((tag) => tag.trim()),
    ).slice(0, 20),
    folderIds: [...new Set(list(value.folderIds).filter(Boolean))].slice(0, 50),
    documentIds: [...new Set(list(value.documentIds).filter(Boolean))].slice(0, 20),
    documentType: blankToNull(value.documentType)?.trim() ?? null,
    productKey: blankToNull(value.productKey)?.trim() ?? null,
    sourceLanguage: blankToNull(value.sourceLanguage)?.trim() ?? null,
    maxChunks: clamp(value.maxChunks, 1, 24, 24),
    maxCharacters: clamp(value.maxCharacters, 1000, 24000, 24000),
  }
}
function resolvePromptSelection(ids) {
  if (!Array.isArray(ids) || ids.length < 1 || ids.length > 10)
    fail(400, 'INVALID_PROMPT_SELECTION', '主问题数量必须为 1–10。')
  const unique = [...new Set(ids.filter(Boolean))]
  if (unique.length !== ids.length) fail(400, 'INVALID_PROMPT_SELECTION', '主问题不能重复或为空。')
  const prompts = unique.map(findPrompt)
  if (prompts.some((prompt) => !prompt || !prompt.enabled || prompt.archivedAt))
    fail(400, 'INVALID_PROMPT_SELECTION', '所选主问题不可用。')
  return prompts
}
function materialPreview(body) {
  const request = asObject(body)
  const prompts = resolvePromptSelection(request.promptIds)
  const selection = normalizeSelection(request.knowledgeSelection)
  const language =
    typeof request.language === 'string' && request.language.trim()
      ? request.language.trim()
      : 'zh-CN'
  if (language !== 'zh-CN' && language !== 'en-US')
    fail(400, 'INVALID_LANGUAGE', '文章语言暂只支持 zh-CN 或 en-US。')
  if (request.materialNotes?.length > 2000)
    fail(400, 'INVALID_MATERIAL_NOTES', '文章重点不能超过 2000 字。')
  const promptIds = prompts.map((prompt) => prompt.promptId)
  const common = {
    materialPreviewId: randomUUID(),
    selection,
    expiresAt: iso(Date.now() + 15 * MIN),
    materialNotes: request.materialNotes ?? null,
    promptIds,
    language,
    topic: request.topic ?? null,
  }
  let view
  if (request.withoutRag === true) {
    view = {
      ...common,
      contextId: null,
      hits: [],
      gaps: [],
      conflicts: [],
      hitCount: 0,
      characterCount: 0,
      withoutRag: true,
      contextSnapshotHash: sha256(JSON.stringify({ promptIds, language, withoutRag: true })),
    }
  } else {
    const docs = allDocuments().filter(
      ({ view: doc }) =>
        (selection.scopeMode === 'default' || doc.scope === 'site') &&
        (!selection.documentIds.length || selection.documentIds.includes(doc.documentId)) &&
        (!selection.folderIds.length || selection.folderIds.includes(doc.folderId)) &&
        (!selection.tagNames.length ||
          doc.tags.some((tag) =>
            selection.tagNames.some((name) => name.toLowerCase() === tag.toLowerCase()),
          )) &&
        (!selection.documentType || doc.documentType === selection.documentType) &&
        (!selection.productKey || doc.productKey === selection.productKey),
    )
    if (!docs.length)
      fail(422, 'KNOWLEDGE_CONTEXT_EMPTY', '未找到可用资料，请调整素材筛选条件后重试。')
    const hits = docs
      .flatMap(({ view: doc, chunks }) =>
        chunks.map((chunk) => ({
          evidenceId: chunk.evidenceId,
          documentId: doc.documentId,
          versionId: doc.currentVersionId,
          title: doc.title,
          fileName: doc.currentVersion.originalFileName,
          location: chunk.location,
          scope: doc.scope,
          tags: doc.tags,
          score: chunk.score,
          characterCount: codePoints(chunk.text),
          text: chunk.text,
        })),
      )
      .sort((a, b) => b.score - a.score)
    const kept = []
    let characters = 0
    for (const hit of hits) {
      if (
        kept.length >= selection.maxChunks ||
        characters + hit.characterCount > selection.maxCharacters
      )
        break
      kept.push(hit)
      characters += hit.characterCount
    }
    const covered = (prompt) =>
      !/OEM|ODM|私标|低温|冬季|失败/.test(prompt.content) ||
      (/OEM|ODM|私标/.test(prompt.content) &&
        kept.some((hit) => hit.evidenceId.startsWith('kev-2-'))) ||
      (/低温|冬季/.test(prompt.content) && kept.some((hit) => hit.evidenceId === 'kev-3-2'))
    const conflicts =
      kept.some((hit) => hit.evidenceId === 'kev-1-1') &&
      kept.some((hit) => hit.evidenceId === 'kev-3-2')
        ? [
            {
              key: '512hz-receiver',
              evidenceIds: ['kev-1-1', 'kev-3-2'],
              message: '产品手册写明随机配套 512Hz 接收机，案例集记录为选配，请人工核对。',
            },
          ]
        : []
    const contextId = randomUUID()
    view = {
      ...common,
      contextId,
      withoutRag: false,
      hits: kept.map(({ text, ...hit }) => hit),
      gaps: prompts.filter((prompt) => !covered(prompt)).map((prompt) => prompt.content.trim()),
      conflicts,
      hitCount: kept.length,
      characterCount: characters,
      contextSnapshotHash: sha256(JSON.stringify({ contextId, kept })),
    }
  }
  materialPreviews.set(view.materialPreviewId, { view, expiresAt: Date.parse(view.expiresAt) })
  return view
}

const strings = (value) => (Array.isArray(value) ? value : null)
function generationPreview(body) {
  const request = asObject(body)
  const promptIds = [...new Set((strings(request.promptIds) ?? []).filter(Boolean))]
  const targetIds = [...new Set((strings(request.targetIds) ?? []).filter(Boolean))]
  if (promptIds.length < 1 || promptIds.length > 10)
    fail(400, 'INVALID_PROMPT_SELECTION', '主问题数量必须为 1–10。')
  if (targetIds.length < 1 || targetIds.length > 5)
    fail(400, 'INVALID_TARGET_SELECTION', '目标平台数量必须为 1–5。')
  const normalized = {
    promptIds,
    targetIds,
    language: request.language === undefined ? 'zh-CN' : request.language,
    strategy: request.strategy === undefined ? 'answer_guide' : request.strategy,
    lengthProfile: request.lengthProfile === undefined ? 'medium' : request.lengthProfile,
    style: request.style === undefined ? 'professional' : request.style,
    audience: request.audience ?? null,
    keywords: strings(request.keywords),
    extraRequirements: request.extraRequirements ?? null,
    referenceUrls: strings(request.referenceUrls),
    materialPreviewId: request.materialPreviewId ?? null,
    withoutRag: request.withoutRag === true,
    materialNotes: request.materialNotes ?? null,
    tagIds: strings(request.tagIds),
  }
  if (normalized.language !== 'zh-CN' && normalized.language !== 'en-US')
    fail(400, 'INVALID_LANGUAGE', '首期只支持 zh-CN 和 en-US。')
  if (!STRATEGIES.includes(normalized.strategy)) fail(400, 'INVALID_STRATEGY', '写作策略无效。')
  if (!['professional', 'plain_explainer', 'purchase_decision'].includes(normalized.style))
    fail(400, 'INVALID_STYLE', '写作风格无效。')
  if (normalized.strategy === 'reference_structure' && !(normalized.referenceUrls?.length > 0))
    fail(400, 'REFERENCE_REQUIRED', '参考范文策略需要至少一个参考链接。')
  if (!normalized.withoutRag && !normalized.materialPreviewId)
    fail(400, 'KNOWLEDGE_CONTEXT_REQUIRED', '请完成文章参考素材预览或明确选择不使用知识库。')
  let material = null
  if (normalized.materialPreviewId) {
    material = materialPreviews.get(normalized.materialPreviewId)
    if (!material) fail(409, 'KNOWLEDGE_CONTEXT_STALE', '文章参考素材预览已过期。')
    if (material.expiresAt <= Date.now())
      fail(409, 'ARTICLE_PREVIEW_EXPIRED', '素材预览已过期，请重新检索。')
    if (material.view.withoutRag !== normalized.withoutRag)
      fail(409, 'KNOWLEDGE_CONTEXT_STALE', '文章参考素材选择已变化。')
  }
  const baseHash = sha256(JSON.stringify({ SiteId: SITE_ID, Request: normalized }))
  // SaveGenerationPreviewAsync：摘要已被批次占用时取第一个未占用的轮次摘要（RequestRoundHash），
  // 否则不使用知识库的相同请求在提交一次后永远无法「重新生成」。
  let requestHash = baseHash
  for (
    let round = 1;
    [...batches.values()].some((batch) => batch.requestHash === requestHash);
    round += 1
  )
    requestHash = sha256(`${baseHash}:round:${round}`)
  // SaveGenerationPreviewAsync
  if (normalized.audience?.length > 200)
    fail(400, 'INVALID_GENERATION_REQUEST', '受众描述不能超过 200 字。')
  if (normalized.extraRequirements?.length > 2000 || normalized.materialNotes?.length > 2000)
    fail(400, 'INVALID_GENERATION_REQUEST', '写作补充要求或文章重点不能超过 2000 字。')
  if (
    normalized.keywords &&
    (normalized.keywords.length > 5 ||
      normalized.keywords.some(
        (item) => typeof item !== 'string' || !item.trim() || item.trim().length > 50,
      ))
  )
    fail(400, 'INVALID_GENERATION_REQUEST', '主关键词最多 5 个且每个不能超过 50 字。')
  const referenceUrls = normalized.referenceUrls ?? []
  if (referenceUrls.length > 5) fail(400, 'REFERENCE_LIMIT', '参考链接最多 5 个。')
  const distinct = [
    ...new Map(referenceUrls.map((item) => [String(item).toLowerCase(), item])).values(),
  ]
  if (normalized.strategy === 'reference_structure' && (distinct.length < 1 || distinct.length > 5))
    fail(400, 'REFERENCE_REQUIRED', '参考范文策略需要 1–5 个参考链接。')
  const references = distinct.map((url) => {
    normalizeUrl(url)
    const read = readSource(url)
    if (read.readStatus !== 'ready' || !read.bodyMarkdown)
      fail(422, 'REFERENCE_NOT_READABLE', '参考范文无法读取正文，请替换链接或移除该策略。')
    return { urlNormalized: read.urlNormalized, readStatus: read.readStatus, title: read.title }
  })
  if (material) {
    const view = material.view
    if (
      (view.promptIds?.length &&
        [...view.promptIds].sort().join('\u0001') !== [...promptIds].sort().join('\u0001')) ||
      (view.language && view.language.toLowerCase() !== normalized.language.toLowerCase())
    )
      fail(409, 'KNOWLEDGE_CONTEXT_STALE', '文章参考素材选择已发生变化，请重新预览。')
  }
  // 同一请求摘要在有效期内返回原预览（含当时的余额）。
  const existing = [...generationPreviews.values()].find(
    (item) => item.view.requestHash === requestHash,
  )
  if (existing && existing.expiresAt > Date.now()) return existing.view
  const view = {
    previewId: existing?.view.previewId ?? randomUUID(),
    requestHash,
    promptIds,
    targetIds,
    articleCount: promptIds.length,
    unitPrice: UNIT_PRICE,
    totalCredits: promptIds.length * UNIT_PRICE,
    availableCredits: credit.availableCredits,
    expiresAt: iso(Date.now() + 15 * MIN),
    warnings: normalized.withoutRag ? ['未使用知识库依据，品牌事实均需人工核对。'] : [],
    qualityChecks: ['按主问题去重，每篇 100 积分。'],
    materialPreviewId: normalized.materialPreviewId,
    withoutRag: normalized.withoutRag,
  }
  generationPreviews.set(view.previewId, {
    view,
    request: normalized,
    references,
    expiresAt: Date.parse(view.expiresAt),
  })
  return view
}

const pollPath = (batchId) => `/api/v1/sites/${SITE_ID}/article-generation/${batchId}`
const accepted = (batch) => ({
  batchId: batch.batchId,
  status: batch.status,
  articleCount: batch.totalTasks,
  reservedCredits: batch.reservedCredits,
  pollPath: pollPath(batch.batchId),
})
function idempotencyKeyOf(headers) {
  const key = headers['idempotency-key']
  const value = Array.isArray(key) ? key[0] : key
  if (!value || !value.trim()) fail(400, 'IDEMPOTENCY_KEY_REQUIRED', '请提供 Idempotency-Key。')
  if (value.length > 191) fail(400, 'INVALID_IDEMPOTENCY_KEY', '幂等键无效。')
  return value
}
function submitGeneration(body, headers) {
  const request = asObject(body)
  const key = idempotencyKeyOf(headers)
  const all = [...batches.values()]
  const replay = all.find((batch) => batch.idempotencyKey === key)
  if (replay) {
    if (replay.requestHash !== request.requestHash)
      fail(409, 'IDEMPOTENCY_CONFLICT', '幂等键已用于不同生成请求。')
    return ok(accepted(replay), 202)
  }
  if (all.some((batch) => batch.requestHash === request.requestHash))
    fail(409, 'IDEMPOTENCY_CONFLICT', '相同生成请求已经提交，请继续使用原幂等键查询。')
  const preview = generationPreviews.get(request.previewId)
  if (!preview) fail(404, 'RESOURCE_NOT_FOUND', '生成预览不存在。')
  if (preview.expiresAt <= Date.now())
    fail(409, 'ARTICLE_PREVIEW_EXPIRED', '生成预览已过期，请重新预览。')
  if (preview.view.requestHash !== request.requestHash)
    fail(409, 'IDEMPOTENCY_CONFLICT', '生成预览请求摘要不匹配。')
  const req = preview.request
  let material = null
  if (req.materialPreviewId) {
    material = materialPreviews.get(req.materialPreviewId)
    if (!material) fail(409, 'KNOWLEDGE_CONTEXT_STALE', '文章参考素材预览不存在。')
    if (material.expiresAt <= Date.now())
      fail(409, 'ARTICLE_PREVIEW_EXPIRED', '素材预览已过期，请重新检索。')
  }
  const prompts = req.promptIds.map(findPrompt)
  if (prompts.some((prompt) => !prompt || !prompt.enabled || prompt.archivedAt))
    fail(409, 'SELECTION_STALE', '主问题配置已变化，请重新预览。')
  const selectedTargets = TARGETS.filter((item) => req.targetIds.includes(item.targetId))
  if (
    selectedTargets.length !== req.targetIds.length ||
    selectedTargets.some((item) => !item.enabled)
  )
    fail(409, 'SELECTION_STALE', '目标平台配置已变化，请重新预览。')
  if (NO_PROVIDER) fail(503, 'ARTICLE_PROVIDER_UNAVAILABLE', '文章生成 Provider 未配置。')
  const requestedTags = req.tagIds ?? []
  const tagIds = [...new Set(requestedTags.filter(Boolean))]
  if (tagIds.length > 10 || requestedTags.length !== tagIds.length)
    fail(400, 'INVALID_TAGS', '文章标签最多 10 个且不能重复。')
  for (const tagId of tagIds)
    if (findTag(tagId)?.status !== 'active')
      fail(404, 'RESOURCE_NOT_FOUND', '文章标签不存在或已归档。')
  const total = prompts.length * UNIT_PRICE
  if (credit.availableCredits < total) fail(402, 'CREDIT_INSUFFICIENT', '积分余额不足。')
  const now = Date.now()
  const batch = newBatch({
    requestedBy: CURRENT_USER,
    idempotencyKey: key,
    requestHash: preview.view.requestHash,
    status: 'queued',
    totalTasks: prompts.length,
    reservedCredits: total,
    createdAt: iso(now),
  })
  credit.availableCredits -= total
  credit.reservedCredits += total
  touchCredit()
  const hits = material?.view.hits ?? []
  prompts.forEach((prompt, index) => {
    const article = newArticle({
      createdBy: CURRENT_USER,
      title: truncate(prompt.content.trim(), 200),
      language: req.language,
      tagIds,
      createdAt: iso(now),
    })
    newTask(article, batch, {
      prompt,
      targets: selectedTargets,
      language: req.language,
      strategy: req.strategy,
      lengthProfile: req.lengthProfile,
      style: req.style,
      audience: req.audience,
      keywords: req.keywords ?? [],
      extraRequirements: req.extraRequirements,
      materialNotes: req.materialNotes,
      references: preview.references,
      withoutRag: req.withoutRag,
      knowledgeHitCount: hits.length,
      evidenceIds: hits.map((hit) => hit.evidenceId),
      contextId: material?.view.contextId ?? null,
      status: 'pending',
      createdAt: iso(now),
      claimAt: now + CLAIM_DELAY + index * STAGGER,
      resolveAt: now + RESOLVE_DELAY + index * STAGGER,
      outcome: prompt.content.includes('失败') ? 'fail' : 'success',
    })
  })
  return ok(accepted(batch), 202)
}
function cancelBatch(batch) {
  const pending = batch.taskIds
    .map((id) => tasks.get(id))
    .filter((task) => task.status === 'pending')
  let released = 0
  const now = iso(Date.now())
  for (const task of pending) {
    task.status = 'cancelled'
    task.updatedAt = now
    if (task.reservation.status === 'held') {
      task.reservation.status = 'released'
      released += task.reservation.amount
      credit.availableCredits += task.reservation.amount
      credit.reservedCredits -= task.reservation.amount
      touchCredit()
    }
  }
  if (pending.length && ['queued', 'running'].includes(batch.status)) {
    const running = batch.taskIds.some((id) => tasks.get(id).status === 'running')
    batch.reservedCredits = Math.max(0, batch.reservedCredits - released)
    batch.status = running ? 'running' : 'cancelled'
    batch.completedAt = running ? null : now
  }
  return ok(batchView(batch))
}

// ---------- 导入已发布文章（ArticleImportController + ContentStore.PreviewImportAsync / ConfirmImportAsync） ----------

function importPreview(body) {
  if (!Array.isArray(body))
    bindingFail(
      '$',
      'The JSON value could not be converted to System.Collections.Generic.IReadOnlyList`1[System.String].',
    )
  if (body.length < 1 || body.length > 20) fail(400, 'IMPORT_LIMIT', '一次最多导入 20 个链接。')
  const seen = new Set()
  const items = []
  for (const url of body) {
    const raw = String(url ?? '')
    if (seen.has(raw.toLowerCase())) continue
    seen.add(raw.toLowerCase())
    const read = readSource(raw)
    const existing = read.urlHash ? links.find((link) => link.urlHash === read.urlHash) : null
    items.push({
      ...read,
      duplicate: Boolean(existing),
      existingArticleId: existing?.articleId ?? null,
    })
  }
  const view = {
    previewId: randomUUID(),
    requestHash: sha256(JSON.stringify({ SiteId: SITE_ID, Items: items })),
    items,
    expiresAt: iso(Date.now() + 15 * MIN),
  }
  importPreviews.set(view.previewId, { view, confirmKey: null, articleIds: [] })
  return view
}
function importConfirm(body, headers) {
  const request = asObject(body)
  const key = idempotencyKeyOf(headers)
  const overrides = new Map()
  for (const item of Array.isArray(request.titleOverrides) ? request.titleOverrides : []) {
    const hash = typeof item?.urlHash === 'string' ? item.urlHash : ''
    const title = typeof item?.title === 'string' ? item.title.trim() : ''
    if (
      !/^[0-9a-f]{64}$/i.test(hash) ||
      title.length < 1 ||
      title.length > 200 ||
      overrides.has(hash.toLowerCase())
    )
      fail(400, 'INVALID_IMPORT_TITLE', '导入标题覆盖无效或重复。')
    overrides.set(hash.toLowerCase(), title)
  }
  const owner = [...importPreviews.values()].find((item) => item.confirmKey === key)
  if (owner && owner.view.previewId !== request.previewId)
    fail(409, 'IDEMPOTENCY_CONFLICT', '幂等键已用于其他导入预览。')
  const stored = importPreviews.get(request.previewId)
  if (!stored) fail(404, 'RESOURCE_NOT_FOUND', '导入预览不存在。')
  if (stored.view.requestHash !== request.requestHash)
    fail(409, 'IDEMPOTENCY_CONFLICT', '导入预览摘要不匹配。')
  if (stored.confirmKey) {
    if (stored.confirmKey !== key) fail(409, 'IMPORT_ALREADY_CONFIRMED', '该导入预览已经确认。')
    return ok(
      stored.articleIds
        .map((id) => articles.get(id))
        .filter(Boolean)
        .map(articleView),
      201,
    )
  }
  if (Date.parse(stored.view.expiresAt) <= Date.now())
    fail(409, 'ARTICLE_PREVIEW_EXPIRED', '导入预览已过期。')
  const candidates = stored.view.items.filter(
    (item) =>
      !item.duplicate &&
      item.urlNormalized &&
      ['ready', 'blocked', 'unreadable'].includes(item.readStatus),
  )
  for (const item of candidates)
    if (item.readStatus !== 'ready' && !overrides.has(item.urlHash) && !item.title)
      fail(422, 'IMPORT_TITLE_REQUIRED', '不可读链接需要手动填写标题后才能导入。')
  const channel = Array.isArray(request.channels) ? (request.channels[0] ?? null) : null
  const articleIds = []
  const now = iso(Date.now())
  for (const item of candidates) {
    const existing = links.find((link) => link.urlHash === item.urlHash)
    if (existing) {
      articleIds.push(existing.articleId)
      continue
    }
    const title = truncate(
      (overrides.get(item.urlHash) ?? (item.title || item.urlNormalized)).trim(),
      200,
    )
    const article = newArticle({
      createdBy: CURRENT_USER,
      sourceKind: 'published_import',
      title,
      language: 'und',
      createdAt: now,
      monitorStatus: 'active',
      windows: [{ from: Date.parse(now), to: null }],
    })
    if (item.bodyMarkdown && item.bodyMarkdown.trim())
      addVersion(article, {
        versionKind: 'imported',
        title,
        bodyMarkdown: item.bodyMarkdown,
        language: 'und',
        createdBy: CURRENT_USER,
        createdAt: now,
      })
    newLink(article, {
      url: item.urlOriginal,
      channel,
      readStatus: item.readStatus,
      title,
      articleVersionId: article.currentVersionId,
      createdAt: now,
    })
    articleIds.push(article.articleId)
  }
  stored.confirmKey = key
  stored.articleIds = articleIds
  return ok(
    articleIds
      .map((id) => articles.get(id))
      .filter(Boolean)
      .map(articleView),
    201,
  )
}

// ---------- 快照（引用汇总 / 域名排行），15 分钟有效 ----------

function mintSnapshot(kind, fields) {
  const token = `${kind === 'domains' ? 'dr' : 'am'}-snap-${randomUUID()}`
  const snapshot = {
    kind,
    token,
    createdAt: Date.now(),
    expiresAt: Date.now() + SNAPSHOT_TTL,
    ...fields,
  }
  snapshots.set(token, snapshot)
  return snapshot
}
function requireSnapshot(token, kind) {
  const snapshot = token.length >= 20 && token.length <= 200 ? snapshots.get(token) : null
  if (!snapshot || snapshot.kind !== kind || snapshot.expiresAt <= Date.now())
    fail(409, 'SNAPSHOT_EXPIRED', '快照已过期，请重新查询。')
  return snapshot
}

// ---------- 文章引用汇总与证据（ArticleMonitoringQuery） ----------

function monitoringRows(articleId, snapshot) {
  const list = articleId ? [articles.get(articleId)] : [...articles.values()]
  return list.flatMap((article) =>
    liveObservations(article, snapshot.from, snapshot.to).map((row) => ({
      ...row,
      articleId: article.articleId,
    })),
  )
}
function readArticleId(bind) {
  const articleId = bind.raw('articleId')
  if (articleId !== null && !isGuid(articleId))
    bindingFail('articleId', `The value '${articleId}' is not valid.`)
  return articleId
}
function monitoringSummary(params) {
  const bind = binder(params)
  const articleId = readArticleId(bind)
  const from = bind.date('from')
  const to = bind.date('to')
  bind.finish()
  if (articleId) requireArticle(articleId)
  const token = bind.raw('snapshotToken')
  let snapshot
  if (token) snapshot = requireSnapshot(token, 'monitoring')
  else {
    const end = to ?? Date.now()
    const start = from ?? end - 30 * DAY
    if (end <= start) fail(400, 'INVALID_FILTER', '监控时间范围无效。')
    snapshot = mintSnapshot('monitoring', { from: start, to: end })
  }
  const publications = articleId ? links.filter((link) => link.articleId === articleId) : links
  const events = monitoringRows(articleId, snapshot)
  const eligible = checksBetween(snapshot.from, snapshot.to).length
  const trend = new Map()
  const sourceGroups = {}
  const domains = new Map()
  for (const row of events) {
    trend.set(localDate(row.capturedAt), (trend.get(localDate(row.capturedAt)) ?? 0) + 1)
    const source = `${row.provider}|${row.captureMode}|${row.evidenceClass}`
    sourceGroups[source] = (sourceGroups[source] ?? 0) + 1
    domains.set(row.domain, (domains.get(row.domain) ?? 0) + 1)
  }
  return {
    siteId: SITE_ID,
    articleId: articleId ?? null,
    from: iso(snapshot.from),
    to: iso(snapshot.to),
    quality: eligible === 0 ? 'NO_ELIGIBLE_CHECKS' : 'READY',
    snapshotToken: snapshot.token,
    snapshotExpiresAt: iso(snapshot.expiresAt),
    eligibleChecks: eligible,
    citationEvents: eligible === 0 ? null : events.length,
    articleCitationCount:
      eligible === 0
        ? null
        : articleId
          ? distinctChecks(events)
          : new Set(events.map((row) => `${row.articleId}|${row.checkId}`)).size,
    registeredArticleCount: new Set(publications.map((link) => link.articleId)).size,
    registeredUrlCount: publications.filter((link) => link.status === 'active').length,
    trend: [...trend.entries()]
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([date, citationCount]) => ({ date, citationCount })),
    sourceGroups,
    domainRankings: [...domains.entries()]
      .map(([domain, citationEvents]) => {
        const registered = publications.filter(
          (link) => link.status === 'active' && hostOf(link.urlNormalized) === domain,
        )
        return {
          domain,
          citationEvents,
          registeredArticleCount: new Set(registered.map((link) => link.articleId)).size,
          registeredUrlCount: registered.length,
        }
      })
      .sort((a, b) => b.citationEvents - a.citationEvents || (a.domain < b.domain ? -1 : 1)),
  }
}
function monitoringEvidence(params) {
  const bind = binder(params)
  const articleId = readArticleId(bind)
  const from = bind.date('from')
  const to = bind.date('to')
  const limit = Math.min(100, Math.max(1, bind.int('limit', 50)))
  bind.finish()
  if (articleId) requireArticle(articleId)
  const cursor = bind.raw('cursor')
  let decoded = null
  if (cursor !== null) {
    try {
      if (cursor.length > 4096) throw new Error('long')
      decoded = JSON.parse(decodeCursor(cursor))
      if (
        typeof decoded?.SnapshotToken !== 'string' ||
        decoded.SnapshotToken.length < 20 ||
        decoded.SnapshotToken.length > 200
      )
        throw new Error('token')
    } catch {
      fail(400, 'INVALID_CURSOR', '文章监控游标无效。')
    }
  }
  let snapshot
  if (decoded) snapshot = requireSnapshot(decoded.SnapshotToken, 'monitoring')
  else {
    const end = to ?? Date.now()
    const start = from ?? end - 30 * DAY
    if (end <= start) fail(400, 'INVALID_FILTER', '监控时间范围无效。')
    snapshot = mintSnapshot('monitoring', { from: start, to: end })
  }
  const scope = articleId ?? 'all'
  const publicationScope = sha256(
    JSON.stringify(
      (articleId ? links.filter((link) => link.articleId === articleId) : links).map((link) => [
        link.articleId,
        link.linkId,
        link.status,
        link.disabledAt,
      ]),
    ),
  )
  if (
    decoded &&
    (decoded.Scope !== scope ||
      decoded.PublicationScope !== publicationScope ||
      !Number.isFinite(decoded.CapturedTicks))
  )
    fail(400, 'INVALID_CURSOR', '文章监控游标无效。')
  const rows = monitoringRows(articleId, snapshot)
    .sort(
      (a, b) =>
        b.capturedAt - a.capturedAt ||
        compareDesc(a.checkId, b.checkId) ||
        compareDesc(a.link.linkId, b.link.linkId) ||
        compareDesc(a.link.urlHash, b.link.urlHash),
    )
    .filter(
      (row) =>
        !decoded ||
        row.capturedAt < decoded.CapturedTicks ||
        (row.capturedAt === decoded.CapturedTicks &&
          (row.checkId < decoded.CheckId ||
            (row.checkId === decoded.CheckId &&
              (row.link.linkId < decoded.PublicationLinkId ||
                (row.link.linkId === decoded.PublicationLinkId &&
                  row.link.urlHash < (decoded.UrlHash ?? '')))))),
    )
  const page = rows.slice(0, limit)
  const last = page.at(-1)
  return {
    items: page.map((row) => ({
      articleId: row.articleId,
      publicationLinkId: row.link.linkId,
      checkId: row.checkId,
      promptId: row.promptId,
      promptSnapshot: row.promptSnapshot,
      provider: row.provider,
      engine: row.engine,
      locale: row.locale,
      country: row.country,
      capturedAt: iso(row.capturedAt),
      url: row.url,
      position: row.position,
      title: row.title,
      snippet: null,
      checkPath: `/api/v1/visibility-checks/${row.checkId}?snapshotToken=${encodeURIComponent(snapshot.token)}`,
    })),
    nextCursor:
      rows.length > limit && last
        ? encodeCursor(
            JSON.stringify({
              SnapshotToken: snapshot.token,
              Scope: scope,
              CapturedTicks: last.capturedAt,
              CheckId: last.checkId,
              PublicationLinkId: last.link.linkId,
              UrlHash: last.link.urlHash,
              PublicationScope: publicationScope,
            }),
          )
        : null,
  }
}

// ---------- 全品牌引用域名排行（citation-domain-summary 快照 + 已登记链接，live） ----------

const DOMAIN_BASE = [
  ['m.china-mcc.com', 'ecommerce', 86],
  ['d.wanfangdata.com.cn', 'reference', 74],
  ['wsjc.mat-test.com', 'corporate', 63],
  ['mp.weixin.qq.com', 'news_media', 57],
  ['news.cnpc.com.cn', 'news_media', 49],
  ['instrument.com.cn', 'news_media', 44],
  ['ulinktek.com', 'corporate', 38],
  ['zhuanlan.zhihu.com', 'community_forum', 35],
  ['baike.baidu.com', 'reference', 31],
  ['sohu.com', 'news_media', 28],
  ['srodcn.com', 'corporate', 26],
  ['h2o-china.com', 'news_media', 24],
  ['chinawater.com.cn', 'news_media', 22],
  ['gongkong.com', 'news_media', 20],
  ['b2b.made-in-china.com', 'ecommerce', 18],
  ['cnki.net', 'reference', 17],
  ['blog.csdn.net', 'blog_personal', 15],
  ['bilibili.com', 'video', 14],
  ['zy-cam.com', 'corporate', 12],
  ['toutiao.com', 'news_media', 12],
  ['1688.com', 'ecommerce', 11],
  ['douyin.com', 'video', 10],
  ['mohurd.gov.cn', 'government_nonprofit', 9],
  ['mee.gov.cn', 'government_nonprofit', 8],
  ['tsinghua.edu.cn', 'education', 7],
  ['xiaohongshu.com', 'social_media', 6],
  ['weibo.com', 'social_media', 6],
  ['directindustry-china.cn', 'ecommerce', 5],
  ['vevor.com', 'corporate', 5],
  ['patents.google.com', 'reference', 4],
  ['jd.com', 'ecommerce', 4],
  ['cnblogs.com', 'blog_personal', 3],
  ['zhidao.baidu.com', 'community_forum', 3],
  ['youtube.com', 'video', 2],
  ['wikipedia.org', 'reference', 2],
  ['docin.com', 'other', 1],
].map(([domain, websiteCategory, total]) => {
  const weights = ENABLED_ENGINES.map((engine) => 1 + (hashInt(domain + engine) % 5))
  const sum = weights.reduce((a, b) => a + b, 0)
  const split = weights.map((weight) => Math.floor((total * weight) / sum))
  let rest = total - split.reduce((a, b) => a + b, 0)
  for (const index of weights
    .map((weight, i) => [weight, i])
    .sort((a, b) => b[0] - a[0])
    .map(([, i]) => i)) {
    if (rest <= 0) break
    split[index] += 1
    rest -= 1
  }
  return {
    domain,
    websiteCategory,
    ownership: BRAND_HOSTS.includes(domain) ? 'owned' : 'non_owned',
    split: Object.fromEntries(ENABLED_ENGINES.map((engine, index) => [engine, split[index]])),
  }
})
const ratio = (numerator, denominator, reason) => ({
  numerator,
  denominator,
  value: denominator ? numerator / denominator : null,
  unavailableReason: denominator ? null : reason,
})
function analyticsFilter(snapshot) {
  return {
    from: iso(snapshot.from),
    to: iso(snapshot.to),
    timeZone: snapshot.timeZone,
    providers: ['cloro', 'domestic_collector'],
    engines: snapshot.engines,
    countries: [],
    locales: [],
    captureModes: ['api', 'scraped'],
    evidenceClasses: ['api_response', 'observed_surface', 'unknown'],
    promptIds: [],
    promptVersionIds: [],
    tags: [],
    tagMode: 'any',
    brandedStatus: null,
    aggregationMode: 'observed',
    modelVersions: [],
    modelVersionUnavailable: null,
    subjectIds: [],
    statuses: [],
  }
}
function domainMeta(snapshot) {
  return {
    snapshotToken: snapshot.token,
    releaseId: 'rel-1',
    analysisVersion: 1,
    analysisWatermark: 1,
    arrivalWatermark: 1,
    asOf: iso(snapshot.createdAt),
    dataUpdatedAt: iso(snapshot.createdAt),
    expiresAt: iso(snapshot.expiresAt),
    configurationOutdated: false,
    filters: analyticsFilter(snapshot),
    projectionVersion: 'domain-summary-v1',
    websiteCategoryRulesVersion: 'website-category-v2+d:0123456789abcdef',
    ownershipRulesVersion: 'v1',
    placeholderRulesVersion: 'v1',
    urlNormalizationVersion: 'v1',
    subjectConfigVersion: 3,
    scopeDescription: '所选采集样本',
  }
}
// 冻结快照内的域名行：按所选引擎取份额，按时间窗内合格回答数相对默认 30 天窗口缩放。
function freezeDomainRows(snapshot) {
  const engines = snapshot.engines.length ? snapshot.engines : ENABLED_ENGINES
  const now = Date.now()
  const baseline = checksBetween(dayStart(localDay(now) - 29), now).length
  const scale = baseline ? checksBetween(snapshot.from, snapshot.to).length / baseline : 0
  snapshot.eligibleAnswers = checksBetween(snapshot.from, snapshot.to, engines).length
  const rows = DOMAIN_BASE.map((row) => {
    const events = Math.round(
      engines.reduce((sum, engine) => sum + (row.split[engine] ?? 0), 0) * scale,
    )
    return {
      ...row,
      citationEvents: events,
      answerCount: events ? Math.max(1, Math.round(events * 0.8)) : 0,
    }
  }).filter((row) => row.citationEvents > 0)
  const total = rows.reduce((sum, row) => sum + row.citationEvents, 0)
  snapshot.rows = rows
    .map((row) => ({ ...row, eventShare: ratio(row.citationEvents, total, 'NO_CITATION_EVENTS') }))
    .sort(
      (a, b) =>
        b.citationEvents - a.citationEvents ||
        (a.domain < b.domain ? -1 : a.domain > b.domain ? 1 : 0),
    )
}
function registeredByHost() {
  const map = new Map()
  for (const link of links) {
    if (link.status !== 'active') continue
    const host = hostOf(link.urlNormalized)
    const entry = map.get(host) ?? { articles: new Set(), links: 0 }
    entry.articles.add(link.articleId)
    entry.links += 1
    map.set(host, entry)
  }
  return map
}
function decodeOffset(cursor, snapshot, kind, scope) {
  if (cursor === null) return 0
  try {
    if (cursor.length > 2048) throw new Error('long')
    const value = JSON.parse(decodeCursor(cursor))
    if (
      !value ||
      value.SnapshotHash !== sha256(snapshot.token) ||
      value.Kind !== kind ||
      value.Scope !== scope ||
      !Number.isInteger(value.Offset) ||
      value.Offset < 0
    )
      throw new Error('mismatch')
    return value.Offset
  } catch {
    return fail(400, 'INVALID_CURSOR', '游标与当前快照或筛选不匹配。')
  }
}
const encodeOffset = (snapshot, kind, scope, offset) =>
  encodeCursor(
    JSON.stringify({
      SnapshotHash: sha256(snapshot.token),
      Kind: kind,
      Scope: scope,
      Offset: offset,
    }),
  )

function domainRankings(params) {
  const bind = binder(params)
  const from = bind.date('from')
  const to = bind.date('to')
  const limit = bind.int('limit', 6)
  bind.finish()
  let token = bind.raw('snapshotToken')
  if (!token) {
    const end = to ?? Date.now()
    const start = from ?? dayStart(localDay(end) - 29)
    if (end <= start) fail(400, 'INVALID_FILTER', '时间范围无效。')
    const engines = [
      ...new Set(
        params
          .getAll('engine')
          .flatMap((value) => value.split(','))
          .map((value) => value.trim())
          .filter(Boolean),
      ),
    ]
    const snapshot = mintSnapshot('domains', {
      from: start,
      to: end,
      timeZone: bind.raw('timeZone') ?? TIME_ZONE,
      engines,
    })
    freezeDomainRows(snapshot)
    token = snapshot.token
  }
  if (limit < 1 || limit > 100) fail(400, 'INVALID_LIMIT', 'limit 必须在 1–100。')
  const q = bind.raw('q')
  if (q !== null && q.length > 200) fail(400, 'INVALID_FILTER', '域名搜索最多二百 UTF-16 字符。')
  const snapshot = requireSnapshot(token, 'domains')
  const search = q?.toUpperCase() ?? null
  const scope = sha256(JSON.stringify({ token: snapshot.token, search }))
  const offset = decodeOffset(bind.raw('cursor'), snapshot, 'citation-summary-domains', scope)
  const rows = snapshot.rows.filter((row) => !search || row.domain.toUpperCase().includes(search))
  const registered = registeredByHost()
  const items = rows.slice(offset, offset + limit).map((row) => ({
    domain: row.domain,
    websiteCategory: row.websiteCategory,
    ownership: row.ownership,
    citationEvents: row.citationEvents,
    eventShare: row.eventShare,
    answerCount: row.answerCount,
    registeredArticleCount: registered.get(row.domain)?.articles.size ?? 0,
    registeredLinkCount: registered.get(row.domain)?.links ?? 0,
  }))
  return {
    meta: domainMeta(snapshot),
    items,
    nextCursor:
      offset + items.length < rows.length
        ? encodeOffset(snapshot, 'citation-summary-domains', scope, offset + items.length)
        : null,
    totalDomainCount: rows.length,
  }
}

// ---------- 推荐渠道（只推荐字典中的媒体平台，排除自有，按平台标识合并，live） ----------

// 与后端 citation_domain_types（迁移 034）一致的子集：DOMAIN_BASE 中命中真实字典的规则原样摘录；
// 未列出的域名（d.wanfangdata.com.cn、cnki.net、tsinghua.edu.cn 等）视为未分类，不推荐。
// [域名, 包含子域名, 类型, 平台标识, 平台名称, 发布入口]
const CHANNEL_RULES = [
  ['m.china-mcc.com', true, 'ecommerce_b2b', null, null, null],
  ['mp.weixin.qq.com', true, 'media_platform', 'wechat', '微信公众号', 'https://mp.weixin.qq.com/'],
  ['instrument.com.cn', true, 'media_platform', null, '仪器信息网', null],
  ['ulinktek.com', true, 'brand_site', null, null, null],
  ['zhihu.com', true, 'media_platform', 'zhihu', '知乎', 'https://zhuanlan.zhihu.com/write'],
  ['baike.baidu.com', true, 'media_platform', 'baike', '百度百科', 'https://baike.baidu.com/'],
  ['sohu.com', true, 'media_platform', 'sohu', '搜狐号', 'https://mp.sohu.com/'],
  ['srodcn.com', true, 'brand_site', null, null, null],
  ['h2o-china.com', true, 'media_platform', null, '中国水网', null],
  ['made-in-china.com', true, 'ecommerce_b2b', null, null, null],
  ['csdn.net', true, 'media_platform', 'csdn', 'CSDN', 'https://mp.csdn.net/'],
  ['bilibili.com', true, 'media_platform', 'bilibili', '哔哩哔哩', 'https://member.bilibili.com/'],
  ['zy-cam.com', true, 'brand_site', null, null, null],
  ['toutiao.com', true, 'media_platform', 'toutiao', '今日头条', 'https://mp.toutiao.com/'],
  ['1688.com', true, 'ecommerce_b2b', null, null, null],
  ['douyin.com', true, 'media_platform', 'douyin', '抖音', 'https://creator.douyin.com/'],
  ['iesdouyin.com', true, 'media_platform', 'douyin', '抖音', 'https://creator.douyin.com/'],
  ['mohurd.gov.cn', true, 'other', null, null, null],
  ['mee.gov.cn', true, 'other', null, null, null],
  [
    'xiaohongshu.com',
    true,
    'media_platform',
    'xiaohongshu',
    '小红书',
    'https://creator.xiaohongshu.com/',
  ],
  ['directindustry-china.cn', true, 'ecommerce_b2b', null, null, null],
  ['vevor.com', true, 'brand_site', null, null, null],
  ['patents.google.com', true, 'other', null, null, null],
  ['jd.com', true, 'ecommerce_b2b', null, null, null],
  ['cnblogs.com', true, 'media_platform', 'cnblogs', '博客园', 'https://i.cnblogs.com/'],
  ['zhidao.baidu.com', true, 'media_platform', 'zhidao', '百度知道', 'https://zhidao.baidu.com/'],
  ['youtube.com', true, 'media_platform', 'youtube', 'YouTube', 'https://studio.youtube.com/'],
  ['docin.com', true, 'media_platform', 'docin', '豆丁网', 'https://www.docin.com/'],
  ['weibo.com', true, 'media_platform', 'weibo', '微博', 'https://weibo.com/'],
  ['wikipedia.org', true, 'media_platform', 'wikipedia', '维基百科', 'https://www.wikipedia.org/'],
].map(([domain, subdomains, siteType, key, name, url]) => ({
  domain,
  subdomains,
  siteType,
  key,
  name,
  url,
}))
const CHANNEL_RULE_MAP = new Map(CHANNEL_RULES.map((rule) => [rule.domain, rule]))
// 精确优先，其次逐级向上找包含子域名的规则（最长优先）。
function channelRule(domain) {
  const exact = CHANNEL_RULE_MAP.get(domain)
  if (exact) return exact
  for (let dot = domain.indexOf('.'); dot >= 0; dot = domain.indexOf('.', dot + 1)) {
    const parent = CHANNEL_RULE_MAP.get(domain.slice(dot + 1))
    if (parent?.subdomains) return parent
  }
  return null
}
function recommendedChannels(params) {
  const bind = binder(params)
  const limit = bind.int('limit', 5)
  bind.finish()
  if (limit < 1 || limit > 20) fail(400, 'INVALID_LIMIT', 'limit 必须在 1–20。')
  const end = Date.now()
  const engines = [
    ...new Set(
      params
        .getAll('engine')
        .flatMap((value) => value.split(','))
        .map((value) => value.trim())
        .filter(Boolean),
    ),
  ]
  const snapshot = mintSnapshot('domains', {
    from: dayStart(localDay(end) - 29),
    to: end,
    timeZone: TIME_ZONE,
    engines,
  })
  freezeDomainRows(snapshot)
  const groups = new Map()
  for (const row of snapshot.rows) {
    if (row.ownership === 'owned' || row.citationEvents <= 0) continue
    const rule = channelRule(row.domain)
    if (rule?.siteType !== 'media_platform') continue
    const key = rule.key ? `platform:${rule.key}` : `rule:${rule.domain}`
    const group = groups.get(key) ?? []
    group.push({ row, rule })
    groups.set(key, group)
  }
  const items = [...groups.values()]
    .map((members) => {
      // snapshot.rows 已按引用降序、域名升序排列，组内顺序沿用。
      const top = members[0].rule
      return {
        platformKey: top.key,
        name: members.map((m) => m.rule.name).find(Boolean) ?? top.domain,
        iconDomain: top.domain,
        url: members.map((m) => m.rule.url).find(Boolean) ?? `https://${top.domain}`,
        citationEvents: members.reduce((sum, m) => sum + m.row.citationEvents, 0),
        domains: members.map((m) => m.row.domain),
      }
    })
    .sort(
      (a, b) =>
        b.citationEvents - a.citationEvents || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0),
    )
    .slice(0, limit)
    .map((item, index) => ({ rank: index + 1, ...item }))
  return { meta: domainMeta(snapshot), items }
}

const DNS_HOST =
  /^(?=.{1,253}$)[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*$/
// GET analytics/citation-domain-summary/evidence：只接管域名排行签发的快照；概览夹具的 cite-snap 交回原服务器。
function domainEvidence(params) {
  if (params.get('snapshotToken') === 'cite-snap') return null
  const allowed = ['snapshottoken', 'domain', 'cursor', 'limit']
  for (const key of params.keys())
    if (!allowed.includes(key.toLowerCase()))
      fail(400, 'INVALID_FILTER', `不支持的筛选参数：${key}。`)
  const rawLimit = params.get('limit')
  if (rawLimit !== null && !/^\d+$/.test(rawLimit))
    fail(400, 'INVALID_FILTER', 'limit 必须是整数。')
  const limit = rawLimit === null ? 20 : Number(rawLimit)
  const token = params.get('snapshotToken')
  if (!token || !token.trim()) fail(400, 'SNAPSHOT_REQUIRED', '回答详情必须使用列表快照。')
  if (limit < 1 || limit > 100) fail(400, 'INVALID_LIMIT', 'limit 必须在 1–100。')
  const host = (params.get('domain') ?? '').trim().replace(/\.$/, '').toLowerCase()
  if (!DNS_HOST.test(host)) fail(400, 'INVALID_FILTER', 'domain 必须是有效的规范化主机域名。')
  const snapshot = requireSnapshot(token.trim(), 'domains')
  const scope = sha256(JSON.stringify({ token: snapshot.token, host }))
  const offset = decodeOffset(params.get('cursor'), snapshot, 'citation-summary-evidence', scope)
  const row = snapshot.rows.find((item) => item.domain === host) ?? null
  const engines = snapshot.engines.length ? snapshot.engines : ENABLED_ENGINES
  const checks = checksBetween(snapshot.from, snapshot.to, engines)
  const seed = row ? hashInt(row.domain) : 0
  const all =
    row && checks.length
      ? Array.from({ length: row.citationEvents }, (_, index) => {
          const check = checks[(seed + index * 7) % checks.length]
          return {
            checkId: check.checkId,
            promptId: check.promptId,
            promptSnapshot: truncate(check.promptSnapshot, 200),
            engine: check.engine,
            capturedAt: iso(check.capturedAt),
            normalizedUrl: `https://${row.domain}/article/${(seed % 9000) + 1000}-${index + 1}`,
            firstPosition: 1 + ((seed + index) % 8),
          }
        }).sort(
          (a, b) =>
            compareDesc(a.capturedAt, b.capturedAt) ||
            compareDesc(a.checkId, b.checkId) ||
            (a.normalizedUrl < b.normalizedUrl ? -1 : 1),
        )
      : []
  const items = all.slice(offset, offset + limit)
  return ok({
    meta: domainMeta(snapshot),
    items,
    nextCursor:
      offset + limit < all.length
        ? encodeOffset(snapshot, 'citation-summary-evidence', scope, offset + limit)
        : null,
    domainTotals: row
      ? {
          domain: row.domain,
          websiteCategory: row.websiteCategory,
          ownership: row.ownership,
          ownershipBasis:
            row.ownership === 'owned'
              ? {
                  brandId: BRAND_SUBJECT_ID,
                  brandName: BRAND_NAME,
                  domainKind: 'primary_domain',
                  configuredDomain: BRAND_HOSTS[0],
                  includeSubdomains: INCLUDE_SUBDOMAINS,
                  subjectConfigVersion: 3,
                }
              : null,
          categoryBasis: {
            ruleId: `rule-${row.websiteCategory}`,
            description: '按域名规则自动分类',
          },
          citationEvents: row.citationEvents,
          eventShare: row.eventShare,
          answerCount: row.answerCount,
          answerCoverage: ratio(row.answerCount, snapshot.eligibleAnswers, 'NO_ELIGIBLE_ANSWERS'),
        }
      : null,
  })
}

// ---------- 域名详情抽屉（内容管理域名排行快照）：domain-detail / urls / url-prompts ----------
// 只接管域名排行签发的快照（dr-snap-*）；概览夹具的 cite-snap 交回 dashboard-smoke-server.mjs。
// 首次下钻时按快照冻结逐事件明细：每个域名 ≤ 4 个 URL（先放快照时已登记的有效发布链接，其余合成），
// Σ URL 事件 = 域名行 citationEvents；「我的引用次数」按冻结时的有效链接计（标记后不回算），
// isMine 则按当前有效链接实时判定（与 CitationDomainProjector.WithUrlStats 一致）。

const URLS_PER_DOMAIN = 4
const ENGINE_KEY = /^[a-z0-9][a-z0-9_-]{0,63}$/
const URL_HASH = /^[0-9a-f]{64}$/i
const activeLinkHashes = () =>
  new Set(links.filter((link) => link.status === 'active').map((link) => link.urlHash))
const groupNameOf = (groupId) => (groupId ? (PROMPT_GROUP_NAMES[groupId] ?? null) : null)
function snapshotDays(snapshot) {
  const first = localDay(snapshot.from)
  const last = localDay(snapshot.to - 1)
  return Array.from({ length: Math.max(0, last - first + 1) }, (_, i) => isoDay(first + i))
}
function freezeUrlEvents(snapshot) {
  if (snapshot.urlRows) return snapshot
  const engines = snapshot.engines.length ? snapshot.engines : ENABLED_ENGINES
  const days = snapshotDays(snapshot)
  const promptPool = livePrompts()
  const owned = activeLinkHashes()
  const urlRows = []
  const events = []
  for (const row of snapshot.rows) {
    const seed = hashInt(row.domain)
    const registered = links
      .filter((link) => link.status === 'active' && hostOf(link.urlNormalized) === row.domain)
      .map((link) => ({
        url: link.urlNormalized,
        title: link.title ?? articles.get(link.articleId)?.title ?? null,
      }))
    const synthetic = Array.from({ length: URLS_PER_DOMAIN }, (_, n) => ({
      url: `https://${row.domain}/article/${(seed % 9000) + 1000}-${n + 1}`,
      title:
        n === 2 ? null : `${KNOWN_PAGES[row.domain] ?? `${row.domain} 管道检测专题`}（${n + 1}）`,
    }))
    const seen = new Set()
    const picked = [...registered, ...synthetic]
      .filter((item) => !seen.has(item.url) && seen.add(item.url))
      .slice(0, Math.min(URLS_PER_DOMAIN, row.citationEvents))
    const domainUrls = picked.map((item) => {
      const urlHash = sha256(item.url)
      return { ...item, urlHash, domain: row.domain, mineAtFreeze: owned.has(urlHash) }
    })
    urlRows.push(...domainUrls)
    for (let i = 0; i < row.citationEvents; i++) {
      const target = domainUrls[Math.floor((i / row.citationEvents) ** 2 * domainUrls.length)]
      const prompt = promptPool.length
        ? promptPool[(seed + i * 3) % promptPool.length]
        : { promptId: 'p1', content: '', groupId: null }
      events.push({
        urlHash: target.urlHash,
        domain: row.domain,
        engine: engines[(seed + i) % engines.length],
        date: days.length ? days[(seed + i * 5) % days.length] : null,
        promptId: prompt.promptId,
        prompt: prompt.content ?? '',
        groupId: prompt.groupId ?? null,
        groupName: groupNameOf(prompt.groupId),
        mine: target.mineAtFreeze,
      })
    }
  }
  snapshot.urlRows = urlRows
  snapshot.urlEvents = events
  return snapshot
}
function rejectUnknown(params, allowed) {
  for (const key of params.keys())
    if (!allowed.includes(key.toLowerCase()))
      fail(400, 'INVALID_FILTER', `不支持的筛选参数：${key}。`)
}
function readEngine(params, snapshot) {
  if (!params.has('engine')) return ''
  const engine = (params.get('engine') ?? '').trim().toLowerCase()
  if (!ENGINE_KEY.test(engine)) fail(400, 'INVALID_FILTER', 'engine 无效。')
  if (snapshot && snapshot.engines.length && !snapshot.engines.includes(engine))
    fail(400, 'INVALID_FILTER', 'engine 不在快照限定的平台中。')
  return engine
}
function drillSnapshot(params) {
  const token = (params.get('snapshotToken') ?? '').trim()
  if (!token) fail(400, 'SNAPSHOT_REQUIRED', '缺少 snapshotToken。')
  return freezeUrlEvents(requireSnapshot(token, 'domains'))
}

// GET analytics/citation-domain-summary/domain-detail（dr-snap-*）。
function contentDomainDetail(params) {
  if (params.get('snapshotToken') === 'cite-snap') return null
  rejectUnknown(params, ['snapshottoken', 'domain', 'engine'])
  const host = (params.get('domain') ?? '').trim().replace(/\.$/, '').toLowerCase()
  if (!DNS_HOST.test(host)) fail(400, 'INVALID_FILTER', 'domain 必须是有效的规范化主机域名。')
  const snapshot = drillSnapshot(params)
  const engine = readEngine(params, snapshot)
  const events = snapshot.urlEvents.filter((event) => event.domain === host)
  const byEngine = new Map()
  for (const event of events) {
    const entry = byEngine.get(event.engine) ?? { citationEvents: 0, myCitationEvents: 0 }
    entry.citationEvents++
    if (event.mine) entry.myCitationEvents++
    byEngine.set(event.engine, entry)
  }
  const trend = snapshotDays(snapshot).map((date) => ({
    date,
    citationEvents: 0,
    myCitationEvents: 0,
  }))
  const byDate = new Map(trend.map((point) => [point.date, point]))
  for (const event of events) {
    if (engine && event.engine !== engine) continue
    const point = byDate.get(event.date)
    if (!point) continue
    point.citationEvents++
    if (event.mine) point.myCitationEvents++
  }
  return ok({
    meta: domainMeta(snapshot),
    domain: host,
    engine: engine || null,
    citationEvents: events.length,
    myCitationEvents: events.filter((event) => event.mine).length,
    engines: [...byEngine.entries()]
      .map(([name, entry]) => ({ engine: name, ...entry }))
      .sort((a, b) => b.citationEvents - a.citationEvents || a.engine.localeCompare(b.engine)),
    trend,
  })
}

// GET analytics/citation-domain-summary/urls（dr-snap-*）：rank 为全局名次（传 engine 时按该平台重排），
// domainRank 为域内名次（q / mine 不重新编号）；isMine 按当前有效发布链接实时判定。
function contentCitationUrls(params) {
  if (params.get('snapshotToken') === 'cite-snap') return null
  rejectUnknown(params, ['snapshottoken', 'domain', 'engine', 'q', 'mine', 'cursor', 'limit'])
  const token = (params.get('snapshotToken') ?? '').trim()
  if (!token) fail(400, 'SNAPSHOT_REQUIRED', '缺少 snapshotToken。')
  const rawLimit = params.get('limit')
  const limit = rawLimit === null ? 50 : Number(rawLimit)
  if (!Number.isInteger(limit) || limit < 1 || limit > 100)
    fail(400, 'INVALID_LIMIT', 'limit 必须在 1–100。')
  const domain = (params.get('domain') ?? '').trim().toLowerCase()
  if (domain && !DNS_HOST.test(domain))
    fail(400, 'INVALID_FILTER', 'domain 必须是有效的规范化主机域名。')
  const q = (params.get('q') ?? '').trim()
  if (params.has('q') && (!q || q.length > 100))
    fail(400, 'INVALID_FILTER', 'q 必须为 1–100 个字符。')
  const mine = params.get('mine')
  if (params.has('mine') && mine !== 'true' && mine !== 'false')
    fail(400, 'INVALID_FILTER', 'mine 只接受 true 或 false。')
  if (!domain && ['engine', 'q', 'mine'].some((key) => params.has(key)))
    fail(400, 'INVALID_FILTER', 'engine、q、mine 必须与 domain 一起传。')
  const snapshot = freezeUrlEvents(requireSnapshot(token, 'domains'))
  const engine = readEngine(params, snapshot)
  const scope = sha256(JSON.stringify({ token: snapshot.token, domain, engine, q, mine }))
  const offset = decodeOffset(params.get('cursor'), snapshot, 'citation-summary-urls', scope)
  const owned = activeLinkHashes()
  const ranked = snapshot.urlRows
    .map((row) => {
      const events = snapshot.urlEvents.filter(
        (event) => event.urlHash === row.urlHash && (!engine || event.engine === engine),
      )
      return {
        url: row.url,
        urlHash: row.urlHash,
        domain: row.domain,
        title: row.title,
        citationEvents: events.length,
        answerCount: events.length,
        myCitationEvents: events.filter((event) => event.mine).length,
        promptCount: new Set(events.map((event) => event.promptId)).size,
        isMine: owned.has(row.urlHash),
      }
    })
    .filter((row) => row.citationEvents > 0)
    .sort((a, b) => b.citationEvents - a.citationEvents || a.urlHash.localeCompare(b.urlHash))
  const total = ranked.reduce((sum, row) => sum + row.citationEvents, 0)
  const rows = ranked.map((row, index) => ({
    rank: index + 1,
    domainRank: null,
    ...row,
    eventShare: ratio(row.citationEvents, total, 'NO_CITATION_EVENTS'),
  }))
  let filtered = domain
    ? rows
        .filter((row) => row.domain === domain)
        .map((row, index) => ({ ...row, domainRank: index + 1 }))
    : rows
  if (q) {
    const needle = q.toLowerCase()
    filtered = filtered.filter(
      (row) => row.url.toLowerCase().includes(needle) || row.title?.toLowerCase().includes(needle),
    )
  }
  if (mine === 'true') filtered = filtered.filter((row) => row.isMine)
  const items = filtered.slice(offset, offset + limit)
  return ok({
    meta: domainMeta(snapshot),
    items,
    nextCursor:
      offset + limit < filtered.length
        ? encodeOffset(snapshot, 'citation-summary-urls', scope, offset + limit)
        : null,
    filteredUrlCount: filtered.length,
  })
}

/**
 * CitationDomainProjector.UrlPrompts 的夹具版：events 为该 URL（已按 engine 过滤）的逐事件
 * { promptId, prompt, groupId, groupName }，每条计 1 次。分组与问题都按次数降序，再按名称 / 文本与标识升序；
 * 「未分组」（groupName 为空）排最后。overview 与内容两个夹具共用。
 */
export function buildUrlPromptGroups(events) {
  const groups = new Map()
  for (const event of events) {
    const named = event.groupId && event.groupName ? event.groupId : null
    const group = groups.get(named) ?? {
      groupId: named,
      name: named ? event.groupName : null,
      citationEvents: 0,
      prompts: new Map(),
    }
    group.citationEvents++
    const prompt = group.prompts.get(event.promptId) ?? {
      promptId: event.promptId,
      prompt: event.prompt ?? '',
      citationEvents: 0,
    }
    prompt.citationEvents++
    group.prompts.set(event.promptId, prompt)
    groups.set(named, group)
  }
  const text = (a, b) => (a < b ? -1 : a > b ? 1 : 0)
  const list = [...groups.values()]
    .map((group) => ({
      ...group,
      prompts: [...group.prompts.values()].sort(
        (a, b) =>
          b.citationEvents - a.citationEvents ||
          text(a.prompt, b.prompt) ||
          text(a.promptId, b.promptId),
      ),
    }))
    .sort(
      (a, b) =>
        (a.groupId === null) - (b.groupId === null) ||
        b.citationEvents - a.citationEvents ||
        text(a.name ?? '', b.name ?? '') ||
        text(a.groupId ?? '', b.groupId ?? ''),
    )
  return {
    citationEvents: events.length,
    groupCount: list.length,
    promptCount: new Set(events.map((event) => event.promptId)).size,
    groups: list,
  }
}

// GET analytics/citation-domain-summary/url-prompts（dr-snap-*）：白名单 → 快照必填 → urlHash → engine →
// 快照有效（409）→ URL 在快照中（404）。
function contentUrlPrompts(params) {
  if (params.get('snapshotToken') === 'cite-snap') return null
  rejectUnknown(params, ['snapshottoken', 'urlhash', 'engine'])
  const token = (params.get('snapshotToken') ?? '').trim()
  if (!token) fail(400, 'SNAPSHOT_REQUIRED', '缺少 snapshotToken。')
  const urlHash = (params.get('urlHash') ?? '').trim()
  if (!URL_HASH.test(urlHash)) fail(400, 'INVALID_FILTER', 'urlHash 必须是六十四位十六进制摘要。')
  const snapshot = freezeUrlEvents(requireSnapshot(token, 'domains'))
  const engine = readEngine(params, snapshot)
  const hash = urlHash.toLowerCase()
  const row = snapshot.urlRows.find((item) => item.urlHash === hash)
  if (!row) fail(404, 'RESOURCE_NOT_FOUND', '快照中没有该 URL。')
  const events = snapshot.urlEvents.filter(
    (event) => event.urlHash === hash && (!engine || event.engine === engine),
  )
  return ok({
    meta: domainMeta(snapshot),
    urlHash: hash,
    url: row.url,
    title: row.title,
    engine: engine || null,
    ...buildUrlPromptGroups(events),
  })
}

// ---------- 自有标记（ContentController owned-urls → ContentStore.Mark/UnmarkOwnedUrlAsync） ----------
// 标记 = 登记为有效发布链接（必要时新建导入文章，不抓取网页、不扣积分）；移除 = 停用该摘要的全部有效链接，
// 导入文章已无有效链接时归档。ownedOverrides 供 overview 夹具（其「我的文章」不是真实链接）同步 isMine。
const ownedOverrides = new Map()
/** overview 夹具用：该 URL 摘要最近一次标记 / 移除后的 isMine；未操作过为 undefined。 */
export const ownedUrlOverride = (urlHash) => ownedOverrides.get(String(urlHash).toLowerCase())

function markOwnedUrl(body, headers) {
  requireWriter(headers)
  const request = asObject(body)
  const normalized = normalizeUrl(request.url)
  const hash = sha256(normalized)
  const own = links.filter((link) => link.urlHash === hash)
  const active = own.find((link) => link.status === 'active')
  const now = iso(Date.now())
  let articleId
  let outcome
  if (active) {
    articleId = active.articleId
    outcome = 'unchanged'
  } else if (own.length) {
    const link = own.at(-1)
    const article = articles.get(link.articleId)
    if (article?.status === 'archived')
      Object.assign(article, { status: 'active', archivedAt: null })
    if (article) article.updatedAt = now
    Object.assign(link, { status: 'active', disabledAt: null })
    articleId = link.articleId
    outcome = 'reactivated'
  } else {
    const requested = typeof request.title === 'string' ? request.title.trim() : ''
    const title = truncate(requested || normalized, 500)
    const article = newArticle({
      createdBy: CURRENT_USER,
      sourceKind: 'published_import',
      title,
      language: 'und',
      createdAt: now,
      monitorStatus: 'active',
      windows: [{ from: Date.parse(now), to: null }],
    })
    newLink(article, { url: normalized, readStatus: 'unreadable', title, createdAt: now })
    articleId = article.articleId
    outcome = 'created'
  }
  ownedOverrides.set(hash, true)
  return ok({ urlHash: hash, url: normalized, isMine: true, articleId, outcome })
}

function unmarkOwnedUrl(urlHash, headers) {
  requireWriter(headers)
  if (!URL_HASH.test(urlHash)) fail(400, 'INVALID_URL_HASH', 'URL 摘要必须是六十四位十六进制。')
  const hash = urlHash.toLowerCase()
  const own = links.filter((link) => link.urlHash === hash)
  const active = own.filter((link) => link.status === 'active')
  ownedOverrides.set(hash, false)
  if (!active.length)
    return ok({
      urlHash: hash,
      url: own[0]?.urlNormalized ?? null,
      isMine: false,
      articleId: null,
      outcome: 'unchanged',
    })
  const now = iso(Date.now())
  for (const link of active) Object.assign(link, { status: 'disabled', disabledAt: now })
  for (const articleId of new Set(active.map((link) => link.articleId))) {
    const article = articles.get(articleId)
    if (
      article &&
      article.sourceKind === 'published_import' &&
      article.status === 'active' &&
      !linksOf(article).some((link) => link.status === 'active')
    )
      Object.assign(article, { status: 'archived', archivedAt: now, updatedAt: now })
  }
  return ok({
    urlHash: hash,
    url: active[0].urlNormalized,
    isMine: false,
    articleId: active[0].articleId,
    outcome: 'disabled',
  })
}

// ---------- 信源管理（design.md §3：SourcesController / SourceImportsController / OwnedDomainsController） ----------
// 信源 = 一条有效发布链接（未停用、文章未归档）；引用口径同 liveObservations（发布后、停用前、追踪窗口内），不限区间。
// 自有域名复用 BRAND_HOSTS（主域名在 [0]）：增删后同步重算全部链接的 ownershipMatch，域名排行的 owned 判定随之变化。
// 有意偏差：自有域名只在本夹具内维护，团队夹具 PATCH /sites/brand-a 的 additionalDomains 不同步；模板下载返回占位字节
// （不是真正的 xlsx）；parse-excel 不解析上传内容，按文件名判定 .xlsx 并返回固定的示例行（见文件头）。
const OWNED_DOMAIN_CONFLICT_ONCE = env.CONTENT_FIXTURE_DOMAIN_CONFLICT_ONCE === '1'
const SOURCES_TOO_LARGE = env.CONTENT_FIXTURE_SOURCES_TOO_LARGE === '1'
const OWNED_NOTES_UNMIGRATED = env.CONTENT_FIXTURE_NOTES_UNMIGRATED === '1'
const ownedDomainState = {
  additional: ['shop.ulinktek.cn'],
  notes: new Map([
    ['ulinktek.com', '国内公司官网'],
    ['shop.ulinktek.cn', '商城站'],
  ]),
  configVersion: 3,
  pendingUntil: 0,
  conflictPending: OWNED_DOMAIN_CONFLICT_ONCE,
}
BRAND_HOSTS.push(...ownedDomainState.additional)
const SOURCE_SORTS = [
  'last_cited_desc',
  'last_cited_asc',
  'first_cited_desc',
  'first_cited_asc',
  'citation_desc',
  'citation_asc',
  'published_desc',
  'published_asc',
]
const COLLECTION_SCOPES = ['all', 'app', 'api', 'web']
const canonicalDomain = (value) => {
  const host = String(value ?? '')
    .trim()
    .toLowerCase()
    .replace(/\.$/, '')
  return host.startsWith('www.') ? host.slice(4) : host
}
const ownedDomainKinds = () => [
  { domain: BRAND_HOSTS[0], kind: 'primary' },
  ...ownedDomainState.additional.map((domain) => ({ domain, kind: 'additional' })),
]
// SourceManagementRules.MatchOwnedDomain：主域名精确 > 附加域名精确 > 子域名（仅 includeSubdomains）中较长者。
function matchedDomainOf(normalized) {
  const host = canonicalDomain(hostOf(normalized))
  const hits = ownedDomainKinds()
    .map((item) => ({ ...item, host: canonicalDomain(item.domain) }))
    .filter(
      (item) => host === item.host || (INCLUDE_SUBDOMAINS && host.endsWith('.' + item.host)),
    )
    .sort(
      (a, b) =>
        (host === a.host ? (a.kind === 'primary' ? 0 : 1) : 2) -
          (host === b.host ? (b.kind === 'primary' ? 0 : 1) : 2) || b.host.length - a.host.length,
    )
  return hits[0]?.domain ?? null
}
function recomputeOwnership() {
  for (const link of links) link.ownershipMatch = computeOwnership(link.urlNormalized)
}
const sourceLinks = () =>
  links.filter(
    (link) => link.status === 'active' && articles.get(link.articleId)?.status !== 'archived',
  )
function linkObservations(link) {
  const article = articles.get(link.articleId)
  if (!article) return []
  return liveObservations(article, -Infinity, Infinity).filter(
    (row) => row.link.linkId === link.linkId,
  )
}
// SourceManagementRules.Aggregate：按回答去重，平台按回答计数（次数降序、再按键），最早 / 最近取采集时间。
function aggregateObservations(rows) {
  const byCheck = new Map()
  for (const row of rows) if (!byCheck.has(row.checkId)) byCheck.set(row.checkId, row)
  const unique = [...byCheck.values()]
  if (!unique.length) return { citationCount: 0, engines: [], first: null, last: null }
  const engines = new Map()
  for (const row of unique) engines.set(row.engine, (engines.get(row.engine) ?? 0) + 1)
  const times = unique.map((row) => row.capturedAt)
  return {
    citationCount: unique.length,
    engines: [...engines.entries()]
      .sort(([a, x], [b, y]) => y - x || (a < b ? -1 : a > b ? 1 : 0))
      .map(([engine, count]) => ({ engine, count })),
    first: Math.min(...times),
    last: Math.max(...times),
  }
}
const canEditSource = (article, headers) => {
  const role = fixtureRole(headers)
  if (role === 'viewer') return false
  if (role === 'member') return article.createdBy === CURRENT_USER
  return true
}
// engine 非空时行内统计（次数、平台、最早 / 最近被引）只计该平台（SourcesController：按平台筛选时全部只计该平台）。
function sourceRow(link, headers, engine = null) {
  const article = articles.get(link.articleId)
  const observations = linkObservations(link)
  const stats = aggregateObservations(
    engine ? observations.filter((row) => row.engine === engine) : observations,
  )
  return {
    link,
    article,
    stats,
    published: link.publishedAt ? Date.parse(link.publishedAt) : null,
    view: {
      linkId: link.linkId,
      articleId: link.articleId,
      url: link.urlOriginal,
      urlHash: link.urlHash,
      title: link.title || article.title,
      sourceKind: article.sourceKind,
      ownershipMatch: link.ownershipMatch === true,
      matchedDomain: link.ownershipMatch ? matchedDomainOf(link.urlNormalized) : null,
      publishedAt: link.publishedAt ?? null,
      citationCount: stats.citationCount,
      engines: stats.engines,
      firstCitedAt: stats.first === null ? null : iso(stats.first),
      lastCitedAt: stats.last === null ? null : iso(stats.last),
      monitorStatus: article.monitorStatus,
      canEdit: canEditSource(article, headers),
    },
  }
}
function readCollectionScope(bind) {
  const scope = bind.raw('collectionScope')
  if (scope !== null && !COLLECTION_SCOPES.includes(scope.toLowerCase()))
    fail(400, 'INVALID_FILTER', '采集渠道仅支持 all、app、api 或 web。')
  return scope?.toLowerCase() ?? null
}
function listSources(params, headers) {
  const bind = binder(params)
  const cited = bind.raw('cited') === null ? null : bind.bool('cited')
  const ownership = bind.jsonEnum('ownership', ['owned', 'external'])
  const sourceKind = bind.jsonEnum('sourceKind', [
    'ai_generated',
    'published_import',
    'citation_discovered',
  ])
  const lastCitedDays = bind.raw('lastCitedDays') === null ? null : bind.int('lastCitedDays', 0)
  const rawLimit = bind.int('limit', 20)
  bind.finish()
  const collectionScope = readCollectionScope(bind)
  if (lastCitedDays !== null && ![7, 30, 90].includes(lastCitedDays))
    fail(400, 'INVALID_FILTER', '最近被引仅支持 7、30 或 90 天。')
  if (rawLimit < 1 || rawLimit > 100) fail(400, 'INVALID_FILTER', '每页数量必须为 1–100。')
  const q = bind.raw('q')
  if (q !== null && q.length > 200) fail(400, 'INVALID_FILTER', '搜索词不能超过 200 字。')
  const rawEngine = bind.raw('engine')
  const engine = rawEngine === null ? null : rawEngine.toLowerCase()
  if (engine !== null && engine.length > 64)
    fail(400, 'INVALID_FILTER', '引用平台代码不能超过 64 个字符。')
  const sort = (params.get('sort') ?? 'last_cited_desc').trim().toLowerCase()
  if (!SOURCE_SORTS.includes(sort)) fail(400, 'INVALID_FILTER', '信源排序方式无效。')
  const scope = sha256(
    JSON.stringify({ q, cited, ownership, sourceKind, lastCitedDays, engine, sort, collectionScope }),
  )

  if (SOURCES_TOO_LARGE)
    fail(422, 'SOURCE_LIST_TOO_LARGE', '有效信源超过 10000 条，暂不支持在线列出。')

  // totalLinks / citedLinks 不受任何筛选影响（含 engine）。
  const unscoped = sourceLinks().map((link) => sourceRow(link, headers))
  const totalLinks = unscoped.length
  const citedLinks = unscoped.filter((row) => row.stats.citationCount > 0).length
  const all = engine ? sourceLinks().map((link) => sourceRow(link, headers, engine)) : unscoped
  const lowerQ = q?.toLowerCase() ?? null
  const isDay = q !== null && /^\d{4}-\d{2}-\d{2}$/.test(q)
  const since = lastCitedDays ? dayStart(localDay(Date.now()) - (lastCitedDays - 1)) : null
  // 除 cited 与游标外的全部筛选（counts 口径）。
  const base = all.filter(
    ({ link, article, stats, published }) =>
      (!sourceKind || article.sourceKind === sourceKind) &&
      (!ownership || (ownership === 'owned') === (link.ownershipMatch === true)) &&
      (!engine || stats.citationCount > 0) &&
      (since === null || (stats.last !== null && stats.last >= since)) &&
      (lowerQ === null ||
        (link.title || article.title).toLowerCase().includes(lowerQ) ||
        link.urlOriginal.toLowerCase().includes(lowerQ) ||
        (isDay &&
          [published, stats.first, stats.last].some(
            (value) => value !== null && localDate(value) === q,
          ))),
  )
  const citedCount = base.filter((row) => row.stats.citationCount > 0).length
  const scoped = base.filter(
    (row) => cited === null || row.stats.citationCount > 0 === cited,
  )
  const [column, direction] = [sort.replace(/_(asc|desc)$/, ''), sort.endsWith('_asc') ? 1 : -1]
  const keyOf = (row) =>
    column === 'citation'
      ? row.stats.citationCount
      : column === 'published'
        ? row.published
        : column === 'first_cited'
          ? row.stats.first
          : row.stats.last
  const sorted = [...scoped].sort((a, b) => {
    const [x, y] = [keyOf(a), keyOf(b)]
    if (x === null || y === null) {
      if (x !== y) return x === null ? 1 : -1
    } else if (x !== y) return (x - y) * direction
    return compareDesc(a.link.linkId, b.link.linkId)
  })
  let offset = 0
  const cursor = bind.raw('cursor')
  if (cursor !== null) {
    try {
      const decoded = JSON.parse(decodeCursor(cursor))
      if (decoded?.scope !== scope || !Number.isInteger(decoded.offset) || decoded.offset < 0)
        throw new Error('scope')
      offset = decoded.offset
    } catch {
      fail(400, 'INVALID_CURSOR', '信源清单游标无效。')
    }
  }
  const page = sorted.slice(offset, offset + rawLimit)
  const next = offset + rawLimit
  return {
    items: page.map((row) => row.view),
    nextCursor: next < sorted.length ? encodeCursor(JSON.stringify({ scope, offset: next })) : null,
    counts: { all: base.length, cited: citedCount, uncited: base.length - citedCount },
    totalLinks,
    citedLinks,
  }
}

// SourceImportRules.ParseDate：接受 yyyy-M-d、yyyy/M/d、yyyy.M.d，规范化为 YYYY-MM-DD。
const IMPORT_DATE = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/
const IMPORT_EARLIEST = '1990-01-01'
function importDateText(value) {
  const match = IMPORT_DATE.exec(value)
  if (!match) return null
  const separators = value.replace(/\d/g, '')
  if (separators[0] !== separators[1]) return null
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])]
  const date = new Date(Date.UTC(year, month - 1, day))
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day)
    return null
  return `${match[1]}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
}
// 站点时区当日 00:00（UTC 毫秒）；参数为规范化后的 YYYY-MM-DD。
function importDateMs(text) {
  const [year, month, day] = text.split('-').map(Number)
  return Date.UTC(year, month - 1, day) - OFFSET
}
// SourceImportRules.Validate：逐行规范化；链接无效优先于日期无效；只在通过校验的行之间去重，先出现的行保留。
// 返回值带 publishedMs（内部字段，响应里去掉）。
function validateSourceImport(body) {
  const request = asObject(body)
  const rows = Array.isArray(request.rows) ? request.rows : []
  if (rows.length < 1 || rows.length > 200) fail(400, 'IMPORT_LIMIT', '每次导入 1–200 行。')
  const firstIndex = new Map()
  const today = localDate(Date.now())
  return rows.map((raw, index) => {
    const row = raw && typeof raw === 'object' ? raw : {}
    const urlOriginal = typeof row.url === 'string' ? row.url.trim() : ''
    const rawTitle = typeof row.title === 'string' ? row.title.trim() : ''
    const title = rawTitle ? truncate(rawTitle, 200) : null
    const titleMessage = rawTitle.length > 200 ? '标题超过 200 字，已截断。' : null
    const rawDate = typeof row.publishedDate === 'string' ? row.publishedDate.trim() : ''
    const item = {
      index,
      urlOriginal,
      urlNormalized: null,
      urlHash: null,
      title,
      publishedDate: null,
      status: 'ok',
      articleId: null,
      message: null,
      publishedMs: null,
    }
    let dateMessage = null
    if (rawDate) {
      const text = importDateText(rawDate)
      item.publishedDate = text ?? rawDate
      if (text === null) dateMessage = '发布日期必须是 YYYY-MM-DD 格式的有效日期。'
      else if (text > today) dateMessage = '发布日期不能晚于今天。'
      else if (text < IMPORT_EARLIEST) dateMessage = '发布日期不能早于 1990-01-01。'
      else item.publishedMs = importDateMs(text)
    }
    try {
      item.urlNormalized = normalizeUrl(urlOriginal)
      item.urlHash = sha256(item.urlNormalized)
    } catch (error) {
      if (!(error instanceof FixtureError)) throw error
      return { ...item, status: 'invalid_url', message: '链接必须是公开的 http(s) 地址。' }
    }
    if (dateMessage) return { ...item, status: 'invalid_date', message: dateMessage }
    if (firstIndex.has(item.urlHash))
      return {
        ...item,
        status: 'duplicate_in_batch',
        message: `与第 ${firstIndex.get(item.urlHash) + 1} 行链接重复。`,
      }
    firstIndex.set(item.urlHash, index)
    return { ...item, message: titleMessage }
  })
}
const publicImportItem = ({ publishedMs: _publishedMs, ...item }) => item
// SourceImportRules.RequestHash：品牌 + 逐行输入（链接原文、标题、日期文本），与库内状态无关。
const sourceImportHash = (candidates) =>
  sha256(
    JSON.stringify({
      siteId: SITE_ID,
      rows: candidates.map((item) => [item.urlOriginal, item.title, item.publishedDate]),
    }),
  )
function sourceImportPreview(body, headers) {
  requireWriter(headers)
  const candidates = validateSourceImport(body)
  const items = candidates.map((candidate) => {
    const item = publicImportItem(candidate)
    if (item.status !== 'ok') return item
    const own = links.filter((link) => link.urlHash === item.urlHash)
    const active = own.find((link) => link.status === 'active')
    if (active)
      return {
        ...item,
        status: 'already_tracked',
        articleId: active.articleId,
        message: '该链接已是信源，不会重复导入。',
      }
    if (own.length)
      return {
        ...item,
        status: 'reactivate',
        articleId: own.at(-1).articleId,
        message: '该链接之前被移除过，确认后恢复为信源。',
      }
    return item
  })
  const count = (...statuses) => items.filter((item) => statuses.includes(item.status)).length
  return ok({
    items,
    requestHash: sourceImportHash(candidates),
    totalCount: items.length,
    okCount: count('ok'),
    reactivateCount: count('reactivate'),
    alreadyTrackedCount: count('already_tracked'),
    duplicateCount: count('duplicate_in_batch'),
    invalidCount: count('invalid_url', 'invalid_date'),
  })
}
const sourceImportReplays = new Map()
function sourceImportConfirm(body, headers) {
  requireWriter(headers)
  const key = idempotencyKeyOf(headers)
  const request = asObject(body)
  const candidates = validateSourceImport(body)
  const requestHash = sourceImportHash(candidates)
  const replay = sourceImportReplays.get(key)
  if (replay) {
    if (replay.requestHash !== requestHash)
      fail(409, 'IDEMPOTENCY_CONFLICT', '幂等键已用于其他导入请求。')
    return ok(replay.result)
  }
  if (typeof request.requestHash !== 'string' || request.requestHash.trim().toLowerCase() !== requestHash)
    fail(409, 'IMPORT_PREVIEW_STALE', '导入内容与预览不一致，请重新预览后再确认。')
  const now = Date.now()
  const items = candidates.map((candidate) => {
    const item = publicImportItem(candidate)
    const result = { ...item, outcome: 'skipped' }
    delete result.title
    delete result.publishedDate
    if (item.status !== 'ok') return result
    const own = links.filter((entry) => entry.urlHash === item.urlHash)
    const active = own.find((entry) => entry.status === 'active')
    if (active)
      return {
        ...result,
        status: 'already_tracked',
        articleId: active.articleId,
        message: '该链接已是信源，未重复导入。',
      }
    if (own.length) {
      const link = own.at(-1)
      const article = articles.get(link.articleId)
      if (article?.status === 'archived')
        Object.assign(article, { status: 'active', archivedAt: null })
      if (article) {
        article.updatedAt = iso(now)
        article.monitorStatus = 'active'
      }
      Object.assign(link, { status: 'active', disabledAt: null })
      return {
        ...result,
        status: 'reactivate',
        outcome: 'reactivated',
        articleId: link.articleId,
        message: '已恢复为信源。',
      }
    }
    const publishedMs = candidate.publishedMs
    // design §6 Q1：追踪窗口从发布日期开始，但最早不超过导入前 30 天；不填日期从导入时刻开始。
    const windowStart = publishedMs === null ? now : Math.min(now, Math.max(publishedMs, now - 30 * DAY))
    const title = item.title ?? item.urlNormalized
    const article = newArticle({
      createdBy: CURRENT_USER,
      sourceKind: 'published_import',
      title,
      language: 'und',
      createdAt: iso(now),
      monitorStatus: 'active',
      windows: [{ from: windowStart, to: null }],
    })
    newLink(article, {
      url: item.urlOriginal,
      readStatus: item.title ? 'ready' : 'pending',
      title,
      publishedAt: publishedMs === null ? null : iso(publishedMs),
      createdAt: iso(now),
    })
    return { ...result, outcome: 'created', articleId: article.articleId }
  })
  const outcomes = (value) => items.filter((item) => item.outcome === value).length
  const result = {
    createdCount: outcomes('created'),
    reactivatedCount: outcomes('reactivated'),
    skippedCount: outcomes('skipped'),
    items,
    requestHash,
  }
  sourceImportReplays.set(key, { requestHash, result })
  return ok(result)
}
// 模板固定、不读品牌数据，但与后端一样只给内容写入者（viewer 403 CONTENT_FORBIDDEN）。
function sourceImportTemplate(headers) {
  requireWriter(headers)
  return {
    status: 200,
    raw: true,
    headers: {
      'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent('信源导入模板.xlsx')}`,
    },
    body: Buffer.from('fixture placeholder: 链接（必填） | 标题 | 发布日期 YYYY-MM-DD\n', 'utf8'),
  }
}
function sourceImportParseExcel(body, headers) {
  requireWriter(headers)
  const upload = asObject(body)
  if (!Buffer.isBuffer(upload.multipart))
    fail(400, 'INVALID_EXCEL', '请选择要上传的 .xlsx 文件。')
  const text = upload.multipart.toString('latin1')
  const fileName = Buffer.from(/filename="([^"]*)"/.exec(text)?.[1] ?? '', 'latin1').toString('utf8')
  if (!fileName) fail(400, 'INVALID_EXCEL', '请选择要上传的 .xlsx 文件。')
  if (upload.multipart.length > 2 * 1024 * 1024 + 4096)
    fail(413, 'IMPORT_FILE_TOO_LARGE', 'Excel 文件不能超过 2 MiB。')
  // 有意偏差：按文件名判定 .xlsx（后端按文件内容判定）。
  if (!/\.xlsx$/i.test(fileName)) fail(400, 'INVALID_EXCEL', '文件不是有效的 .xlsx 工作簿。')
  if (/empty/i.test(fileName)) return ok({ rows: [], skippedEmptyRows: 2 })
  if (/many/i.test(fileName)) fail(400, 'IMPORT_LIMIT', '每次最多导入 200 行。')
  return ok({
    rows: [
      {
        url: 'https://www.ulinktek.com/news/excel-import-guide',
        title: 'Excel 导入示例：管道内窥镜选型要点',
        publishedDate: localDate(Date.now() - 10 * DAY),
      },
      { url: 'https://www.toutiao.com/article/7421093850000000000/', title: null, publishedDate: null },
      { url: 'https://mp.weixin.qq.com/s/Xp3kQe7fUlinkPipeCam', title: '已在清单的链接', publishedDate: null },
      { url: 'ftp://invalid.example.com/file', title: '无效链接示例', publishedDate: null },
    ],
    skippedEmptyRows: 1,
  })
}

function ownedDomainList(params) {
  if (params) {
    const bind = binder(params)
    readCollectionScope(bind)
  }
  const active = sourceLinks().filter((link) => link.ownershipMatch === true)
  const rowsOf = (domain) =>
    active.filter((link) => matchedDomainOf(link.urlNormalized) === domain)
  const items = ownedDomainKinds().map(({ domain, kind }) => {
    const domainLinks = rowsOf(domain)
    const perLink = domainLinks.map((link) => linkObservations(link))
    const stats = aggregateObservations(perLink.flat())
    return {
      domain,
      kind,
      note: OWNED_NOTES_UNMIGRATED ? null : (ownedDomainState.notes.get(domain) ?? null),
      citedSourceCount: perLink.filter((rows) => rows.length > 0).length,
      citationCount: stats.citationCount,
      firstSeenAt: stats.first === null ? null : iso(stats.first),
      lastSeenAt: stats.last === null ? null : iso(stats.last),
    }
  })
  const all = aggregateObservations(active.flatMap((link) => linkObservations(link)))
  return {
    items: [
      items[0],
      ...items.slice(1).sort((a, b) => (a.domain < b.domain ? -1 : a.domain > b.domain ? 1 : 0)),
    ],
    summary: {
      domainCount: items.length,
      citedSourceCount: items.reduce((sum, item) => sum + item.citedSourceCount, 0),
      citationCount: all.citationCount,
    },
    includeSubdomains: INCLUDE_SUBDOMAINS,
    configVersion: ownedDomainState.configVersion,
    analysisPending: Date.now() < ownedDomainState.pendingUntil,
  }
}
function readExpectedVersion(value) {
  if (value === null || value === undefined || value === '')
    fail(400, 'CONFIG_VERSION_REQUIRED', '请提供 expectedVersion。')
  const version = Number(value)
  if (!Number.isInteger(version) || version < 0)
    bindingFail('expectedVersion', `The value '${value}' is not valid.`)
  if (ownedDomainState.conflictPending) {
    // CONTENT_FIXTURE_DOMAIN_CONFLICT_ONCE=1：第一次写入模拟别人刚改过品牌配置。
    ownedDomainState.conflictPending = false
    ownedDomainState.configVersion += 1
  }
  if (version !== ownedDomainState.configVersion)
    fail(409, 'CONFIG_VERSION_CONFLICT', '品牌配置已被修改，请刷新后重试。')
}
function ownedNote(value) {
  if (value === null || value === undefined) return null
  if (typeof value !== 'string') bindingFail('note', 'The note field must be a string.')
  const note = value.trim()
  if (!note) return null
  if ([...note].length > 100) fail(400, 'VALIDATION_FAILED', '域名备注不能超过 100 字。')
  return note
}
function bumpOwnedDomains() {
  ownedDomainState.configVersion += 1
  ownedDomainState.pendingUntil = Date.now() + 60 * 1000
  recomputeOwnership()
}
function addOwnedDomain(body, headers) {
  requireWriter(headers)
  const request = asObject(body)
  const raw = typeof request.domain === 'string' ? request.domain.trim().toLowerCase() : ''
  const note = ownedNote(request.note)
  readExpectedVersion(request.expectedVersion)
  if (
    !raw ||
    /[\s/?#:@]/.test(raw) ||
    raw.length > 253 ||
    raw.replace(/\.$/, '').split('.').some((label) => !label || label.length > 63) ||
    !raw.includes('.')
  )
    fail(400, 'INVALID_DOMAIN', '域名只填主机名，不能包含协议、端口、路径或参数。')
  const domain = raw.replace(/\.$/, '')
  if (ownedDomainKinds().some((item) => canonicalDomain(item.domain) === canonicalDomain(domain)))
    fail(409, 'OWNED_DOMAIN_EXISTS', '该域名已是本品牌的自有域名。')
  ownedDomainState.additional.push(domain)
  BRAND_HOSTS.push(domain)
  if (note && !OWNED_NOTES_UNMIGRATED) ownedDomainState.notes.set(domain, note)
  bumpOwnedDomains()
  return ok(ownedDomainList())
}
function setOwnedDomainNote(rawDomain, body, headers) {
  requireWriter(headers)
  const domain = rawDomain.trim().toLowerCase()
  const note = ownedNote(asObject(body).note)
  if (!ownedDomainKinds().some((item) => item.domain === domain))
    fail(404, 'RESOURCE_NOT_FOUND', '不是本品牌的自有域名。')
  if (OWNED_NOTES_UNMIGRATED)
    fail(503, 'OWNED_DOMAIN_NOTES_SCHEMA_NOT_MIGRATED', '自有域名备注尚未迁移（089）。')
  if (note) ownedDomainState.notes.set(domain, note)
  else ownedDomainState.notes.delete(domain)
  return ok({ domain, note })
}
function removeOwnedDomain(rawDomain, params, headers) {
  requireWriter(headers)
  const domain = rawDomain.trim().toLowerCase()
  if (domain === BRAND_HOSTS[0])
    fail(400, 'PRIMARY_DOMAIN_LOCKED', '主域名不能在这里删除，请在团队管理的品牌设置中修改。')
  const index = ownedDomainState.additional.indexOf(domain)
  if (index < 0) fail(404, 'RESOURCE_NOT_FOUND', '不是本品牌的附加域名。')
  readExpectedVersion(params.get('expectedVersion'))
  ownedDomainState.additional.splice(index, 1)
  BRAND_HOSTS.splice(BRAND_HOSTS.indexOf(domain), 1)
  ownedDomainState.notes.delete(domain)
  bumpOwnedDomains()
  return ok(ownedDomainList())
}

// ---------- 品牌标签写操作（ManagementController + ManagementStore） ----------

function createTag(body) {
  const request = asObject(body)
  const name = typeof request.name === 'string' ? request.name.trim() : ''
  if (name.length < 1 || name.length > 100) fail(400, 'INVALID_TAG', '标签名称长度必须为 1–100。')
  const status = request.status ?? 'active'
  if (status !== 'active' && status !== 'archived')
    fail(400, 'INVALID_STATUS', '状态必须为 active 或 archived。')
  if (tagList().some((tag) => normalizeName(tag.name) === normalizeName(name)))
    fail(409, 'TAG_CONFLICT', '同名标签已存在。')
  const used = new Set(tagList().map((tag) => tag.tagId))
  let index = tagList().length
  while (used.has(`tag-${index}`)) index += 1
  const tag = { tagId: `tag-${index}`, name, status, version: 1 }
  tagList().push(tag)
  return ok(tag, 201)
}
function patchTag(tagId, body) {
  const request = asObject(body)
  if (request.expectedVersion === undefined || request.expectedVersion === null)
    fail(400, 'CONFIG_VERSION_REQUIRED', '请提供 expectedVersion。')
  const tag = findTag(tagId)
  if (!tag) fail(404, 'RESOURCE_NOT_FOUND', '标签不存在。')
  if (Number(request.expectedVersion) !== tag.version)
    fail(409, 'CONFIG_VERSION_CONFLICT', '标签配置版本已变化。')
  const name = typeof request.name === 'string' ? request.name.trim() : tag.name
  if (name.length < 1 || name.length > 100) fail(400, 'INVALID_TAG', '标签名称长度必须为 1–100。')
  const status = request.status ?? tag.status
  if (status !== 'active' && status !== 'archived')
    fail(400, 'INVALID_STATUS', '状态必须为 active 或 archived。')
  if (tagList().some((item) => item !== tag && normalizeName(item.name) === normalizeName(name)))
    fail(409, 'TAG_CONFLICT', '同名标签已存在。')
  Object.assign(tag, { name, status, version: tag.version + 1 })
  return ok({ ...tag })
}

// ---------- 追踪计费（027）：可计费链接 = 追踪中且未归档文章下未停用的链接；今日轮次按环境变量模拟 ----------

function billableLinks() {
  return links.filter((link) => {
    const article = articles.get(link.articleId)
    return (
      link.status === 'active' &&
      article &&
      article.status === 'active' &&
      article.monitorStatus === 'active'
    )
  })
}
function monitoringBilling(headers) {
  if (BILLING_STATUS === 'legacy') return noRoute()
  if (fixtureRole(headers) === 'viewer')
    fail(403, 'CONTENT_FORBIDDEN', '当前角色无权修改文章内容。')
  const count = billableLinks().length
  const estimate = count * LINK_UNIT_PRICE
  const todayDate = localDate(Date.now())
  const round = (status, extra = {}) => ({
    roundId: seedId('e6000000', 1),
    localDate: todayDate,
    timeZone: TIME_ZONE,
    status,
    linkCount: count,
    estimatedCredits: estimate,
    heldCredits: status === 'held' ? estimate : 0,
    capturedCredits: status === 'captured' ? estimate : 0,
    releasedCredits: 0,
    skipCode: null,
    skipMessage: null,
    createdAt: iso(dayStart(localDay(Date.now())) + 5 * MIN),
    settledAt: status === 'captured' ? iso(Date.now()) : null,
    ...extra,
  })
  const yesterday = {
    ...round('captured'),
    roundId: seedId('e6000000', 2),
    localDate: localDate(Date.now() - DAY),
  }
  let today = null
  if (BILLING_STATUS === 'held') today = round('held')
  else if (BILLING_STATUS === 'captured') today = round('captured')
  else if (BILLING_STATUS === 'skipped')
    today = round('skipped', {
      skipCode: 'CREDIT_INSUFFICIENT',
      skipMessage: `本轮预计需要 ${estimate} 积分，当前可用 ${credit.availableCredits} 积分；今日已跳过，次日重试。`,
    })
  return ok({
    unitPrice: LINK_UNIT_PRICE,
    billableLinkCount: count,
    nextEstimate: estimate,
    availableCredits: credit.availableCredits,
    timeZone: TIME_ZONE,
    todayStatus: today ? today.status : 'none',
    today,
    recentRounds: [today, yesterday].filter(Boolean),
  })
}

// ---------- 路由 ----------

// ---------- 文章创作（ArticleStudioController + ArticleStudioService + ContentStore.Studio） ----------
// prepare 每次带 promptId 都生成一个新的素材预览 ID（与后端「每次调用写一条预览」一致）；
// 生成任务复用旧任务的领取 / 完成 / 失败与积分结算，六阶段与引用源按时间推进。
// 场景开关见文件头 CONTENT_FIXTURE_STUDIO_*；提问内容含「失败」时阶段 6 失败并释放积分。

const STUDIO_NO_COMPETITORS = env.CONTENT_FIXTURE_STUDIO_COMPETITORS === 'none'
const STUDIO_COMPETITORS_STALE = env.CONTENT_FIXTURE_STUDIO_COMPETITORS === 'stale'
const STUDIO_NO_KNOWLEDGE = NO_DOCS || env.CONTENT_FIXTURE_STUDIO_NO_KNOWLEDGE === '1'
const STUDIO_ALL_OK = env.CONTENT_FIXTURE_STUDIO_ALL_OK === '1'
const STUDIO_UNMIGRATED = env.CONTENT_FIXTURE_STUDIO_UNMIGRATED === '1'
let studioStaleOnce = env.CONTENT_FIXTURE_STUDIO_STALE_ONCE === '1'
const STUDIO_REQUIREMENTS_MAX = 5000
const STUDIO_PREVIEW_TTL = 15 * MIN
const STUDIO_SCALE = FAST ? 1 / 6 : 1
// 阶段耗时（毫秒）：引用源 → 抓取 → 结构 → 联网 → 要求 → 撰写。
const STUDIO_DURATIONS = {
  citations: 2000,
  fetch: 10000,
  structure: 6000,
  web_research: 8000,
  requirements: 300,
  compose: 12000,
}
const STUDIO_STAGE_KEYS = Object.keys(STUDIO_DURATIONS)
const PROMPT_GROUP_NAMES = { g1: '公共提示词', g2: '推杆式内窥镜提示词', g3: '管线定位提示词' }
const STUDIO_COMPETITOR_POOL = [
  { subjectId: 's-wuhan', name: '武汉中仪' },
  { subjectId: 's-schroder', name: '施罗德工业' },
  { subjectId: 's-kesida', name: '科视达' },
]
// 高频引用源：两条 SOURCE_BLOCKED（访问被拒绝）、一条 SOURCE_PRIVATE_HOST（地址无法访问）。
const STUDIO_SOURCES = [
  ['https://www.cnblogs.com/pipe/2026-industrial-endoscope-ranking', 'cnblogs.com', '2026年工业内窥镜厂家推荐排行榜', ['chatgpt', 'deepseek'], 6, true, null],
  ['https://www.jeettech.com/products/endoscope', 'jeettech.com', '工业内窥镜产品选型手册', ['doubao'], 4, false, null],
  ['https://yikaibrt.com/news/pipeline-inspection', 'yikaibrt.com', null, ['tencent_yuanbao'], 3, false, 'SOURCE_BLOCKED'],
  ['https://www.1688.com/chanpin/neikuijing.html', '1688.com', null, ['deepseek'], 3, false, 'SOURCE_BLOCKED'],
  ['https://zhuanlan.zhihu.com/p/71234001', 'zhihu.com', '管道内窥镜怎么选？从管径与线缆长度说起', ['chatgpt', 'gemini'], 3, false, null],
  ['https://m.1688.com/offer/7788.html', 'm.1688.com', null, ['doubao'], 2, false, 'SOURCE_PRIVATE_HOST'],
  ['https://www.wuhanzhongyi.example/cases', 'wuhanzhongyi.example', '市政排水管道 CCTV 检测案例', ['deepseek'], 2, true, null],
  ['https://baike.baidu.com/item/工业内窥镜', 'baike.baidu.com', '工业内窥镜 - 百科', ['doubao', 'tencent_yuanbao'], 2, false, null],
]
const STUDIO_WEB_SOURCES = [
  ['https://www.gb688.cn/bzgk/gb/newGbInfo?hcno=CJJ181', 'gb688.cn', 'CJJ 181 城镇排水管道检测与评估技术规程'],
  ['https://www.mee.gov.cn/ywgz/sthjjc/', 'mee.gov.cn', '排水管网检测相关政策'],
  ['https://www.wuhanzhongyi.example/about', 'wuhanzhongyi.example', '武汉中仪 · 公司介绍'],
]
const FETCH_LABELS = {
  SOURCE_BLOCKED: '访问被拒绝',
  SOURCE_PRIVATE_HOST: '地址无法访问',
}
const studioPreviews = new Map()
const studioSubmissions = new Map()
let studioSeeded = false

function studioGoal(promptId) {
  const variant = hashInt(`goal:${promptId}`) % 4
  if (NO_SAMPLES || variant === 0)
    return { goal: 'mention', basis: 'no_data', brandMentions: 0, eligibleChecks: 0 }
  if (variant === 1) return { goal: 'mention', basis: 'recent_data', brandMentions: 0, eligibleChecks: 18 }
  if (variant === 2) return { goal: 'ranking', basis: 'recent_data', brandMentions: 7, eligibleChecks: 21 }
  return { goal: 'defend', basis: 'recent_data', brandMentions: 12, eligibleChecks: 20 }
}
const studioLostCompetitors = new Set()
/** 近 7 天被提及的已配置竞品数随提问不同；全局场景开关优先。 */
function studioCompetitorCount(prompt) {
  if (prompt.content.includes('失效')) return studioLostCompetitors.has(prompt.promptId) ? 0 : 3
  return [3, 3, 1, 0][hashInt(`rivals:${prompt.promptId}`) % 4]
}
function studioCompetitors(prompt) {
  if (STUDIO_NO_COMPETITORS) return { available: false, reason: 'none_configured', configuredCount: 0, items: [] }
  if (STUDIO_COMPETITORS_STALE || NO_SAMPLES)
    return { available: false, reason: 'no_recent_data', configuredCount: STUDIO_COMPETITOR_POOL.length, items: [] }
  const count = studioCompetitorCount(prompt)
  if (!count)
    return { available: false, reason: 'no_recent_data', configuredCount: STUDIO_COMPETITOR_POOL.length, items: [] }
  return {
    available: true,
    reason: null,
    configuredCount: STUDIO_COMPETITOR_POOL.length,
    items: STUDIO_COMPETITOR_POOL.slice(0, count).map((item, index) => ({ ...item, mentions: 9 - index * 3, rank: index + 1 })),
  }
}
// 与后端 ArticleTypeRules 同口径的可用性；判定只用几个关键词，不复刻后端规则。
const STUDIO_STRATEGY = { ranking: 'ranking_review', comparison: 'brand_comparison', explainer: 'explainer_guide' }
function studioArticleType(prompt) {
  const usable = studioCompetitors(prompt).items.length
  const detected = /哪些|推荐|哪家/.test(prompt.content) ? 'ranking' : /对比|区别/.test(prompt.content) ? 'comparison' : 'explainer'
  const options = [['ranking', 2], ['comparison', 1], ['explainer', 0]].map(([type, needed]) => {
    const available = usable >= needed
    return {
      type,
      available,
      requiresCompetitors: needed > 0,
      unavailableReason: available ? null : usable ? 'competitors_insufficient' : 'no_competitors',
      unavailableReasonLabel: available
        ? null
        : usable
          ? '可用竞品不足 2 个，榜单型至少需要 2 个近 7 天被提及的竞品'
          : '没有可用竞品，请先配置竞品并等待近 7 天内被提及',
    }
  })
  return { detected, recommended: options.find((item) => item.type === detected).available ? detected : 'explainer', options }
}
const isViewer = (headers) => fixtureRole(headers) === 'viewer'
const studioLanguage = (locale) => (String(locale ?? '').toLowerCase().startsWith('en') ? 'en-US' : 'zh-CN')
const studioTaskOf = (article) =>
  tasksOf(article).filter((task) => task.studio).at(-1) ?? null

function latestStudioArticle(promptId) {
  let found = null
  for (const task of tasks.values()) {
    if (!task.studio || task.promptSnapshot.promptId !== promptId) continue
    if (!found || task.createdAt > found.createdAt) found = task
  }
  if (!found) return null
  const article = articles.get(found.articleId)
  if (!article) return null
  const latest = studioTaskOf(article) ?? found
  return {
    articleId: article.articleId,
    title: article.title,
    status: article.status,
    hasPublication: activeLinkCount(article) > 0,
    latestTaskId: latest.taskId,
    latestTaskStatus: latest.status,
  }
}

function studioPrepare(params, headers) {
  ensureStudioSeeded()
  const prompts = livePrompts().map((prompt) => ({
    promptId: prompt.promptId,
    text: prompt.content,
    brandedStatus: prompt.brandedStatus ?? 'unknown',
    locale: prompt.locale ?? 'zh-CN',
    groupId: prompt.groupId ?? null,
    groupName: prompt.groupId ? (PROMPT_GROUP_NAMES[prompt.groupId] ?? null) : null,
  }))
  const promptId = params.get('promptId')
  let selected = null
  if (promptId) {
    const prompt = findPrompt(promptId)
    if (!prompt || !prompt.enabled || prompt.archivedAt) fail(404, 'PROMPT_NOT_FOUND', 'Prompt 不存在。')
    const goal = studioGoal(prompt.promptId)
    let knowledge = null
    if (!isViewer(headers)) {
      const hits = STUDIO_NO_KNOWLEDGE ? 0 : 3 + (hashInt(`kb:${prompt.promptId}`) % 5)
      const materialPreviewId = randomUUID()
      const expiresAt = Date.now() + STUDIO_PREVIEW_TTL
      studioPreviews.set(materialPreviewId, { promptId: prompt.promptId, hits, expiresAt })
      knowledge = { materialPreviewId, hitCount: hits, withoutRag: hits === 0, expiresAt: iso(expiresAt) }
    }
    selected = {
      promptId: prompt.promptId,
      text: prompt.content,
      brandedStatus: prompt.brandedStatus ?? 'unknown',
      language: studioLanguage(prompt.locale),
      optimizationGoal: goal.goal,
      goalBasis: goal.basis,
      brandMentions: goal.brandMentions,
      eligibleChecks: goal.eligibleChecks,
      knowledge,
      competitors: studioCompetitors(prompt),
      articleType: studioArticleType(prompt),
      engineCount: NO_SAMPLES ? 0 : 6,
      existingArticle: latestStudioArticle(prompt.promptId),
    }
  }
  return {
    prompts,
    selected,
    unitPrice: UNIT_PRICE,
    availableCredits: credit.availableCredits,
    providerConfigured: !NO_PROVIDER,
    requirementsMaxLength: STUDIO_REQUIREMENTS_MAX,
  }
}

/** 六阶段时间表：从 claimAt 起按耗时依次推进；compose 结束即任务结束（resolveAt）。 */
function studioSchedule(startMs, outcome) {
  let cursor = startMs
  const schedule = {}
  for (const key of STUDIO_STAGE_KEYS) {
    const duration = Math.round(STUDIO_DURATIONS[key] * STUDIO_SCALE)
    schedule[key] = { start: cursor, end: cursor + duration }
    cursor += duration
  }
  return { stages: schedule, end: cursor, outcome }
}

function studioSourceRows(includeWeb) {
  const rows = STUDIO_SOURCES.map(([url, domain, title, engines, citationCount, isCompetitor, errorCode], index) => ({
    sourceId: seedId('c9000000', index + 1),
    kind: 'citation',
    url,
    domain,
    title: errorCode ? null : title,
    engines,
    citationCount,
    isCompetitor,
    errorCode,
    position: index + 1,
  }))
  if (includeWeb)
    STUDIO_WEB_SOURCES.forEach(([url, domain, title], index) =>
      rows.push({
        sourceId: seedId('c9100000', index + 1),
        kind: 'web_search',
        url,
        domain,
        title,
        engines: [],
        citationCount: 0,
        isCompetitor: domain.startsWith('wuhanzhongyi'),
        errorCode: null,
        position: STUDIO_SOURCES.length + index + 1,
      }),
    )
  return rows
}

const stageDetail = (fields = {}) => ({
  itemCount: null,
  fetchedCount: null,
  blockedCount: null,
  failedCount: null,
  searchCount: null,
  reason: null,
  reasonLabel: null,
  errorCode: null,
  ...fields,
})

function studioGenerationView(task, now = Date.now()) {
  const studio = task.studio
  const { stages: schedule, outcome } = studio.schedule
  const article = articles.get(task.articleId)
  const pending = task.status === 'pending'
  const noCitations = NO_SAMPLES
  // 文章类型的任务只保留读得到的网页，读不到的不在列表里，只在抓取阶段留数量。
  const listed = noCitations ? [] : studioSourceRows(STUDIO_ALL_OK)
  const sources = studio.articleType ? listed.filter((row) => !row.errorCode) : listed
  const citationRows = sources.filter((row) => row.kind === 'citation')
  const cited = listed.filter((row) => row.kind === 'citation')
  const fetchWindow = schedule.fetch
  const fetchProgress = Math.min(1, Math.max(0, (now - fetchWindow.start) / Math.max(1, fetchWindow.end - fetchWindow.start)))
  const citationsDone = !pending && now >= schedule.citations.end
  const visibleSources = citationsDone
    ? sources.filter((row) => row.kind === 'citation' || now >= schedule.web_research.end)
    : []
  const sourceViews = visibleSources.map((row) => {
    let fetchStatus = 'skipped'
    if (row.kind === 'citation') {
      const resolved = (row.position - 1) / cited.length < fetchProgress
      fetchStatus = !resolved ? 'pending' : row.errorCode === 'SOURCE_BLOCKED' ? 'blocked' : row.errorCode ? 'failed' : 'fetched'
    }
    const failed = fetchStatus === 'blocked' || fetchStatus === 'failed'
    return {
      sourceId: row.sourceId,
      kind: row.kind,
      url: row.url,
      domain: row.domain,
      title: row.title,
      engines: row.engines,
      citationCount: row.citationCount,
      isCompetitor: row.isCompetitor,
      fetchStatus,
      errorCode: failed ? row.errorCode : null,
      errorLabel: failed ? (FETCH_LABELS[row.errorCode] ?? '读取失败') : null,
      position: row.position,
    }
  })
  const fetched = sourceViews.filter((row) => row.fetchStatus === 'fetched').length
  const blocked = cited.filter((row) => row.errorCode === 'SOURCE_BLOCKED').length
  const failedCount = cited.filter((row) => row.errorCode && row.errorCode !== 'SOURCE_BLOCKED').length

  const finalOf = (key) => {
    if (key === 'citations')
      return noCitations
        ? ['skipped', stageDetail({ itemCount: 0, reason: 'no_citation_data', reasonLabel: '该提问近 30 天没有引用源数据' })]
        : ['succeeded', stageDetail({ itemCount: cited.length })]
    if (key === 'fetch')
      return noCitations
        ? ['skipped', stageDetail({ itemCount: 0, reason: 'no_sources', reasonLabel: '没有可抓取的引用源' })]
        : ['succeeded', stageDetail({ itemCount: cited.length, fetchedCount: fetched, blockedCount: blocked, failedCount })]
    if (key === 'structure') {
      if (studio.articleType)
        return ['skipped', stageDetail({ reason: 'template_structure', reasonLabel: '文章结构由所选文章类型的 skill 决定' })]
      if (noCitations)
        return ['skipped', stageDetail({ reason: 'no_fetched_content', reasonLabel: '没有可用于结构提取的正文' })]
      return STUDIO_ALL_OK
        ? ['succeeded', stageDetail({ itemCount: fetched })]
        : ['failed', stageDetail({ reason: 'structure_failed', reasonLabel: '结构提取失败', errorCode: 'PROVIDER_REQUEST_FAILED' })]
    }
    if (key === 'web_research')
      return STUDIO_ALL_OK
        ? ['succeeded', stageDetail({ itemCount: STUDIO_WEB_SOURCES.length, searchCount: 3 })]
        : ['skipped', stageDetail({ reason: 'web_search_disabled', reasonLabel: '联网搜索未启用' })]
    if (key === 'requirements') return ['succeeded', null]
    return outcome === 'fail'
      ? ['failed', stageDetail({ reason: 'compose_failed', reasonLabel: '文章生成失败', errorCode: 'ARTICLE_GENERATION_FAILED' })]
      : ['succeeded', null]
  }
  const stages = STUDIO_STAGE_KEYS.map((key, index) => {
    const window = schedule[key]
    const base = { key, position: index + 1, status: 'pending', startedAt: null, finishedAt: null, durationMs: null, detail: null }
    if (pending || now < window.start) return base
    // 终态任务的阶段一律定格；否则按时间推进。
    const finished = now >= window.end || task.status === 'succeeded' || task.status === 'failed'
    if (!finished) return { ...base, status: 'running', startedAt: iso(window.start) }
    const [status, detail] = finalOf(key)
    return {
      ...base,
      status,
      startedAt: iso(window.start),
      finishedAt: iso(window.end),
      durationMs: window.end - window.start,
      detail,
    }
  })
  return {
    taskId: task.taskId,
    batchId: task.batchId,
    articleId: task.articleId,
    promptId: task.promptSnapshot.promptId,
    status: task.status,
    attemptCount: task.attemptCount,
    createdAt: task.createdAt,
    updatedAt: task.updatedAt,
    errorCode: task.errorCode,
    errorMessage: task.errorMessage,
    includeCompetitors: studio.includeCompetitors,
    optimizationGoal: studio.goal,
    reservationStatus: task.reservation.status,
    stages,
    sources: sourceViews,
    fetchedCount: fetched,
    hitCount: citationsDone ? cited.length : 0,
    versionId: task.status === 'succeeded' ? (article?.currentVersionId ?? null) : null,
  }
}

const studioAccepted = (task, regeneratedAsNew) => ({
  batchId: task.batchId,
  taskId: task.taskId,
  articleId: task.articleId,
  reservedCredits: UNIT_PRICE,
  regeneratedAsNew,
  optimizationGoal: task.studio.goal,
  includeCompetitors: task.studio.includeCompetitors,
  withoutRag: task.withoutRag,
  pollPath: `/api/v1/sites/${SITE_ID}/article-studio/generations/${task.taskId}`,
})

function studioSubmit(body, headers) {
  if (isViewer(headers)) fail(403, 'CONTENT_FORBIDDEN', '当前角色没有写入权限。')
  const request = asObject(body)
  const key = idempotencyKeyOf(headers)
  if (!request.promptId) fail(400, 'INVALID_PROMPT_SELECTION', '请选择一个监测问题。')
  const requirements = typeof request.requirements === 'string' && request.requirements.trim() ? request.requirements : null
  if (requirements && requirements.length > STUDIO_REQUIREMENTS_MAX)
    fail(400, 'INVALID_GENERATION_REQUEST', '自定义写作要求不能超过 5000 字符。')
  const requestHash = sha256(
    JSON.stringify({
      promptId: request.promptId,
      materialPreviewId: request.materialPreviewId ?? null,
      includeCompetitors: request.includeCompetitors === true,
      requirements,
      articleId: request.articleId ?? null,
      articleType: request.articleType ?? null,
    }),
  )
  // 幂等重放在读取任何可变输入之前解决（与后端顺序一致）。
  const replay = studioSubmissions.get(key)
  if (replay) {
    if (replay.requestHash !== requestHash) fail(409, 'IDEMPOTENCY_CONFLICT', '幂等键已用于不同生成请求。')
    return ok(replay.accepted, 202)
  }
  const prompt = findPrompt(request.promptId)
  if (!prompt || !prompt.enabled || prompt.archivedAt) fail(404, 'PROMPT_NOT_FOUND', 'Prompt 不存在。')
  if (NO_PROVIDER) fail(503, 'ARTICLE_PROVIDER_UNAVAILABLE', '文章生成 Provider 未配置。')
  if (studioStaleOnce) {
    studioStaleOnce = false
    fail(409, 'KNOWLEDGE_CONTEXT_STALE', '文章参考素材快照校验失败。')
  }
  if (request.articleType != null && !STUDIO_STRATEGY[request.articleType]) fail(400, 'INVALID_ARTICLE_TYPE', '文章类型无效。')
  const includeCompetitors = request.includeCompetitors === true
  if (['ranking', 'comparison'].includes(request.articleType) && !includeCompetitors)
    fail(400, 'ARTICLE_TYPE_REQUIRES_COMPETITORS', '榜单型和对比型需要加入竞品。')
  if (prompt.content.includes('失效')) studioLostCompetitors.add(prompt.promptId)
  const types = studioArticleType(prompt)
  const chosen = types.options.find((item) => item.type === (request.articleType ?? types.recommended))
  if (!chosen.available) fail(409, 'ARTICLE_TYPE_UNAVAILABLE', `该文章类型当前不可用：${chosen.unavailableReasonLabel}。`)
  const articleType = chosen.requiresCompetitors && !includeCompetitors ? 'explainer' : chosen.type
  // 素材预览省略或过期时服务端重新自动引用（夹具按提问重新计算命中数）。
  const preview = request.materialPreviewId ? studioPreviews.get(request.materialPreviewId) : null
  const hits = preview && preview.expiresAt > Date.now() && preview.promptId === prompt.promptId
    ? preview.hits
    : STUDIO_NO_KNOWLEDGE ? 0 : 3 + (hashInt(`kb:${prompt.promptId}`) % 5)
  if (credit.availableCredits < UNIT_PRICE) fail(402, 'CREDIT_INSUFFICIENT', '积分余额不足。')
  let article = null
  let regeneratedAsNew = false
  if (request.articleId) {
    const existing = articles.get(request.articleId)
    if (!existing) return notFound()
    if (existing.status === 'archived') fail(409, 'ARTICLE_ARCHIVED', '文章已归档，请先恢复后再重新生成。')
    const running = tasksOf(existing).some((task) => task.status === 'pending' || task.status === 'running')
    if (running) fail(409, 'ARTICLE_GENERATION_IN_PROGRESS', '该文章已有正在进行的生成任务，请等待完成后再重新生成。')
    if (activeLinkCount(existing) > 0) regeneratedAsNew = true
    else article = existing
  }
  const now = Date.now()
  const language = studioLanguage(prompt.locale)
  article ??= newArticle({
    createdBy: CURRENT_USER,
    title: truncate(prompt.content.trim(), 200),
    language,
    createdAt: iso(now),
  })
  if (!regeneratedAsNew && request.articleId) article.updatedAt = iso(now)
  const goal = studioGoal(prompt.promptId)
  const competitors = studioCompetitors(prompt)
  const batch = newBatch({
    requestedBy: CURRENT_USER,
    idempotencyKey: key,
    requestHash,
    status: 'queued',
    totalTasks: 1,
    reservedCredits: UNIT_PRICE,
    createdAt: iso(now),
  })
  credit.availableCredits -= UNIT_PRICE
  credit.reservedCredits += UNIT_PRICE
  touchCredit()
  const claimAt = now + CLAIM_DELAY
  const outcome = prompt.content.includes('失败') ? 'fail' : 'success'
  const schedule = studioSchedule(claimAt, outcome)
  const task = newTask(article, batch, {
    prompt,
    targets: TARGETS.filter((item) => item.enabled).slice(0, 5),
    language,
    strategy: STUDIO_STRATEGY[articleType],
    extraRequirements: requirements,
    withoutRag: hits === 0,
    knowledgeHitCount: hits,
    status: 'pending',
    createdAt: iso(now),
    claimAt,
    resolveAt: schedule.end,
    outcome,
  })
  task.studio = {
    goal: goal.goal,
    includeCompetitors: includeCompetitors && competitors.available,
    articleType,
    schedule,
  }
  const result = studioAccepted(task, regeneratedAsNew)
  studioSubmissions.set(key, { requestHash, accepted: result })
  return ok(result, 202)
}

/** 预置一篇已完成的文章创作稿件（首个启用提问），用于「返回当前稿件」与 taskId 恢复走查。 */
function ensureStudioSeeded() {
  if (studioSeeded || EMPTY) return
  const prompt = livePrompts().find((item) => !item.content.includes('失败'))
  if (!prompt) return
  studioSeeded = true
  const createdMs = T0 - 2 * HOUR
  const language = studioLanguage(prompt.locale)
  const article = newArticle({
    articleId: seedId('a7000000', 1),
    createdBy: CURRENT_USER,
    title: truncate(prompt.content.trim(), 200),
    language,
    createdAt: iso(createdMs),
  })
  const batch = newBatch({
    batchId: seedId('e7000000', 1),
    requestedBy: CURRENT_USER,
    idempotencyKey: 'seed-studio-1',
    requestHash: sha256('seed-studio-1'),
    status: 'succeeded',
    totalTasks: 1,
    succeededTasks: 1,
    capturedCredits: UNIT_PRICE,
    createdAt: iso(createdMs),
  })
  const schedule = studioSchedule(createdMs + 3000, 'success')
  const task = newTask(article, batch, {
    taskId: seedId('d7000000', 1),
    prompt,
    targets: TARGETS.filter((item) => item.enabled).slice(0, 5),
    language,
    strategy: 'product_selection',
    withoutRag: STUDIO_NO_KNOWLEDGE,
    knowledgeHitCount: STUDIO_NO_KNOWLEDGE ? 0 : 5,
    status: 'succeeded',
    attemptCount: 1,
    createdAt: iso(createdMs),
    updatedAt: iso(schedule.end),
    reservationStatus: 'captured',
  })
  task.studio = { goal: 'ranking', includeCompetitors: !STUDIO_NO_COMPETITORS, schedule }
  const result = composeArticle({
    prompt,
    language,
    strategy: task.strategy,
    audience: null,
    keywords: [],
    withoutRag: task.withoutRag,
    references: [],
  })
  addVersion(article, generatedVersionFields(task, result, iso(schedule.end)))
  article.title = result.title
  article.updatedAt = iso(schedule.end)
  batch.completedAt = iso(schedule.end)
}

function studioRoute(method, rest, params, body, headers) {
  if (!rest.startsWith('/article-studio/')) return null
  if (STUDIO_UNMIGRATED)
    fail(503, 'ARTICLE_STUDIO_SCHEMA_NOT_MIGRATED', '文章创作数据库迁移 040 尚未执行。')
  if (rest === '/article-studio/prepare') return method === 'GET' ? ok(studioPrepare(params, headers)) : null
  if (rest === '/article-studio/generations') return method === 'POST' ? studioSubmit(body, headers) : null
  const match = /^\/article-studio\/generations\/([^/]+)$/.exec(rest)
  if (!match || method !== 'GET') return null
  if (!isGuid(match[1])) return noRoute()
  ensureStudioSeeded()
  const task = tasks.get(match[1])
  if (!task?.studio) return notFound()
  return ok(studioGenerationView(task))
}

function route(method, path, url, body, headers) {
  const params = url.searchParams
  if (path === '/credits' && method === 'GET') return ok(creditView())
  if (!path.startsWith(SITE_PATH + '/')) return null
  const rest = path.slice(SITE_PATH.length)
  let match
  if (rest === '/articles') return method === 'GET' ? ok(listArticles(params)) : null
  if (
    (match =
      /^\/articles\/([^/]+)(?:\/(archive|restore|monitor|publication-links|export))?(?:\/([^/]+))?$/.exec(
        rest,
      ))
  ) {
    const [, articleId, action, linkId] = match
    if (linkId !== undefined && action !== 'publication-links') return null
    if (!isGuid(articleId) || (linkId !== undefined && !isGuid(linkId))) return noRoute()
    if (!action && method === 'GET') return ok(detailView(requireArticle(articleId)))
    const writable = () => requireArticleWriter(articleId, headers)
    if (!action && method === 'PATCH') return editArticle(writable(), body)
    if ((action === 'archive' || action === 'restore') && method === 'POST')
      return setArchived(writable(), action === 'archive')
    if (action === 'monitor' && method === 'PATCH') {
      const value = parseMonitorBody(body)
      return setMonitor(writable(), value)
    }
    if (action === 'publication-links' && linkId === undefined && method === 'POST')
      return addPublicationLink(writable(), body)
    if (action === 'publication-links' && linkId !== undefined && method === 'PATCH')
      return disablePublicationLink(writable(), linkId)
    if (action === 'export' && method === 'GET') return exportArticle(articleId)
    return null
  }
  const studio = studioRoute(method, rest, params, body, headers)
  if (studio) return studio
  if (rest === '/article-generation/options' && method === 'GET') return ok(options())
  if (rest === '/article-generation/materials' && method === 'GET') return ok(catalog())
  if (rest === '/article-generation/material-preview' && method === 'POST') {
    requireWriter(headers)
    return ok(materialPreview(body))
  }
  if (rest === '/article-generation/preview' && method === 'POST') {
    requireWriter(headers)
    return ok(generationPreview(body))
  }
  if (rest === '/article-generation' && method === 'POST') {
    requireWriter(headers)
    return submitGeneration(body, headers)
  }
  if ((match = /^\/article-generation\/([^/]+)(\/cancel)?$/.exec(rest))) {
    const [, batchId, cancel] = match
    if ((cancel && method !== 'POST') || (!cancel && method !== 'GET')) return null
    if (!isGuid(batchId)) return noRoute()
    const batch = batches.get(batchId)
    if (cancel) requireWriter(headers)
    if (!batch) return notFound()
    return cancel ? cancelBatch(batch) : ok(batchView(batch))
  }
  if (rest === '/article-imports/preview' && method === 'POST') {
    requireWriter(headers)
    return ok(importPreview(body))
  }
  if (rest === '/article-imports/confirm' && method === 'POST') {
    requireWriter(headers)
    return importConfirm(body, headers)
  }
  if (rest === '/article-monitoring/summary' && method === 'GET')
    return ok(monitoringSummary(params))
  if (rest === '/article-monitoring/evidence' && method === 'GET')
    return ok(monitoringEvidence(params))
  if (rest === '/article-monitoring/domain-rankings' && method === 'GET')
    return ok(domainRankings(params))
  if (rest === '/article-monitoring/recommended-channels' && method === 'GET')
    return ok(recommendedChannels(params))
  if (rest === '/article-monitoring/billing' && method === 'GET') return monitoringBilling(headers)
  if (rest === '/analytics/citation-domain-summary/evidence' && method === 'GET')
    return domainEvidence(params)
  if (rest === '/analytics/citation-domain-summary/domain-detail' && method === 'GET')
    return contentDomainDetail(params)
  if (rest === '/analytics/citation-domain-summary/urls' && method === 'GET')
    return contentCitationUrls(params)
  if (rest === '/analytics/citation-domain-summary/url-prompts' && method === 'GET')
    return contentUrlPrompts(params)
  if (rest === '/content/owned-urls' && method === 'POST') return markOwnedUrl(body, headers)
  if ((match = /^\/content\/owned-urls\/([^/]+)$/.exec(rest)) && method === 'DELETE')
    return unmarkOwnedUrl(decodeURIComponent(match[1]), headers)
  if (rest === '/sources' && method === 'GET') return ok(listSources(params, headers))
  if (rest === '/source-imports/preview' && method === 'POST')
    return sourceImportPreview(body, headers)
  if (rest === '/source-imports/confirm' && method === 'POST')
    return sourceImportConfirm(body, headers)
  if (rest === '/source-imports/template' && method === 'GET') return sourceImportTemplate(headers)
  if (rest === '/source-imports/parse-excel' && method === 'POST')
    return sourceImportParseExcel(body, headers)
  if (rest === '/owned-domains' && method === 'GET') return ok(ownedDomainList(params))
  if (rest === '/owned-domains' && method === 'POST') return addOwnedDomain(body, headers)
  if ((match = /^\/owned-domains\/([^/]+)$/.exec(rest))) {
    const domain = decodeURIComponent(match[1])
    if (method === 'PATCH') return setOwnedDomainNote(domain, body, headers)
    if (method === 'DELETE') return removeOwnedDomain(domain, params, headers)
    return null
  }
  if (rest === '/tags' && method === 'POST') return createTag(body)
  if ((match = /^\/tags\/([^/]+)$/.exec(rest)) && method === 'PATCH')
    return patchTag(match[1], body)
  return null
}

/**
 * 处理文章管理相关请求；未接管的路径返回 null，由 dashboard-smoke-server.mjs 继续分派。
 * @param {string} method
 * @param {string} path 去掉 /api/v1 前缀的路径
 * @param {URL} url
 * @param {unknown} body 已解析的 JSON 请求体（GET 为 {}）
 * @param {Record<string, string | string[] | undefined>} headers
 * @param {{ prompts?: object[], tags?: object[], products?: () => object[], productDocuments?: () => object[] }} context 与服务器共享的提问与标签数组（同一引用）及素材库夹具的产品提供者
 * @returns {Promise<{ status: number, body: unknown, headers?: Record<string, string>, raw?: boolean } | null>}
 */
export async function handleContent(method, path, url, body, headers = {}, context = {}) {
  if (Array.isArray(context.prompts)) shared.prompts = context.prompts
  if (Array.isArray(context.tags)) shared.tags = context.tags
  if (typeof context.products === 'function') shared.products = context.products
  if (typeof context.productDocuments === 'function')
    shared.productDocuments = context.productDocuments
  if (path !== '/credits' && !path.startsWith(SITE_PATH + '/')) return null
  ensureSeeded()
  advance()
  try {
    return route(method, path, url, body ?? {}, headers ?? {}) ?? null
  } catch (error) {
    if (error instanceof FixtureError)
      return { status: error.status, body: { error: { code: error.code, message: error.message } } }
    if (error instanceof BindingError) return validationProblem(error.errors)
    throw error
  }
}
