/** subscription-fixture.mjs 中被 TypeScript 测试导入的导出（夹具本身是无类型的 Node 模块，供冒烟服务与测试共用）。 */
import type { FixtureResponse } from './reputation-fixture.mjs'

/** 当前订阅视图（GET /subscription 的响应体）；字段以夹具实现为准。 */
export function subscriptionView(): any

/** 套餐、订阅、卡密与审计日志路由；不属于本夹具的路径返回 null。 */
export function handleSubscription<T = unknown>(
  method: string,
  path: string,
  url: URL,
  body: unknown,
): FixtureResponse<T> | null

/** 供其他夹具追加一条审计记录；`tenant` 为 { tenantId, tenantName }，没有时为全局操作。 */
export function appendAuditRecord(record: {
  action: string
  targetType: string
  targetId: string
  tenant?: { tenantId: string; tenantName: string } | null
  reason?: string | null
  before?: unknown
  after?: unknown
}): void
