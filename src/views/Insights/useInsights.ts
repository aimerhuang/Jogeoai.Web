import { ref, watch } from 'vue'
import { withoutLegacyScope } from '@/utils/collectionScope'
import { useRoute, useRouter } from 'vue-router'
import { analyticsApi } from '@/api/visibility'
import {
  loadEngineOptions,
  loadPromptGroupOptions,
  loadPromptOptions,
  loadTagOptions,
  resolveGroupPromptIds,
} from '@/composables/analyticsOptions'
import { brandChangedSinceLastPage } from '@/composables/brandScope'
import { useResource } from '@/composables/useResource'
import { useBrandStore } from '@/stores/brand'
import { useUserStore } from '@/stores/user'
import {
  buildInsightsParams,
  buildWindows,
  filtersFromQuery,
  filtersToQuery,
  mergePromptIds,
  type InsightsFilters,
} from './logic'

/**
 * 可见度分析数据流：筛选(URL) → 分组展开为 promptId → 一次 analytics/prompt-matrix。
 * 曝光分 / 排名切换与分页是页面本地状态，不触发请求。
 */
export function useInsights() {
  const user = useUserStore(),
    brand = useBrandStore()
  const route = useRoute(),
    router = useRouter()

  // 切换品牌后 URL 里的提问/分组 ID 属于原品牌：丢弃并立即同步 URL（下方 watch 只在筛选变化时写入）。
  const initial = filtersFromQuery(route.query)
  const switched = brandChangedSinceLastPage(brand.currentBrandId)
  const filters = ref<InsightsFilters>(
    switched ? { ...initial, promptIds: [], groupIds: [] } : initial,
  )
  if (switched && (initial.promptIds.length || initial.groupIds.length))
    void router.replace({ query: filtersToQuery(filters.value) })
  // 旧链接里的渠道 / 设备参数被忽略：初始化时从地址栏移除（下方 watch 只在筛选变化时写入）。
  else {
    const cleaned = withoutLegacyScope(route.query, ['collectionScope'])
    if (cleaned) void router.replace({ query: cleaned })
  }
  const reloadStamp = ref(0)

  watch(
    filters,
    (value) => {
      const query = filtersToQuery(value)
      const current = filtersToQuery(filtersFromQuery(route.query))
      if (JSON.stringify(query) !== JSON.stringify(current)) void router.replace({ query })
    },
    { deep: true },
  )

  const contextKey = () =>
    brand.currentBrandId ? `${user.contextKey}:${brand.currentBrandId}` : ''

  // key 含品牌/团队与全部筛选：任一变化都会取消在途请求并清空旧数据。
  const main = useResource(
    () =>
      contextKey() ? `${contextKey()}:${JSON.stringify(filters.value)}:${reloadStamp.value}` : '',
    async (signal) => {
      const siteId = brand.currentBrandId
      const selection = filters.value
      const groupPromptIds = selection.groupIds.length
        ? await resolveGroupPromptIds(siteId, selection.groupIds, signal)
        : []
      const promptIds = mergePromptIds(selection.promptIds, groupPromptIds)
      // 每次请求重新取"现在"，快捷项窗口不沿用旧时间。
      const window = buildWindows(selection.range, brand.currentBrand?.timeZone).current
      const groupsSkipped = selection.groupIds.length > 0 && groupPromptIds.length === 0
      // 所选分组下没有提问：不发请求，按空矩阵展示（不把「全部提问」当作分组结果）。
      if (groupsSkipped) return { matrix: null, groupsSkipped, window }
      const matrix = await analyticsApi.promptMatrix(
        siteId,
        buildInsightsParams(window, selection, promptIds),
        signal,
      )
      return { matrix, groupsSkipped, window }
    },
  )

  // 筛选选项：各自独立加载，失败只禁用对应下拉。
  const prompts = useResource(contextKey, (signal) =>
    loadPromptOptions(brand.currentBrandId, signal),
  )
  const groups = useResource(contextKey, (signal) =>
    loadPromptGroupOptions(brand.currentBrandId, signal),
  )
  const engines = useResource(
    () => (contextKey() ? `${contextKey()}:${JSON.stringify(filters.value.range)}` : ''),
    (signal) =>
      loadEngineOptions(
        brand.currentBrandId,
        signal,
        buildWindows(filters.value.range, brand.currentBrand?.timeZone).current,
      ),
  )
  const tags = useResource(contextKey, (signal) => loadTagOptions(brand.currentBrandId, signal))

  function reload() {
    reloadStamp.value++
  }

  return { filters, main, prompts, groups, engines, tags, reload }
}
