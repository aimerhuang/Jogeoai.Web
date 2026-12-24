/** reputation-fixture.mjs 中被 TypeScript 测试导入的导出（夹具本身是无类型的 Node 模块，供冒烟服务与测试共用）。 */
export interface FixtureResponse<T> {
  status: number
  body: T
}

/** GET /sites/brand-a/analytics/reputation → { status, body }；其余路由返回 null。 */
export function handleReputation<T = unknown>(
  method: string,
  path: string,
  url: URL,
  context: { records: readonly unknown[]; configured?: readonly string[] },
): FixtureResponse<T> | null
