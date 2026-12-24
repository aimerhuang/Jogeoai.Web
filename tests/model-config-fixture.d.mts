/** model-config-fixture.mjs 中被 TypeScript 测试导入的导出（夹具本身是无类型的 Node 模块，供冒烟服务与测试共用）。 */

/** 后台模型配置接口 → { status, body }；不归本夹具处理的路径实际返回 null，测试先判断。响应体结构由各接口决定。 */
export function handleModelConfig(
  method: string,
  path: string,
  body: unknown,
  isAdmin: boolean,
  idempotencyKey?: string,
  params?: URLSearchParams,
): { status: number; body: any }

/** 平台目录随后台设置变化后的可用状态。 */
export function modelFixtureCatalog<
  T extends { platformKey: string; group: string; available: boolean },
>(platforms: readonly T[]): (T & { unavailableMessage: string | null })[]

export function disabledEngines(): Set<string>
export function disabledChannels(): Set<string>
