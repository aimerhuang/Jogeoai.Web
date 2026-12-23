/**
 * 跨租户只读视角（Trellis 12-12-admin-view-frontend）的状态与纯逻辑：状态类型、sessionStorage 读写清与校验、
 * 交接片段的编码与解析、剩余时间、快捷原因、错误码说明。不依赖 Vue。
 *
 * 只读状态只存在于当前标签页的 sessionStorage（键 `jogeoai:admin-view`），从不写进保存「当前团队」「当前品牌」的 localStorage。
 * 查看权来自服务端视图会话（POST /admin/view-sessions），状态里没有任何凭证：伪造状态最多让标签页显示只读外观，
 * 随后所有带 `X-Admin-View-Tenant-Id` 的请求都会被后端以 403 ADMIN_VIEW_SESSION_REQUIRED 拒绝。
 */
import type { Schema } from '@/types'
import { ApiError } from '@/utils/request'
import { REASON_MAX, validateReason } from '@/views/Admin/Users/logic'

export { REASON_MAX }

/** 只读状态；字段来源见 design.md 4.1。 */
export interface AdminViewState {
  /** 视图会话标识（创建 / 续期响应），退出时结束它。 */
  viewSessionId: string
  /** 目标租户；只读请求头的值。 */
  tenantId: string
  tenantName: string
  /** 租户状态：active 或 frozen。 */
  tenantStatus: string
  isSystemTenant: boolean
  /** 到期时间（ISO 8601，UTC）。 */
  expiresAt: string
  /** 当前品牌；进入时是入口品牌，之后随切换器更新。没有时为空串。 */
  siteId: string
  /** 管理员最近一次填写的原因，续期时预填。 */
  reason: string
  /** 创建会话的管理员；会话换人后作废本标签页的只读状态。 */
  adminUserId: string
}

export const ADMIN_VIEW_STORAGE_KEY = 'jogeoai:admin-view'
/** 视图会话固定时长（后端 AdminViewSessionRules.Lifetime），只用于说明文案。 */
export const ADMIN_VIEW_SESSION_MINUTES = 60
/** 交接地址所在的路由。 */
export const ADMIN_VIEW_ENTER_PATH = '/admin-view/enter'
/** 快捷原因：点选即把文本框内容换成该项，之后仍可修改。 */
export const ADMIN_VIEW_QUICK_REASONS = ['排查采集异常', '客户咨询', '例行巡检'] as const

const FIELD_MAX = 2000
/** 交接片段的上限：超过它的片段不可能由入口生成，直接按无效处理。 */
const HANDOFF_MAX = 16_384

function text(value: unknown): string | null {
  return typeof value === 'string' && value.length <= FIELD_MAX ? value : null
}

/** 校验并规整一个来路不明的对象；任何字段不合格都返回 null（当作没有只读状态）。 */
export function normalizeAdminViewState(value: unknown): AdminViewState | null {
  if (!value || typeof value !== 'object') return null
  const raw = value as Record<string, unknown>
  const viewSessionId = text(raw.viewSessionId)?.trim()
  const tenantId = text(raw.tenantId)?.trim()
  const adminUserId = text(raw.adminUserId)?.trim()
  const expiresAt = text(raw.expiresAt)
  const tenantName = text(raw.tenantName)
  const tenantStatus = text(raw.tenantStatus)
  const siteId = raw.siteId === undefined || raw.siteId === null ? '' : text(raw.siteId)
  const reason = raw.reason === undefined ? '' : text(raw.reason)
  if (!viewSessionId || !tenantId || !adminUserId || !expiresAt) return null
  if (tenantName === null || tenantStatus === null || siteId === null || reason === null)
    return null
  if (typeof raw.isSystemTenant !== 'boolean') return null
  if (Number.isNaN(Date.parse(expiresAt))) return null
  if ([...reason].length > REASON_MAX) return null
  return {
    viewSessionId,
    tenantId,
    tenantName,
    tenantStatus: tenantStatus || 'active',
    isSystemTenant: raw.isSystemTenant,
    expiresAt,
    siteId: siteId.trim(),
    reason,
    adminUserId,
  }
}

function sessionStore(): Storage | null {
  try {
    return typeof sessionStorage === 'undefined' ? null : sessionStorage
  } catch {
    return null
  }
}

/** 读本标签页的只读状态；没有、读不到或数据损坏时返回 null。 */
export function readAdminViewState(): AdminViewState | null {
  try {
    const raw = sessionStore()?.getItem(ADMIN_VIEW_STORAGE_KEY)
    return raw ? normalizeAdminViewState(JSON.parse(raw)) : null
  } catch {
    return null
  }
}

export function writeAdminViewState(state: AdminViewState) {
  try {
    sessionStore()?.setItem(ADMIN_VIEW_STORAGE_KEY, JSON.stringify(state))
  } catch {
    /* 无法持久化时只在内存里生效，刷新即退出只读视角 */
  }
}

export function clearAdminViewState() {
  try {
    sessionStore()?.removeItem(ADMIN_VIEW_STORAGE_KEY)
  } catch {
    /* 忽略 */
  }
}

// ---------- 交接片段 ----------
//
// 管理员标签页创建会话后打开 `/admin-view/enter#av=<base64url(JSON)>`。不用 `k=v&…` 的明文格式：
// Vue Router 给出的 `to.hash` 已经解码过一次，原因里的 `&`、`%`、`+` 会被拆错。base64url 的字符不受解码影响。

const HANDOFF_PREFIX = 'av='

function toBase64Url(value: string): string {
  const bytes = new TextEncoder().encode(value)
  let binary = ''
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

function fromBase64Url(value: string): string | null {
  if (!/^[A-Za-z0-9_-]*$/.test(value)) return null
  try {
    const padded = value.replace(/-/g, '+').replace(/_/g, '/')
    const binary = atob(padded + '='.repeat((4 - (padded.length % 4)) % 4))
    const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0))
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    return null
  }
}

/** 交接片段（不含 `#`）。 */
export function encodeAdminViewHandoff(state: AdminViewState): string {
  return HANDOFF_PREFIX + toBase64Url(JSON.stringify({ v: 1, ...state }))
}

/** 交接地址：`/admin-view/enter#av=…`。 */
export function adminViewHandoffUrl(state: AdminViewState): string {
  return `${ADMIN_VIEW_ENTER_PATH}#${encodeAdminViewHandoff(state)}`
}

/** 从路由的 hash（可带 `#`）解析只读状态；缺字段、时间无效、超长或版本不符时返回 null。 */
export function parseAdminViewHandoff(hash: string): AdminViewState | null {
  const body = hash.startsWith('#') ? hash.slice(1) : hash
  if (!body.startsWith(HANDOFF_PREFIX) || body.length > HANDOFF_MAX) return null
  const json = fromBase64Url(body.slice(HANDOFF_PREFIX.length))
  if (!json) return null
  try {
    const parsed = JSON.parse(json) as Record<string, unknown>
    if (!parsed || parsed.v !== 1) return null
    return normalizeAdminViewState(parsed)
  } catch {
    return null
  }
}

/** 判断交接片段是否过期时容忍的时钟误差（浏览器与服务器时间不一致）。 */
export const ADMIN_VIEW_HANDOFF_CLOCK_SKEW_MS = 30_000

/**
 * 交接片段里的会话按浏览器时钟是否已过期（超过 `expiresAt` 30 秒以上）。过期的片段不进入只读视角：
 * 进去后第一个请求就会得到 403 ADMIN_VIEW_SESSION_REQUIRED，不如直接在落地页说明。
 */
export function isAdminViewHandoffExpired(
  state: Pick<AdminViewState, 'expiresAt'>,
  now: number = Date.now(),
): boolean {
  const end = Date.parse(state.expiresAt)
  return Number.isNaN(end) || now - end > ADMIN_VIEW_HANDOFF_CLOCK_SKEW_MS
}

// ---------- 创建 / 续期响应 → 状态 ----------

/** 创建或续期接口的响应（生成类型 AdminViewSessionView；siteId 必有，可能为 null）。 */
export type AdminViewSessionResponse = Schema<'AdminViewSessionView'>

/**
 * 用响应生成只读状态。`siteId` 取请求时的品牌（响应里的入口品牌与请求一致；续期时保持当前选择）。
 */
export function stateFromSession(
  session: AdminViewSessionResponse,
  extra: { adminUserId: string; reason: string; siteId?: string | null },
): AdminViewState {
  return {
    viewSessionId: session.viewSessionId,
    tenantId: session.tenant.tenantId,
    tenantName: session.tenant.name,
    tenantStatus: session.tenant.status || 'active',
    isSystemTenant: session.tenant.isSystemTenant === true,
    expiresAt: session.expiresAt,
    siteId: (extra.siteId ?? session.siteId ?? '').trim(),
    reason: extra.reason,
    adminUserId: extra.adminUserId,
  }
}

// ---------- 剩余时间 ----------

export function remainingMs(expiresAt: string, now: number = Date.now()): number {
  const end = Date.parse(expiresAt)
  return Number.isNaN(end) ? 0 : Math.max(0, end - now)
}

/** 浏览器时钟下是否已到期。只用于横幅显示，是否真正到期以服务器的 403 为准。 */
export function isAdminViewExpired(expiresAt: string, now: number = Date.now()): boolean {
  return remainingMs(expiresAt, now) <= 0
}

/** `mm:ss`；超过一小时时分钟数照常累加（60:00）。 */
export function formatRemaining(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000))
  const minutes = Math.floor(total / 60)
  const seconds = total % 60
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`
}

// ---------- 原因 ----------

/** 必填、去首尾空白后 1–500 字符（与后端 AdminAuditReason.NormalizeRequired 一致）。 */
export function validateViewReason(input: string | undefined): { value: string; error?: string } {
  const result = validateReason(input, true)
  if (result.error && !result.value) return { value: result.value, error: '请填写查看原因' }
  return result
}

// ---------- 错误码说明（进入对话框与续期对话框共用） ----------

export const ADMIN_VIEW_SCHEMA_NOT_MIGRATED_CODE = 'ADMIN_VIEW_SCHEMA_NOT_MIGRATED'
export const ADMIN_VIEW_SESSION_NOT_FOUND_CODE = 'ADMIN_VIEW_SESSION_NOT_FOUND'

/** 创建（进入 / 续期）视图会话时各错误码的中文说明；其余错误沿用响应文案。 */
export const ADMIN_VIEW_START_ERRORS: Readonly<Record<string, string>> = {
  INVALID_REASON: `原因无效：请填写 1–${REASON_MAX} 字的查看原因。`,
  INVALID_ADMIN_VIEW_TENANT: '租户标识缺失或无效，请回到租户列表重新进入。',
  TENANT_NOT_FOUND: '该团队不存在或已被删除。',
  RESOURCE_NOT_FOUND: '该品牌已不在这个团队下，请从租户详情进入。',
  [ADMIN_VIEW_SCHEMA_NOT_MIGRATED_CODE]: '只读视角尚未启用：服务端缺少视图会话表的迁移。',
}

export function adminViewStartErrorMessage(error: unknown): string {
  if (error instanceof ApiError) return ADMIN_VIEW_START_ERRORS[error.code] ?? error.message
  return error instanceof Error ? error.message : '操作失败，请重试。'
}

/** 只读标签页里「无法继续查看」对话框按错误码给出的说明。 */
export const ADMIN_VIEW_UNAVAILABLE_REASONS: Readonly<Record<string, string>> = {
  ADMIN_REQUIRED: '你的系统管理员身份已被撤销，无法继续查看。',
  TENANT_NOT_FOUND: '该团队已不存在。',
  [ADMIN_VIEW_SCHEMA_NOT_MIGRATED_CODE]:
    '服务端的只读视角已停用（缺少视图会话表），请联系负责发布的同事。',
}

export function adminViewUnavailableReason(code: string | null | undefined): string {
  return (
    (code && ADMIN_VIEW_UNAVAILABLE_REASONS[code]) || '只读视角已无法继续使用，请退出后重新进入。'
  )
}

/** 退出后回到的后台地址：租户标识是 GUID 时带上它，打开对应的租户详情。 */
export function adminViewExitUrl(tenantId: string): string {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(tenantId)
    ? `/admin/tenants?tenant=${tenantId}`
    : '/admin/tenants'
}
