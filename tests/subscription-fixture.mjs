// 套餐 / 订阅 / 卡密浏览器冒烟夹具（内存），由 tests/dashboard-smoke-server.mjs 挂载。
// 字段名、枚举 JSON 名与错误体 { error: { code, message, details? } } 按 Jogeoai.Api 的
// SubscriptionController / SubscriptionAdminController 复刻；目录数据按父任务 PRD §3 种子。
// 数据为测试夹具，不连接业务库。
//
// 环境变量（在冒烟服务器进程上设置）：
//   SUBSCRIPTION_FIXTURE_ADMIN=1            /auth/me 返回 isSystemAdmin=true（显示兑换码管理入口）
//   SUBSCRIPTION_FIXTURE_PLAN=free_trial|starter|basic|standard|pro   当前订阅的套餐（默认 free_trial）
//   SUBSCRIPTION_FIXTURE_ROLE=owner|admin|member|viewer              夹具账号在团队中的角色（默认 owner）
//   AUDIT_FIXTURE_UNMIGRATED=1              GET /admin/audit-logs 返回 503 ADMIN_AUDIT_SCHEMA_NOT_MIGRATED
//   REFERRAL_FIXTURE=unmigrated|empty    GET /referrals/* 返回 503 REFERRAL_SCHEMA_NOT_MIGRATED，或没有邀请记录（默认有 12 条，含各种未发放原因）
//   SUBSCRIPTION_FIXTURE_LIMIT=1            品牌创建 / 提问创建 / 提问启用 / 引导完成（竞品）返回 409 PLAN_LIMIT_EXCEEDED（该项上限为 null 的套餐不拦截，与后端一致）
//
// 兑换：卡密大小写、空白、连字符与 JG 前缀不敏感；去掉分隔符后的卡密体按结尾决定结果：
//   …USED → 409 PLAN_CODE_USED      …REVOKED → 409 PLAN_CODE_REVOKED   …EXPIRED → 409 PLAN_CODE_EXPIRED
//   …LOWER → 409 PLAN_DOWNGRADE_NOT_ALLOWED   …LIMIT → 429 PLAN_REDEEM_RATE_LIMITED   …INVALID → 404 PLAN_CODE_INVALID
//   其他 → 成功；目标套餐按卡密体开头：STAR* 入门版、BASI* 基础版、STAN* 标准版、PRO* 专业版，其余默认基础版；
//   与当前套餐相同时顺延 3 个月、不发放额度。管理员生成的卡密（随机体）兑换按批次套餐处理。
import { randomBytes, randomUUID } from 'node:crypto'

const env = process.env
export const SUBSCRIPTION_ADMIN = env.SUBSCRIPTION_FIXTURE_ADMIN === '1'
export const SUBSCRIPTION_ROLE = ['owner', 'admin', 'member', 'viewer'].includes(
  env.SUBSCRIPTION_FIXTURE_ROLE,
)
  ? env.SUBSCRIPTION_FIXTURE_ROLE
  : 'owner'
const LIMIT_MODE = env.SUBSCRIPTION_FIXTURE_LIMIT === '1'
const TENANT_ID = 'tenant-a'
const USER_ID = 'user-qa'
const MONTH = 30 * 24 * 3600 * 1000
const iso = (ms) => new Date(ms).toISOString()
const addMonths = (from, months) => {
  const date = new Date(from)
  const day = date.getUTCDate()
  date.setUTCDate(1)
  date.setUTCMonth(date.getUTCMonth() + months)
  const last = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate()
  date.setUTCDate(Math.min(day, last))
  return date.getTime()
}

// ---------- 套餐目录（PRD §3） ----------

const features = (geoAgent) => ({
  domainAnalysis: true,
  promptRecommendation: true,
  articleRecommendation: true,
  geoAgent,
})
const plans = [
  {
    code: 'free_trial',
    name: '体验版',
    tagline: '新注册默认，体验 GEO 核心能力',
    sortOrder: 0,
    limits: { maxBrands: 1, maxMembers: 1, maxPrompts: 10, maxCompetitorsPerBrand: 2 },
    signupCredits: 500,
    monthlyCredits: 0,
    dailyMonitoringLimit: 1,
    engineCount: 3,
    features: features(false),
    recommended: false,
    enabled: true,
    pricing: { monthlyPrice: 0, quarterlyDiscount: null, yearlyDiscount: null },
  },
  {
    code: 'starter',
    name: '入门版',
    tagline: '中小企业 / 个人品牌首次体验 GEO',
    sortOrder: 10,
    limits: { maxBrands: 1, maxMembers: 3, maxPrompts: 100, maxCompetitorsPerBrand: 2 },
    signupCredits: 0,
    monthlyCredits: 6400,
    dailyMonitoringLimit: 1,
    engineCount: 3,
    features: features(false),
    recommended: false,
    enabled: false,
    pricing: { monthlyPrice: null, quarterlyDiscount: null, yearlyDiscount: null },
  },
  {
    code: 'basic',
    name: '基础版',
    tagline: '单品牌完整监测，覆盖当前支持的主流 AI 平台',
    sortOrder: 20,
    limits: { maxBrands: 1, maxMembers: 10, maxPrompts: 20, maxCompetitorsPerBrand: 3 },
    signupCredits: 0,
    monthlyCredits: 6400,
    dailyMonitoringLimit: 3,
    engineCount: 6,
    features: features(false),
    recommended: true,
    enabled: true,
    pricing: { monthlyPrice: 88, quarterlyDiscount: 0.88, yearlyDiscount: 0.78 },
  },
  {
    code: 'standard',
    name: '标准版',
    tagline: '成长型企业建设品牌 AEO 全链路',
    sortOrder: 30,
    limits: { maxBrands: 3, maxMembers: 10, maxPrompts: null, maxCompetitorsPerBrand: 5 },
    signupCredits: 0,
    monthlyCredits: 350000,
    dailyMonitoringLimit: 3,
    engineCount: 6,
    features: features(true),
    recommended: false,
    enabled: false,
    pricing: { monthlyPrice: null, quarterlyDiscount: null, yearlyDiscount: null },
  },
  {
    code: 'pro',
    name: '专业版',
    tagline: '多品牌监测与团队协作',
    sortOrder: 40,
    limits: { maxBrands: 3, maxMembers: 20, maxPrompts: 60, maxCompetitorsPerBrand: 10 },
    signupCredits: 0,
    monthlyCredits: 16800,
    dailyMonitoringLimit: 3,
    engineCount: 6,
    features: features(true),
    recommended: false,
    enabled: true,
    pricing: { monthlyPrice: 189, quarterlyDiscount: 0.88, yearlyDiscount: 0.78 },
  },
]
const planByCode = (code) => plans.find((plan) => plan.code === code)
const rank = (code) => Number(planByCode(code)?.sortOrder ?? 0)

// ---------- 当前订阅 ----------

const initialPlan = planByCode(env.SUBSCRIPTION_FIXTURE_PLAN)
  ? env.SUBSCRIPTION_FIXTURE_PLAN
  : 'free_trial'
const T0 = Date.now()
const subscription = {
  subscriptionId: 'b4f0e4d2-0000-4000-8000-000000000001',
  tenantId: TENANT_ID,
  planCode: initialPlan,
  source: initialPlan === 'free_trial' ? 'registration' : 'admin',
  startedAt: T0 - 12 * 24 * 3600 * 1000,
  expiresAt: initialPlan === 'free_trial' ? null : addMonths(T0 - 12 * 24 * 3600 * 1000, 1),
  periodIndex: initialPlan === 'free_trial' ? 0 : 1,
  periodQuota: initialPlan === 'free_trial' ? 0 : planByCode(initialPlan).monthlyCredits,
  periodUsed: initialPlan === 'free_trial' ? 0 : 10,
}
// 积分：与 content 夹具的 /credits 无耦合，这里只给订阅视图用的数字。
const credits = {
  available: initialPlan === 'free_trial' ? 420 : subscription.periodQuota - 10,
  reserved: 0,
  captured: 80,
}

let brandUsage = 1
/** 团队夹具在创建/归档后同步 active 品牌数；生产页始终读取 API usage。 */
export function setFixtureBrandUsage(count) {
  if (!Number.isSafeInteger(count) || count < 0) throw new Error('品牌夹具用量必须为非负整数')
  brandUsage = count
}

function usageView() {
  const plan = planByCode(subscription.planCode)
  return {
    brands: { current: brandUsage, limit: plan.limits.maxBrands },
    members: { current: 1, limit: plan.limits.maxMembers },
    prompts: { current: 7, limit: plan.limits.maxPrompts },
    competitors: [
      {
        siteId: 'brand-a',
        brandName: '优联科技',
        current: 2,
        limit: plan.limits.maxCompetitorsPerBrand,
      },
    ],
    availableCredits: credits.available,
    reservedCredits: credits.reserved,
    signupCredits: 500,
    signupUsed: credits.captured,
  }
}
function periodView() {
  if (!subscription.periodIndex) return null
  return {
    index: subscription.periodIndex,
    startedAt: iso(subscription.startedAt),
    endsAt: iso(addMonths(subscription.startedAt, subscription.periodIndex)),
    quota: subscription.periodQuota,
    used: subscription.periodUsed,
    availableCredits: credits.available,
    reservedCredits: credits.reserved,
  }
}
export function subscriptionView() {
  const plan = planByCode(subscription.planCode)
  return {
    subscriptionId: subscription.subscriptionId,
    tenantId: TENANT_ID,
    plan: { ...plan, isCurrent: true },
    source: subscription.source,
    startedAt: iso(subscription.startedAt),
    expiresAt: subscription.expiresAt === null ? null : iso(subscription.expiresAt),
    period: periodView(),
    usage: usageView(),
  }
}
const plansView = () =>
  plans.map((plan) => ({ ...plan, isCurrent: plan.code === subscription.planCode }))

function activate(planCode, months) {
  const plan = planByCode(planCode)
  if (planCode === subscription.planCode && subscription.planCode !== 'free_trial') {
    // 同套餐顺延：不发放、周期不变。
    const base = Math.max(subscription.expiresAt ?? T0, Date.now())
    subscription.expiresAt = addMonths(base, months)
    return
  }
  subscription.planCode = planCode
  subscription.source = 'redeem'
  subscription.startedAt = Date.now()
  subscription.expiresAt = addMonths(Date.now(), months)
  subscription.periodIndex = 1
  subscription.periodQuota = plan.monthlyCredits
  subscription.periodUsed = 0
  credits.available += plan.monthlyCredits
}

// ---------- 错误体 ----------

const fail = (status, code, message, details) => ({
  status,
  body: { error: { code, message, ...(details ? { details } : {}) } },
})
const ok = (body, status = 200) => ({ status, body })
const requireAdmin = () =>
  SUBSCRIPTION_ADMIN ? null : fail(403, 'ADMIN_REQUIRED', '需要系统管理员权限。')

/** 品牌 / 提问 / 竞品创建入口的限额拦截；未开启 SUBSCRIPTION_FIXTURE_LIMIT 或该项上限为 null（不限）时返回 null，与后端守卫一致。 */
export function limitGuard(method, path, body) {
  if (!LIMIT_MODE) return null
  const plan = planByCode(subscription.planCode)
  const limit = (kind, limitValue, label) =>
    limitValue === null
      ? null
      : fail(409, 'PLAN_LIMIT_EXCEEDED', `当前套餐${label}数量已达上限。`, {
          planCode: subscription.planCode,
          limit: kind,
          limitValue,
          currentValue: limitValue,
        })
  const brands = () => limit('brands', plan.limits.maxBrands, '品牌')
  const prompts = () => limit('prompts', plan.limits.maxPrompts, '监控提问')
  const competitors = () => limit('competitors', plan.limits.maxCompetitorsPerBrand, '竞品')
  if (method === 'POST' && path === '/onboarding/brands') return brands()
  if (method === 'POST' && path === '/sites/brand-a/prompts' && body?.enabled !== false)
    return prompts()
  if (method === 'POST' && path === '/sites/brand-a/prompts/import') return prompts()
  if (method === 'POST' && path === '/sites/brand-a/prompts/batch') return prompts()
  if (
    method === 'PATCH' &&
    /^\/sites\/brand-a\/prompts\/[^/]+$/.test(path) &&
    body?.enabled === true
  )
    return prompts()
  if (method === 'POST' && /^\/onboarding\/brands\/[^/]+\/complete$/.test(path))
    return competitors() ?? prompts()
  if (method === 'POST' && /^\/sites\/[^/]+\/competitors$/.test(path)) return competitors()
  return null
}

// ---------- 卡密 ----------

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
const randomBody = () => {
  const bytes = randomBytes(16)
  let out = ''
  for (let i = 0; i < 16; i++) out += ALPHABET[bytes[i] % ALPHABET.length]
  return out
}
const formatCode = (body) => `JG-${body.match(/.{4}/g).join('-')}`
const normalizeBody = (input) => {
  let raw = String(input ?? '')
    .toUpperCase()
    .replace(/[\s-]+/g, '')
  if (raw.startsWith('JG')) raw = raw.slice(2)
  return raw
}
const batches = []
/** codeId → { view, body }；body 只用于把管理员生成的卡密与兑换匹配，不会出现在列表响应。 */
const codes = new Map()
const codeView = (entry) => ({ ...entry.view, status: derivedStatus(entry.view) })
const derivedStatus = (view) =>
  view.status === 'unused' && view.expiresAt && Date.parse(view.expiresAt) <= Date.now()
    ? 'expired'
    : view.status

function seedBatches() {
  if (batches.length) return
  const make = (planCode, months, quantity, expiresAt, note, createdAgoDays, statuses) => {
    const batch = {
      batchId: randomUUID(),
      planCode,
      months,
      quantity,
      expiresAt,
      note,
      createdBy: 'user-admin',
      createdAt: iso(T0 - createdAgoDays * 24 * 3600 * 1000),
    }
    batches.push(batch)
    for (let i = 0; i < quantity; i++) {
      const body = randomBody()
      const status = statuses[i % statuses.length]
      const view = {
        codeId: randomUUID(),
        batchId: batch.batchId,
        codeHint: body.slice(-4),
        planCode,
        months,
        status,
        expiresAt,
        redeemedTenantId: status === 'redeemed' ? TENANT_ID : null,
        redeemedBy: status === 'redeemed' ? USER_ID : null,
        redeemedAt: status === 'redeemed' ? iso(T0 - 2 * 24 * 3600 * 1000) : null,
        revokedAt: status === 'revoked' ? iso(T0 - 24 * 3600 * 1000) : null,
        createdAt: batch.createdAt,
      }
      codes.set(view.codeId, { view, body })
    }
  }
  make('basic', 3, 5, null, '渠道伙伴试用', 9, [
    'unused',
    'redeemed',
    'unused',
    'revoked',
    'unused',
  ])
  make('pro', 12, 3, iso(T0 - 3600 * 1000), '2026 Q3 活动（已过期）', 40, ['unused'])
  make('standard', 6, 60, iso(T0 + 90 * 24 * 3600 * 1000), '分页演示', 1, [
    'unused',
    'unused',
    'redeemed',
  ])
}

function createBatch(body) {
  const plan = planByCode(body?.planCode)
  if (!plan || plan.code === 'free_trial' || !plan.enabled)
    return fail(404, 'PLAN_NOT_FOUND', '套餐不存在或已停用。')
  const months = Number(body.months)
  const quantity = Number(body.quantity)
  if (!Number.isInteger(months) || months < 1 || months > 36)
    return fail(400, 'VALIDATION_FAILED', '月数须为 1–36。')
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > 500)
    return fail(400, 'VALIDATION_FAILED', '数量须为 1–500。')
  const reasonProblem = reasonInvalid(body)
  if (reasonProblem) return reasonProblem
  const expiresAt = body.expiresAt ? new Date(body.expiresAt).toISOString() : null
  const note = typeof body.note === 'string' && body.note.trim() ? body.note.trim() : null
  const batch = {
    batchId: randomUUID(),
    planCode: plan.code,
    months,
    quantity,
    expiresAt,
    note,
    createdBy: 'user-admin',
    createdAt: iso(Date.now()),
  }
  batches.push(batch)
  const plaintext = []
  for (let i = 0; i < quantity; i++) {
    const codeBody = randomBody()
    const view = {
      codeId: randomUUID(),
      batchId: batch.batchId,
      codeHint: codeBody.slice(-4),
      planCode: plan.code,
      months,
      status: 'unused',
      expiresAt,
      redeemedTenantId: null,
      redeemedBy: null,
      redeemedAt: null,
      revokedAt: null,
      createdAt: batch.createdAt,
    }
    codes.set(view.codeId, { view, body: codeBody })
    plaintext.push(formatCode(codeBody))
  }
  seedAudit()
  pushAudit({
    actor: adminActor,
    action: 'plan_code.batch_create',
    targetType: 'plan_code',
    targetId: batch.batchId,
    reason: reasonOf(body),
    after: {
      batchId: batch.batchId,
      planCode: plan.code,
      months,
      quantity,
      expiresAt,
      note: batch.note ?? null,
    },
  })
  return ok({ batch, codes: plaintext }, 201)
}

function listCodes(url) {
  const batchId = url.searchParams.get('batchId') || ''
  const status = url.searchParams.get('status') || ''
  const planCode = url.searchParams.get('planCode') || ''
  const limitRaw = Number(url.searchParams.get('limit') || 50)
  if (!Number.isInteger(limitRaw) || limitRaw < 1 || limitRaw > 100)
    return fail(400, 'VALIDATION_FAILED', 'limit 范围 1–100。')
  const cursor = url.searchParams.get('cursor')
  const offset = cursor ? Number(cursor) : 0
  if (cursor && (!Number.isInteger(offset) || offset < 0))
    return fail(400, 'INVALID_CURSOR', '游标无效。')
  const items = [...codes.values()]
    .map(codeView)
    .filter(
      (item) =>
        (!batchId || item.batchId === batchId) &&
        (!status || item.status === status) &&
        (!planCode || item.planCode === planCode),
    )
    .sort(
      (a, b) =>
        Date.parse(b.createdAt) - Date.parse(a.createdAt) || a.codeHint.localeCompare(b.codeHint),
    )
  const page = items.slice(offset, offset + limitRaw)
  return ok({
    items: page,
    nextCursor: offset + limitRaw < items.length ? String(offset + limitRaw) : null,
  })
}

function revoke(codeId, body) {
  const entry = codes.get(codeId)
  if (!entry) return fail(404, 'PLAN_CODE_INVALID', '卡密不存在。')
  const status = derivedStatus(entry.view)
  if (status === 'redeemed') return fail(409, 'PLAN_CODE_USED', '卡密已兑换，不能作废。')
  if (status === 'revoked') return ok(codeView(entry))
  const reasonProblem = reasonInvalid(body)
  if (reasonProblem) return reasonProblem
  entry.view.status = 'revoked'
  entry.view.revokedAt = iso(Date.now())
  seedAudit()
  pushAudit({
    actor: adminActor,
    action: 'plan_code.revoke',
    targetType: 'plan_code',
    targetId: codeId,
    reason: reasonOf(body),
    before: { status: 'unused', planCode: entry.view.planCode, batchId: entry.view.batchId },
    after: { status: 'revoked' },
  })
  return ok(codeView(entry))
}

// ---------- 后台审计日志（GET /admin/audit-logs，契约见 Jogeoai.Api/docx/admin-audit-log.md） ----------
// 内存实现：seq 倒序，游标 = base64url("v1:{seq}")，多取一条判断下一页；筛选 AND，from 含 / to 不含。
// 夹具账号的用户 ID 是 user-qa（非 GUID），所以 actorUserId 额外放行这一个值；其余仍按 GUID 校验。

const GUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const AUDIT_TARGET_TYPES = [
  'user',
  'tenant',
  'site',
  'credit',
  'subscription',
  'feature_flag',
  'impersonation',
  'plan',
  'plan_code',
  'system_alert',
]
const aid = (n) => `a0000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const AUDIT_ACTORS = [
  { userId: aid(1), displayName: '王芳', email: 'wangfang@example.test' },
  { userId: aid(2), displayName: null, email: 'ops@example.test' },
  { userId: aid(3), displayName: null, email: null }, // 已删除的用户
  { userId: USER_ID, displayName: '夹具管理员', email: 'qa@example.test' },
]
const AUDIT_TENANTS = [
  { tenantId: aid(101), tenantName: '示例科技' },
  { tenantId: aid(102), tenantName: null }, // 租户已删除
]
const auditRows = []
let auditSeq = 0
function pushAudit(row) {
  auditSeq += 1
  auditRows.push({
    seq: auditSeq,
    view: {
      id: randomUUID(),
      occurredAt: iso(row.at ?? Date.now()),
      actor: row.actor,
      action: row.action,
      targetType: row.targetType,
      targetId: row.targetId,
      tenantId: row.tenant?.tenantId ?? null,
      tenantName: row.tenant?.tenantName ?? null,
      reason: row.reason ?? null,
      clientIp: row.clientIp ?? '203.0.113.7',
      userAgent:
        row.userAgent ?? 'Mozilla/5.0 (Macintosh) AppleWebKit/537.36 Chrome/131.0 Safari/537.36',
      before: row.before ?? null,
      after: row.after ?? null,
    },
  })
}
// 摘要字段与后端白名单一致（docx/admin-audit-log.md）；只有指派订阅与发积分带租户，其余为全局操作。
const AUDIT_SEEDS = [
  {
    action: 'plan_code.batch_create',
    targetType: 'plan_code',
    after: (i, id) => ({
      batchId: id,
      planCode: 'basic',
      months: 3,
      quantity: 5 + (i % 4),
      expiresAt: null,
      note: i % 2 ? '渠道伙伴' : null,
    }),
    reason: '渠道伙伴试用',
  },
  {
    action: 'plan_code.revoke',
    targetType: 'plan_code',
    before: () => ({ status: 'unused', planCode: 'basic', batchId: randomUUID() }),
    after: () => ({ status: 'revoked' }),
    reason: '',
  },
  {
    action: 'subscription.assign',
    targetType: 'subscription',
    tenant: true,
    before: () => ({
      planCode: 'free_trial',
      effectivePlanCode: 'free_trial',
      source: 'registration',
      startedAt: '2026-11-01T02:00:00Z',
      expiresAt: null,
      periodIndex: 0,
      periodStartedAt: null,
      periodEndsAt: null,
    }),
    after: () => ({
      planCode: 'pro',
      effectivePlanCode: 'pro',
      source: 'admin',
      startedAt: '2026-12-01T02:00:00Z',
      expiresAt: '2027-06-01T02:00:00Z',
      periodIndex: 1,
      periodStartedAt: '2026-12-01T02:00:00Z',
      periodEndsAt: '2027-01-01T02:00:00Z',
    }),
    reason: '合同补录',
  },
  {
    action: 'plan.update',
    targetType: 'plan',
    before: () => ({ monthlyCredits: 1000 }),
    after: (i) => ({ monthlyCredits: 1000 + 500 * (1 + (i % 3)) }),
    reason: '',
  },
  {
    action: 'credit.grant',
    targetType: 'credit',
    tenant: true,
    before: () => ({ availableCredits: 1200 }),
    after: (i, id) => ({
      ledgerEntryId: id,
      amount: 100 * (1 + (i % 5)),
      balanceAfter: 1200 + 100 * (1 + (i % 5)),
      externalReference: `ops-${1000 + i}`,
    }),
    reason: '活动补偿',
  },
  {
    action: 'feature_flag.model_visibility.set',
    targetType: 'feature_flag',
    before: () => ({ enabled: true }),
    after: () => ({ enabled: false }),
    reason: '',
  },
  {
    action: 'feature_flag.collection_channel.set',
    targetType: 'feature_flag',
    before: () => ({ enabled: false }),
    after: () => ({ enabled: true }),
    reason: '',
  },
  {
    action: 'collection_route.set',
    targetType: 'feature_flag',
    before: () => ({ primaryChannel: 'app', backupChannel: 'web', trial: true, version: 1 }),
    after: () => ({ primaryChannel: 'web', backupChannel: 'app', trial: false, version: 2 }),
    reason: '',
  },
  {
    action: 'collection_route_settings.set',
    targetType: 'feature_flag',
    before: () => ({ switchAfterHours: 6, version: 1 }),
    after: () => ({ switchAfterHours: 4, version: 2 }),
    reason: '',
  },
  {
    action: 'user.disable',
    targetType: 'user',
    tenant: true,
    before: () => ({ status: 'active' }),
    after: () => ({ status: 'disabled' }),
    reason: '未知动作码演示',
  },
]
function seedAudit() {
  if (auditRows.length) return
  const base = Date.now() - 20 * 24 * 3600 * 1000
  for (let i = 0; i < 60; i++) {
    const seed = AUDIT_SEEDS[i % AUDIT_SEEDS.length]
    const tenant = seed.tenant ? AUDIT_TENANTS[i % AUDIT_TENANTS.length] : null
    const targetId =
      seed.targetType === 'plan_code' || seed.targetType === 'credit'
        ? randomUUID()
        : seed.targetType === 'feature_flag'
          ? ['doubao', 'kimi', 'app', 'api'][i % 4]
          : seed.targetType === 'plan'
            ? 'pro'
            : seed.targetType === 'subscription'
              ? tenant.tenantId
              : aid(200 + i)
    pushAudit({
      at: base + i * 8 * 3600 * 1000 + (i % 7) * 61000,
      actor: AUDIT_ACTORS[i % AUDIT_ACTORS.length],
      action: seed.action,
      targetType: seed.targetType,
      targetId,
      tenant,
      reason: i % 3 === 0 ? seed.reason || null : seed.reason && i % 3 === 1 ? seed.reason : null,
      clientIp: i % 11 === 0 ? null : `203.0.113.${(i % 200) + 1}`,
      userAgent: i % 11 === 0 ? null : undefined,
      before: seed.before?.(i, targetId),
      after: seed.after?.(i, targetId),
    })
  }
}

const base64Url = (text) => Buffer.from(text, 'utf8').toString('base64url')
function decodeCursor(cursor) {
  try {
    if (!/^[A-Za-z0-9_-]+$/.test(cursor)) return null
    const text = Buffer.from(cursor, 'base64url').toString('utf8')
    const match = /^v1:(\d{1,15})$/.exec(text)
    return match ? Number(match[1]) : null
  } catch {
    return null
  }
}
const ISO_WITH_ZONE = /^\d{4}-\d{2}-\d{2}[Tt ]\d{2}:\d{2}(:\d{2}(\.\d+)?)?([Zz]|[+-]\d{2}:\d{2})$/
const parseZoned = (text) => (ISO_WITH_ZONE.test(text) ? Date.parse(text.replace(' ', 'T')) : NaN)
const badRequest = (message) => ({
  status: 400,
  body: {
    type: 'https://tools.ietf.org/html/rfc9110#section-15.5.1',
    title: 'One or more validation errors occurred.',
    status: 400,
    errors: { _: [message] },
  },
})

function listAudit(url) {
  if (env.AUDIT_FIXTURE_UNMIGRATED === '1')
    return fail(503, 'ADMIN_AUDIT_SCHEMA_NOT_MIGRATED', '后台审计表尚未迁移（缺少 072）。')
  const q = url.searchParams
  // 框架模型绑定：非法 GUID / 非整数 limit 返回默认 400 ProblemDetails。
  for (const key of ['actorUserId', 'tenantId']) {
    const value = q.get(key)
    if (value && !GUID_RE.test(value) && !(key === 'actorUserId' && value === USER_ID))
      return badRequest(`The value '${value}' is not valid.`)
  }
  const limitText = q.get('limit')
  if (limitText && !/^-?\d+$/.test(limitText)) return badRequest('limit 必须是整数。')
  const limit = limitText ? Number(limitText) : 50
  if (limit < 1 || limit > 100) return fail(400, 'INVALID_LIMIT', 'limit 范围 1–100。')
  const targetType = q.get('targetType') || ''
  const targetId = q.get('targetId') || ''
  if ((targetType && !AUDIT_TARGET_TYPES.includes(targetType)) || (targetId && !targetType))
    return fail(
      400,
      'INVALID_TARGET_TYPE',
      '目标类型无效，或 targetId 需要与 targetType 一起使用。',
    )
  const fromText = q.get('from'),
    toText = q.get('to')
  const from = fromText ? parseZoned(fromText) : null
  const to = toText ? parseZoned(toText) : null
  if (
    (fromText && Number.isNaN(from)) ||
    (toText && Number.isNaN(to)) ||
    (from !== null && to !== null && from >= to)
  )
    return fail(400, 'INVALID_TIME_RANGE', '时间区间无效：需带时区的 ISO 8601，且 from 早于 to。')
  const cursorText = q.get('cursor')
  let before = Infinity
  if (cursorText) {
    const seq = decodeCursor(cursorText)
    if (seq === null) return fail(400, 'INVALID_CURSOR', '游标无效。')
    before = seq
  }
  const action = q.get('action') || '',
    actor = q.get('actorUserId') || '',
    tenant = q.get('tenantId') || ''
  const rows = auditRows
    .filter(({ seq, view }) => {
      const time = Date.parse(view.occurredAt)
      return (
        seq < before &&
        (!action || view.action === action) &&
        (!actor || view.actor.userId.toLowerCase() === actor.toLowerCase()) &&
        (!tenant || view.tenantId?.toLowerCase() === tenant.toLowerCase()) &&
        (!targetType || view.targetType === targetType) &&
        (!targetId || view.targetId === targetId) &&
        (from === null || time >= from) &&
        (to === null || time < to)
      )
    })
    .sort((a, b) => b.seq - a.seq)
  const page = rows.slice(0, limit)
  return ok({
    items: page.map((row) => row.view),
    nextCursor: rows.length > limit ? base64Url(`v1:${page[page.length - 1].seq}`) : null,
  })
}

const reasonOf = (body) =>
  typeof body?.reason === 'string' && body.reason.trim() ? body.reason.trim() : null
const reasonInvalid = (body) =>
  typeof body?.reason === 'string' && [...body.reason.trim()].length > 500
    ? fail(400, 'INVALID_REASON', '原因最多 500 字符。')
    : null
const adminActor = AUDIT_ACTORS[3]

/**
 * 供其他夹具追加一条审计记录（例如只读视角夹具的 impersonation.view_start / view_end），审计日志页能直接看到。
 * 操作人默认是夹具管理员；`tenant` 为 { tenantId, tenantName }，没有时为全局操作。
 */
export function appendAuditRecord({
  action,
  targetType,
  targetId,
  tenant = null,
  reason = null,
  before = null,
  after = null,
}) {
  seedAudit()
  pushAudit({ actor: adminActor, action, targetType, targetId, tenant, reason, before, after })
}

let redeemFailures = 0
function redeem(body) {
  if (SUBSCRIPTION_ROLE !== 'owner' && SUBSCRIPTION_ROLE !== 'admin')
    return fail(403, 'CONTENT_FORBIDDEN', '仅团队所有者或管理员可兑换卡密。')
  const codeBody = normalizeBody(body?.code)
  if (!codeBody) return fail(400, 'VALIDATION_FAILED', '请输入卡密。')
  if (redeemFailures >= 10)
    return fail(429, 'PLAN_REDEEM_RATE_LIMITED', '尝试次数过多，请稍后再试。')
  const failWith = (status, code, message) => {
    redeemFailures++
    return fail(status, code, message)
  }
  // 管理员生成（或种子）的卡密按批次匹配。
  const seeded = [...codes.values()].find((entry) => entry.body === codeBody)
  if (seeded) {
    const status = derivedStatus(seeded.view)
    if (status === 'redeemed') return failWith(409, 'PLAN_CODE_USED', '该卡密已被使用。')
    if (status === 'revoked') return failWith(409, 'PLAN_CODE_REVOKED', '该卡密已作废。')
    if (status === 'expired') return failWith(409, 'PLAN_CODE_EXPIRED', '该卡密已过期。')
    if (
      subscription.planCode !== 'free_trial' &&
      rank(seeded.view.planCode) < rank(subscription.planCode)
    )
      return fail(409, 'PLAN_DOWNGRADE_NOT_ALLOWED', '卡密套餐低于当前套餐。')
    seeded.view.status = 'redeemed'
    seeded.view.redeemedTenantId = TENANT_ID
    seeded.view.redeemedBy = USER_ID
    seeded.view.redeemedAt = iso(Date.now())
    activate(seeded.view.planCode, Number(seeded.view.months))
    return ok(subscriptionView())
  }
  if (codeBody.endsWith('USED')) return failWith(409, 'PLAN_CODE_USED', '该卡密已被使用。')
  if (codeBody.endsWith('REVOKED')) return failWith(409, 'PLAN_CODE_REVOKED', '该卡密已作废。')
  if (codeBody.endsWith('EXPIRED')) return failWith(409, 'PLAN_CODE_EXPIRED', '该卡密已过期。')
  if (codeBody.endsWith('LOWER'))
    return fail(409, 'PLAN_DOWNGRADE_NOT_ALLOWED', '卡密套餐低于当前套餐。')
  if (codeBody.endsWith('LIMIT'))
    return fail(429, 'PLAN_REDEEM_RATE_LIMITED', '尝试次数过多，请稍后再试。')
  if (codeBody.endsWith('INVALID') || codeBody.length < 8)
    return failWith(404, 'PLAN_CODE_INVALID', '卡密无效。')
  const target = codeBody.startsWith('STAR')
    ? 'starter'
    : codeBody.startsWith('STAN')
      ? 'standard'
      : codeBody.startsWith('PRO')
        ? 'pro'
        : 'basic'
  if (subscription.planCode !== 'free_trial' && rank(target) < rank(subscription.planCode))
    return fail(409, 'PLAN_DOWNGRADE_NOT_ALLOWED', '卡密套餐低于当前套餐。')
  activate(target, 3)
  return ok(subscriptionView())
}

// ---- 邀请好友（ReferralsController，迁移 082）----
const REFERRAL_MODE = env.REFERRAL_FIXTURE
const REFERRAL_REASONS = ['ip_not_new', 'ip_unknown']
const referralItems =
  REFERRAL_MODE === 'empty'
    ? []
    : Array.from({ length: 12 }, (_, index) => ({
        id: `00000000-0000-4000-8000-${String(index + 1).padStart(12, '0')}`,
        inviteeEmail: `${'abcdefghijkl'[index]}***@example.test`,
        registeredAt: new Date(Date.UTC(2026, 11, 14, 8, 0) - index * 3600_000).toISOString(),
        status: index % 3 === 0 ? 'rewarded' : 'not_rewarded',
        reason: index % 3 === 0 ? null : REFERRAL_REASONS[index % REFERRAL_REASONS.length],
        credits: index % 3 === 0 ? 500 : 0,
      }))

function referrals(path, url) {
  if (!['owner', 'admin'].includes(SUBSCRIPTION_ROLE))
    return fail(403, 'CONTENT_FORBIDDEN', '只有团队所有者或管理员可以查看邀请链接。')
  if (REFERRAL_MODE === 'unmigrated')
    return fail(503, 'REFERRAL_SCHEMA_NOT_MIGRATED', '邀请功能尚未启用，请先执行迁移 082。')
  const rewarded = referralItems.filter((item) => item.status === 'rewarded').length
  if (path === '/referrals/me')
    return ok({
      code: 'K7MX3QPA',
      eligible: true,
      ineligibleReason: null,
      rewardCredits: 500,
      rewardedCount: rewarded,
      rewardedCredits: rewarded * 500,
      invitedCount: referralItems.length,
    })
  const limit = Math.min(100, Math.max(1, Number(url.searchParams.get('limit')) || 20))
  const start = Number(url.searchParams.get('cursor') || 0)
  const items = referralItems.slice(start, start + limit)
  return ok({ items, nextCursor: start + limit < referralItems.length ? String(start + limit) : null })
}

const decimalsWithin = (value, digits) => Number(value.toFixed(digits)) === value
/** PUT /admin/plans/{code}：只支持金额与积分；省略的字段不变，pricing 整体替换，校验与 plan.update 审计同后端。 */
function updatePlan(code, body = {}) {
  const invalidReason = reasonInvalid(body)
  if (invalidReason) return invalidReason
  const invalid = (message) => fail(400, 'INVALID_PLAN', message)
  const credits = body.monthlyCredits
  if (credits != null && !(credits >= 0 && credits <= 100_000_000))
    return invalid('积分额度必须在 0–100,000,000。')
  const price = body.pricing?.monthlyPrice
  if (price != null && !(price >= 0 && price <= 1_000_000 && decimalsWithin(price, 2)))
    return invalid('月付价格必须在 0–1,000,000，最多两位小数。')
  for (const discount of [body.pricing?.quarterlyDiscount, body.pricing?.yearlyDiscount])
    if (discount != null && !(discount > 0 && discount <= 1 && decimalsWithin(discount, 3)))
      return invalid('折扣必须大于 0 且不超过 1，最多三位小数。')
  const plan = planByCode(code)
  if (!plan) return fail(404, 'PLAN_NOT_FOUND', '套餐不存在。')
  const fields = () => ({ monthlyCredits: plan.monthlyCredits, ...plan.pricing })
  const before = fields()
  if (credits != null) plan.monthlyCredits = credits
  if (body.pricing)
    plan.pricing = {
      monthlyPrice: price ?? null,
      quarterlyDiscount: body.pricing.quarterlyDiscount ?? null,
      yearlyDiscount: body.pricing.yearlyDiscount ?? null,
    }
  const after = fields()
  const changed = Object.keys(before).filter((key) => before[key] !== after[key])
  const pick = (source) => Object.fromEntries(changed.map((key) => [key, source[key]]))
  if (changed.length)
    pushAudit({
      actor: adminActor,
      action: 'plan.update',
      targetType: 'plan',
      targetId: code,
      reason: reasonOf(body),
      before: pick(before),
      after: pick(after),
    })
  return ok({ ...plan, isCurrent: false })
}

/** 返回 { status, body } 或 null（不属于本夹具的路径）。 */
export function handleSubscription(method, path, url, body) {
  seedBatches()
  if ((path === '/referrals/me' || path === '/referrals/invitations') && method === 'GET')
    return referrals(path, url)
  if (path === '/plans' && method === 'GET') return ok(plansView())
  if (path === '/subscription' && method === 'GET') return ok(subscriptionView())
  if (path === '/subscription/redeem' && method === 'POST') return redeem(body)
  const planPath = /^\/admin\/plans\/([^/]+)$/.exec(path)
  if (planPath && method === 'PUT') return requireAdmin() ?? updatePlan(planPath[1], body)
  if (path === '/admin/plan-codes/batches' && method === 'POST')
    return requireAdmin() ?? createBatch(body)
  if (path === '/admin/plan-codes' && method === 'GET') return requireAdmin() ?? listCodes(url)
  if (path === '/admin/audit-logs' && method === 'GET') {
    seedAudit()
    return requireAdmin() ?? listAudit(url)
  }
  const match = /^\/admin\/plan-codes\/([^/]+)\/revoke$/.exec(path)
  if (match && method === 'POST') return requireAdmin() ?? revoke(match[1], body)
  return null
}
