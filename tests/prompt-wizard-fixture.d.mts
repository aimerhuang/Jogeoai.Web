/** prompt-wizard-fixture.mjs 中被 TypeScript 测试导入的导出（夹具本身是无类型的 Node 模块，供冒烟服务与测试共用）。 */
import type { PromptView } from '../src/api/platformContract'
import type { FixtureResponse } from './reputation-fixture.mjs'

/** 新增监测问题的接口；context.prompts 会被写入。不属于本夹具的路径运行时返回 null。 */
export function handlePromptWizard<T = any>(
  method: string,
  path: string,
  body: unknown,
  headers: Record<string, string>,
  context: { prompts: any[]; promptGroups: any[] },
): FixtureResponse<T>
/** 夹具内的提问 → 对外视图（附带 domesticEligibility）。 */
export function promptView(prompt: any): PromptView
