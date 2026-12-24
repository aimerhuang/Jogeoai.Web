/** prompt-matrix-fixture.mjs 中被 TypeScript 测试导入的导出（夹具本身是无类型的 Node 模块，供冒烟服务与测试共用）。 */
import type { PromptMatrix } from '../src/api/platformContract'

/** GET /sites/brand-a/analytics/prompt-matrix 的响应体（meta 只有快照字段）；platforms 为已启用平台的 platformKey。 */
export function promptMatrix(
  params: URLSearchParams,
  source: {
    records: readonly unknown[]
    prompts: readonly { promptId: string; groupId: string | null }[]
    groups: readonly { groupId: string; name: string }[]
    platforms?: readonly string[]
  },
): PromptMatrix
