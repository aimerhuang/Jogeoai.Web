import { computed, onScopeDispose, ref, watch } from 'vue'
import { withoutLegacyScope } from '@/utils/collectionScope'
import { useRoute, useRouter } from 'vue-router'
import { analyticsApi } from '@/api/visibility'
import { brandApi } from '@/api/brand'
import { reputationApi } from '@/api/reputation'
import {
  loadEngineOptions,
  loadPromptGroupOptions,
  loadTagOptions,
  resolveGroupPromptIds,
  type Option,
} from '@/composables/analyticsOptions'
import { brandChangedSinceLastPage } from '@/composables/brandScope'
import { useResource } from '@/composables/useResource'
import { useBrandStore } from '@/stores/brand'
import { useUserStore } from '@/stores/user'
import { errorMessage } from '@/utils/request'
import type { Schema } from '@/types'
import {
  buildParams,
  buildWindow,
  filtersFromQuery,
  filtersToQuery,
  type Filters,
  type Metric,
} from './logic'
import { withDomainQuery } from './domainDetail'

export type { Option } from '@/composables/analyticsOptions'
export type Dashboard = Schema<'BrandDashboardView'>
export type Group = Schema<'BrandDashboardGroup'>
export type OptionResource = ReturnType<typeof useResource<Option[]>>

/** 概览页数据流：筛选 → 窗口 → 当前/上一窗口两次 brand-dashboard 请求 → 派生数据。 */
export function useDashboard() {
  const user = useUserStore(),
    brand = useBrandStore()
  const route = useRoute(),
    router = useRouter()

  // 切换品牌后 URL 里的分组/竞品 ID 属于原品牌：丢弃并立即同步 URL（下方 watch 只在筛选变化时写入）。
  const initial = filtersFromQuery(route.query)
  const switched = brandChangedSinceLastPage(brand.currentBrandId)
  const filters = ref<Filters>(switched ? { ...initial, groupIds: [], competitorIds: [] } : initial)
  if (switched && (initial.groupIds.length || initial.competitorIds.length))
    void router.replace({ query: withDomainQuery(filtersToQuery(filters.value), route.query) })
  // 旧链接里的渠道 / 设备参数被忽略：初始化时从地址栏移除（下方 watch 只在筛选变化时写入）。
  else {
    const cleaned = withoutLegacyScope(route.query, ['collectionScope'])
    if (cleaned) void router.replace({ query: cleaned })
  }
  const activeMetric = ref<Metric>('mentionRate')
  const sortDirection = ref<'desc' | 'asc'>('desc')
  const reloadStamp = ref(0)

  // 域名详情抽屉的 ?domain= 由抽屉自己维护，筛选同步时原样保留。
  watch(
    filters,
    (value) => {
      const query = filtersToQuery(value)
      const current = filtersToQuery(filtersFromQuery(route.query))
      if (JSON.stringify(query) !== JSON.stringify(current))
        void router.replace({ query: withDomainQuery(query, route.query) })
    },
    { deep: true },
  )

  const contextKey = () =>
    brand.currentBrandId ? `${user.contextKey}:${brand.currentBrandId}` : ''

  const main = useResource(
    () =>
      contextKey() ? `${contextKey()}:${JSON.stringify(filters.value)}:${reloadStamp.value}` : '',
    async (signal) => {
      const siteId = brand.currentBrandId
      const promptIds = filters.value.groupIds.length
        ? await resolveGroupPromptIds(siteId, filters.value.groupIds, signal)
        : []
      // 每次请求重新取"现在"，避免刷新或切换筛选时沿用首次计算的旧窗口。
      const currentWindow = buildWindow(filters.value.preset, brand.currentBrand?.timeZone)
      const currentParams = buildParams(currentWindow, filters.value, promptIds)
      const current = await analyticsApi.dashboard(siteId, currentParams, signal)
      let previous = null
      let previousError = ''
      try {
        previous = await analyticsApi.dashboard(siteId, {
          collectionScope: 'all',
          parentSnapshotToken: current.meta.snapshotToken,
          compareWindow: 'previous',
        }, signal)
      } catch (failure) {
        previousError = errorMessage(failure)
      }
      return {
        current,
        previous,
        previousError,
        groupsSkipped: filters.value.groupIds.length > 0 && promptIds.length === 0,
        // 分组翻页必须沿用同一快照的全部筛选（含 promptId），否则后端判定筛选与快照不匹配。
        siteId,
        params: currentParams,
      }
    },
  )

  // 情感状态与健康度的口碑部分：沿用主数据同一窗口与筛选（含已展开的 promptId），失败只影响这两格。
  // 竞品筛选与口碑无关，不下发。
  const reputation = useResource(
    () => {
      const data = main.data.value
      return data ? `${contextKey()}:${data.current.meta.snapshotToken}` : ''
    },
    async (signal) => {
      const { siteId, params } = main.data.value!
      return reputationApi.summary(
        siteId,
        {
          from: params.from,
          to: params.to,
          timeZone: params.timeZone,
          view: 'range',
          engine: params.engine,
          collectionScope: 'all',
          snapshotToken: main.data.value!.current.meta.snapshotToken,
          promptId: params.promptId,
          tag: params.tag,
        },
        signal,
      )
    },
  )

  // 筛选选项：各自独立加载，失败只禁用对应下拉。
  const engines = useResource(() => contextKey() ? `${contextKey()}:${filters.value.preset}` : '', (signal) =>
    loadEngineOptions(brand.currentBrandId, signal, buildWindow(filters.value.preset, brand.currentBrand?.timeZone)),
  )
  const groups = useResource(contextKey, (signal) =>
    loadPromptGroupOptions(brand.currentBrandId, signal),
  )
  const competitors = useResource(contextKey, async () => {
    const options: Option[] = []
    let cursor: string | undefined
    do {
      const page = await brandApi.competitors(brand.currentBrandId, { limit: 100, cursor })
      options.push(
        ...page.items
          .filter((item) => item.status !== 'archived')
          .map((item) => ({ value: item.competitorId, label: item.name })),
      )
      cursor = page.nextCursor ?? undefined
    } while (cursor)
    return options
  })
  const tags = useResource(contextKey, (signal) => loadTagOptions(brand.currentBrandId, signal))

  // 分组表翻页：首次「加载更多」用同一快照从头分页并替换，之后追加；主数据变化或离开页面时取消在途翻页。
  const pagedGroups = ref<Group[] | null>(null)
  const groupsCursor = ref<string | null>(null)
  const groupsLoading = ref(false)
  const groupsError = ref('')
  let groupsGeneration = 0
  let groupsController: AbortController | undefined
  function resetGroups() {
    groupsGeneration++
    groupsController?.abort()
    groupsController = undefined
    pagedGroups.value = null
    groupsCursor.value = null
    groupsError.value = ''
    groupsLoading.value = false
  }
  watch(() => main.data.value, resetGroups)
  onScopeDispose(() => {
    groupsGeneration++
    groupsController?.abort()
  })
  const visibleGroups = computed<Group[]>(
    () => pagedGroups.value ?? main.data.value?.current.groups ?? [],
  )
  // 分组按提问分组统计（后端 B7），总数取 groupCount；tagCount 仍是标签数，不再用于分组。
  const totalGroups = computed(() => Number(main.data.value?.current.quality?.groupCount ?? 0))
  const canLoadMoreGroups = computed(
    () =>
      !!main.data.value &&
      (pagedGroups.value === null
        ? visibleGroups.value.length < totalGroups.value
        : groupsCursor.value !== null),
  )
  async function loadMoreGroups() {
    const data = main.data.value
    if (!data || groupsLoading.value || !canLoadMoreGroups.value) return
    const generation = ++groupsGeneration
    groupsController?.abort()
    groupsController = new AbortController()
    const signal = groupsController.signal
    groupsLoading.value = true
    groupsError.value = ''
    try {
      const page = await analyticsApi.dashboardBreakdowns(
        data.siteId,
        {
          ...data.params,
          snapshotToken: data.current.meta.snapshotToken,
          cursor: groupsCursor.value ?? undefined,
          limit: 50,
        },
        signal,
      )
      if (generation !== groupsGeneration) return
      pagedGroups.value = [...(pagedGroups.value ?? []), ...page.items]
      groupsCursor.value = page.nextCursor
    } catch (failure) {
      if (generation === groupsGeneration && !signal.aborted)
        groupsError.value = errorMessage(failure)
    } finally {
      if (generation === groupsGeneration) groupsLoading.value = false
    }
  }

  function reload() {
    reloadStamp.value++
  }

  return {
    filters,
    activeMetric,
    sortDirection,
    main,
    reputation,
    engines,
    groups,
    competitors,
    tags,
    visibleGroups,
    canLoadMoreGroups,
    groupsLoading,
    groupsError,
    loadMoreGroups,
    reload,
  }
}
