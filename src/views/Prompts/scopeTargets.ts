import { collectionApi } from '@/api/collection'
import { scopeTargetsFrom } from './create/logic'
import type { ScopeTarget } from './create/types'

/**
 * 提问范围可选的平台：品牌已启用、且在平台目录中的。全系统停用或套餐不含的平台不在目录里，
 * 品牌配置仍会带回它们（已启用、不可用），这里不列出；提交时省略它们不影响已保存的范围。
 */
export async function loadScopeTargets(
  siteId: string,
  signal?: AbortSignal,
): Promise<ScopeTarget[]> {
  const [view, catalog] = await Promise.all([
    collectionApi.targets(siteId, signal),
    collectionApi.catalog(signal),
  ])
  return scopeTargetsFrom(view.platforms, catalog)
}
