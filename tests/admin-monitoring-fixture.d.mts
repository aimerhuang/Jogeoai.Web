/** admin-monitoring-fixture.mjs 中被 TypeScript 测试导入的导出（夹具本身是无类型的 Node 模块，供冒烟服务与测试共用）。 */
import type { FixtureResponse } from './reputation-fixture.mjs'

/**
 * 后台任务监控的 4 个查询、「全局补采」（POST /admin/monitoring/backfill-today）以及 App 容量 / Cloro key 池；
 * 不匹配时返回 null。idempotencyKey 为请求头 Idempotency-Key，body 为 JSON 请求体。
 */
export function handleAdminMonitoring<T = unknown>(
  method: string,
  path: string,
  url: URL | null,
  context: { isAdmin: boolean; idempotencyKey?: string; body?: unknown },
): FixtureResponse<T> | null
