import request from '@/utils/request'
import type { Schema } from '@/types'

/** 一条后台审计记录；before / after 为后端白名单摘要（任意 JSON），按 unknown 处理。 */
export type AuditLog = Omit<Schema<'AdminAuditLogView'>, 'before' | 'after'> & {
  before: unknown
  after: unknown
}
export type AuditLogActor = Schema<'AdminAuditActorView'>
export interface AuditLogPage {
  items: AuditLog[]
  nextCursor: string | null
}

/** 查询条件；省略的条件不过滤。from（含）/ to（不含）必须带时区，targetId 只能与 targetType 一起使用。 */
export interface AuditLogQuery {
  actorUserId?: string
  action?: string
  tenantId?: string
  targetType?: string
  targetId?: string
  from?: string
  to?: string
  cursor?: string
  limit?: number
}

/** 系统管理员的后台审计日志（只读）；非管理员 401 / 403，未迁移 072 时 503 ADMIN_AUDIT_SCHEMA_NOT_MIGRATED。 */
export const auditLogsApi = {
  list: (params: AuditLogQuery = {}, signal?: AbortSignal) =>
    request.get<AuditLogPage>('/admin/audit-logs', { params, signal }),
}
