/** devices-fixture.mjs 中被 TypeScript 测试导入的导出（夹具本身是无类型的 Node 模块，供冒烟服务与测试共用）。 */
import type { FixtureResponse } from './reputation-fixture.mjs'

/**
 * 设备管理页的终端 / 设备 / 绑定（GET /admin/collector-app/nodes、/devices、/bindings）、授权码与采集参数
 * （GET / PUT /admin/collector-runtime-settings）路由；不匹配时返回 null。
 */
export function handleDevices<T = unknown>(
  method: string,
  path: string,
  body: unknown,
  context: { isAdmin: boolean; query?: URLSearchParams },
): FixtureResponse<T> | null
