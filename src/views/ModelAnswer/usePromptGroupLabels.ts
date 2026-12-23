import { promptsApi } from '@/api/prompts'
import { loadPromptGroupOptions } from '@/composables/analyticsOptions'
import { useResource } from '@/composables/useResource'
import { useBrandStore } from '@/stores/brand'

/** 全部未归档提问的 promptId → groupId（逐页 100 条）。 */
async function loadPromptGroupIds(
  siteId: string,
  signal: AbortSignal,
): Promise<Map<string, string>> {
  const map = new Map<string, string>()
  let cursor: string | undefined
  const visited = new Set<string>()
  do {
    const page = await promptsApi.list(siteId, { limit: 100, cursor }, signal)
    for (const item of page.items) if (item.groupId) map.set(item.promptId, item.groupId)
    cursor = page.nextCursor ?? undefined
    if (cursor && visited.has(cursor)) break
    if (cursor) visited.add(cursor)
  } while (cursor)
  return map
}

/**
 * 详情元信息里的分组名：按品牌懒加载一次 promptId → 分组名。
 * 提问已删除、未分组或加载失败时返回 null，页面静默不显示分组。
 */
export function usePromptGroupLabels(contextKey: () => string) {
  const brand = useBrandStore()
  const resource = useResource(contextKey, async (signal) => {
    const siteId = brand.currentBrandId
    const [groups, promptGroups] = await Promise.all([
      loadPromptGroupOptions(siteId, signal),
      loadPromptGroupIds(siteId, signal),
    ])
    const names = new Map(groups.map((group) => [group.value, group.label]))
    const labels = new Map<string, string>()
    for (const [promptId, groupId] of promptGroups) {
      const name = names.get(groupId)
      if (name) labels.set(promptId, name)
    }
    return labels
  })

  function groupName(promptId: string | null | undefined): string | null {
    if (!promptId) return null
    return resource.data.value?.get(promptId) ?? null
  }

  return { groupName, loading: resource.loading }
}
