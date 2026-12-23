// 后台租户管理与品牌目录浏览器冒烟夹具（内存），由 tests/dashboard-smoke-server.mjs 挂载。
// 契约按 Jogeoai.Api 的 AdminTenantsController / AdminSitesController / AdminTenantStore / AdminSiteDirectoryStore 复刻
// （docx/admin-tenant-directory.md）：
//   - 权限先于一切（非管理员 403 ADMIN_REQUIRED）。框架绑定失败是不带错误码的默认 400：查询里的 tenantId 不是 GUID、
//     布尔 / 整数参数格式不对、请求体的 userId 不是 GUID。
//   - 路径里的 {tenantId:guid} / {userId:guid} 是路由约束：不是 GUID 的路径不匹配任何接口（真实后端 404、无错误体），
//     本夹具返回 null 交给冒烟服务器兜底。
//   - 三个写接口的先后：原因 → 取值与参数组合 → 系统租户保护 → 租户是否存在 → 其余 404 / 409；无变化返回 changed=false。
//   - 改成员：成员是否存在 →（改角色）最后一个所有者；（停用）最后一个所有者 → 最后一条可用成员关系，同时吊销该成员在本租户的
//     MCP 令牌；（恢复）已停用的重新占名额、受成员上限约束，「已邀请」的本来就占着名额、不检查上限。
//   - 加入成员：用户是否存在 → 账号是否启用 → 是否已是成员 → 成员上限。
//   - 成员上限：409 PLAN_LIMIT_EXCEEDED 带 error.details { planCode, limit: 'members', limitValue, currentValue }；
//     allowExceedMemberLimit=true 时放行，操作后人数超过上限则 memberLimitExceeded=true。
// 唯一有意偏差：夹具会话的团队 ID 是非 GUID 的 tenant-a、账号 ID 是非 GUID 的 user-qa（与冒烟服务器、用户管理夹具一致），
// 路径、tenantId 查询参数和请求体的 userId 照常接受这两个值。数据为测试夹具，不连接业务库。
//
// 会话团队状态：冻结 tenant-a 后，登录响应与 GET /auth/me 的成员关系返回 tenantStatus=frozen（sessionTenantStatus），
// 冒烟服务器对租户侧的写请求返回 403 TENANT_FROZEN（tenantFreezeGuard，豁免范围与后端 TenantFreezeExempt 一致：
// /admin/**、不在 /admin 下的系统管理员接口（/providers/**、/research/providers/**）、
// /auth/**、3 个预估接口、知识库检索、认领免费体检）。恢复后放行。
// 环境变量（在冒烟服务器进程上设置）：
//   ADMIN_TENANTS_FIXTURE_FROZEN=1   tenant-a 启动即冻结（带一条冻结记录）
//
// 账号全部取自用户管理夹具（tests/admin-users-fixture.mjs 的 adminUserDirectory），所以抽屉里的成员能在用户管理页打开同一个人；
// 成员关系以本夹具为准，写操作不回写用户管理夹具。套餐目录与套餐夹具的 5 个编码、名称相同，区别只有一处：
// 本夹具里专业版的成员上限是「不限」（模拟管理员改过套餐目录）。
//
// 种子共 63 个租户（每页 50，两页）。列表按创建时间倒序，前 12 行依次是下表从上到下的 12 个团队；其后 50 个是填充团队
// （「青禾农业」…「银杏养老」，免费体验版为主，夹杂入门 / 基础 / 标准 / 专业版）；施罗德工业创建得最早，排在第二页末尾，
// 用搜索或成员邮箱 wangfang@example.com 找：
//   Jogeo Web Verification (system)   系统租户（e01a0710-…-71）：没有成员和订阅，1 个主域名为空的品牌；写操作 409 TENANT_PROTECTED
//   Jogeo Free Check (system)         系统租户（e01a0590-…-59）：首页免费体检的内部租户，没有成员、订阅和品牌
//   优联（tenant-a）                   会话团队，基础版 4 / 10 人，App 渠道已开放。qa@example.test 是唯一所有者（降级 / 停用 →
//                                     LAST_TENANT_OWNER）；api-bot@example.com、ops-admin@example.test 只属于这一个团队（停用 →
//                                     LAST_ACTIVE_MEMBERSHIP）；wangfang@example.com 可以停用（吊销 2 个 MCP 令牌）
//   北辰传媒（已冻结）                  已冻结，带冻结时间、原因和操作人；品牌目录里它的品牌带「已冻结」
//   远航贸易（冻结无审计记录）           已冻结，freeze 为空（模拟审计表 072 缺失）
//   启明教育（已到期·已降级）           订阅来源 expiry，免费体验版，到期状态 expired
//   南山医疗（已到期·未降级）           标准版 2 天前到期、尚未降级：按免费体验版显示，品牌 2 / 1、提问 44 / 20、成员 2 / 1 均超限
//   云帆科技（3 天后到期）              基础版，默认 7 天窗口内 expiring；两个所有者（降级其中一个成功，再降另一个 → LAST_TENANT_OWNER）
//   瀚海咨询（20 天后到期）             标准版，默认窗口下 none，expiry=expiring&expiringWithinDays=30 时 expiring
//   星火工作室（成员已满 3/3）          入门版上限 3：所有者 + 正常成员 + 已邀请成员占满；另有一名已停用成员。加入任何人或恢复已停用成员 →
//                                     PLAN_LIMIT_EXCEEDED；声明允许超限后成功，memberLimitExceeded=true，列表显示 4 / 3。
//                                     把已邀请成员改为正常不检查上限
//   武汉中仪                          状态是历史值 suspended：冻结 / 恢复 → TENANT_STATUS_NOT_SWITCHABLE；没有所有者
//   缺迁移 024 演示团队                 加入成员、恢复已停用成员在检查上限时返回 503 SUBSCRIPTION_SCHEMA_NOT_MIGRATED
//   （50 个填充团队）
//   施罗德工业                        专业版、成员不限、39 人，含账号已禁用的成员（disabled@example.com 等）；wangfang@example.com 是唯一
//                                     所有者；订阅事件 12 条、账本 12 条（详情只返回最近 10 条）
// 不在列表里的：旧试用团队（7b000000-0000-4000-8000-000000000004）已删除，详情与写操作 404 TENANT_NOT_FOUND
// （用户管理页里王芳的成员关系指向它）。
// 可加入的启用账号：mail-fail@example.test、reset-superseded@example.test、member01@example.org（等没有进目标团队的账号）；
// disabled@example.com（已禁用）、pending@example.com（待激活）→ USER_NOT_ACTIVE；查不到的邮箱 / 用户 ID → USER_NOT_FOUND。
// 品牌目录 64 个品牌（两页），分布在上述团队和填充团队：已归档、监控 enabled / paused / none、今日 5 个数字有零有非零、
// 近 24 小时失败真假、最近采集时间为空、主域名为空都有；优联名下是「优联科技」（ulinktek.com）和「云巡科技」，
// 与冒烟服务器、团队夹具的 brand-a / brand-b 同名同域名（品牌 ID 在这里是 GUID）。
import { adminUserDirectory } from './admin-users-fixture.mjs'

const SELF_TENANT = 'tenant-a'
const SELF_USER = 'user-qa'
const FREE_CHECK_TENANT = 'e01a0590-0000-4000-8000-000000000059'
const VERIFICATION_TENANT = 'e01a0710-0000-4000-8000-000000000071'
const VERIFICATION_SITE = 'e01a0710-0000-4000-8000-000000000072'
const SYSTEM_TENANTS = new Set([FREE_CHECK_TENANT, VERIFICATION_TENANT])
const TENANT_FROZEN_MESSAGE = '团队已被冻结，暂时无法进行修改，请联系客服'
const ROLES = ['owner', 'admin', 'member', 'viewer']
const MINUTE = 60 * 1000
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR
const MONTH = 30 * DAY
const DEFAULT_LIMIT = 50
const MAX_LIMIT = 100
const MAX_QUERY_LENGTH = 200
const MAX_REASON_LENGTH = 500
const MAX_PLAN_CODE_LENGTH = 32
const MAX_CURSOR_LENGTH = 128
const DEFAULT_EXPIRING_DAYS = 7
const MAX_EXPIRING_DAYS = 90
const MAX_DETAIL_ROWS = 200
const RECENT_LEDGER_ENTRIES = 10
const MAX_EVENTS = 50
const GUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const iso = (ms) => new Date(ms).toISOString()
const ok = (body) => ({ status: 200, body })
const fail = (status, code, message, details) => ({
  status,
  body: { error: { code, message, ...(details ? { details } : {}) } },
})
/** 框架默认的 400（模型绑定失败），不带业务错误码。 */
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
// 与用户管理夹具同一套编号：userGuid(n)、tenantGuid(n) 指向同一个账号 / 团队。
const userGuid = (n) => guid('5a000000', n)
const tenantGuid = (n) => guid('7b000000', n)
const siteGuid = (n) => guid('8c000000', n)
/** member01@example.org … member48@example.org。 */
const memberAccount = (n) => userGuid(99 + n)

// ---------- 套餐目录（编码、名称与 tests/subscription-fixture.mjs 相同） ----------

const features = (geoAgent) => ({
  domainAnalysis: true,
  promptRecommendation: true,
  articleRecommendation: true,
  geoAgent,
})
const plan = (code, name, tagline, sortOrder, limits, credits, display, geoAgent, recommended) => ({
  code,
  name,
  tagline,
  sortOrder,
  limits: {
    maxBrands: limits[0],
    maxMembers: limits[1],
    maxPrompts: limits[2],
    maxCompetitorsPerBrand: limits[3],
  },
  signupCredits: credits[0],
  monthlyCredits: credits[1],
  dailyMonitoringLimit: display[0],
  engineCount: display[1],
  features: features(geoAgent),
  recommended,
  enabled: true,
})
const PLANS = [
  plan(
    'free_trial',
    '免费体验版',
    '新注册默认，体验 GEO 核心能力',
    0,
    [1, 1, 20, 2],
    [500, 0],
    [1, 3],
    false,
    false,
  ),
  plan(
    'starter',
    '入门版',
    '中小企业 / 个人品牌首次体验 GEO',
    10,
    [1, 3, 100, 2],
    [0, 6400],
    [1, 3],
    false,
    false,
  ),
  plan(
    'basic',
    '基础版',
    '渠道伙伴、代运营机构和多品牌团队',
    20,
    [3, 10, null, 3],
    [0, 42000],
    [3, 6],
    false,
    true,
  ),
  plan(
    'standard',
    '标准版',
    '成长型企业建设品牌 AEO 全链路',
    30,
    [3, 10, null, 5],
    [0, 350000],
    [3, 6],
    true,
    false,
  ),
  // 成员上限为「不限」：模拟管理员改过套餐目录，用来展示成员不限的团队。
  plan(
    'pro',
    '专业版',
    '大型企业和集团客户全维度 AI 营销',
    40,
    [20, null, null, 10],
    [0, 1250000],
    [3, 6],
    true,
    false,
  ),
]
const planByCode = (code) => PLANS.find((item) => item.code === code)

// ---------- 状态 ----------

/** @type {Map<string, any>} */
const tenants = new Map()
/** @type {any[]} */
const brands = []
let seeded = false
let eventSeq = 0
let ledgerSeq = 0
let siteSeq = 0

/** 用户管理夹具里的账号（实时状态）：userId → { userId, email, displayName, status }。 */
const accounts = () => new Map(adminUserDirectory().map((item) => [item.userId, item]))

const member = (userId, role, status, joinedAt, mcpTokens = 0) => ({
  userId,
  role,
  status,
  joinedAt,
  mcpTokens,
})
const event = (now, type, ago, fields = {}) => ({
  eventId: guid('ae000000', ++eventSeq),
  type,
  fromPlanCode: fields.from ?? null,
  toPlanCode: fields.to ?? null,
  creditsGranted: fields.granted ?? null,
  creditsExpired: fields.expired ?? null,
  periodIndex: fields.period ?? null,
  planCodeId: fields.code ?? null,
  actorUserId: fields.actor ?? null,
  reason: fields.reason ?? null,
  createdAt: now - ago,
})
/**
 * 账本记录（新的在前）：数额带符号（预占为负、结算为 0），balanceAfter 从当前可用余额往回推。
 * 种子只列出一部分流水（周期内的大量预占没有逐条写），往回推到某条入账时可能不够：记账后余额不会为负，
 * 也不会小于这一条入账的数额，不够时从这一条重新起算（相当于它和比它新的那一条之间有没列出的支出）。
 */
function ledger(now, available, specs) {
  let balance = available
  return specs.map(([entryType, amount, reason, ago]) => {
    balance = Math.max(balance, amount, 0)
    const entry = {
      id: guid('bf000000', ++ledgerSeq),
      entryType,
      amount,
      balanceAfter: balance,
      reason,
      createdAt: now - ago,
    }
    balance -= amount
    return entry
  })
}

/** 没有单独写事件的团队：注册事件，付费套餐再加一条开通事件。 */
function defaultEvents(now, spec) {
  if (!spec.plan) return []
  const registration = event(now, 'registration', spec.createdAgo, {
    to: 'free_trial',
    granted: 500,
  })
  if (spec.plan.code === 'free_trial') return [registration]
  const assigned = spec.plan.source === 'admin'
  return [
    event(now, assigned ? 'admin_assign' : 'redeem', spec.plan.startedAgo ?? spec.createdAgo, {
      from: 'free_trial',
      to: spec.plan.code,
      granted: planByCode(spec.plan.code).monthlyCredits,
      period: 1,
      actor: assigned ? userGuid(1) : null,
    }),
    registration,
  ]
}

function addTenant(now, spec) {
  const createdAt = now - spec.createdAgo
  const subscription = spec.plan
    ? {
        subscriptionId: guid('9d000000', tenants.size + 1),
        planCode: spec.plan.code,
        source: spec.plan.source ?? (spec.plan.code === 'free_trial' ? 'registration' : 'redeem'),
        startedAt: now - (spec.plan.startedAgo ?? spec.createdAgo),
        expiresAt: spec.plan.expiresIn === undefined ? null : now + spec.plan.expiresIn,
        periodIndex: spec.plan.period ?? (spec.plan.code === 'free_trial' ? 0 : 1),
        periodUsed: spec.plan.used ?? 0,
      }
    : null
  const credits = {
    available: spec.credits?.[0] ?? 0,
    reserved: spec.credits?.[1] ?? 0,
    lifetimeGranted: spec.credits?.[2] ?? 0,
    lifetimeCaptured: spec.credits?.[3] ?? 0,
  }
  const tenant = {
    tenantId: spec.tenantId,
    name: spec.name,
    status: spec.status ?? 'active',
    isSystem: SYSTEM_TENANTS.has(spec.tenantId),
    createdAt,
    updatedAt: now - (spec.updatedAgo ?? Math.min(spec.createdAgo, 2 * DAY)),
    freeze: spec.freeze ?? null,
    subscription,
    credits,
    ledger: ledger(now, credits.available, spec.ledger ?? []),
    events: spec.events ?? defaultEvents(now, spec),
    members: (spec.members ?? []).map(([userId, role, status, joinedAfter, mcpTokens]) =>
      member(userId, role, status, createdAt + (joinedAfter ?? 0), mcpTokens ?? 0),
    ),
    checksLast7Days: spec.checks ?? 0,
    appChannelOpen: spec.app ?? false,
    missing024: spec.missing024 ?? false,
  }
  tenants.set(tenant.tenantId, tenant)
  return tenant
}

/** today：[完成, 排队中, 执行中, 失败, 未采集]。 */
function addBrand(now, tenantId, spec) {
  const today = spec.today ?? [0, 0, 0, 0, 0]
  brands.push({
    siteId: spec.siteId ?? siteGuid(++siteSeq),
    tenantId,
    name: spec.name,
    host: spec.host ?? null,
    status: spec.status ?? 'active',
    createdAt: now - spec.createdAgo,
    activePrompts: spec.prompts ?? 0,
    enabledTargets: spec.targets ?? 0,
    monitoringState: spec.monitoring ?? 'none',
    lastCollectedAt: spec.lastAgo === undefined ? null : now - spec.lastAgo,
    today: {
      completed: today[0],
      queued: today[1],
      running: today[2],
      failed: today[3],
      notCollected: today[4],
    },
    hasFailure24h: spec.failure ?? today[3] + today[4] > 0,
    competitors: spec.competitors ?? 0,
  })
}

const FILLER_NAMES = [
  '青禾农业',
  '东岳机械',
  '蓝湾酒店',
  '明道律所',
  '合众物流',
  '锦程旅游',
  '华芯半导体',
  '德信建材',
  '沐阳家居',
  '天衡仪器',
  '聚力新能源',
  '橙果教育',
  '景行设计',
  '安澜保险经纪',
  '博远图书',
  '瑞康药业',
  '星图地理',
  '长风汽配',
  '禾木餐饮',
  '云栖数据',
  '海石化工',
  '金穗食品',
  '凌云航空服务',
  '千寻珠宝',
  '正泰模具',
  '和光照明',
  '雅集文创',
  '启航留学',
  '恒泰物业',
  '极光摄影',
  '百川水务',
  '山海户外',
  '优品电商',
  '同舟人力',
  '紫藤花艺',
  '北极星玩具',
  '嘉禾影业',
  '鼎盛钢构',
  '清源环保',
  '知行培训',
  '万象广告',
  '乐活健身',
  '晨星母婴',
  '巨浪体育',
  '方圆认证',
  '天工纺织',
  '微光科技',
  '四季茶业',
  '远东船务',
  '银杏养老',
]

function seedScenarioTenants(now) {
  const admin = userGuid(1) // ops-admin@example.test
  addTenant(now, {
    tenantId: VERIFICATION_TENANT,
    name: 'Jogeo Web Verification (system)',
    createdAgo: 1 * DAY + 3 * HOUR,
    checks: 41,
  })
  addTenant(now, {
    tenantId: FREE_CHECK_TENANT,
    name: 'Jogeo Free Check (system)',
    createdAgo: 25 * DAY,
    credits: [99998760, 40, 100000000, 1200],
    ledger: [
      ['reserve', -40, null, 20 * MINUTE],
      ['capture', 0, null, 3 * HOUR],
      ['reserve', -40, null, 3 * HOUR + 5 * MINUTE],
      ['grant', 100000000, '免费体检专用额度', 25 * DAY],
    ],
    checks: 36,
  })
  // 会话团队：成员来自用户管理夹具（qa 所有者、ops-admin 管理员、王芳与 api-bot 成员）。
  addTenant(now, {
    tenantId: SELF_TENANT,
    name: '优联',
    createdAgo: 70 * DAY + HOUR,
    plan: { code: 'basic', startedAgo: 40 * DAY, expiresIn: 140 * DAY, period: 2, used: 5120 },
    credits: [36880, 240, 84500, 47380],
    ledger: [
      ['reserve', -120, null, 35 * MINUTE],
      ['capture', 0, null, 2 * HOUR],
      ['release', 16, '采集失败退回', 2 * HOUR + 4 * MINUTE],
      ['reserve', -120, null, 3 * HOUR],
      ['reserve', -30, '文章生成预占', 26 * HOUR],
      ['grant', 42000, '基础版第 2 期额度', 10 * DAY],
      ['expire', -1310, '周期清零', 10 * DAY],
      ['grant', 42000, '基础版第 1 期额度', 40 * DAY],
      ['grant', 500, '新用户注册赠送', 70 * DAY + HOUR],
    ],
    events: [
      event(now, 'period_rollover', 10 * DAY, { granted: 42000, expired: 1310, period: 2 }),
      event(now, 'redeem', 40 * DAY, {
        from: 'free_trial',
        to: 'basic',
        granted: 42000,
        period: 1,
        code: guid('c1000000', 1),
        actor: SELF_USER,
      }),
      event(now, 'registration', 70 * DAY + HOUR, { to: 'free_trial', granted: 500 }),
    ],
    checks: 318,
    app: true,
  })
  addTenant(now, {
    tenantId: tenantGuid(11),
    name: '北辰传媒（已冻结）',
    status: 'frozen',
    createdAgo: 74 * DAY,
    updatedAgo: 3 * DAY,
    freeze: {
      frozenAt: now - 3 * DAY,
      reason: '连续两期未付款，按合同约定暂停服务',
      actorUserId: admin,
    },
    plan: { code: 'basic', source: 'admin', startedAgo: 50 * DAY, expiresIn: 70 * DAY, period: 2 },
    credits: [18200, 0, 84500, 66300],
    ledger: [
      ['capture', 0, null, 3 * DAY + 2 * HOUR],
      ['reserve', -96, null, 3 * DAY + 3 * HOUR],
      ['grant', 42000, '基础版第 2 期额度', 20 * DAY],
    ],
    events: [
      event(now, 'period_rollover', 20 * DAY, { granted: 42000, expired: 0, period: 2 }),
      event(now, 'admin_assign', 50 * DAY, {
        from: 'free_trial',
        to: 'basic',
        granted: 42000,
        period: 1,
        actor: admin,
        reason: '线下签约',
      }),
      event(now, 'registration', 74 * DAY, { to: 'free_trial', granted: 500 }),
    ],
    members: [
      [memberAccount(1), 'owner', 'active', 0, 1],
      [userGuid(4), 'admin', 'active', 2 * DAY],
      [memberAccount(5), 'member', 'active', 5 * DAY],
    ],
    checks: 212,
    app: true,
  })
  addTenant(now, {
    tenantId: tenantGuid(12),
    name: '远航贸易（冻结无审计记录）',
    status: 'frozen',
    createdAgo: 76 * DAY,
    updatedAgo: 15 * DAY,
    plan: { code: 'starter', startedAgo: 60 * DAY, expiresIn: 120 * DAY, period: 2 },
    credits: [5310, 0, 13300, 7990],
    events: [
      event(now, 'redeem', 60 * DAY, {
        from: 'free_trial',
        to: 'starter',
        granted: 6400,
        period: 1,
        code: guid('c1000000', 2),
        actor: memberAccount(9),
      }),
      event(now, 'registration', 76 * DAY, { to: 'free_trial', granted: 500 }),
    ],
    members: [[memberAccount(9), 'owner', 'active', 0]],
  })
  addTenant(now, {
    tenantId: tenantGuid(13),
    name: '启明教育（已到期·已降级）',
    createdAgo: 78 * DAY,
    plan: { code: 'free_trial', source: 'expiry', startedAgo: 6 * DAY },
    credits: [0, 0, 6900, 5480],
    ledger: [
      ['expire', -1420, '套餐到期清零', 6 * DAY],
      ['capture', 0, null, 7 * DAY],
      ['reserve', -45, null, 7 * DAY + HOUR],
    ],
    events: [
      event(now, 'expire_downgrade', 6 * DAY, { from: 'starter', to: 'free_trial', expired: 1420 }),
      event(now, 'redeem', 36 * DAY, {
        from: 'free_trial',
        to: 'starter',
        granted: 6400,
        period: 1,
        code: guid('c1000000', 3),
        actor: memberAccount(13),
      }),
      event(now, 'registration', 78 * DAY, { to: 'free_trial', granted: 500 }),
    ],
    members: [[memberAccount(13), 'owner', 'active', 0]],
    checks: 60,
  })
  addTenant(now, {
    tenantId: tenantGuid(14),
    name: '南山医疗（已到期·未降级）',
    createdAgo: 80 * DAY,
    plan: {
      code: 'standard',
      source: 'admin',
      startedAgo: 62 * DAY,
      expiresIn: -2 * DAY,
      period: 2,
    },
    credits: [211400, 360, 700500, 488740],
    events: [
      event(now, 'period_rollover', 32 * DAY, { granted: 350000, expired: 9800, period: 2 }),
      event(now, 'admin_assign', 62 * DAY, {
        from: 'free_trial',
        to: 'standard',
        granted: 350000,
        period: 1,
        actor: admin,
        reason: '两个月试用合同',
      }),
      event(now, 'registration', 80 * DAY, { to: 'free_trial', granted: 500 }),
    ],
    members: [
      [memberAccount(21), 'owner', 'active', 0],
      [memberAccount(25), 'member', 'active', 3 * DAY],
    ],
    checks: 540,
  })
  addTenant(now, {
    tenantId: tenantGuid(15),
    name: '云帆科技（3 天后到期）',
    createdAgo: 82 * DAY,
    plan: { code: 'basic', startedAgo: 57 * DAY, expiresIn: 3 * DAY, period: 2, used: 30100 },
    credits: [11900, 0, 84500, 60100],
    members: [
      [memberAccount(29), 'owner', 'active', 0],
      [memberAccount(33), 'owner', 'active', DAY],
      [memberAccount(37), 'member', 'active', 4 * DAY, 1],
    ],
    checks: 402,
    app: true,
  })
  addTenant(now, {
    tenantId: tenantGuid(16),
    name: '瀚海咨询（20 天后到期）',
    createdAgo: 84 * DAY,
    plan: {
      code: 'standard',
      source: 'admin',
      startedAgo: 40 * DAY,
      expiresIn: 20 * DAY,
      period: 2,
    },
    credits: [302750, 1200, 700500, 396550],
    members: [[memberAccount(41), 'owner', 'active', 0]],
    checks: 236,
  })
  addTenant(now, {
    tenantId: tenantGuid(17),
    name: '星火工作室（成员已满 3/3）',
    createdAgo: 86 * DAY,
    plan: { code: 'starter', startedAgo: 20 * DAY, expiresIn: 160 * DAY, period: 1, used: 1840 },
    credits: [4560, 440, 6900, 1900],
    members: [
      [memberAccount(45), 'owner', 'active', 0],
      [memberAccount(2), 'member', 'active', DAY, 2],
      [memberAccount(3), 'member', 'invited', 2 * DAY],
      [memberAccount(4), 'viewer', 'suspended', 3 * DAY],
    ],
    checks: 132,
  })
  // 历史状态值：成员（王芳，只读、已停用）来自用户管理夹具，没有所有者。
  addTenant(now, {
    tenantId: tenantGuid(3),
    name: '武汉中仪',
    status: 'suspended',
    createdAgo: 87 * DAY,
    updatedAgo: 40 * DAY,
    plan: { code: 'free_trial' },
    credits: [72, 0, 500, 428],
  })
  addTenant(now, {
    tenantId: tenantGuid(19),
    name: '缺迁移 024 演示团队',
    createdAgo: 88 * DAY,
    plan: { code: 'free_trial' },
    credits: [305, 0, 500, 195],
    members: [
      [memberAccount(7), 'owner', 'active', 0],
      [memberAccount(8), 'member', 'suspended', 2 * DAY],
    ],
    checks: 18,
    missing024: true,
  })
  // 成员不限的大团队：39 名成员全部来自用户管理夹具（王芳是唯一所有者）；创建得早，排在第二页。
  const rollovers = [20, 50, 80, 110, 140, 170].map((days, index) =>
    event(now, 'period_rollover', days * DAY, {
      granted: 1250000,
      expired: 40000 + index * 3500,
      period: 7 - index,
    }),
  )
  addTenant(now, {
    tenantId: tenantGuid(2),
    name: '施罗德工业',
    createdAgo: 300 * DAY,
    plan: {
      code: 'pro',
      source: 'admin',
      startedAgo: 200 * DAY,
      expiresIn: 165 * DAY,
      period: 7,
      used: 386000,
    },
    credits: [861200, 2800, 9125500, 7986900],
    ledger: [
      ['reserve', -640, null, 12 * MINUTE],
      ['capture', 0, null, 50 * MINUTE],
      ['release', 80, '采集失败退回', 55 * MINUTE],
      ['reserve', -640, null, 2 * HOUR],
      ['reversal', 320, '重复结算冲正', 9 * HOUR],
      ['capture', 0, null, 26 * HOUR],
      ['reserve', -2160, '文章生成预占', 27 * HOUR],
      ['grant', 20000, '活动补偿', 6 * DAY],
      ['grant', 1250000, '专业版第 7 期额度', 20 * DAY],
      ['expire', -40000, '周期清零', 20 * DAY],
      ['capture', 0, null, 21 * DAY],
      ['reserve', -640, null, 21 * DAY + HOUR],
    ],
    events: [
      event(now, 'plan_updated', 8 * DAY, { actor: admin, reason: '专业版成员上限调整为不限' }),
      ...rollovers,
      event(now, 'admin_assign', 200 * DAY, {
        from: 'basic',
        to: 'pro',
        granted: 1250000,
        period: 1,
        actor: admin,
        reason: '年度合同升级',
      }),
      event(now, 'period_rollover', 230 * DAY, { granted: 42000, expired: 2600, period: 3 }),
      event(now, 'period_rollover', 260 * DAY, { granted: 42000, expired: 800, period: 2 }),
      event(now, 'redeem', 290 * DAY, {
        from: 'free_trial',
        to: 'basic',
        granted: 42000,
        period: 1,
        code: guid('c1000000', 4),
        actor: userGuid(3),
      }),
      event(now, 'registration', 300 * DAY, { to: 'free_trial', granted: 500 }),
    ],
    checks: 2946,
  })
}

function seedScenarioBrands(now) {
  addBrand(now, VERIFICATION_TENANT, {
    siteId: VERIFICATION_SITE,
    name: '网页采集验证（系统）',
    createdAgo: 1 * DAY + 3 * HOUR,
    prompts: 1,
    lastAgo: 3 * HOUR,
    today: [4, 1, 0, 1, 0],
  })
  addBrand(now, SELF_TENANT, {
    name: '优联科技',
    host: 'ulinktek.com',
    createdAgo: 70 * DAY,
    prompts: 7,
    targets: 6,
    monitoring: 'enabled',
    lastAgo: 35 * MINUTE,
    today: [38, 4, 2, 1, 0],
    competitors: 2,
  })
  addBrand(now, SELF_TENANT, {
    name: '云巡科技',
    host: 'yunxun-tech.com',
    createdAgo: 60 * DAY,
    prompts: 3,
    targets: 1,
  })
  addBrand(now, tenantGuid(11), {
    name: '北辰传媒',
    host: 'beichen-media.example.com',
    createdAgo: 73 * DAY,
    prompts: 12,
    targets: 3,
    monitoring: 'enabled',
    lastAgo: 3 * DAY + 2 * HOUR,
    competitors: 3,
  })
  addBrand(now, tenantGuid(11), {
    name: '北辰短视频',
    host: 'video.beichen-media.example.com',
    createdAgo: 52 * DAY,
    prompts: 8,
    targets: 2,
    monitoring: 'enabled',
    lastAgo: 3 * DAY + 4 * HOUR,
  })
  addBrand(now, tenantGuid(11), {
    name: '北辰公关',
    host: 'pr.beichen-media.example.com',
    status: 'archived',
    createdAgo: 70 * DAY,
    monitoring: 'paused',
    lastAgo: 45 * DAY,
  })
  addBrand(now, tenantGuid(12), {
    name: '远航贸易',
    host: 'yuanhang-trade.example.com',
    createdAgo: 75 * DAY,
    prompts: 6,
    targets: 2,
    monitoring: 'enabled',
    lastAgo: 15 * DAY,
  })
  addBrand(now, tenantGuid(13), {
    name: '启明教育',
    host: 'qiming-edu.example.com',
    createdAgo: 77 * DAY,
    prompts: 15,
    targets: 3,
    monitoring: 'enabled',
    lastAgo: 50 * MINUTE,
    today: [10, 0, 0, 2, 0],
    competitors: 1,
  })
  addBrand(now, tenantGuid(14), {
    name: '南山医疗',
    host: 'nanshan-med.example.com',
    createdAgo: 79 * DAY,
    prompts: 30,
    targets: 6,
    monitoring: 'enabled',
    lastAgo: 20 * MINUTE,
    today: [84, 6, 3, 0, 2],
    competitors: 4,
  })
  addBrand(now, tenantGuid(14), {
    name: '南山体检',
    host: 'checkup.nanshan-med.example.com',
    createdAgo: 58 * DAY,
    prompts: 14,
    targets: 4,
    monitoring: 'enabled',
    lastAgo: 25 * MINUTE,
    today: [42, 0, 0, 0, 0],
  })
  addBrand(now, tenantGuid(14), {
    name: '南山旧站',
    host: 'old.nanshan-med.example.com',
    status: 'archived',
    createdAgo: 78 * DAY,
    prompts: 4,
    targets: 1,
    monitoring: 'paused',
    lastAgo: 61 * DAY,
  })
  addBrand(now, tenantGuid(15), {
    name: '云帆科技',
    host: 'yunfan-tech.example.com',
    createdAgo: 81 * DAY,
    prompts: 26,
    targets: 5,
    monitoring: 'enabled',
    lastAgo: 8 * MINUTE,
    today: [60, 10, 4, 0, 0],
    failure: true, // 昨天的失败还在 24 小时内，今天没有失败
    competitors: 3,
  })
  addBrand(now, tenantGuid(15), {
    name: '云帆云服务',
    host: 'cloud.yunfan-tech.example.com',
    createdAgo: 55 * DAY,
    prompts: 9,
    targets: 3,
    monitoring: 'paused',
    lastAgo: 12 * DAY,
  })
  addBrand(now, tenantGuid(15), {
    name: '云帆开发者社区',
    createdAgo: 9 * DAY,
    prompts: 2,
  })
  addBrand(now, tenantGuid(16), {
    name: '瀚海咨询',
    host: 'hanhai-consulting.example.com',
    createdAgo: 83 * DAY,
    prompts: 20,
    targets: 6,
    monitoring: 'enabled',
    lastAgo: 15 * MINUTE,
    today: [55, 0, 5, 1, 1],
    competitors: 5,
  })
  addBrand(now, tenantGuid(16), {
    name: '瀚海研究院',
    host: 'research.hanhai-consulting.example.com',
    createdAgo: 30 * DAY,
    prompts: 5,
    targets: 2,
    monitoring: 'paused',
    lastAgo: 7 * DAY,
  })
  addBrand(now, tenantGuid(17), {
    name: '星火工作室',
    host: 'xinghuo-studio.example.com',
    createdAgo: 85 * DAY,
    prompts: 22,
    targets: 3,
    monitoring: 'enabled',
    lastAgo: 26 * HOUR,
    today: [0, 22, 0, 0, 0],
    competitors: 2,
  })
  addBrand(now, tenantGuid(3), {
    name: '武汉中仪',
    host: 'zhongyi.example.com',
    createdAgo: 86 * DAY,
    prompts: 5,
    targets: 2,
    monitoring: 'paused',
    lastAgo: 40 * DAY,
  })
  addBrand(now, tenantGuid(19), {
    name: '缺迁移演示品牌',
    host: 'no-024.example.com',
    createdAgo: 87 * DAY,
    prompts: 4,
    targets: 1,
    monitoring: 'enabled',
    lastAgo: 2 * HOUR,
    today: [3, 0, 0, 0, 0],
  })
  addBrand(now, tenantGuid(2), {
    name: '施罗德工业',
    host: 'schroeder-ind.example.com',
    createdAgo: 299 * DAY,
    prompts: 42,
    targets: 9,
    monitoring: 'enabled',
    lastAgo: 12 * MINUTE,
    today: [126, 12, 6, 3, 2],
    competitors: 8,
  })
  addBrand(now, tenantGuid(2), {
    name: '施罗德泵阀',
    host: 'pumps.schroeder-ind.example.com',
    createdAgo: 250 * DAY,
    prompts: 18,
    targets: 4,
    monitoring: 'paused',
    lastAgo: 9 * DAY,
    competitors: 4,
  })
  addBrand(now, tenantGuid(2), {
    name: '施罗德海外',
    host: 'schroeder-global.example.com',
    createdAgo: 180 * DAY,
    prompts: 25,
    targets: 6,
    monitoring: 'enabled',
    lastAgo: 40 * MINUTE,
    today: [50, 0, 0, 0, 4],
    competitors: 6,
  })
  addBrand(now, tenantGuid(2), {
    name: '施罗德售后服务',
    createdAgo: 95 * DAY,
  })
  // 已归档的品牌仍可能有活跃提问数（品牌目录不看品牌状态），但不计入租户的提问用量。
  addBrand(now, tenantGuid(2), {
    name: '施罗德旧官网',
    host: 'old.schroeder-ind.example.com',
    status: 'archived',
    createdAgo: 298 * DAY,
    prompts: 6,
    targets: 2,
    monitoring: 'paused',
    lastAgo: 120 * DAY,
  })
}

/**
 * 50 个填充团队（创建时间早于上面的团队）：套餐与 App 渠道按下标轮换；每 4 个里 1 + 1 + 2 + 0 个品牌，
 * 品牌上限为 1 的套餐（免费体验版、入门版）最多 1 个，免得凭空出现超限。
 */
function seedFillers(now) {
  let brandIndex = 0
  FILLER_NAMES.forEach((name, index) => {
    const tenantId = tenantGuid(101 + index)
    const createdAgo = (91 + index * 3) * DAY + index * HOUR
    const code =
      index === 24
        ? 'pro'
        : index % 10 === 9
          ? 'standard'
          : ['free_trial', 'free_trial', 'free_trial', 'starter', 'basic'][index % 5]
    const paid = code !== 'free_trial'
    const quota = planByCode(code).monthlyCredits
    const periods = paid ? Math.min(8, Math.floor((createdAgo - 10 * DAY) / MONTH)) : 0
    const available = paid
      ? quota - ((index * 211) % Math.floor(quota / 2))
      : 500 - ((index * 37) % 400)
    const reserved = index % 7 === 3 ? 12 : 0
    const granted = 500 + quota * periods
    const owner = memberAccount((index % 48) + 1)
    const members = [[owner, 'owner', 'active', 0, index % 9 === 2 ? 1 : 0]]
    if (paid) members.push([memberAccount(((index + 7) % 48) + 1), 'member', 'active', 5 * DAY])
    if (code === 'basic')
      members.push([memberAccount(((index + 19) % 48) + 1), 'admin', 'active', 9 * DAY])
    const events = []
    for (let period = periods; period > 1; period -= 1)
      events.push(
        event(now, 'period_rollover', (periods - period) * MONTH + (index % 20) * DAY, {
          granted: quota,
          expired: (index * 53) % 900,
          period,
        }),
      )
    if (paid)
      events.push(
        event(now, 'redeem', createdAgo - 10 * DAY, {
          from: 'free_trial',
          to: code,
          granted: quota,
          period: 1,
          code: guid('c1000000', 100 + index),
          actor: owner,
        }),
      )
    events.push(event(now, 'registration', createdAgo, { to: 'free_trial', granted: 500 }))
    const brandCount = Math.min([1, 1, 2, 0][index % 4], planByCode(code).limits.maxBrands)
    let checks = 0
    for (let slot = 0; slot < brandCount; slot += 1) {
      const j = brandIndex++
      const state = ['enabled', 'enabled', 'paused', 'enabled', 'none', 'enabled'][j % 6]
      const archived = j % 9 === 4
      const live = state === 'enabled' && !archived
      const today = live
        ? [
            ((j * 7) % 40) + 3,
            j % 4 === 1 ? 5 : 0,
            j % 5 === 2 ? 2 : 0,
            j % 6 === 3 ? 3 : 0,
            j % 8 === 5 ? 1 : 0,
          ]
        : [0, 0, 0, 0, 0]
      checks += today.reduce((sum, value) => sum + value, 0) * 6
      addBrand(now, tenantId, {
        name: slot === 0 ? name : `${name}商城`,
        host:
          j % 10 === 7
            ? undefined
            : `${slot === 0 ? 'www' : 'shop'}.brand${String(index + 1).padStart(2, '0')}.example.com`,
        status: archived ? 'archived' : 'active',
        createdAgo: createdAgo - (slot + 1) * 6 * HOUR,
        prompts: state === 'none' ? j % 3 : (j % 17) + 2,
        targets: state === 'none' ? 0 : (j % 5) + 1,
        monitoring: archived && state === 'enabled' ? 'paused' : state,
        lastAgo: state === 'none' ? undefined : live ? ((j % 50) + 5) * MINUTE : (5 + j) * DAY,
        today,
        failure: today[3] + today[4] > 0 || (live && j % 7 === 3),
        competitors: j % 3,
      })
    }
    addTenant(now, {
      tenantId,
      name,
      createdAgo,
      plan: paid
        ? {
            code,
            startedAgo: createdAgo - 10 * DAY,
            expiresIn: (40 + index * 3) * DAY,
            period: Math.max(1, periods),
            used: quota - available,
          }
        : { code },
      credits: [
        available,
        reserved,
        granted,
        Math.max(0, Math.floor((granted - available - reserved) * 0.9)),
      ],
      ledger: [
        ['capture', 0, null, (index + 2) * HOUR],
        ['reserve', -(24 + (index % 5) * 8), null, (index + 3) * HOUR],
        ['grant', 500, '新用户注册赠送', createdAgo],
      ],
      events,
      members,
      checks,
      app: index % 6 === 0,
    })
  })
}

function seed() {
  if (seeded) return
  seeded = true
  const now = Date.now()
  seedScenarioTenants(now)
  seedScenarioBrands(now)
  seedFillers(now)
  // 用户管理夹具里的成员关系（已删除的「旧试用团队」不在本夹具里，跳过）。
  for (const account of adminUserDirectory())
    for (const item of account.memberships) {
      const tenant = item.tenantDeleted ? undefined : tenants.get(item.tenantId)
      if (tenant)
        tenant.members.push(member(account.userId, item.role, item.memberStatus, item.joinedAt))
    }
  const tokens = (tenantId, userId, count) => {
    tenants.get(tenantId).members.find((item) => item.userId === userId).mcpTokens = count
  }
  tokens(SELF_TENANT, SELF_USER, 1)
  tokens(SELF_TENANT, userGuid(1), 1)
  tokens(SELF_TENANT, userGuid(3), 2)
  tokens(SELF_TENANT, userGuid(10), 3)
  tokens(tenantGuid(2), userGuid(3), 1)
  if (process.env.ADMIN_TENANTS_FIXTURE_FROZEN === '1') {
    const self = tenants.get(SELF_TENANT)
    self.status = 'frozen'
    self.freeze = {
      frozenAt: now - 2 * HOUR,
      reason: '夹具启动即冻结（ADMIN_TENANTS_FIXTURE_FROZEN=1）',
      actorUserId: userGuid(1),
    }
  }
}

// ---------- 口径 ----------

const brandsOf = (tenant) => brands.filter((item) => item.tenantId === tenant.tenantId)
/** 占名额的成员：active 与 invited。 */
const seated = (tenant) =>
  tenant.members.filter((item) => item.status === 'active' || item.status === 'invited').length
/** 生效套餐：付费套餐已到期但尚未降级时按免费体验版。 */
const effectivePlan = (subscription, now) =>
  planByCode(
    subscription.expiresAt !== null && subscription.expiresAt <= now
      ? 'free_trial'
      : subscription.planCode,
  )
/** 到期状态，与到期筛选同一条规则。 */
function expiryState(subscription, now, expiringDays) {
  const paid = subscription.planCode !== 'free_trial'
  const at = subscription.expiresAt
  if (subscription.source === 'expiry' || (paid && at !== null && at <= now)) return 'expired'
  if (paid && at !== null && at > now && at <= now + expiringDays * DAY) return 'expiring'
  return 'none'
}
function usage(tenant, limits) {
  const active = brandsOf(tenant).filter((item) => item.status === 'active')
  return {
    brands: { current: active.length, limit: limits?.maxBrands ?? null },
    prompts: {
      current: active.reduce((sum, item) => sum + item.activePrompts, 0),
      limit: limits?.maxPrompts ?? null,
    },
    members: { current: seated(tenant), limit: limits?.maxMembers ?? null },
  }
}
/** 最早加入的 active owner。 */
function ownerOf(tenant, directory) {
  const owner = tenant.members
    .filter((item) => item.role === 'owner' && item.status === 'active')
    .sort((a, b) => a.joinedAt - b.joinedAt || (a.userId < b.userId ? -1 : 1))[0]
  const account = owner && directory.get(owner.userId)
  return account
    ? { userId: account.userId, email: account.email, displayName: account.displayName }
    : null
}

function tenantRow(tenant, now, expiringDays, directory) {
  const subscription = tenant.subscription
  const current = subscription ? effectivePlan(subscription, now) : null
  return {
    tenantId: tenant.tenantId,
    name: tenant.name,
    status: tenant.status,
    isSystem: tenant.isSystem,
    createdAt: iso(tenant.createdAt),
    owner: ownerOf(tenant, directory),
    plan: current
      ? {
          code: current.code,
          name: current.name,
          expiresAt:
            subscription.expiresAt !== null && subscription.expiresAt > now
              ? iso(subscription.expiresAt)
              : null,
          expiryState: expiryState(subscription, now, expiringDays),
        }
      : null,
    availableCredits: tenant.credits.available,
    reservedCredits: tenant.credits.reserved,
    ...usage(tenant, current?.limits),
    checksLast7Days: tenant.checksLast7Days,
    appChannelOpen: tenant.appChannelOpen,
  }
}

function subscriptionView(tenant, now) {
  const subscription = tenant.subscription
  if (!subscription) return null
  const current = effectivePlan(subscription, now)
  const counts = usage(tenant, current.limits)
  const periodStart = subscription.startedAt + (subscription.periodIndex - 1) * MONTH
  return {
    subscription: {
      subscriptionId: subscription.subscriptionId,
      tenantId: tenant.tenantId,
      plan: { ...current, isCurrent: true },
      source: subscription.source,
      startedAt: iso(subscription.startedAt),
      expiresAt:
        subscription.expiresAt !== null && subscription.expiresAt > now
          ? iso(subscription.expiresAt)
          : null,
      period:
        current.code === 'free_trial' || !subscription.periodIndex
          ? null
          : {
              index: subscription.periodIndex,
              startedAt: iso(periodStart),
              endsAt: iso(periodStart + MONTH),
              quota: current.monthlyCredits,
              used: subscription.periodUsed,
              availableCredits: tenant.credits.available,
              reservedCredits: tenant.credits.reserved,
            },
      usage: {
        ...counts,
        competitors: brandsOf(tenant)
          .filter((item) => item.status === 'active')
          .map((item) => ({
            siteId: item.siteId,
            brandName: item.name,
            current: item.competitors,
            limit: current.limits.maxCompetitorsPerBrand,
          })),
        availableCredits: tenant.credits.available,
        reservedCredits: tenant.credits.reserved,
        signupCredits: current.signupCredits,
        signupUsed: current.code === 'free_trial' ? Math.max(0, 500 - tenant.credits.available) : 0,
      },
    },
    events: [...tenant.events]
      .sort((a, b) => b.createdAt - a.createdAt)
      .slice(0, MAX_EVENTS)
      .map((item) => ({ ...item, createdAt: iso(item.createdAt) })),
  }
}

function detailView(tenant, now) {
  const directory = accounts()
  // 所有状态都列出：owner 在前，其余按加入时间。
  const members = [...tenant.members].sort(
    (a, b) =>
      Number(b.role === 'owner') - Number(a.role === 'owner') ||
      a.joinedAt - b.joinedAt ||
      (a.userId < b.userId ? -1 : 1),
  )
  const owned = brandsOf(tenant).sort(
    (a, b) => a.createdAt - b.createdAt || (a.siteId < b.siteId ? -1 : 1),
  )
  const freeze = tenant.status === 'frozen' ? tenant.freeze : null
  const actor = freeze ? directory.get(freeze.actorUserId) : null
  const subscription = subscriptionView(tenant, now)
  return {
    tenant: {
      tenantId: tenant.tenantId,
      name: tenant.name,
      status: tenant.status,
      isSystem: tenant.isSystem,
      createdAt: iso(tenant.createdAt),
      updatedAt: iso(tenant.updatedAt),
      freeze: freeze
        ? {
            frozenAt: iso(freeze.frozenAt),
            reason: freeze.reason,
            actorUserId: freeze.actorUserId,
            actorEmail: actor?.email ?? null,
            actorDisplayName: actor?.displayName ?? null,
          }
        : null,
    },
    members: {
      items: members.slice(0, MAX_DETAIL_ROWS).map((item) => {
        const account = directory.get(item.userId)
        return {
          userId: item.userId,
          email: account.email,
          displayName: account.displayName,
          userStatus: account.status,
          role: item.role,
          status: item.status,
          joinedAt: iso(item.joinedAt),
        }
      }),
      total: members.length,
    },
    subscription,
    credits: {
      available: tenant.credits.available,
      reserved: tenant.credits.reserved,
      lifetimeGranted: tenant.credits.lifetimeGranted,
      lifetimeCaptured: tenant.credits.lifetimeCaptured,
      recentEntries: tenant.ledger
        .slice(0, RECENT_LEDGER_ENTRIES)
        .map((item) => ({ ...item, createdAt: iso(item.createdAt) })),
    },
    brands: {
      items: owned.slice(0, MAX_DETAIL_ROWS).map((item) => ({
        siteId: item.siteId,
        name: item.name,
        host: item.host,
        status: item.status,
        activePrompts: item.activePrompts,
        enabledTargets: item.enabledTargets,
        monitoringState: item.monitoringState,
        createdAt: iso(item.createdAt),
      })),
      total: owned.length,
    },
    features: {
      planFeatures: subscription?.subscription.plan.features ?? null,
      appChannelOpen: tenant.appChannelOpen,
      isFreeCheckTenant: tenant.tenantId === FREE_CHECK_TENANT,
      activeMcpTokenCount: tenant.members.reduce((sum, item) => sum + item.mcpTokens, 0),
    },
  }
}

// ---------- 列表参数 ----------

const present = (value) => value !== null && value.trim() !== ''
const integerParam = (text) => (/^[+-]?\d+$/.test(text.trim()) ? Number(text) : NaN)
const idParam = (text, self) =>
  text === self ? self : GUID_RE.test(text) ? text.toLowerCase() : null
const invalidQuery = (message) => fail(400, 'INVALID_QUERY', message)
const base64Url = (text) => Buffer.from(text, 'utf8').toString('base64url')
function decodeCursor(cursor) {
  const value = cursor.trim()
  if (value.length > MAX_CURSOR_LENGTH || !/^[A-Za-z0-9_-]+$/.test(value)) return null
  const match = /^v1:(\d{1,15}):([0-9a-z-]+)$/.exec(
    Buffer.from(value, 'base64url').toString('utf8'),
  )
  return match ? { createdAt: Number(match[1]), id: match[2] } : null
}
/** 创建时间倒序，同一时间按标识倒序。 */
const newestFirst = (idOf) => (a, b) => b.createdAt - a.createdAt || (idOf(a) < idOf(b) ? 1 : -1)
const beforeCursor = (createdAt, id, cursor) =>
  createdAt < cursor.createdAt || (createdAt === cursor.createdAt && id < cursor.id)
/** 登录时的邮箱规范化（IdentityStore.NormalizeEmail 的近似）；格式不对返回 null。 */
function normalizeEmail(value) {
  const email = value.trim().normalize('NFKC').toLowerCase()
  const at = email.indexOf('@')
  if (email.length < 3 || email.length > 320 || at <= 0 || at !== email.lastIndexOf('@'))
    return null
  const local = email.slice(0, at)
  const domain = email.slice(at + 1)
  const dotted = (text) => text.split('.').every((part) => part.length > 0)
  if (!domain.includes('.') || !dotted(local) || !dotted(domain)) return null
  return /[\s\p{Cc}()<>[\]:;,\\"]/u.test(email) ? null : email
}
/** limit、q、cursor 两个列表共用：返回 { response } 或 { limit, needle, cursor }。 */
function pagingOf(q) {
  const limit = present(q.get('limit')) ? integerParam(q.get('limit')) : DEFAULT_LIMIT
  if (limit < 1 || limit > MAX_LIMIT)
    return { response: fail(400, 'INVALID_LIMIT', `limit 必须在 1–${MAX_LIMIT}。`) }
  const term = (q.get('q') ?? '').trim()
  if (term.length > MAX_QUERY_LENGTH)
    return { response: invalidQuery(`搜索词不能超过 ${MAX_QUERY_LENGTH} 字符。`) }
  return { limit, needle: term.toLowerCase() }
}
function cursorOf(q) {
  if (!present(q.get('cursor'))) return { cursor: null }
  const cursor = decodeCursor(q.get('cursor'))
  return cursor ? { cursor } : { response: fail(400, 'INVALID_CURSOR', '列表游标无效。') }
}
/** 框架绑定：整数与布尔参数格式不对是默认 400。返回错误响应或 null。 */
function bindingError(q, integers, booleans) {
  for (const name of integers)
    if (present(q.get(name)) && Number.isNaN(integerParam(q.get(name))))
      return badRequest(`The value '${q.get(name)}' is not valid for ${name}.`)
  for (const name of booleans)
    if (present(q.get(name)) && !/^(true|false)$/i.test(q.get(name).trim()))
      return badRequest(`The value '${q.get(name)}' is not valid for ${name}.`)
  return null
}
const booleanParam = (q, name) =>
  present(q.get(name)) ? q.get(name).trim().toLowerCase() === 'true' : null

function listTenants(url) {
  const q = url.searchParams
  // 1. 框架绑定（默认 400，不带错误码）。
  let tenantId = null
  if (present(q.get('tenantId'))) {
    tenantId = idParam(q.get('tenantId').trim(), SELF_TENANT)
    if (!tenantId) return badRequest(`The value '${q.get('tenantId')}' is not valid for tenantId.`)
  }
  const binding = bindingError(q, ['limit', 'expiringWithinDays'], ['appChannelOpen'])
  if (binding) return binding
  // 2. 不读库的校验，先后与 AdminTenantStore.ListAsync 相同。
  const paging = pagingOf(q)
  if (paging.response) return paging.response
  const status = present(q.get('status')) ? q.get('status').trim() : null
  if (status !== null && status !== 'active' && status !== 'frozen')
    return invalidQuery('status 只能是 active 或 frozen。')
  const expiry = present(q.get('expiry')) ? q.get('expiry').trim() : null
  if (expiry !== null && expiry !== 'expired' && expiry !== 'expiring')
    return invalidQuery('expiry 只能是 expired 或 expiring。')
  const days = present(q.get('expiringWithinDays'))
    ? integerParam(q.get('expiringWithinDays'))
    : null
  if (days !== null && (days < 1 || days > MAX_EXPIRING_DAYS))
    return invalidQuery(`expiringWithinDays 必须在 1–${MAX_EXPIRING_DAYS}。`)
  // 天数窗口只在 expiry=expiring 时生效；其余情况行里的到期状态按默认 7 天。
  const expiringDays =
    expiry === 'expiring' ? (days ?? DEFAULT_EXPIRING_DAYS) : DEFAULT_EXPIRING_DAYS
  let memberEmail = null
  if (present(q.get('memberEmail'))) {
    memberEmail = normalizeEmail(q.get('memberEmail'))
    if (!memberEmail) return invalidQuery('memberEmail 格式无效。')
  }
  const planCode = present(q.get('planCode')) ? q.get('planCode').trim() : null
  if (planCode !== null && planCode.length > MAX_PLAN_CODE_LENGTH)
    return invalidQuery('planCode 不存在。')
  const paged = cursorOf(q)
  if (paged.response) return paged.response
  // 3. 读库之后才知道的：套餐是否存在。
  if (planCode !== null && !planByCode(planCode)) return invalidQuery('planCode 不存在。')
  const wantOpen = booleanParam(q, 'appChannelOpen')
  const now = Date.now()
  const directory = accounts()
  const emailOf = (userId) => directory.get(userId)?.email
  const rows = [...tenants.values()]
    .filter((tenant) => {
      const subscription = tenant.subscription
      if (paged.cursor && !beforeCursor(tenant.createdAt, tenant.tenantId, paged.cursor))
        return false
      if (paging.needle && !tenant.name.toLowerCase().includes(paging.needle)) return false
      if (tenantId && tenant.tenantId !== tenantId) return false
      if (status && tenant.status !== status) return false
      // 任何成员状态都算，包括已停用的成员关系。
      if (memberEmail && !tenant.members.some((item) => emailOf(item.userId) === memberEmail))
        return false
      // 没有订阅记录的租户不匹配任何 planCode 和 expiry。
      if (planCode && (!subscription || effectivePlan(subscription, now).code !== planCode))
        return false
      if (expiry && (!subscription || expiryState(subscription, now, expiringDays) !== expiry))
        return false
      return wantOpen === null || tenant.appChannelOpen === wantOpen
    })
    .sort(newestFirst((tenant) => tenant.tenantId))
  const page = rows.slice(0, paging.limit)
  const last = page[page.length - 1]
  return ok({
    items: page.map((tenant) => tenantRow(tenant, now, expiringDays, directory)),
    nextCursor:
      rows.length > paging.limit ? base64Url(`v1:${last.createdAt}:${last.tenantId}`) : null,
  })
}

function listSites(url) {
  const q = url.searchParams
  let tenantId = null
  if (present(q.get('tenantId'))) {
    tenantId = idParam(q.get('tenantId').trim(), SELF_TENANT)
    if (!tenantId) return badRequest(`The value '${q.get('tenantId')}' is not valid for tenantId.`)
  }
  const binding = bindingError(q, ['limit'], ['monitoringEnabled', 'hasFailure24h'])
  if (binding) return binding
  const paging = pagingOf(q)
  if (paging.response) return paging.response
  const status = present(q.get('status')) ? q.get('status').trim() : null
  if (status !== null && status !== 'active' && status !== 'archived')
    return invalidQuery('status 只能是 active 或 archived。')
  const paged = cursorOf(q)
  if (paged.response) return paged.response
  const monitoring = booleanParam(q, 'monitoringEnabled')
  const failing = booleanParam(q, 'hasFailure24h')
  const rows = brands
    .filter((item) => {
      if (paged.cursor && !beforeCursor(item.createdAt, item.siteId, paged.cursor)) return false
      // 品牌名或主域名包含匹配，不区分大小写；不搜索别名和附加域名。
      if (
        paging.needle &&
        !item.name.toLowerCase().includes(paging.needle) &&
        !(item.host ?? '').toLowerCase().includes(paging.needle)
      )
        return false
      if (tenantId && item.tenantId !== tenantId) return false
      if (status && item.status !== status) return false
      // false 返回已暂停和从未建立两种。
      if (monitoring !== null && (item.monitoringState === 'enabled') !== monitoring) return false
      return failing === null || item.hasFailure24h === failing
    })
    .sort(newestFirst((item) => item.siteId))
  const page = rows.slice(0, paging.limit)
  const last = page[page.length - 1]
  return ok({
    items: page.map((item) => {
      const tenant = tenants.get(item.tenantId)
      return {
        siteId: item.siteId,
        name: item.name,
        host: item.host,
        status: item.status,
        createdAt: iso(item.createdAt),
        tenantId: tenant.tenantId,
        tenantName: tenant.name,
        tenantStatus: tenant.status,
        activePrompts: item.activePrompts,
        enabledTargets: item.enabledTargets,
        monitoringState: item.monitoringState,
        lastCollectedAt: item.lastCollectedAt === null ? null : iso(item.lastCollectedAt),
        today: { ...item.today },
        hasFailure24h: item.hasFailure24h,
      }
    }),
    nextCursor:
      rows.length > paging.limit ? base64Url(`v1:${last.createdAt}:${last.siteId}`) : null,
  })
}

// ---------- 写 ----------

/** 请求体里的可选字符串：缺失、null、全空白都按没给；其他类型是框架默认 400。 */
function given(body, name) {
  const raw = body?.[name]
  if (raw === undefined || raw === null) return { value: null }
  if (typeof raw !== 'string') return { response: badRequest(`The ${name} field is not valid.`) }
  return { value: raw.trim() || null }
}
function requiredReason(body) {
  const reason = given(body, 'reason')
  if (reason.response) return reason
  if (!reason.value || reason.value.length > MAX_REASON_LENGTH)
    return {
      response: fail(400, 'INVALID_REASON', `请填写操作原因（1–${MAX_REASON_LENGTH} 字符）。`),
    }
  return reason
}
const invalidRole = () => fail(400, 'INVALID_ROLE', 'role 只能是 owner、admin、member 或 viewer。')
const tenantProtected = () => fail(409, 'TENANT_PROTECTED', '系统租户不能冻结，也不能做成员操作。')
const tenantNotFound = () => fail(404, 'TENANT_NOT_FOUND', '租户不存在。')
const memberNotFound = () => fail(404, 'MEMBER_NOT_FOUND', '该用户不是这个租户的成员。')
const lastOwner = () => fail(409, 'LAST_TENANT_OWNER', '操作后该租户将没有可用的所有者。')
const touch = (tenant) => {
  tenant.updatedAt = Date.now()
}
const memberResult = (tenant, item, changed, extra = {}) =>
  ok({
    tenantId: tenant.tenantId,
    userId: item.userId,
    role: item.role,
    status: item.status,
    changed,
    revokedMcpTokenCount: extra.revoked ?? 0,
    memberLimitExceeded: extra.exceeded ?? false,
  })

function setStatus(tenantId, body) {
  const reason = requiredReason(body)
  if (reason.response) return reason.response
  const status = given(body, 'status')
  if (status.response) return status.response
  if (status.value !== 'active' && status.value !== 'frozen')
    return fail(400, 'INVALID_STATUS', 'status 只能是 active 或 frozen。')
  if (SYSTEM_TENANTS.has(tenantId)) return tenantProtected()
  const tenant = tenants.get(tenantId)
  if (!tenant) return tenantNotFound()
  if (tenant.status !== 'active' && tenant.status !== 'frozen')
    return fail(
      409,
      'TENANT_STATUS_NOT_SWITCHABLE',
      '该租户当前状态既不是 active 也不是 frozen，不能通过此接口切换。',
    )
  if (tenant.status === status.value)
    return ok({ tenantId: tenant.tenantId, status: tenant.status, changed: false })
  tenant.status = status.value
  touch(tenant)
  // 冻结信息取自最近一条冻结审计记录：操作人是夹具会话账号。
  if (status.value === 'frozen')
    tenant.freeze = { frozenAt: Date.now(), reason: reason.value, actorUserId: SELF_USER }
  return ok({ tenantId: tenant.tenantId, status: tenant.status, changed: true })
}

/** 该租户除目标外是否还有 active 的 owner。 */
const anotherActiveOwner = (tenant, userId) =>
  tenant.members.some(
    (item) => item.userId !== userId && item.role === 'owner' && item.status === 'active',
  )
/** 该用户在其他租户是否还有可用的成员关系（成员 active，租户 active 或 frozen；已删除的租户不在夹具里）。 */
const anotherUsableMembership = (tenant, userId) =>
  [...tenants.values()].some(
    (other) =>
      other.tenantId !== tenant.tenantId &&
      (other.status === 'active' || other.status === 'frozen') &&
      other.members.some((item) => item.userId === userId && item.status === 'active'),
  )
/**
 * 占用一个成员名额：未声明允许超限且会超出上限时 409 PLAN_LIMIT_EXCEEDED；缺迁移 024 的团队读上限时 503。
 * 返回 { response } 或 { exceeded }（操作后人数是否超过上限）。additional=0 用于「已邀请 → 正常」：只读用量，不拒绝。
 */
function takeSeat(tenant, allowExceed, additional = 1) {
  if (tenant.missing024)
    return {
      response: fail(
        503,
        'SUBSCRIPTION_SCHEMA_NOT_MIGRATED',
        '套餐数据库迁移尚未执行，请先部署迁移 024。',
      ),
    }
  // 没有订阅记录时按免费体验版的上限。
  const current = tenant.subscription
    ? effectivePlan(tenant.subscription, Date.now())
    : planByCode('free_trial')
  const limit = current.limits.maxMembers
  const count = seated(tenant)
  if (additional > 0 && !allowExceed && limit !== null && count + additional > limit)
    return {
      response: fail(
        409,
        'PLAN_LIMIT_EXCEEDED',
        `当前套餐（${current.name}）最多 ${limit} 名成员，已有 ${count}；请升级套餐。`,
        { planCode: current.code, limit: 'members', limitValue: limit, currentValue: count },
      ),
    }
  return { exceeded: limit !== null && count + additional > limit }
}

function updateMember(tenantId, userId, body) {
  const reason = requiredReason(body)
  if (reason.response) return reason.response
  const role = given(body, 'role')
  if (role.response) return role.response
  const status = given(body, 'status')
  if (status.response) return status.response
  if ((role.value === null) === (status.value === null))
    return fail(400, 'INVALID_MEMBER_UPDATE', 'role 与 status 必须且只能提供一个。')
  if (role.value !== null && !ROLES.includes(role.value)) return invalidRole()
  if (status.value !== null && status.value !== 'active' && status.value !== 'suspended')
    return fail(400, 'INVALID_STATUS', 'status 只能是 active 或 suspended。')
  if (SYSTEM_TENANTS.has(tenantId)) return tenantProtected()
  const tenant = tenants.get(tenantId)
  if (!tenant) return tenantNotFound()
  // 用户不存在和不是成员是同一个 404。
  const item = tenant.members.find((entry) => entry.userId === userId)
  if (!item || !accounts().has(userId)) return memberNotFound()

  if (role.value !== null) {
    if (item.role === role.value) return memberResult(tenant, item, false)
    // 新角色与当前不同，所以这里的 owner 是被降级。
    if (item.role === 'owner' && item.status === 'active' && !anotherActiveOwner(tenant, userId))
      return lastOwner()
    item.role = role.value
    touch(tenant)
    return memberResult(tenant, item, true)
  }
  if (status.value === 'suspended') {
    if (item.status === 'suspended') return memberResult(tenant, item, false)
    // 只有 active 的成员关系算可用；停用「已邀请」的成员不会让用户失去什么。
    if (item.status === 'active') {
      if (item.role === 'owner' && !anotherActiveOwner(tenant, userId)) return lastOwner()
      if (!anotherUsableMembership(tenant, userId))
        return fail(
          409,
          'LAST_ACTIVE_MEMBERSHIP',
          '这是该用户唯一可用的成员关系，停用后将无法登录；如需完全停用该用户，请禁用账号。',
        )
    }
    item.status = 'suspended'
    // 同时吊销该用户在这个租户创建的全部有效 MCP 令牌；之后恢复成员也不会还原。
    const revoked = item.mcpTokens
    item.mcpTokens = 0
    touch(tenant)
    return memberResult(tenant, item, true, { revoked })
  }
  if (item.status === 'active') return memberResult(tenant, item, false)
  // 已停用的成员不占名额，恢复要占一个；「已邀请」的本来就占着。
  const seat = takeSeat(
    tenant,
    body?.allowExceedMemberLimit === true,
    item.status === 'suspended' ? 1 : 0,
  )
  if (seat.response) return seat.response
  item.status = 'active'
  touch(tenant)
  return memberResult(tenant, item, true, { exceeded: seat.exceeded })
}

function addMember(tenantId, body) {
  // 框架绑定：请求体的 userId 不是 GUID 时是默认 400。
  let userId = null
  if (body?.userId !== undefined && body.userId !== null) {
    userId = typeof body.userId === 'string' ? idParam(body.userId, SELF_USER) : null
    if (!userId) return badRequest('The userId field is not a valid GUID.')
  }
  const reason = requiredReason(body)
  if (reason.response) return reason.response
  const emailText = given(body, 'email')
  if (emailText.response) return emailText.response
  if ((userId === null) === (emailText.value === null))
    return fail(400, 'INVALID_MEMBER_TARGET', 'userId 与 email 必须且只能提供一个。')
  const role = given(body, 'role')
  if (role.response) return role.response
  if (role.value === null || !ROLES.includes(role.value)) return invalidRole()
  const email = emailText.value === null ? null : normalizeEmail(emailText.value)
  if (emailText.value !== null && !email)
    return fail(400, 'INVALID_MEMBER_TARGET', 'email 格式无效。')
  if (SYSTEM_TENANTS.has(tenantId)) return tenantProtected()
  // 冻结中的租户也可以加成员：只要求租户存在且未删除。
  const tenant = tenants.get(tenantId)
  if (!tenant) return tenantNotFound()
  const directory = accounts()
  const account = userId
    ? directory.get(userId)
    : [...directory.values()].find((item) => item.email === email)
  if (!account) return fail(404, 'USER_NOT_FOUND', '用户不存在。')
  if (account.status !== 'active') return fail(409, 'USER_NOT_ACTIVE', '该账号不是启用状态。')
  if (tenant.members.some((item) => item.userId === account.userId))
    return fail(409, 'MEMBER_ALREADY_EXISTS', '该用户已经是这个租户的成员。')
  const seat = takeSeat(tenant, body?.allowExceedMemberLimit === true)
  if (seat.response) return seat.response
  const item = member(account.userId, role.value, 'active', Date.now())
  tenant.members.push(item)
  touch(tenant)
  return memberResult(tenant, item, true, { exceeded: seat.exceeded })
}

// ---------- 导出 ----------

/** 夹具会话团队 tenant-a 当前的状态：登录响应与 GET /auth/me 的成员关系用它填 tenantStatus。 */
export function sessionTenantStatus() {
  seed()
  return tenants.get(SELF_TENANT).status
}

/**
 * 只读视角夹具（tests/admin-view-fixture.mjs）读租户与品牌归属用：租户不存在或已删除返回 null。
 * 返回的字段与后端 AdminViewSessionTenantView 一致。路径参数照本夹具的口径接受 tenant-a。
 */
export function adminViewTenant(tenantId) {
  seed()
  const tenant = tenants.get(tenantId)
  return tenant
    ? {
        tenantId: tenant.tenantId,
        name: tenant.name,
        status: tenant.status,
        isSystemTenant: tenant.isSystem,
      }
    : null
}
/** 品牌是否属于该租户（已归档的品牌也算，与后端 SiteBelongsAsync 一致）。 */
export function adminViewSiteBelongs(tenantId, siteId) {
  seed()
  return brands.some((item) => item.tenantId === tenantId && item.siteId === siteId)
}

// 写入豁免清单（后端 TenantFreezeExempt）：后台接口、认证、3 个预估接口、知识库检索、认领免费体检。
// 后台接口不都在 /admin 下：模型配置（CloroController / CloroKeysController / DeepSeek / Doubao / PackyProviderController）、
// 研究模型（ResearchProvidersController）同样只有系统管理员可用，
// 后端在 Controller 类上标了豁免，这些前缀下没有租户侧的写接口。
const FREEZE_EXEMPT = [
  /^\/admin\//,
  /^\/providers\/(?:cloro|deepseek|doubao|packy\/[^/]+)\//,
  /^\/research\/providers\//,
  /^\/auth\//,
  /^\/sites\/[^/]+\/targets\/estimate$/,
  /^\/sites\/[^/]+\/prompt-monitoring\/estimate$/,
  /^\/team\/monitoring-config\/estimate$/,
  /^\/sites\/[^/]+\/knowledge\/search$/,
  /^\/public\/visibility-checks\/[^/]+\/claim$/,
]
/**
 * 租户侧写入拦截：夹具团队冻结时，不在豁免清单里的写请求（非 GET / HEAD / OPTIONS）返回 403 TENANT_FROZEN 与固定文案；
 * 其余返回 null。path 不带 /api/v1 前缀。
 */
export function tenantFreezeGuard(method, path) {
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') return null
  if (sessionTenantStatus() !== 'frozen') return null
  if (FREEZE_EXEMPT.some((pattern) => pattern.test(path))) return null
  return fail(403, 'TENANT_FROZEN', TENANT_FROZEN_MESSAGE)
}

function routeOf(method, id, section, memberId) {
  if (id === undefined) return method === 'GET' ? 'list' : null
  if (section === undefined) return method === 'GET' ? 'detail' : null
  if (section === 'status') return memberId === undefined && method === 'PUT' ? 'status' : null
  if (memberId === undefined) return method === 'POST' ? 'add' : null
  return method === 'PATCH' ? 'update' : null
}

/**
 * 返回 { status, body } 或 null（不属于本夹具的路径，例如 /admin/tenants/{id}/subscription、…/credits/grants，交给后面的夹具）。
 * context：{ isAdmin }。
 */
export function handleAdminTenants(method, path, url, body, context) {
  const adminRequired = () => fail(403, 'ADMIN_REQUIRED', '需要系统管理员权限。')
  if (path === '/admin/sites') {
    if (method !== 'GET') return null
    if (!context.isAdmin) return adminRequired()
    seed()
    return listSites(url)
  }
  const match = /^\/admin\/tenants(?:\/([^/]+)(?:\/(status|members)(?:\/([^/]+))?)?)?$/.exec(path)
  if (!match) return null
  const [, idText, section, memberText] = match
  const route = routeOf(method, idText, section, memberText)
  if (!route) return null
  // 路由约束 {tenantId:guid} / {userId:guid}：不是 GUID 的路径不匹配这些接口。
  const tenantId = idText === undefined ? null : idParam(idText, SELF_TENANT)
  const userId = memberText === undefined ? null : idParam(memberText, SELF_USER)
  if ((idText !== undefined && !tenantId) || (memberText !== undefined && !userId)) return null
  if (!context.isAdmin) return adminRequired()
  seed()
  switch (route) {
    case 'list':
      return listTenants(url)
    case 'detail': {
      const tenant = tenants.get(tenantId)
      return tenant ? ok(detailView(tenant, Date.now())) : tenantNotFound()
    }
    case 'status':
      return setStatus(tenantId, body)
    case 'add':
      return addMember(tenantId, body)
    default:
      return updateMember(tenantId, userId, body)
  }
}
