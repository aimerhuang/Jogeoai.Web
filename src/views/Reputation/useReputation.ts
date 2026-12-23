import { computed, onScopeDispose, ref, shallowRef, watch } from 'vue'
import { withoutLegacyScope } from '@/utils/collectionScope'
import { useRoute, useRouter } from 'vue-router'
import { toast } from 'vue-sonner'
import { collectionApi } from '@/api/collection'
import { reputationApi } from '@/api/reputation'
import { loadPromptOptions } from '@/composables/analyticsOptions'
import { brandChangedSinceLastPage } from '@/composables/brandScope'
import { usePageScope } from '@/composables/usePageScope'
import { useResource } from '@/composables/useResource'
import { useBrandStore } from '@/stores/brand'
import { errorMessage } from '@/utils/request'
import {
  buildReputationParams,
  classifyFailure,
  filtersFromQuery,
  filtersToQuery,
  resolveDates,
  reputationWindow,
  type LocalDates,
  type ReputationFailure,
  type ReputationFilters,
  type ReputationSummary,
} from './logic'

export interface ReputationResult {
  summary: ReputationSummary
  /** 请求所用的当地日期范围（含首尾），下钻沿用。 */
  dates: LocalDates
}

/**
 * 口碑页数据流：筛选(URL) → 当地整天窗口 → 一次 analytics/reputation（同一快照）。
 * 页面实例绑定品牌（usePageScope）；筛选变化时取消在途请求并清空旧数据，迟到响应按代次丢弃。
 */
export function useReputation() {
  const scope = usePageScope()
  const brand = useBrandStore()
  const route = useRoute(),
    router = useRouter()

  // 切换品牌后 URL 里的监测问题 ID 属于原品牌：丢弃；平台键按名称保留。
  const initial = filtersFromQuery(route.query)
  const switched = brandChangedSinceLastPage(scope.siteId)
  const filters = ref<ReputationFilters>(switched ? { ...initial, promptIds: [], insight: undefined } : initial)
  // 旧链接里的渠道 / 设备参数与平台键（platform=provider|engine|mode，已换算为模型）：初始化时改写为规范 query。
  if (
    (switched && (initial.promptIds.length || initial.insight)) ||
    withoutLegacyScope(route.query, ['collectionScope', 'platform'])
  )
    void router.replace({ query: filtersToQuery(filters.value) })

  watch(
    filters,
    (value) => {
      const query = filtersToQuery(value)
      const current = filtersToQuery(filtersFromQuery(route.query))
      if (JSON.stringify(query) !== JSON.stringify(current)) void router.replace({ query })
    },
    { deep: true },
  )

  const timeZone = () => brand.currentBrand?.timeZone
  const reloadStamp = ref(0)

  // ---------- 主请求 ----------
  const data = shallowRef<ReputationResult>()
  const loading = ref(false)
  const error = ref('')
  const failure = ref<ReputationFailure | null>(null)
  let generation = 0
  let controller: AbortController | undefined

  async function fetchSummary(signal: AbortSignal, snapshotToken?: string) {
    // 每次请求重新取「今天」，快捷项不沿用旧日期。
    const dates = resolveDates(filters.value, timeZone())
    const params = buildReputationParams(filters.value, reputationWindow(dates, timeZone()))
    if (snapshotToken) params.snapshotToken = snapshotToken
    return { summary: await reputationApi.summary(scope.siteId, params, signal), dates }
  }

  // 每次进入或改筛选都不带令牌，由后端生成新快照；令牌只用于下钻到回答记录。
  async function load(snapshotToken?: string) {
    controller?.abort()
    const id = ++generation
    data.value = undefined
    error.value = ''
    failure.value = null
    loading.value = false
    if (!scope.key) return
    const current = new AbortController()
    controller = current
    loading.value = true
    try {
      let result: ReputationResult
      try {
        result = await fetchSummary(current.signal, snapshotToken)
      } catch (first) {
        // 409 SNAPSHOT_EXPIRED（快照在服务端已失效）：丢弃令牌按当前筛选重取一次；再失败才显示错误，避免循环。
        if (id !== generation || current.signal.aborted || classifyFailure(first) !== 'expired')
          throw first
        result = await fetchSummary(current.signal)
        if (id === generation) toast('数据已刷新')
      }
      if (id === generation) data.value = result
    } catch (caught) {
      if (id !== generation || current.signal.aborted) return
      failure.value = classifyFailure(caught)
      error.value = errorMessage(caught)
    } finally {
      if (id === generation) loading.value = false
    }
  }

  const requestKey = computed(() =>
    scope.key ? `${scope.key}:${JSON.stringify(filters.value)}:${reloadStamp.value}` : '',
  )
  watch(requestKey, () => void load(reloadStamp.value ? undefined : filters.value.insight?.snapshotToken), { immediate: true, flush: 'sync' })
  onScopeDispose(() => {
    generation++
    controller?.abort()
  })

  // ---------- 筛选选项：各自独立加载，失败只禁用对应控件 ----------
  const prompts = useResource(scope.contextKey, (signal) => loadPromptOptions(scope.siteId, signal))
  const targets = useResource(scope.contextKey, async (signal) => {
    const view = await collectionApi.targets(scope.siteId, signal)
    return view.items
  })

  function reload() {
    reloadStamp.value++
  }

  return {
    filters,
    data,
    loading,
    error,
    failure,
    prompts,
    targets,
    reload,
    timeZone,
  }
}
