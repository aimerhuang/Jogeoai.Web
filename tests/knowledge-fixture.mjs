// 品牌知识库浏览器冒烟夹具（内存），由 tests/dashboard-smoke-server.mjs 挂载：
// /sites/{siteId}/knowledge/items（GET / POST / PATCH / DELETE）与 /knowledge/extract-jobs（发起、current、轮询、
// cancel、save、discard）共 10 条路由。字段名、维度 JSON 名、状态码与错误体 { error: { code, message } } 按
// Jogeoai.Api 的 BrandKnowledgeController / BrandKnowledgeItemStore / KnowledgeExtractJobStore / BrandKnowledgeRules
// 复刻；数据为测试夹具，不连接业务库、不读取网页、不调用模型。
//
// 品牌：沿用 team-fixture 的 brand-a（有品牌介绍，可走「从品牌资料导入」）与 brand-b（无介绍、无条目）。
// brand-a 预置 6 条（品牌介绍为空），其中 3 条由另一位成员创建（member 角色不能编辑 / 删除）、1 条网址识别来源、
// 1 条由产品迁移（3188DH）、1 条同步失败。识别任务约 3 s 完成：pending → running(fetch → model → finalize) → done，
// 候选含 1 条与已有条目重名的「可能重复」。
//
// 角色：取 SUBSCRIPTION_FIXTURE_ROLE（owner|admin|member|viewer，默认 owner；与 /auth/me 的团队角色一致）。
//   viewer → 写接口 403 CONTENT_FORBIDDEN；member → 只能编辑 / 删除 createdBy 为自己（user-qa）的条目。
//
// 环境变量（在冒烟服务器进程上设置）：
//   KNOWLEDGE_FIXTURE_RATE_LIMITED=1     发起识别返回 429 KNOWLEDGE_EXTRACT_RATE_LIMITED
//   KNOWLEDGE_FIXTURE_LINK_UNREADABLE=1  识别任务在读取网页阶段失败：KNOWLEDGE_LINK_UNREADABLE
//   KNOWLEDGE_FIXTURE_NOT_CONFIGURED=1   发起识别返回 503 KNOWLEDGE_EXTRACT_NOT_CONFIGURED
//   KNOWLEDGE_FIXTURE_FULL=1             brand-a 预置 50 条（已达上限）
//   KNOWLEDGE_FIXTURE_EMPTY=1            不预置条目（空态）
//   KNOWLEDGE_FIXTURE_EXPIRY_SECONDS=n   候选保留时长（默认 86400，即 24 小时），用于走查过期
import { createHash, randomUUID } from 'node:crypto'
import { SUBSCRIPTION_ROLE } from './subscription-fixture.mjs'
import { teamBrands } from './team-fixture.mjs'

const env = process.env
const RATE_LIMITED = env.KNOWLEDGE_FIXTURE_RATE_LIMITED === '1'
const LINK_UNREADABLE = env.KNOWLEDGE_FIXTURE_LINK_UNREADABLE === '1'
const NOT_CONFIGURED = env.KNOWLEDGE_FIXTURE_NOT_CONFIGURED === '1'
const FULL = env.KNOWLEDGE_FIXTURE_FULL === '1'
const EMPTY = env.KNOWLEDGE_FIXTURE_EMPTY === '1'
const EXPIRY_MS = (Number(env.KNOWLEDGE_FIXTURE_EXPIRY_SECONDS) || 86400) * 1000

const TENANT_ID = 'tenant-a'
const CURRENT_USER = 'user-qa'
const OTHER_USER = 'user-li'
const ROLE = SUBSCRIPTION_ROLE
/** 与 BrandKnowledgeRules 一致。 */
const MAX_ITEMS = 50
const MAX_TITLE = 100
const MAX_CONTENT = 2000
const MAX_URL = 2000
const DAILY_EXTRACT_LIMIT = 50
const SYNC_DELAY = 1500
const MIN = 60000
const T0 = Date.now()

/** 维度键、中文名与固定顺序（BrandKnowledgeRules.Dimensions）。 */
const DIMENSIONS = [
  ['brand_intro', '品牌介绍'],
  ['selling_point', '核心卖点'],
  ['audience', '目标人群'],
  ['differentiator', '差异化优势'],
  ['product_service', '产品/服务'],
  ['faq', '常见问题'],
]
const DIMENSION_KEYS = DIMENSIONS.map(([key]) => key)
const dimensionLabel = (key) => DIMENSIONS.find(([value]) => value === key)?.[1] ?? key
const dimensionOrder = (key) => DIMENSION_KEYS.indexOf(key)

const iso = (ms) => new Date(ms).toISOString()
const sha256 = (value) => createHash('sha256').update(value).digest('hex')
const isGuid = (value) =>
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(value))
const seedId = (n) => `6b1e0c3a-0000-4000-8000-${String(n).padStart(12, '0')}`
const asObject = (value) =>
  value && typeof value === 'object' && !Array.isArray(value) ? value : {}
const codePoints = (value) => [...String(value ?? '')].length
/** NormalizeTitle：Trim 并把连续空白折叠为一个半角空格。 */
const normalizeTitle = (value) =>
  String(value ?? '')
    .replace(/\s+/g, ' ')
    .trim()
/** NormalizeContent：统一换行并 Trim。 */
const normalizeContent = (value) =>
  String(value ?? '')
    .replace(/\r\n?/g, '\n')
    .trim()
/** TitleKey：NFKC、折叠空白、小写。 */
const titleKey = (value) => normalizeTitle(String(value ?? '').normalize('NFKC')).toLowerCase()

// ---------- 响应 ----------

class FixtureError extends Error {
  constructor(status, code, message) {
    super(message)
    this.status = status
    this.code = code
  }
}
const fail = (status, code, message) => {
  throw new FixtureError(status, code, message)
}
class BindingError extends Error {
  constructor(errors) {
    super('model binding failed')
    this.errors = errors
  }
}
const ok = (body, status = 200) => ({ status, body })
const noContent = () => ({ status: 204, body: null })
// {itemId:guid} / {jobId:guid} 路由约束不满足：没有匹配路由，空 404。
const noRoute = () => ({
  status: 404,
  body: '',
  raw: true,
  headers: { 'Content-Type': 'text/plain' },
})
// 枚举 JSON 名不合法（请求体或 ?dimension=）：模型绑定失败的 ValidationProblemDetails。
const validationProblem = (errors) => ({
  status: 400,
  headers: { 'Content-Type': 'application/problem+json; charset=utf-8' },
  body: {
    type: 'https://tools.ietf.org/html/rfc9110#section-15.5.1',
    title: 'One or more validation errors occurred.',
    status: 400,
    errors,
    traceId: `00-${randomUUID().replace(/-/g, '')}-${randomUUID().replace(/-/g, '').slice(0, 16)}-00`,
  },
})

// ---------- 状态 ----------

/** siteId → { items: [], jobs: [] }；items 含软删行（_deletedAt）。 */
const sites = new Map()
let seeded = false

function siteState(siteId) {
  let state = sites.get(siteId)
  if (!state) {
    state = { items: [], jobs: [] }
    sites.set(siteId, state)
  }
  return state
}
const activeItems = (siteId) => siteState(siteId).items.filter((item) => !item._deletedAt)

function newItem(siteId, fields) {
  const now = fields.createdAt ?? Date.now()
  const status = fields.syncStatus ?? 'pending'
  return {
    itemId: fields.itemId ?? randomUUID(),
    siteId,
    dimension: fields.dimension,
    title: fields.title,
    content: fields.content,
    sourceKind: fields.sourceKind ?? 'manual',
    sourceUrl: fields.sourceUrl ?? null,
    sourceExcerpt: fields.sourceExcerpt ?? null,
    syncStatus: status,
    version: 1,
    createdBy: fields.createdBy ?? CURRENT_USER,
    updatedBy: fields.createdBy ?? CURRENT_USER,
    createdAt: iso(now),
    updatedAt: iso(now),
    // 夹具内部：检索投影文档（首次同步后才有）、同步完成时间、软删时间。
    _documentId: status === 'synced' ? randomUUID() : null,
    _syncAt: status === 'pending' ? now + SYNC_DELAY : null,
    _deletedAt: null,
  }
}
function publicItem(item) {
  const { _documentId, _syncAt, _deletedAt, ...view } = item
  return view
}

const SEED = [
  {
    dimension: 'selling_point',
    title: '360° 自平衡镜头',
    content:
      '探头内置自平衡结构，管道内任意翻转时画面始终保持正向，检测人员无需反复调整推杆即可连续观察管壁。',
    createdBy: CURRENT_USER,
  },
  {
    dimension: 'selling_point',
    title: 'IP68 全防水探头',
    content: '探头与推杆接头达到 IP68 防护等级，可在积水、淤泥管段中长时间作业。',
    sourceKind: 'url',
    sourceUrl: 'https://www.ulinktek.com/products/pipe-camera',
    sourceExcerpt: '探头采用 IP68 防水设计，可在积水管段长时间工作。',
    createdBy: OTHER_USER,
  },
  {
    dimension: 'audience',
    title: '市政排水管网巡检单位',
    content: '面向市政排水、燃气与热力管网的巡检班组，用于日常巡查、竣工验收和故障定位。',
    createdBy: CURRENT_USER,
  },
  {
    dimension: 'differentiator',
    title: '推杆检测与管线定位一体化',
    content: '同一台主机同时完成推杆视频检测与 512Hz 信标定位，现场不必携带两套设备。',
    createdBy: OTHER_USER,
    syncStatus: 'failed',
  },
  {
    dimension: 'product_service',
    title: '3188DH',
    content:
      '3188DH 推杆式管道检测摄像系统。\n优势：23 mm 探头、12 颗可调亮度 LED、自平衡镜头。\n适用场景与人群：DN50–DN300 排水管道巡检。\n规格参数：\n探头直径：23 mm\n防护等级：IP68\n推杆长度：30 m',
    sourceKind: 'migrated',
    sourceUrl: 'https://www.ulinktek.com/products/3188dh',
    createdBy: OTHER_USER,
  },
  {
    dimension: 'faq',
    title: '探头能进入多小口径的管道？',
    content: '标准 23 mm 探头适用于 DN50 及以上管道；更小口径可选配 17 mm 探头。',
    createdBy: CURRENT_USER,
  },
]

function seed() {
  if (seeded) return
  seeded = true
  if (EMPTY || !teamBrands.some((brand) => brand.siteId === 'brand-a')) return
  const state = siteState('brand-a')
  SEED.forEach((fields, index) =>
    state.items.push(
      newItem('brand-a', {
        syncStatus: 'synced',
        ...fields,
        itemId: seedId(index + 1),
        createdAt: T0 - (SEED.length - index) * 60 * MIN,
      }),
    ),
  )
  if (FULL) {
    for (let n = state.items.length + 1; n <= MAX_ITEMS; n++) {
      const dimension = DIMENSION_KEYS[n % DIMENSION_KEYS.length]
      state.items.push(
        newItem('brand-a', {
          itemId: seedId(n),
          dimension,
          title: `${dimensionLabel(dimension)}补充 ${n}`,
          content: `第 ${n} 条用于验证 50 条上限的夹具知识。`,
          syncStatus: 'synced',
          createdAt: T0 - (MAX_ITEMS - n + 1) * MIN,
        }),
      )
    }
  }
}

/** 推进时间相关的状态：条目同步、识别任务阶段、候选过期（惰性，与后端读取时一致）。 */
function advance() {
  const now = Date.now()
  for (const state of sites.values()) {
    for (const item of state.items) {
      if (item.syncStatus === 'pending' && item._syncAt !== null && item._syncAt <= now) {
        item.syncStatus = 'synced'
        item._syncAt = null
        if (!item._deletedAt) item._documentId ??= randomUUID()
      }
    }
    for (const job of state.jobs) progressJob(job, now)
  }
}

// ---------- 校验 ----------

function requireSite(siteId) {
  const brand = teamBrands.find((item) => item.siteId === siteId)
  if (!brand || brand.status === 'archived') fail(404, 'RESOURCE_NOT_FOUND', '品牌不存在。')
}
function requireWriter() {
  if (ROLE === 'viewer') fail(403, 'CONTENT_FORBIDDEN', '当前角色只能查看品牌知识库。')
}
/** 枚举模型绑定：非法 JSON 名 → 400 ValidationProblemDetails；缺省为 null。 */
function bindDimension(value, key) {
  if (value === undefined || value === null) return null
  if (typeof value === 'string' && DIMENSION_KEYS.includes(value)) return value
  throw new BindingError({
    [key]: [`The JSON value could not be converted to BrandKnowledgeDimension. Path: ${key}`],
  })
}
/** BrandKnowledgeRules.NormalizeWrite。 */
function normalizeWrite(body, dimension) {
  if (!dimension) fail(400, 'KNOWLEDGE_ITEM_VALIDATION', '请选择有效的维度。')
  const title = normalizeTitle(body.title)
  if (codePoints(title) < 1 || codePoints(title) > MAX_TITLE)
    fail(400, 'KNOWLEDGE_ITEM_VALIDATION', `标题长度必须为 1–${MAX_TITLE} 字。`)
  const content = normalizeContent(body.content)
  if (codePoints(content) < 1 || codePoints(content) > MAX_CONTENT)
    fail(400, 'KNOWLEDGE_ITEM_VALIDATION', `内容长度必须为 1–${MAX_CONTENT} 字。`)
  return { dimension, title, content }
}
function limitError(active) {
  fail(
    409,
    'KNOWLEDGE_ITEM_LIMIT',
    `每个品牌最多 ${MAX_ITEMS} 条知识，当前已有 ${active} 条，剩余 ${Math.max(0, MAX_ITEMS - active)} 条。`,
  )
}
function titleConflict(dimension, title) {
  fail(
    409,
    'KNOWLEDGE_ITEM_TITLE_CONFLICT',
    `「${dimensionLabel(dimension)}」维度下已存在标题为「${title}」的知识。`,
  )
}
function findConflict(siteId, dimension, title, exceptId = null) {
  const key = titleKey(title)
  return activeItems(siteId).find(
    (item) =>
      item.itemId !== exceptId && item.dimension === dimension && titleKey(item.title) === key,
  )
}
/** CreateManyAsync / InsertManyAsync：上限 → 重名（含批内）→ 写入；任一失败整批不写。 */
function insertMany(siteId, writes, source) {
  const active = activeItems(siteId).length
  if (active + writes.length > MAX_ITEMS) limitError(active)
  const seen = new Set()
  for (const write of writes) {
    if (findConflict(siteId, write.dimension, write.title))
      titleConflict(write.dimension, write.title)
    const key = `${write.dimension}:${titleKey(write.title)}`
    if (seen.has(key))
      fail(409, 'KNOWLEDGE_ITEM_TITLE_CONFLICT', '同一维度下已存在同名知识，请修改标题后再保存。')
    seen.add(key)
  }
  const now = Date.now()
  const created = writes.map((write, index) =>
    newItem(siteId, {
      dimension: write.dimension,
      title: write.title,
      content: write.content,
      sourceKind: source.kind,
      sourceUrl: source.url ?? null,
      sourceExcerpt: write.excerpt ?? null,
      createdBy: CURRENT_USER,
      createdAt: now + index,
    }),
  )
  siteState(siteId).items.push(...created)
  return created
}

// ---------- 条目 ----------

function sortItems(items) {
  return [...items].sort(
    (a, b) =>
      dimensionOrder(a.dimension) - dimensionOrder(b.dimension) ||
      (a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : 0),
  )
}

function listItems(siteId, params) {
  const raw = params.get('dimension')
  let dimension = null
  if (raw !== null && raw !== '') {
    // [FromQueryJsonEnum]：JSON 名或成员名，不区分大小写。
    const lower = raw.toLowerCase()
    dimension = DIMENSION_KEYS.find((key) => key === lower || key.replace(/_/g, '') === lower)
    if (!dimension) throw new BindingError({ dimension: [`不支持的取值：${raw}。`] })
  }
  const items = activeItems(siteId)
  const counts = Object.fromEntries(DIMENSION_KEYS.map((key) => [key, 0]))
  for (const item of items) counts[item.dimension] += 1
  return ok({
    items: sortItems(items.filter((item) => !dimension || item.dimension === dimension)).map(
      publicItem,
    ),
    counts,
    total: items.length,
    limit: MAX_ITEMS,
  })
}

function createItem(siteId, body) {
  requireWriter()
  const write = normalizeWrite(body, bindDimension(body.dimension, '$.dimension'))
  const [created] = insertMany(siteId, [write], { kind: 'manual' })
  return ok(publicItem(created), 201)
}

/** RequireItemWriterAsync：viewer 403 → 条目不存在 404 → member 只能写自己创建的。 */
function requireItemWriter(siteId, itemId) {
  requireWriter()
  const item = activeItems(siteId).find((entry) => entry.itemId === itemId)
  if (!item) fail(404, 'KNOWLEDGE_ITEM_NOT_FOUND', '知识不存在或已删除。')
  if (ROLE === 'member' && item.createdBy !== CURRENT_USER)
    fail(403, 'CONTENT_FORBIDDEN', '成员只能编辑或删除自己创建的知识。')
  return item
}

function updateItem(siteId, itemId, body) {
  const item = requireItemWriter(siteId, itemId)
  const write = normalizeWrite(body, bindDimension(body.dimension, '$.dimension'))
  const expected = Number(body.expectedVersion)
  if (!Number.isInteger(expected) || expected !== item.version)
    fail(409, 'KNOWLEDGE_ITEM_STALE', '该知识已被其他人修改，请刷新后重试。')
  // 内容未变化时不升版本、不重新同步。
  if (
    item.dimension === write.dimension &&
    item.title === write.title &&
    item.content === write.content
  )
    return ok(publicItem(item))
  if (findConflict(siteId, write.dimension, write.title, item.itemId))
    titleConflict(write.dimension, write.title)
  const now = Date.now()
  Object.assign(item, write, {
    version: item.version + 1,
    updatedBy: CURRENT_USER,
    updatedAt: iso(now),
    syncStatus: 'pending',
    _syncAt: now + SYNC_DELAY,
  })
  return ok(publicItem(item))
}

function deleteItem(siteId, itemId) {
  const item = requireItemWriter(siteId, itemId)
  const now = Date.now()
  Object.assign(item, {
    _deletedAt: now,
    updatedBy: CURRENT_USER,
    updatedAt: iso(now),
    syncStatus: 'pending',
    _syncAt: now + SYNC_DELAY,
  })
  return noContent()
}

// ---------- 识别任务 ----------

const PAGE_TITLE = '优联科技 - 工业管道内窥镜与检测机器人'
/** 模型候选（已按 NormalizeCandidates 规则：每条带原文依据，同维度标题不重复）。 */
const CANDIDATES = [
  {
    dimension: 'brand_intro',
    title: '优联科技公司简介',
    content:
      '优联科技成立于 2012 年，专注工业管道内窥镜与管道检测机器人的研发制造，产品覆盖推杆式内窥镜、爬行机器人与管线定位设备。',
    evidence: '优联科技成立于 2012 年，专注于工业管道内窥镜与管道检测机器人的研发与制造。',
  },
  {
    dimension: 'selling_point',
    title: '360° 自平衡镜头',
    content: '镜头随探头翻转自动校正，画面始终正向，减少检测人员反复调整推杆的时间。',
    evidence: '360° 自平衡镜头，画面始终保持正向。',
  },
  {
    dimension: 'selling_point',
    title: '一键录像并导出检测报告',
    content: '主机支持一键录像与拍照，检测结束后可在现场导出带缺陷标注的 PDF 报告。',
    evidence: '支持一键录像拍照，现场导出检测报告。',
  },
  {
    dimension: 'audience',
    title: '工业厂区与物业管道维护团队',
    content: '适合工业厂区、商业综合体物业的管道维护团队做日常巡检与漏点排查。',
    evidence: '广泛应用于工业厂区、物业管道维护与漏点排查。',
  },
  {
    dimension: 'differentiator',
    title: '核心部件自主研发，48 小时售后响应',
    content: '探头模组与主机电路自主研发，全国服务网点承诺 48 小时内响应售后需求。',
    evidence: '核心部件自主研发，全国服务网点 48 小时响应。',
  },
  {
    dimension: 'product_service',
    title: 'U-Cam 推杆式管道内窥镜',
    content:
      'U-Cam 系列：23 mm 探头、IP68 防水、内置 512Hz 发射器，推杆长度 20 / 30 / 40 m 可选，适用 DN50–DN300 管道。',
    evidence: 'U-Cam 系列探头直径 23 mm，IP68 防水，内置 512Hz 发射器。',
  },
  {
    dimension: 'faq',
    title: '设备一次充电可以工作多久？',
    content: '主机内置 10400 mAh 锂电池，满电可连续工作约 6 小时，支持边充边用。',
    evidence: '内置 10400mAh 锂电池，连续工作约 6 小时。',
  },
]

function jobView(job) {
  return {
    jobId: job.jobId,
    status: job.status,
    step: job.step,
    url: job.url,
    pageTitle: job.pageTitle,
    candidates: job.candidates,
    truncated: false,
    errorCode: job.errorCode,
    errorMessage: job.errorMessage,
    createdAt: iso(job.createdAt),
    completedAt: job.completedAt === null ? null : iso(job.completedAt),
    expiresAt: job.expiresAt === null ? null : iso(job.expiresAt),
  }
}

/** FindDuplicate：同维度同 title_key → 任意维度同 title_key（夹具不做正文 Jaccard 相似度）。 */
function findDuplicate(siteId, dimension, title) {
  const key = titleKey(title)
  const items = activeItems(siteId)
  const hit =
    items.find((item) => item.dimension === dimension && titleKey(item.title) === key) ??
    items.find((item) => titleKey(item.title) === key)
  return hit?.itemId ?? null
}

/** 时间驱动的阶段：0.5 s 开始读取，1.2 s 模型识别，2.4 s 校验查重，3 s 完成；完成后按 expiresAt 惰性过期。 */
function progressJob(job, now) {
  if (job.status !== 'pending' && job.status !== 'running') {
    if (job.status === 'done' && !job.resolvedAt && job.expiresAt <= now) {
      job.status = 'discarded'
      job.resolvedAt = now
    }
    return
  }
  const elapsed = now - job.createdAt
  if (elapsed < 500) return
  job.status = 'running'
  job.step = 'fetch'
  if (elapsed < 1200) return
  if (LINK_UNREADABLE) {
    job.status = 'failed'
    job.errorCode = 'KNOWLEDGE_LINK_UNREADABLE'
    job.errorMessage = '网页无法读取或被拦截，请确认网址可公开访问。'
    job.completedAt = job.createdAt + 1200
    return
  }
  job.step = 'model'
  if (elapsed < 2400) return
  job.step = 'finalize'
  if (elapsed < 3000) return
  const allowed = job.dimensions ?? DIMENSION_KEYS
  job.candidates = CANDIDATES.filter((candidate) => allowed.includes(candidate.dimension)).map(
    (candidate, index) => ({
      candidateId: String(index + 1),
      dimension: candidate.dimension,
      title: candidate.title,
      content: candidate.content,
      evidence: candidate.evidence,
      duplicateOfItemId: findDuplicate(job.siteId, candidate.dimension, candidate.title),
    }),
  )
  job.status = 'done'
  job.pageTitle = PAGE_TITLE
  job.completedAt = job.createdAt + 3000
  job.expiresAt = job.completedAt + EXPIRY_MS
  if (job.expiresAt <= now) {
    job.status = 'discarded'
    job.resolvedAt = now
  }
}

/** NormalizeUrl：Trim、≤ 2000、公开 http(s)；其余（含本机 / 内网）统一为 KNOWLEDGE_ITEM_VALIDATION。 */
function normalizeUrl(raw) {
  const input = typeof raw === 'string' ? raw.trim() : ''
  const invalid = () =>
    fail(400, 'KNOWLEDGE_ITEM_VALIDATION', '请输入公开的 http(s) 网址（不超过 2000 字符）。')
  if (!input || input.length > MAX_URL) invalid()
  let url
  try {
    url = new URL(input)
  } catch {
    invalid()
  }
  const host = url.hostname.toLowerCase()
  if (
    !/^https?:$/.test(url.protocol) ||
    url.username ||
    url.password ||
    !host.includes('.') ||
    host === 'localhost' ||
    host.endsWith('.local') ||
    /^(127|10)\./.test(host) ||
    /^192\.168\./.test(host) ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(host) ||
    /^169\.254\./.test(host)
  )
    invalid()
  url.hash = ''
  return url.href
}

/** 限定维度：缺省、空数组或全选都表示全部（存为 null）。 */
function bindDimensions(value) {
  if (value === undefined || value === null) return null
  if (!Array.isArray(value))
    throw new BindingError({ '$.dimensions': ['The JSON value is not an array.'] })
  value.forEach((entry, index) => bindDimension(entry, `$.dimensions[${index}]`))
  const picked = DIMENSION_KEYS.filter((key) => value.includes(key))
  return picked.length === 0 || picked.length === DIMENSION_KEYS.length ? null : picked
}

const startOfUtcDay = (ms) => {
  const date = new Date(ms)
  return Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate())
}

/** CreateExtractJob：viewer 403 → 未配置 503 → 网址 / 维度 400 → 频控 429 → 已有任务 409 → 202。 */
function startExtract(siteId, body) {
  requireWriter()
  if (NOT_CONFIGURED)
    fail(503, 'KNOWLEDGE_EXTRACT_NOT_CONFIGURED', '网址识别服务未配置，请联系管理员。')
  const url = normalizeUrl(body.url)
  const dimensions = bindDimensions(body.dimensions)
  const state = siteState(siteId)
  const now = Date.now()
  const today = startOfUtcDay(now)
  // 每租户每日（UTC）50 次，跨品牌累计。
  const used = [...sites.values()].reduce(
    (sum, site) => sum + site.jobs.filter((job) => job.createdAt >= today).length,
    0,
  )
  if (RATE_LIMITED || used >= DAILY_EXTRACT_LIMIT)
    fail(
      429,
      'KNOWLEDGE_EXTRACT_RATE_LIMITED',
      `今日识别次数已达上限（${DAILY_EXTRACT_LIMIT} 次，与产品识别共用），请明天再试。`,
    )
  if (
    state.jobs.some((job) => ['pending', 'running', 'done'].includes(job.status) && !job.resolvedAt)
  )
    fail(
      409,
      'KNOWLEDGE_EXTRACT_IN_PROGRESS',
      '该品牌已有进行中或待处理的网址识别，请先处理或取消。',
    )
  const job = {
    jobId: randomUUID(),
    siteId,
    url,
    dimensions,
    status: 'pending',
    step: 'fetch',
    pageTitle: null,
    candidates: [],
    errorCode: null,
    errorMessage: null,
    createdAt: now,
    completedAt: null,
    expiresAt: null,
    resolvedAt: null,
  }
  state.jobs.push(job)
  return ok(jobView(job), 202)
}

/** GetCurrentAsync：最近一条；未处理的 pending / running / done，或 24 小时内失败且未放弃；否则 204。 */
function currentExtract(siteId) {
  const job = siteState(siteId).jobs.at(-1)
  if (!job || job.resolvedAt) return noContent()
  if (['pending', 'running', 'done'].includes(job.status)) return ok(jobView(job))
  if (job.status === 'failed' && job.completedAt >= Date.now() - 24 * 60 * MIN)
    return ok(jobView(job))
  return noContent()
}

function requireJob(siteId, jobId) {
  const job = siteState(siteId).jobs.find((entry) => entry.jobId === jobId)
  if (!job) fail(404, 'KNOWLEDGE_EXTRACT_NOT_FOUND', '识别任务不存在。')
  return job
}

/** NotSavable：因过期被放弃 → 410；其余状态 → 409 NOT_READY。 */
function notSavable(job) {
  if (job.status === 'discarded' && job.expiresAt !== null && job.resolvedAt >= job.expiresAt)
    fail(410, 'KNOWLEDGE_EXTRACT_EXPIRED', '识别结果已超过 24 小时，请重新识别。')
  if (job.status === 'pending' || job.status === 'running')
    fail(409, 'KNOWLEDGE_EXTRACT_NOT_READY', '识别尚未完成，请稍后再试。')
  if (job.status === 'saved') fail(409, 'KNOWLEDGE_EXTRACT_NOT_READY', '识别结果已保存。')
  if (job.status === 'discarded')
    fail(409, 'KNOWLEDGE_EXTRACT_NOT_READY', '识别结果已放弃，请重新识别。')
  fail(409, 'KNOWLEDGE_EXTRACT_NOT_READY', '识别未成功完成，没有可保存的候选。')
}

function cancelExtract(siteId, jobId) {
  requireWriter()
  const job = requireJob(siteId, jobId)
  if (job.status === 'pending' || job.status === 'running') {
    job.status = 'cancelled'
    job.completedAt = Date.now()
  } else if (job.status !== 'cancelled') {
    fail(409, 'KNOWLEDGE_EXTRACT_STATE_CONFLICT', '识别已结束，不能取消；候选可选择保存或放弃。')
  }
  return ok(jobView(job))
}

/** SaveCandidatesAsync：候选须属于该任务且不重复；字段按条目规则重新校验；上限与重名整批判断。 */
function saveExtract(siteId, jobId, body) {
  requireWriter()
  const submitted = Array.isArray(body.items) ? body.items : []
  if (!submitted.length) fail(400, 'KNOWLEDGE_ITEM_VALIDATION', '请至少勾选一条候选。')
  const job = requireJob(siteId, jobId)
  if (job.status !== 'done' || job.resolvedAt) notSavable(job)
  const candidates = new Map(job.candidates.map((candidate) => [candidate.candidateId, candidate]))
  const seen = new Set()
  const writes = submitted.map((raw, index) => {
    const item = asObject(raw)
    const dimension = bindDimension(item.dimension, `$.items[${index}].dimension`)
    const candidate = candidates.get(item.candidateId)
    if (!candidate)
      fail(400, 'KNOWLEDGE_ITEM_VALIDATION', '提交的候选不属于该识别任务，请刷新后重试。')
    if (seen.has(item.candidateId)) fail(400, 'KNOWLEDGE_ITEM_VALIDATION', '同一候选不能重复提交。')
    seen.add(item.candidateId)
    // 原文依据取任务内的候选，不接受客户端提交。
    return { ...normalizeWrite(item, dimension), excerpt: candidate.evidence }
  })
  const created = insertMany(siteId, writes, { kind: 'url', url: job.url })
  job.status = 'saved'
  job.resolvedAt = Date.now()
  return ok(created.map(publicItem), 201)
}

/** MarkResolvedAsync(discarded)：done / failed 可放弃；已放弃 / 已取消幂等；已保存或未完成 409。 */
function discardExtract(siteId, jobId) {
  requireWriter()
  const job = requireJob(siteId, jobId)
  if (job.status === 'done' || job.status === 'failed') {
    job.status = 'discarded'
    job.resolvedAt = Date.now()
  } else if (job.status === 'saved') {
    fail(409, 'KNOWLEDGE_EXTRACT_NOT_READY', '识别结果已保存，不能放弃。')
  } else if (job.status !== 'discarded' && job.status !== 'cancelled') {
    fail(409, 'KNOWLEDGE_EXTRACT_NOT_READY', '识别尚未完成，请先取消任务。')
  }
  return ok(jobView(job))
}

// ---------- 对外：供文章生成夹具使用 ----------

/** 写稿「指定产品」选项：brand-a 未删除、已同步出检索文档的「产品/服务」条目（ListProductOptionsAsync）。 */
export function productServiceOptions() {
  seed()
  advance()
  return sortItems(
    activeItems('brand-a').filter(
      (item) => item.dimension === 'product_service' && item._documentId,
    ),
  ).map((item) => ({ productId: item.itemId, name: item.title }))
}

/** 「产品/服务」条目的检索投影文档（source_kind=item、product_key=条目 ID），供素材目录与按 productKey 的素材预览。 */
export function productServiceDocuments() {
  seed()
  advance()
  return activeItems('brand-a')
    .filter((item) => item.dimension === 'product_service' && item._documentId)
    .map((item) => {
      const text = `# ${item.title}\n\n维度：${dimensionLabel(item.dimension)}\n\n${item.content}\n${item.sourceUrl ? `\n来源：${item.sourceUrl}\n` : ''}`
      const version = {
        versionId: `${item._documentId.slice(0, 24)}${String(item.version).padStart(12, '0')}`,
        versionNumber: item.version,
        originalFileName: `item-${item.itemId}.md`,
        extension: '.md',
        contentType: 'text/markdown',
        byteLength: Buffer.byteLength(text),
        sha256: sha256(text),
        status: 'ready',
        errorCode: null,
        errorMessage: null,
        characterCount: codePoints(text),
        pageCount: null,
        createdAt: item.updatedAt,
        completedAt: item.updatedAt,
        contentKind: 'text',
      }
      return {
        view: {
          documentId: item._documentId,
          tenantId: TENANT_ID,
          siteId: item.siteId,
          scope: 'site',
          folderId: null,
          title: item.title,
          status: 'ready',
          language: 'zh-CN',
          documentType: 'product_service',
          productKey: item.itemId,
          tags: [],
          effectiveAt: null,
          expiresAt: null,
          currentVersionId: version.versionId,
          currentVersion: version,
          createdAt: item.createdAt,
          updatedAt: item.updatedAt,
          configurationVersion: 1,
          latestVersion: version,
          sourceKind: 'item',
          sourceUrl: item.sourceUrl,
        },
        chunks: [
          {
            evidenceId: `kev-item-${item.itemId.slice(-4)}`,
            location: dimensionLabel(item.dimension),
            text: `${item.title}\n${item.content}`,
            score: 0.93,
          },
        ],
      }
    })
}

// ---------- 路由 ----------

const PREFIX = /^\/sites\/([^/]+)\/knowledge(\/.*)$/
const KNOWN = [
  /^\/items(?:\/[^/]+)?$/,
  /^\/extract-jobs(?:\/[^/]+(?:\/(?:cancel|save|discard))?)?$/,
]

function route(method, siteId, rest, url, body) {
  let match
  if (rest === '/items') {
    if (method === 'GET') return listItems(siteId, url.searchParams)
    if (method === 'POST') return createItem(siteId, body)
    return null
  }
  if ((match = /^\/items\/([^/]+)$/.exec(rest))) {
    if (!isGuid(match[1])) return noRoute()
    if (method === 'PATCH') return updateItem(siteId, match[1], body)
    if (method === 'DELETE') return deleteItem(siteId, match[1])
    return null
  }
  if (rest === '/extract-jobs') return method === 'POST' ? startExtract(siteId, body) : null
  if (rest === '/extract-jobs/current') return method === 'GET' ? currentExtract(siteId) : null
  if ((match = /^\/extract-jobs\/([^/]+)(?:\/(cancel|save|discard))?$/.exec(rest))) {
    const [, jobId, action] = match
    if (!isGuid(jobId)) return noRoute()
    if (!action) return method === 'GET' ? ok(jobView(requireJob(siteId, jobId))) : null
    if (method !== 'POST') return null
    if (action === 'cancel') return cancelExtract(siteId, jobId)
    if (action === 'save') return saveExtract(siteId, jobId, body)
    return discardExtract(siteId, jobId)
  }
  return null
}

/**
 * 处理品牌知识库相关请求；未接管的路径返回 null，由 dashboard-smoke-server.mjs 继续分派。
 * @param {string} method
 * @param {string} path 去掉 /api/v1 前缀的路径
 * @param {URL} url
 * @param {unknown} body 已解析的 JSON 请求体
 * @returns {Promise<{ status: number, body: unknown, headers?: Record<string, string>, raw?: boolean } | null>}
 */
export async function handleKnowledge(method, path, url, body) {
  const match = PREFIX.exec(path)
  if (!match || !KNOWN.some((pattern) => pattern.test(match[2]))) return null
  const [, siteId, rest] = match
  seed()
  advance()
  try {
    requireSite(siteId)
    return route(method, siteId, rest, url, asObject(body)) ?? null
  } catch (error) {
    if (error instanceof BindingError) return validationProblem(error.errors)
    if (error instanceof FixtureError)
      return { status: error.status, body: { error: { code: error.code, message: error.message } } }
    throw error
  }
}
