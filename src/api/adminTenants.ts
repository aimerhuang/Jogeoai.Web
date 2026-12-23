import request from '@/utils/request'
import type { Schema } from '@/types'

export type AdminTenant = Schema<'AdminTenantListItem'>
export type AdminTenantDetail = Schema<'AdminTenantDetailView'>
export type AdminTenantMember = Schema<'AdminTenantMemberView'>
export type AdminTenantBrand = Schema<'AdminTenantBrandView'>
export type AdminTenantFreeze = Schema<'AdminTenantFreezeView'>
export type AdminTenantLedgerEntry = Schema<'AdminTenantLedgerEntryView'>
export type AdminTenantStatusResult = Schema<'AdminTenantStatusResult'>
export type AdminTenantMemberResult = Schema<'AdminTenantMemberResult'>
export type TenantSubscriptionEvent = Schema<'SubscriptionEventView'>
export type PlanFeatures = Schema<'PlanFeaturesView'>
export type UsageItem = Schema<'UsageItem'>
export interface AdminTenantPage {
  items: AdminTenant[]
  nextCursor: string | null
}

export type TenantRole = 'owner' | 'admin' | 'member' | 'viewer'
/** 调整成员：角色与状态恰好给一个（两个都给或都不给，后端返回 400 INVALID_MEMBER_UPDATE）。 */
export type MemberChange =
  { role: TenantRole; status?: never } | { status: 'active' | 'suspended'; role?: never }
/** 加入成员的目标：用户 ID 与邮箱恰好给一个（否则后端返回 400 INVALID_MEMBER_TARGET）。 */
export type MemberTarget = { userId: string; email?: never } | { email: string; userId?: never }

/**
 * 列表条件；省略的条件不过滤。q 最多 200 字符；expiringWithinDays 1–90（默认 7），只在 expiry = expiring 时生效；
 * limit 1–100（默认 50）。
 */
export interface AdminTenantQuery {
  q?: string
  tenantId?: string
  memberEmail?: string
  status?: 'active' | 'frozen'
  planCode?: string
  expiry?: 'expired' | 'expiring'
  expiringWithinDays?: number
  appChannelOpen?: boolean
  cursor?: string
  limit?: number
}

const path = (tenantId: string) => `/admin/tenants/${encodeURIComponent(tenantId)}`
/** 允许超出成员上限：只在为真时写入请求体。 */
const exceed = (allow?: boolean) => (allow ? { allowExceedMemberLimit: true } : {})

/**
 * 系统管理员的后台租户管理（无迁移，审计依赖 072）。非管理员 401 / 403 ADMIN_REQUIRED；租户不存在或已删除 404 TENANT_NOT_FOUND。
 * 三个写接口的原因必填（1–500 字）；真正产生变更时写后台审计，无变化时 changed = false。
 */
export const adminTenantsApi = {
  list: (params: AdminTenantQuery = {}, signal?: AbortSignal) =>
    request.get<AdminTenantPage>('/admin/tenants', { params, signal }),
  detail: (tenantId: string, signal?: AbortSignal) =>
    request.get<AdminTenantDetail>(path(tenantId), { signal }),
  /** 冻结 / 恢复：只改租户状态，不动计划、令牌、会话、任务和订阅。 */
  setStatus: (tenantId: string, status: 'active' | 'frozen', reason: string) =>
    request.put<AdminTenantStatusResult>(`${path(tenantId)}/status`, { status, reason }),
  /** 改成员角色或状态（一次一项）。停用时吊销该成员在本租户的 MCP 令牌；恢复受成员上限约束。 */
  updateMember: (
    tenantId: string,
    userId: string,
    change: MemberChange,
    reason: string,
    allowExceedMemberLimit?: boolean,
  ) =>
    request.patch<AdminTenantMemberResult>(
      `${path(tenantId)}/members/${encodeURIComponent(userId)}`,
      {
        ...(change.role !== undefined ? { role: change.role } : { status: change.status }),
        reason,
        ...exceed(allowExceedMemberLimit),
      },
    ),
  /** 把已注册且启用的账号加入租户，直接成为正常成员；受成员上限约束。 */
  addMember: (
    tenantId: string,
    target: MemberTarget,
    role: TenantRole,
    reason: string,
    allowExceedMemberLimit?: boolean,
  ) =>
    request.post<AdminTenantMemberResult>(`${path(tenantId)}/members`, {
      ...(target.userId !== undefined ? { userId: target.userId } : { email: target.email }),
      role,
      reason,
      ...exceed(allowExceedMemberLimit),
    }),
}
