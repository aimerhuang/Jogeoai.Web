import request from '@/utils/request'
import type { Schema } from '@/types'

export type AdminUser = Schema<'AdminUserListItem'>
export type AdminUserDetail = Schema<'AdminUserDetailView'>
export type AdminUserSession = Schema<'AdminUserSessionView'>
export type AdminUserMembership = Schema<'AdminUserMembershipView'>
export type AdminUserPasswordReset = Schema<'AdminUserPasswordResetView'>
export type AdminUserStatusResult = Schema<'AdminUserStatusResult'>
export type AdminUserSessionsRevokeResult = Schema<'AdminUserSessionsRevokeResult'>
export type AdminUserUnlockResult = Schema<'AdminUserUnlockResult'>
export type AdminUserPasswordResetResult = Schema<'AdminUserPasswordResetResult'>
export type AdminUserSystemAdminResult = Schema<'AdminUserSystemAdminResult'>
export interface AdminUserPage {
  items: AdminUser[]
  nextCursor: string | null
}

/** 列表条件；省略的条件不过滤。q 最多 200 字符，limit 1–100（默认 50）。 */
export interface AdminUserQuery {
  q?: string
  status?: 'active' | 'disabled' | 'pending'
  isSystemAdmin?: boolean
  cursor?: string
  limit?: number
}

const path = (userId: string) => `/admin/users/${encodeURIComponent(userId)}`
/** 可选原因：空串不发送（后端把全空白视为非法）。 */
const optionalReason = (reason?: string) => (reason ? { reason } : {})

/**
 * 系统管理员的后台用户管理（迁移 073）。非管理员 401 / 403 ADMIN_REQUIRED；用户不存在 404 USER_NOT_FOUND。
 * 写操作在真正产生变更时写后台审计；无变化时 changed = false。
 */
export const adminUsersApi = {
  list: (params: AdminUserQuery = {}, signal?: AbortSignal) =>
    request.get<AdminUserPage>('/admin/users', { params, signal }),
  detail: (userId: string, signal?: AbortSignal) =>
    request.get<AdminUserDetail>(path(userId), { signal }),
  /** 禁用 / 启用；原因必填（1–500 字）。禁用同时吊销全部会话与 MCP 令牌、作废未使用的重置链接。 */
  setStatus: (userId: string, status: 'active' | 'disabled', reason: string) =>
    request.put<AdminUserStatusResult>(`${path(userId)}/status`, { status, reason }),
  /** 踢下线：全部会话，或指定一个会话。原因可选。 */
  revokeSessions: (userId: string, sessionId: string | null, reason?: string) =>
    request.post<AdminUserSessionsRevokeResult>(
      `${path(userId)}/sessions/revoke`,
      sessionId
        ? { scope: 'session', sessionId, ...optionalReason(reason) }
        : { scope: 'all', ...optionalReason(reason) },
    ),
  unlockLogin: (userId: string, reason?: string) =>
    request.post<AdminUserUnlockResult>(`${path(userId)}/unlock-login`, optionalReason(reason)),
  /** 发送重置密码邮件；响应只有链接过期时间（30 分钟）。同一用户 60 秒内只能发一次。 */
  sendPasswordReset: (userId: string, reason?: string) =>
    request.post<AdminUserPasswordResetResult>(
      `${path(userId)}/password-reset`,
      optionalReason(reason),
    ),
  /** 授予 / 撤销系统管理员；原因必填（1–500 字）。 */
  setSystemAdmin: (userId: string, isSystemAdmin: boolean, reason: string) =>
    request.put<AdminUserSystemAdminResult>(`${path(userId)}/system-admin`, {
      isSystemAdmin,
      reason,
    }),
}
