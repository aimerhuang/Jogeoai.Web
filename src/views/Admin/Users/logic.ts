import type { AdminUser, AdminUserDetail, AdminUserQuery } from '@/api/adminUsers'
import type { TagTone } from '@/components/common/tag'
import { ApiError, errorMessage } from '@/utils/request'
import { formatAuditTime } from '@/views/Admin/AuditLogs/logic'

export const PAGE_SIZE = 50
export const QUERY_MAX = 200
export const REASON_MAX = 500
/** 重置链接有效期与重发间隔（后端固定值，只用于提示文案）。 */
export const RESET_LINK_MINUTES = 30
export const RESET_RESEND_SECONDS = 60

// ---------- 中文名对照（未知值显示原文） ----------

export type UserStatus = 'active' | 'disabled' | 'pending'
export const STATUS_LABELS: Readonly<Record<UserStatus, string>> = {
  active: '启用',
  disabled: '已禁用',
  pending: '待激活',
}
const STATUS_TONES: Readonly<Record<UserStatus, TagTone>> = {
  active: 'good',
  disabled: 'bad',
  pending: 'warn',
}
export const STATUS_OPTIONS = (Object.keys(STATUS_LABELS) as UserStatus[]).map((value) => ({
  value,
  label: STATUS_LABELS[value],
}))
const isStatus = (value: unknown): value is UserStatus =>
  typeof value === 'string' && value in STATUS_LABELS

export function statusLabel(status: string): string {
  return isStatus(status) ? STATUS_LABELS[status] : status
}
export function statusTone(status: string): TagTone {
  return isStatus(status) ? STATUS_TONES[status] : 'neutral'
}

const ROLE_LABELS: Readonly<Record<string, string>> = {
  owner: '所有者',
  admin: '管理员',
  member: '成员',
  viewer: '只读',
}
const MEMBER_STATUS_LABELS: Readonly<Record<string, string>> = {
  active: '正常',
  invited: '已邀请',
  suspended: '已停用',
}
const TENANT_STATUS_LABELS: Readonly<Record<string, string>> = {
  active: '正常',
  frozen: '已冻结',
  suspended: '已停用',
  disabled: '已停用',
}
export const roleLabel = (role: string) => ROLE_LABELS[role] ?? role
export const memberStatusLabel = (status: string) => MEMBER_STATUS_LABELS[status] ?? status
/** 团队状态：已删除优先，其次按状态码。 */
export function tenantStatusLabel(status: string, deleted: boolean): string {
  return deleted ? '已删除' : (TENANT_STATUS_LABELS[status] ?? status)
}

const RESET_STATUS: Readonly<Record<string, { label: string; tone: TagTone }>> = {
  pending: { label: '待使用', tone: 'warn' },
  used: { label: '已使用', tone: 'good' },
  expired: { label: '已过期', tone: 'neutral' },
  voided: { label: '已作废', tone: 'neutral' },
}
export function resetStatus(status: string): { label: string; tone: TagTone } {
  return RESET_STATUS[status] ?? { label: status, tone: 'neutral' }
}

// ---------- 展示 ----------

/** 北京时间（与审计日志页一致），精确到秒；空值显示「—」。 */
export function formatTime(value: string | null | undefined): string {
  return value ? formatAuditTime(value) : '—'
}
/** 后端 int32 可能以字符串返回。 */
export function count(value: number | string | null | undefined): number {
  const number = Number(value ?? 0)
  return Number.isFinite(number) ? number : 0
}
export function isSelf(userId: string, myUserId: string | null | undefined): boolean {
  return !!myUserId && userId.toLowerCase() === myUserId.toLowerCase()
}

// ---------- 登录方式（迁移 085） ----------

const LOGIN_METHOD_LABELS: Readonly<Record<string, string>> = {
  password: '密码',
  google: '谷歌',
}
/**
 * 登录方式标签（分类标签，中性色）：按「密码、谷歌」的固定顺序，未知值显示原文、排在后面并去重。
 * 后端没有返回该字段（旧后端）时为 null，页面显示「—」；返回空数组（既没有密码也没有绑定）时显示「无」。
 */
export function loginMethodLabels(methods: readonly string[] | null | undefined): string[] | null {
  if (!methods) return null
  const known = Object.keys(LOGIN_METHOD_LABELS)
  const unique = [...new Set(methods)]
  return [
    ...known.filter((item) => unique.includes(item)),
    ...unique.filter((item) => !known.includes(item)),
  ].map((item) => LOGIN_METHOD_LABELS[item] ?? item)
}

// ---------- 筛选（与 URL 同步） ----------

export type AdminFilter = 'yes' | 'no' | null
export interface UserFilters {
  q: string
  status: UserStatus | null
  admin: AdminFilter
}
export const EMPTY_FILTERS: UserFilters = { q: '', status: null, admin: null }

export function normalizeFilters(filters: UserFilters): UserFilters {
  return { ...filters, q: [...filters.q.trim()].slice(0, QUERY_MAX).join('') }
}

/** 路由 query：q、status、admin=1|0；默认值不写。 */
export function filtersToQuery(input: UserFilters): Record<string, string> {
  const filters = normalizeFilters(input)
  const query: Record<string, string> = {}
  if (filters.q) query.q = filters.q
  if (filters.status) query.status = filters.status
  if (filters.admin) query.admin = filters.admin === 'yes' ? '1' : '0'
  return query
}
/** 从 URL 还原；未知状态、非 0/1 的 admin 一律丢弃。 */
export function filtersFromQuery(query: Record<string, unknown>): UserFilters {
  return normalizeFilters({
    q: typeof query.q === 'string' ? query.q : '',
    status: isStatus(query.status) ? query.status : null,
    admin: query.admin === '1' ? 'yes' : query.admin === '0' ? 'no' : null,
  })
}
export function filtersKey(filters: UserFilters): string {
  return JSON.stringify(filtersToQuery(filters))
}
export function hasFilters(filters: UserFilters): boolean {
  return Object.keys(filtersToQuery(filters)).length > 0
}
/** 请求参数；cursor / limit 由调用方补充。 */
export function buildQuery(input: UserFilters): AdminUserQuery {
  const filters = normalizeFilters(input)
  const query: AdminUserQuery = {}
  if (filters.q) query.q = filters.q
  if (filters.status) query.status = filters.status
  if (filters.admin) query.isSystemAdmin = filters.admin === 'yes'
  return query
}

const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
/** 抽屉深链 `?user=`：只接受 GUID（夹具账号 user-qa 等非 GUID 不支持深链）。 */
export function selectedFromQuery(query: Record<string, unknown>): string | null {
  return typeof query.user === 'string' && GUID.test(query.user) ? query.user : null
}

/** 详情刷新后同步列表行（最近活跃包含已吊销会话，详情无法推出，保持原值）。 */
export function patchRow(items: readonly AdminUser[], detail: AdminUserDetail): AdminUser[] {
  return items.map((item) =>
    item.userId === detail.userId
      ? {
          ...item,
          email: detail.email,
          displayName: detail.displayName,
          status: detail.status,
          isSystemAdmin: detail.isSystemAdmin,
          isLoginLocked: detail.loginThrottle.isLocked,
          tenantCount: detail.memberships.filter((membership) => !membership.tenantDeleted).length,
        }
      : item,
  )
}

// ---------- 操作 ----------

export type ActionKind =
  | 'disable'
  | 'enable'
  | 'revokeAll'
  | 'revokeSession'
  | 'unlock'
  | 'reset'
  | 'grant'
  | 'revokeAdmin'
export interface PendingAction {
  kind: ActionKind
  /** 仅 revokeSession。 */
  sessionId?: string
}
export interface ActionSpec {
  title: string
  description: string
  /** 额外的提示行（影响范围、限制）。 */
  notes: string[]
  confirmText: string
  destructive: boolean
  reasonRequired: boolean
}

/** 预判不可执行的操作及原因（文案与后端错误码一致）；null 表示可以执行，最终以后端为准。 */
export function actionBlocker(
  kind: ActionKind,
  detail: AdminUserDetail,
  myUserId: string | null | undefined,
): string | null {
  const self = isSelf(detail.userId, myUserId)
  switch (kind) {
    case 'disable':
      if (self) return ERROR_MESSAGES.CANNOT_MODIFY_SELF
      return detail.status === 'pending' ? ERROR_MESSAGES.USER_STATUS_NOT_SWITCHABLE : null
    case 'enable':
      return detail.status === 'pending' ? ERROR_MESSAGES.USER_STATUS_NOT_SWITCHABLE : null
    case 'revokeAdmin':
      return self ? ERROR_MESSAGES.CANNOT_MODIFY_SELF : null
    case 'grant':
    case 'reset':
      return detail.status === 'active' ? null : ERROR_MESSAGES.USER_NOT_ACTIVE
    default:
      return null
  }
}

/** 确认框文案。 */
export function actionSpec(
  action: PendingAction,
  detail: AdminUserDetail,
  myUserId: string | null | undefined,
): ActionSpec {
  const who = detail.displayName?.trim()
    ? `${detail.displayName.trim()}（${detail.email}）`
    : detail.email
  const sessions = count(detail.activeSessionCount)
  const tokens = count(detail.activeMcpTokenCount)
  const self = isSelf(detail.userId, myUserId)
  switch (action.kind) {
    case 'disable':
      return {
        title: '禁用账号',
        description: `确认禁用 ${who}？`,
        notes: [
          `禁用会同时吊销该用户全部有效会话（当前 ${sessions} 个）和其创建的全部有效 MCP 令牌（当前 ${tokens} 个），并作废未使用的重置密码链接；用户的下一次请求即被拒绝。`,
          '重新启用后，被吊销的会话、MCP 令牌和重置链接都不会恢复。',
        ],
        confirmText: '禁用',
        destructive: true,
        reasonRequired: true,
      }
    case 'enable':
      return {
        title: '启用账号',
        description: `确认启用 ${who}？`,
        notes: [
          '启用只把状态改回「启用」，禁用时被吊销的会话和 MCP 令牌不会恢复，用户需要重新登录。',
        ],
        confirmText: '启用',
        destructive: false,
        reasonRequired: true,
      }
    case 'revokeAll': {
      const notes = ['不改变账号状态，用户可以立即重新登录。']
      if (self)
        notes.unshift('这是你自己的账号：你当前正在使用的会话也会被吊销，确认后需要重新登录。')
      return {
        title: '踢下线全部会话',
        description: `确认吊销 ${who} 的全部有效会话（当前 ${sessions} 个）？`,
        notes,
        confirmText: '全部踢下线',
        destructive: true,
        reasonRequired: false,
      }
    }
    case 'revokeSession': {
      const session = detail.sessions.find((item) => item.sessionId === action.sessionId)
      const notes = ['只吊销这一个会话，不改变账号状态，用户可以立即重新登录。']
      if (session?.isCurrent) notes.unshift('这是你当前正在使用的会话：确认后你会立即退出登录。')
      return {
        title: '踢下线该会话',
        description: session
          ? `确认吊销 ${who} 于 ${formatTime(session.createdAt)}（北京时间）登录的会话${session.createdIp ? `（IP ${session.createdIp}）` : ''}？`
          : `确认吊销 ${who} 的这个会话？`,
        notes,
        confirmText: '踢下线',
        destructive: true,
        reasonRequired: false,
      }
    }
    case 'unlock': {
      const throttle = detail.loginThrottle
      return {
        title: '解除登录锁定',
        description: `确认清零 ${who} 的连续登录失败次数（当前 ${count(throttle.consecutiveFailures)} 次）并解除锁定？`,
        notes: [
          throttle.isLocked
            ? `当前锁定至 ${formatTime(throttle.lockedUntil)}（北京时间）。`
            : '该账号当前未被锁定；没有失败记录时不会有任何改动。',
          '不改变账号状态：已禁用的账号解锁后仍然无法登录。',
        ],
        confirmText: '解除锁定',
        destructive: false,
        reasonRequired: false,
      }
    }
    case 'reset': {
      const notes = [
        `链接 ${RESET_LINK_MINUTES} 分钟内有效，只能使用一次；发送成功后，此前未使用的链接作废。`,
        `同一用户 ${RESET_RESEND_SECONDS} 秒内不能重复发送。发送不改密码、不吊销会话；用户设置新密码后，全部会话会被吊销。`,
      ]
      if (detail.passwordReset)
        notes.push(
          `最近一次请求发起于 ${formatTime(detail.passwordReset.requestedAt)}（北京时间），状态：${resetStatus(detail.passwordReset.status).label}。`,
        )
      return {
        title: '发送重置密码邮件',
        description: `确认向 ${detail.email} 发送一次性重置密码链接？`,
        notes,
        confirmText: '发送',
        destructive: false,
        reasonRequired: false,
      }
    }
    case 'grant':
      return {
        title: '授予系统管理员',
        description: `确认授予 ${who} 系统管理员权限？`,
        notes: ['系统管理员可以进入全部后台管理页面；目标用户的下一次请求即生效，不需要重新登录。'],
        confirmText: '授予',
        destructive: false,
        reasonRequired: true,
      }
    case 'revokeAdmin':
      return {
        title: '撤销系统管理员',
        description: `确认撤销 ${who} 的系统管理员权限？`,
        notes: ['目标用户的下一次请求即生效。系统中必须至少保留一个启用状态的系统管理员。'],
        confirmText: '撤销',
        destructive: true,
        reasonRequired: true,
      }
  }
}

/** 原因：去首尾空白，按字符数（非 UTF-16 长度）计；必填时 1–500，选填时最多 500，空串不发送。 */
export function validateReason(
  input: string | undefined,
  required: boolean,
): { value: string; error?: string } {
  const value = (input ?? '').trim()
  if (required && !value) return { value, error: '请填写操作原因' }
  if ([...value].length > REASON_MAX) return { value, error: `原因最多 ${REASON_MAX} 字` }
  return { value }
}
export function reasonLength(input: string): number {
  return [...input.trim()].length
}

// ---------- 错误 ----------

export const ERROR_MESSAGES: Readonly<Record<string, string>> = {
  CANNOT_MODIFY_SELF: '不能对自己的账号执行此操作：不能禁用自己，也不能撤销自己的系统管理员。',
  LAST_SYSTEM_ADMIN: '系统必须至少保留一个启用状态的系统管理员，此操作已被拒绝。',
  USER_STATUS_NOT_SWITCHABLE: '待激活的账号不能禁用或启用。',
  USER_NOT_ACTIVE: '该账号不是启用状态（已禁用或待激活），不能执行此操作。',
  PASSWORD_RESET_RATE_LIMITED: `${RESET_RESEND_SECONDS} 秒内已向该用户发送过重置邮件，请稍后再试。`,
  PASSWORD_RESET_SUPERSEDED:
    '发送期间账号状态发生了变化（用户已用旧链接改了密码，或账号被禁用后又启用），刚发出的链接不可用，可以立即重新发送。',
  PASSWORD_RESET_NOT_CONFIGURED:
    '服务端未配置重置链接地址（Auth:PasswordReset:SiteUrl），无法发送重置邮件。',
  EMAIL_SEND_FAILED: '邮件发送失败，没有生成新链接，此前发出的链接仍然有效，可以立即重试。',
  EMAIL_NOT_CONFIGURED: '服务端未配置发信邮箱，无法发送重置邮件。',
  PASSWORD_RESET_SCHEMA_NOT_MIGRATED: '服务端缺少迁移 073，暂时不能发送重置邮件。',
  AUTH_THROTTLE_SCHEMA_NOT_MIGRATED: '服务端缺少迁移 045，用户管理暂不可用。',
  INVALID_REASON: `原因无效：必填时需填写 1–${REASON_MAX} 字，选填时最多 ${REASON_MAX} 字。`,
  USER_NOT_FOUND: '用户不存在或已被删除。',
  SESSION_NOT_FOUND: '该会话已失效或不属于此用户，会话列表已刷新。',
  INVALID_CURSOR: '翻页位置已失效，已从第一页重新加载。',
  INVALID_QUERY: `搜索词最多 ${QUERY_MAX} 字。`,
  ADMIN_REQUIRED: '需要系统管理员权限。',
}
/** 写操作失败后需要重新读取详情的错误（数据已在别处变化）。 */
export const REFRESH_ON_ERROR: ReadonlySet<string> = new Set([
  'CANNOT_MODIFY_SELF',
  'LAST_SYSTEM_ADMIN',
  'USER_STATUS_NOT_SWITCHABLE',
  'USER_NOT_ACTIVE',
  'PASSWORD_RESET_SUPERSEDED',
  'SESSION_NOT_FOUND',
])

export function userErrorCode(failure: unknown): string | null {
  return failure instanceof ApiError ? failure.code : null
}
export function userErrorMessage(failure: unknown): string {
  const code = userErrorCode(failure)
  return (code && ERROR_MESSAGES[code]) || errorMessage(failure)
}

// ---------- 成功提示 ----------

export function statusToast(
  target: 'active' | 'disabled',
  result: {
    changed: boolean
    revokedSessionCount: number | string
    revokedMcpTokenCount: number | string
  },
): string {
  if (!result.changed)
    return target === 'disabled' ? '账号已是禁用状态，未做改动' : '账号已是启用状态，未做改动'
  if (target === 'active') return '账号已启用'
  return `账号已禁用，吊销 ${count(result.revokedSessionCount)} 个会话、${count(result.revokedMcpTokenCount)} 个 MCP 令牌`
}
export function revokeToast(revoked: number | string): string {
  const n = count(revoked)
  return n ? `已踢下线 ${n} 个会话` : '没有需要吊销的有效会话'
}
export function unlockToast(changed: boolean): string {
  return changed ? '已解除登录锁定' : '该账号没有登录锁定或失败记录，未做改动'
}
export function resetToast(expiresAt: string): string {
  return `重置邮件已发送，链接将于 ${formatTime(expiresAt)}（北京时间）过期`
}
export function systemAdminToast(target: boolean, changed: boolean): string {
  if (!changed) return target ? '该账号已是系统管理员，未做改动' : '该账号不是系统管理员，未做改动'
  return target ? '已授予系统管理员' : '已撤销系统管理员'
}
