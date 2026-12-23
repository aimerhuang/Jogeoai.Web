import { computed } from 'vue'
import { promptsApi } from '@/api/prompts'
import { useBrandStore } from '@/stores/brand'
import { useUserStore } from '@/stores/user'
import { useResource } from '@/composables/useResource'

/** 侧边栏「用户提问」角标：当前品牌已启用提问数；加载失败不显示。 */
export function usePromptBadge() {
  const user = useUserStore()
  const brand = useBrandStore()
  const resource = useResource(
    () => (brand.currentBrandId ? `${user.contextKey}:${brand.currentBrandId}` : ''),
    (signal) => promptsApi.summary(brand.currentBrandId, signal),
  )
  const enabledCount = computed(() => {
    const value = resource.data.value?.enabledCount
    if (value === undefined || value === null) return undefined
    const count = Number(value)
    return Number.isFinite(count) ? count : undefined
  })
  return { enabledCount, reload: resource.reload }
}
