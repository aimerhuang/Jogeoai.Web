import type {
  AdminTenant,
  AdminTenantDetail,
  AdminTenantFreeze,
  AdminTenantMember,
  AdminTenantMemberResult,
  AdminTenantQuery,
  MemberTarget,
  TenantRole,
  TenantSubscriptionEvent,
  UsageItem,
} from '@/api/adminTenants'
import type { TagTone } from '@/components/common/tag'
import { planDisplayName, planLimitMessage, PLAN_LIMIT_CODE } from '@/utils/planLimit'
import { ApiError, errorMessage, TENANT_FROZEN_MESSAGE } from '@/utils/request'
import { isGuid } from '@/views/Admin/AuditLogs/logic'
import { count, QUERY_MAX, REASON_MAX, roleLabel } from '@/views/Admin/Users/logic'

export const DEFAULT_DAYS = 7
export const DAYS_MIN = 1
export const DAYS_MAX = 90
/** 后端邮箱长度上限（IdentityStore.NormalizeEmail）。 */
const EMAIL_MAX = 320

// ---------- 中文名对照（未知值显示原文） ----------

export type TenantStatus = 'active' | 'frozen'
export const STATUS_LABELS: Readonly<Record<TenantStatus, string>> = {
  active: '正常',
  frozen: '已冻结',
}
const STATUS_TONES: Readonly<Record<TenantStatus, TagTone>> = { active: 'good', frozen: 'warn' }
export const STATUS_OPTIONS = (Object.keys(STATUS_LABELS) as TenantStatus[]).map((value) => ({
  value,
  label: STATUS_LABELS[value],
}))
const isStatus = (value: unknown): value is TenantStatus =>
  typeof value === 'string' && value in STATUS_LABELS

export function statusLabel(status: string): string {
  return isStatus(status) ? STATUS_LABELS[status] : status
}
export function statusTone(status: string): TagTone {
  return isStatus(status) ? STATUS_TONES[status] : 'neutral'
}

export type ExpiryFilter = 'expired' | 'expiring'
export const EXPIRY_LABELS: Readonly<Record<ExpiryFilter, string>> = {
  expired: '已到期',
  expiring: '即将到期',
}
export const EXPIRY_OPTIONS = (Object.keys(EXPIRY_LABELS) as ExpiryFilter[]).map((value) => ({
  value,
  label: EXPIRY_LABELS[value],
}))
const isExpiry = (value: unknown): value is ExpiryFilter =>
  typeof value === 'string' && value in EXPIRY_LABELS
/** 到期状态标记；none（及未知值）不显示。 */
export function expiryTag(state: string): { label: string; tone: TagTone } | null {
  return isExpiry(state)
    ? { label: EXPIRY_LABELS[state], tone: state === 'expired' ? 'bad' : 'warn' }
    : null
}

export const ROLES: readonly TenantRole[] = ['owner', 'admin', 'member', 'viewer']
export const ROLE_OPTIONS = ROLES.map((value) => ({ value, label: roleLabel(value) }))
export const isRole = (value: unknown): value is TenantRole =>
  typeof value === 'string' && (ROLES as readonly string[]).includes(value)

const SITE_STATUS_LABELS: Readonly<Record<string, string>> = { active: '正常', archived: '已归档' }
export const siteStatusLabel = (status: string) => SITE_STATUS_LABELS[status] ?? status

const MONITORING: Readonly<Record<string, { label: string; tone: TagTone }>> = {
  enabled: { label: '开启', tone: 'good' },
  paused: { label: '已暂停', tone: 'warn' },
  none: { label: '未建立', tone: 'neutral' },
}
/** 每日监控状态：enabled / paused / none。 */
export function monitoringState(state: string): { label: string; tone: TagTone } {
  return MONITORING[state] ?? { label: state, tone: 'neutral' }
}

const LEDGER_LABELS: Readonly<Record<string, string>> = {
  grant: '入账',
  reserve: '预占',
  capture: '结算',
  release: '释放',
  reversal: '冲正',
  expire: '周期清零',
}
export const ledgerTypeLabel = (type: string) => LEDGER_LABELS[type] ?? type

const SOURCE_LABELS: Readonly<Record<string, string>> = {
  registration: '注册开通',
  migration: '迁移回填',
  redeem: '卡密兑换',
  admin: '管理员指派',
  expiry: '到期降级',
}
export const subscriptionSourceLabel = (source: string) => SOURCE_LABELS[source] ?? source

const EVENT_LABELS: Readonly<Record<string, string>> = {
  registration: '注册开通',
  migration: '迁移回填',
  redeem: '卡密兑换',
  admin_assign: '管理员指派',
  expire_downgrade: '到期降级',
  period_rollover: '周期滚动',
  plan_updated: '套餐调整',
}
export const subscriptionEventLabel = (type: string) => EVENT_LABELS[type] ?? type

/** 套餐功能标记（4 项），顺序即显示顺序。 */
export const PLAN_FEATURES = [
  { key: 'promptRecommendation', label: '智能提问推荐' },
  { key: 'articleRecommendation', label: '高引用文章推荐' },
  { key: 'domainAnalysis', label: '域名分析、全网文章追踪' },
  { key: 'geoAgent', label: 'GEO Agent' },
] as const

/** 套餐目录读取失败时的固定对照（编码固定不可改）。 */
export const FALLBACK_PLAN_OPTIONS = ['free_trial', 'starter', 'basic', 'standard', 'pro'].map(
  (value) => ({ value, label: planDisplayName(value) }),
)

// ---------- 展示 ----------

/** 「用量 / 上限」；上限为空显示「不限」。后端整数可能以字符串返回。 */
export function usageText(item: UsageItem): string {
  return `${count(item.current)} / ${item.limit === null || item.limit === undefined ? '不限' : count(item.limit)}`
}
/** 用量大于上限（例如成员 4 / 3）。不限时永不超限。 */
export function usageExceeded(item: UsageItem): boolean {
  if (item.limit === null || item.limit === undefined) return false
  return count(item.current) > count(item.limit)
}
/** 积分：最多两位小数。 */
export function formatCredits(value: number | string | null | undefined): string {
  return count(value).toLocaleString('zh-CN', { maximumFractionDigits: 2 })
}
/** 人：显示名（邮箱）→ 邮箱 → 显示名。 */
export function personText(
  displayName: string | null | undefined,
  email: string | null | undefined,
): string {
  const name = displayName?.trim()
  const mail = email?.trim()
  if (name && mail) return `${name}（${mail}）`
  return mail || name || ''
}
/** 冻结操作人；用户已删除（名称与邮箱都为空）时显示「已删除用户」。 */
export function freezeActorText(freeze: AdminTenantFreeze): string {
  return personText(freeze.actorDisplayName, freeze.actorEmail) || '已删除用户'
}
/** 订阅事件的套餐变化：A → B；前后相同或只有一侧时只显示一个名称；都没有显示「—」。 */
export function planChangeText(
  event: Pick<TenantSubscriptionEvent, 'fromPlanCode' | 'toPlanCode'>,
  lookup?: (code: string) => string | undefined,
): string {
  const name = (code: string | null) => (code ? planDisplayName(code, lookup) : null)
  const from = name(event.fromPlanCode)
  const to = name(event.toPlanCode)
  if (from && to) return from === to ? to : `${from} → ${to}`
  return to ?? from ?? '—'
}
/** 是否是管理员当前所在的团队。 */
export function isOwnTenant(tenantId: string, myTenantId: string | null | undefined): boolean {
  return !!myTenantId && tenantId.toLowerCase() === myTenantId.toLowerCase()
}

/** 成员邮箱 → 用户管理页：GUID 直接打开该用户的详情；夹具的非 GUID 账号无法深链，改为按邮箱搜索。 */
export function memberUserLink(member: Pick<AdminTenantMember, 'userId' | 'email'>) {
  return {
    path: '/admin/users',
    query: isGuid(member.userId) ? { user: member.userId } : { q: member.email },
  }
}
/** 「在品牌目录中查看」：品牌目录的租户条件只接受 GUID，非 GUID 的夹具团队没有这个入口。 */
export function tenantSitesLink(tenantId: string) {
  return isGuid(tenantId) ? { path: '/admin/sites', query: { tenantId } } : null
}

// ---------- 筛选（与 URL 同步） ----------

export type AppFilter = 'yes' | 'no' | null
export interface TenantFilters {
  /** 搜索词；整串是 GUID 时按租户 ID 精确匹配。 */
  q: string
  status: TenantStatus | null
  planCode: string | null
  expiry: ExpiryFilter | null
  /** 即将到期的天数窗口（1–90，默认 7）；只在 expiry = expiring 时写入 URL 和请求。 */
  days: number
  /** 已通过格式校验的成员邮箱，或空串。 */
  memberEmail: string
  app: AppFilter
}
export const EMPTY_FILTERS: TenantFilters = {
  q: '',
  status: null,
  planCode: null,
  expiry: null,
  days: DEFAULT_DAYS,
  memberEmail: '',
  app: null,
}

/** 与后端 NormalizeEmail 的主要规则一致：恰好一个 @、域名带点、不以点结尾、无空白、最长 320。 */
export function isEmail(value: string): boolean {
  return (
    value.length <= EMAIL_MAX && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value) && !value.endsWith('.')
  )
}
/** 套餐编码的形状（小写字母开头，字母、数字、下划线）；是否在目录里由页面在目录读到后再核对。 */
const PLAN_CODE = /^[a-z][a-z0-9_]{0,63}$/

/** 天数：1–90 的整数，否则为 null。 */
export function parseDays(value: unknown): number | null {
  const text = typeof value === 'number' ? String(value) : typeof value === 'string' ? value : ''
  if (!/^\d{1,2}$/.test(text.trim())) return null
  const days = Number(text.trim())
  return days >= DAYS_MIN && days <= DAYS_MAX ? days : null
}

export function normalizeFilters(filters: TenantFilters): TenantFilters {
  const memberEmail = filters.memberEmail.trim()
  return {
    ...filters,
    q: [...filters.q.trim()].slice(0, QUERY_MAX).join(''),
    planCode: filters.planCode && PLAN_CODE.test(filters.planCode) ? filters.planCode : null,
    // 天数只对「即将到期」有意义：其他情况回到默认值，避免无关的取值改变列表键。
    days: filters.expiry === 'expiring' ? (parseDays(filters.days) ?? DEFAULT_DAYS) : DEFAULT_DAYS,
    memberEmail: isEmail(memberEmail) ? memberEmail : '',
  }
}

/** 路由 query：q、status、plan、expiry、days（仅即将到期且非默认）、member、app=1|0；默认值不写。 */
export function filtersToQuery(input: TenantFilters): Record<string, string> {
  const filters = normalizeFilters(input)
  const query: Record<string, string> = {}
  if (filters.q) query.q = filters.q
  if (filters.status) query.status = filters.status
  if (filters.planCode) query.plan = filters.planCode
  if (filters.expiry) query.expiry = filters.expiry
  if (filters.expiry === 'expiring' && filters.days !== DEFAULT_DAYS)
    query.days = String(filters.days)
  if (filters.memberEmail) query.member = filters.memberEmail
  if (filters.app) query.app = filters.app === 'yes' ? '1' : '0'
  return query
}
/** 从 URL 还原；未知状态、未知到期取值、非法邮箱、超范围天数、非 0/1 的 app 一律丢弃。 */
export function filtersFromQuery(query: Record<string, unknown>): TenantFilters {
  const text = (value: unknown) => (typeof value === 'string' ? value : '')
  return normalizeFilters({
    q: text(query.q),
    status: isStatus(query.status) ? query.status : null,
    planCode: text(query.plan) || null,
    expiry: isExpiry(query.expiry) ? query.expiry : null,
    days: parseDays(query.days) ?? DEFAULT_DAYS,
    memberEmail: text(query.member),
    app: query.app === '1' ? 'yes' : query.app === '0' ? 'no' : null,
  })
}
export function filtersKey(filters: TenantFilters): string {
  return JSON.stringify(filtersToQuery(filters))
}
export function hasFilters(filters: TenantFilters): boolean {
  return Object.keys(filtersToQuery(filters)).length > 0
}
/** 请求参数；cursor / limit 由调用方补充。搜索词整串是 GUID 时发 tenantId 而不是 q。 */
export function buildQuery(input: TenantFilters): AdminTenantQuery {
  const filters = normalizeFilters(input)
  const query: AdminTenantQuery = {}
  if (filters.q) {
    if (isGuid(filters.q)) query.tenantId = filters.q
    else query.q = filters.q
  }
  if (filters.status) query.status = filters.status
  if (filters.planCode) query.planCode = filters.planCode
  if (filters.expiry) query.expiry = filters.expiry
  if (filters.expiry === 'expiring' && filters.days !== DEFAULT_DAYS)
    query.expiringWithinDays = filters.days
  if (filters.memberEmail) query.memberEmail = filters.memberEmail
  if (filters.app) query.appChannelOpen = filters.app === 'yes'
  return query
}

/** 抽屉深链 `?tenant=`：只接受 GUID（夹具会话团队 tenant-a 等非 GUID 不支持深链，只留在内存里）。 */
export function selectedFromQuery(query: Record<string, unknown>): string | null {
  return isGuid(query.tenant) ? query.tenant : null
}
/** 页面的规范 query：筛选 + 打开的抽屉。每次一起写回，筛选变化不会丢掉 tenant。 */
export function pageQuery(
  filters: TenantFilters,
  selectedId: string | null,
): Record<string, string> {
  const query = filtersToQuery(filters)
  const selected = selectedFromQuery({ tenant: selectedId })
  if (selected) query.tenant = selected
  return query
}

/** 成员邮箱筛选的输入校验：空串表示清除条件；格式不合法时给出提示，不发请求。 */
export function validateMemberEmail(input: string): { value: string; error?: string } {
  const value = input.trim()
  if (!value) return { value: '' }
  return isEmail(value) ? { value } : { value, error: '请输入完整的邮箱地址' }
}

/**
 * 单行刷新的结果原位替换；该行不在已加载列表里时原样返回。
 * keepExpiryState：当前列表按自定义天数筛「即将到期」时，行里的到期状态是按那个窗口算的；
 * 单行刷新不带筛选（后端按默认 7 天算），套餐与到期时间没变时沿用原来的到期状态。
 */
export function replaceRow(
  items: readonly AdminTenant[],
  row: AdminTenant,
  keepExpiryState = false,
): AdminTenant[] {
  return items.map((item) => {
    if (item.tenantId !== row.tenantId) return item
    if (
      keepExpiryState &&
      item.plan &&
      row.plan &&
      item.plan.code === row.plan.code &&
      item.plan.expiresAt === row.plan.expiresAt
    )
      return { ...row, plan: { ...row.plan, expiryState: item.plan.expiryState } }
    return row
  })
}

// ---------- 操作 ----------

export type ActionKind = 'freeze' | 'unfreeze' | 'role' | 'suspend' | 'restore' | 'add'
export interface PendingAction {
  kind: ActionKind
  /** role / suspend / restore 的目标成员。 */
  userId?: string
  /** role 的新角色。 */
  role?: TenantRole
}
/** 确认弹窗提交的内容。 */
export interface ConfirmInput {
  reason: string
  /** 仅 add：注册邮箱或用户 ID。 */
  target?: string
  /** 仅 add。 */
  role?: TenantRole
  /** 仅 add / restore，且只在后端已返回超限之后才有意义。 */
  allowExceed?: boolean
}
export interface ActionSpec {
  title: string
  description: string
  /** 影响与限制的说明行。 */
  notes: string[]
  confirmText: string
  destructive: boolean
}

/** 可以声明「允许超出成员上限」的操作。 */
export const canExceedMemberLimit = (kind: ActionKind) => kind === 'add' || kind === 'restore'

/** 预判不可执行的操作及原因（文案与后端错误码一致）；null 表示可以执行，最终以后端为准。 */
export function actionBlocker(kind: ActionKind, detail: AdminTenantDetail): string | null {
  if (detail.tenant.isSystem) return ERROR_MESSAGES.TENANT_PROTECTED
  if ((kind === 'freeze' || kind === 'unfreeze') && !isStatus(detail.tenant.status))
    return ERROR_MESSAGES.TENANT_STATUS_NOT_SWITCHABLE
  return null
}

function memberOf(detail: AdminTenantDetail, userId: string | undefined) {
  return detail.members.items.find((item) => item.userId === userId)
}
/** 成员称呼：显示名（邮箱）；成员已不在列表里时退回「该成员」。 */
export function memberText(detail: AdminTenantDetail, userId: string | undefined): string {
  const member = memberOf(detail, userId)
  return (member && personText(member.displayName, member.email)) || '该成员'
}

/** 确认框文案（PRD R4）。 */
export function actionSpec(
  action: PendingAction,
  detail: AdminTenantDetail,
  myTenantId: string | null | undefined,
): ActionSpec {
  const tenant = `「${detail.tenant.name}」`
  const who = memberText(detail, action.userId)
  const member = memberOf(detail, action.userId)
  switch (action.kind) {
    case 'freeze': {
      const notes = [
        '成员照常登录和查看，租户侧的写操作会被拒绝。',
        '自动监控时隙被跳过，不扣积分；在途任务跑完并正常结算。',
        'MCP 令牌在冻结期间不可用（不吊销，恢复后原令牌继续可用）。',
        '不通知成员，冻结原因不向成员展示。',
      ]
      if (isOwnTenant(detail.tenant.tenantId, myTenantId))
        notes.push('这是你当前所在的团队：你自己在该团队的写操作也会被拒绝，后台管理不受影响。')
      return {
        title: '冻结团队',
        description: `确认冻结${tenant}？`,
        notes,
        confirmText: '冻结',
        destructive: true,
      }
    }
    case 'unfreeze':
      return {
        title: '恢复团队',
        description: `确认恢复${tenant}？`,
        notes: [
          '从下一个到期的时隙起自动继续，不自动补采冻结期间错过的时隙。',
          '频率低于每天的 App 目标会补采一次当前周期，按正常规则扣一次积分。',
        ],
        confirmText: '恢复',
        destructive: false,
      }
    case 'role':
      return {
        title: '修改成员角色',
        description: `确认把 ${who} 在${tenant}的角色${member ? `从「${roleLabel(member.role)}」` : ''}改为「${roleLabel(action.role ?? '')}」？`,
        notes: [
          '一个团队可以有多个所有者；转移所有权应先把新人升为所有者，再把原所有者降级。',
          '团队必须至少保留一个正常状态的所有者。',
        ],
        confirmText: '修改角色',
        destructive: false,
      }
    case 'suspend':
      return {
        title: '停用成员',
        description: `确认停用 ${who} 在${tenant}的成员身份？`,
        notes: [
          '该用户从下一次请求起看不到这个团队。',
          '不吊销他的登录会话（他可能还属于别的团队）。',
          '同时吊销他在这个团队创建的全部有效 MCP 令牌；之后恢复成员也不会还原，需要重新创建。',
        ],
        confirmText: '停用',
        destructive: true,
      }
    case 'restore':
      return member?.status === 'invited'
        ? {
            title: '改为正常成员',
            description: `确认把 ${who} 在${tenant}的成员状态从「已邀请」改为「正常」？`,
            notes: ['「已邀请」的成员本来就占着一个成员名额，改为正常不再检查成员上限。'],
            confirmText: '改为正常',
            destructive: false,
          }
        : {
            title: '恢复成员',
            description: `确认恢复 ${who} 在${tenant}的成员身份？`,
            notes: [
              '恢复会重新占用一个成员名额，受套餐成员上限约束。',
              '停用时被吊销的 MCP 令牌不会还原，需要重新创建。',
            ],
            confirmText: '恢复成员',
            destructive: false,
          }
    case 'add':
      return {
        title: '加入成员',
        description: `把一个已注册的用户加入${tenant}。`,
        notes: [
          '目标必须是已注册且启用的账号。',
          '加入后直接是正常成员，不发邀请邮件，也不创建账号。',
          '加入后该用户同时属于多个团队：用会话令牌直接调用接口的调用方必须带 X-Tenant-Id，否则会收到 400 TENANT_REQUIRED。',
          '受套餐成员上限约束。',
        ],
        confirmText: '加入',
        destructive: false,
      }
  }
}

/** 加入成员的目标：整串是 GUID 当作用户 ID，像邮箱当作邮箱；两者都不是时本地提示，不发请求。 */
export function parseMemberTarget(input: string | undefined): {
  target?: MemberTarget
  error?: string
} {
  const value = (input ?? '').trim()
  if (!value) return { error: '请填写目标用户的注册邮箱或用户 ID' }
  if (isGuid(value)) return { target: { userId: value } }
  if (isEmail(value)) return { target: { email: value } }
  return { error: '请填写完整的注册邮箱，或完整的用户 ID' }
}

export const EXCEED_CONFIRM_LABEL = '我确认允许该团队超出成员上限'
export const EXCEED_CONFIRM_TEXT = '允许超限并继续'
/**
 * 是否带 allowExceedMemberLimit。第一次提交（后端还没有返回过超限）永远不带；
 * 只有 add / restore 已经收到 PLAN_LIMIT_EXCEEDED、并且用户勾选了确认，才带；没有勾选则本地拦下。
 */
export function exceedDecision(
  kind: ActionKind,
  overLimit: string | null,
  checked: boolean,
): { allow: boolean; error?: string } {
  if (!overLimit || !canExceedMemberLimit(kind)) return { allow: false }
  if (!checked) return { allow: false, error: `请先勾选「${EXCEED_CONFIRM_LABEL}」` }
  return { allow: true }
}

/** 超限说明：套餐名称、成员上限、当前人数取自错误体的结构化字段；缺失时显示后端原文。 */
export function overLimitText(
  failure: unknown,
  lookup?: (code: string) => string | undefined,
): string {
  return planLimitMessage(failure, lookup) ?? errorMessage(failure)
}

// ---------- 错误 ----------

export const ERROR_MESSAGES: Readonly<Record<string, string>> = {
  INVALID_LIMIT: '每页数量超出范围（1–100）。',
  INVALID_CURSOR: '翻页位置已失效，已从第一页重新加载。',
  INVALID_QUERY: `筛选条件不合法：搜索词最多 ${QUERY_MAX} 字；即将到期的天数为 ${DAYS_MIN}–${DAYS_MAX}；成员邮箱需为完整邮箱；套餐需在套餐目录内。`,
  INVALID_REASON: `原因无效：必须填写，去掉首尾空白后 1–${REASON_MAX} 字。`,
  INVALID_STATUS: '状态取值不合法。',
  INVALID_ROLE: '角色无效：只能是所有者、管理员、成员或只读，加入成员时必须选择角色。',
  INVALID_MEMBER_UPDATE: '一次只能修改成员的角色或状态中的一项。',
  INVALID_MEMBER_TARGET:
    '目标用户无效：注册邮箱和用户 ID 必须且只能填一个，邮箱需为完整的邮箱地址。',
  TENANT_NOT_FOUND: '租户不存在或已删除。',
  MEMBER_NOT_FOUND: '该用户不存在，或已不是这个团队的成员；成员列表已刷新。',
  USER_NOT_FOUND: '没有找到这个用户：目标必须是已注册的账号。',
  TENANT_PROTECTED: '系统租户不能冻结，也不能做成员操作。',
  TENANT_STATUS_NOT_SWITCHABLE:
    '该租户的状态是历史遗留值，既不是「正常」也不是「已冻结」，不能冻结或恢复。',
  LAST_TENANT_OWNER:
    '团队必须至少保留一个正常状态的所有者：请先把另一位成员升为所有者，再降级或停用这一位。',
  LAST_ACTIVE_MEMBERSHIP:
    '这是该用户唯一可用的团队，不能停用（否则他将无法登录）。要让某人完全不能使用，请到「用户管理」禁用账号。',
  USER_NOT_ACTIVE: '该账号不是启用状态（已禁用或待激活），不能加入团队。',
  MEMBER_ALREADY_EXISTS:
    '该用户已经是这个团队的成员（含已停用或已邀请的），请在成员列表里直接调整。',
  PLAN_LIMIT_EXCEEDED: '成员数已达到套餐上限。',
  SUBSCRIPTION_SCHEMA_NOT_MIGRATED:
    '服务端缺少迁移 024，无法检查成员上限，暂时不能加入或恢复成员。',
  /** 未登录（401）：会话是否真的失效由请求层向 /auth/me 确认，这里只负责页面上的文案。 */
  AUTHENTICATION_REQUIRED: '登录已过期，请重新登录。',
  ADMIN_REQUIRED: '需要系统管理员权限。',
  /** 与后端固定文案同一句（请求层的常量），不在这里再抄一遍。 */
  TENANT_FROZEN: TENANT_FROZEN_MESSAGE,
  /** 框架默认的 400（不带业务错误码，例如 tenantId 不是 GUID）。 */
  HTTP_400: '筛选条件格式不正确。',
}
/**
 * 写操作失败后需要重新读取详情并同步列表行的错误（404 / 409：数据已在别处变化，或抽屉里的数字已过期）。
 * TENANT_NOT_FOUND 单独处理：关抽屉、刷新列表。
 */
export const REFRESH_ON_ERROR: ReadonlySet<string> = new Set([
  'TENANT_PROTECTED',
  'TENANT_STATUS_NOT_SWITCHABLE',
  'LAST_TENANT_OWNER',
  'LAST_ACTIVE_MEMBERSHIP',
  'MEMBER_NOT_FOUND',
  'MEMBER_ALREADY_EXISTS',
  'USER_NOT_FOUND',
  'USER_NOT_ACTIVE',
  PLAN_LIMIT_CODE,
])

export function tenantErrorCode(failure: unknown): string | null {
  return failure instanceof ApiError ? failure.code : null
}
/** 错误码对应的中文提示；没有对应码时退回后端 message。 */
export function tenantErrorMessage(failure: unknown): string {
  const code = tenantErrorCode(failure)
  return (code && ERROR_MESSAGES[code]) || errorMessage(failure)
}

// ---------- 成功提示 ----------

export function statusToast(target: TenantStatus, changed: boolean): string {
  if (!changed) return '团队已是该状态，未做改动'
  return target === 'frozen' ? '团队已冻结' : '团队已恢复'
}
/** 成员操作的成功提示；who 是成员称呼（加入成员时是填写的邮箱或用户 ID）。 */
export function memberToast(
  kind: Exclude<ActionKind, 'freeze' | 'unfreeze'>,
  who: string,
  result: Pick<
    AdminTenantMemberResult,
    'changed' | 'role' | 'status' | 'revokedMcpTokenCount' | 'memberLimitExceeded'
  >,
): string {
  if (!result.changed)
    return kind === 'role'
      ? `${who} 已是「${roleLabel(result.role)}」，未做改动`
      : `${who} 的成员状态没有变化，未做改动`
  const exceeded = result.memberLimitExceeded ? '；成员数已超过套餐上限' : ''
  switch (kind) {
    case 'role':
      return `已把 ${who} 的角色改为「${roleLabel(result.role)}」`
    case 'suspend':
      return `已停用 ${who}，吊销 ${count(result.revokedMcpTokenCount)} 个 MCP 令牌`
    case 'restore':
      return `已恢复 ${who}${exceeded}`
    case 'add':
      return `已把 ${who} 加入团队（${roleLabel(result.role)}）${exceeded}`
  }
}
