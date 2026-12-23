// 类型引用 OpenAPI 生成类型（2026-12-12 按本机 5260 重新生成）。
// 来源：Jogeoai.Api 的 src/Jogeoai.Domain/AdminViewModels.cs 与 Controllers/AdminViewSessionsController.cs。
import request from '@/utils/request'
import type { Schema } from '@/types'

/**
 * 创建（或续期）视图会话的请求体。生成类型三个字段都必填且可空：
 * tenantId 不能是全零 GUID；siteId 给了就必须属于该租户（否则 404 RESOURCE_NOT_FOUND），不选品牌传 null；
 * reason 去掉首尾空白后 1–500 字符。
 */
export type AdminViewSessionCreateRequest = Schema<'AdminViewSessionCreateRequest'>

/** 视图会话所查看的租户；status 为 active 或 frozen。 */
export type AdminViewSessionTenantView = Schema<'AdminViewSessionTenantView'>

/** 创建或续期得到的视图会话；`expiresAt` 固定为创建后 60 分钟。 */
export type AdminViewSessionView = Schema<'AdminViewSessionView'>

/** 结束视图会话的结果；会话已经结束或已经到期时 `changed=false`。 */
export type AdminViewSessionEndResult = Schema<'AdminViewSessionEndResult'>

/**
 * 系统管理员的跨租户只读视角（仅系统管理员；未登录 401，非管理员 403 ADMIN_REQUIRED）。
 * 两个接口都不带任何租户头（`skipTenant`）：后端会忽略只读头，前端也不依赖这一点。
 * 创建错误：400 INVALID_REASON / INVALID_ADMIN_VIEW_TENANT，404 TENANT_NOT_FOUND / RESOURCE_NOT_FOUND，
 * 503 ADMIN_VIEW_SCHEMA_NOT_MIGRATED。结束错误：404 ADMIN_VIEW_SESSION_NOT_FOUND，503 ADMIN_VIEW_SCHEMA_NOT_MIGRATED。
 */
export const adminViewApi = {
  /** 进入或续期：同一管理员对同一租户已有未结束的会话时先将其关闭。 */
  start: (body: AdminViewSessionCreateRequest) =>
    request.post<AdminViewSessionView>(
      '/admin/view-sessions',
      { tenantId: body.tenantId, siteId: body.siteId || null, reason: body.reason },
      { skipTenant: true },
    ),
  /** 主动结束自己的视图会话（无请求体）。 */
  end: (viewSessionId: string) =>
    request.post<AdminViewSessionEndResult>(
      `/admin/view-sessions/${encodeURIComponent(viewSessionId)}/end`,
      undefined,
      { skipTenant: true },
    ),
}
