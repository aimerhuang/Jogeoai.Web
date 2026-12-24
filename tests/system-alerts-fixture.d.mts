/** system-alerts-fixture.mjs 中被 TypeScript 测试导入的导出（夹具本身是无类型的 Node 模块，供冒烟服务与测试共用）。 */
import type { FixtureResponse } from './reputation-fixture.mjs'

/** 系统告警的 3 个接口（GET /admin/system-alerts、/summary、PATCH /{id}）；不匹配时返回 null。 */
export function handleSystemAlerts<T = unknown>(
  method: string,
  path: string,
  url: URL,
  body: unknown,
  context: { isAdmin: boolean },
): FixtureResponse<T> | null
