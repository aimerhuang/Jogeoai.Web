import { computed, onScopeDispose, ref, shallowRef, watch } from 'vue'
import { withoutLegacyScope } from '@/utils/collectionScope'
import { useRoute, useRouter } from 'vue-router'
import { toast } from 'vue-sonner'
import { monitoringApi } from '@/api/answer'
import { brandChangedSinceLastPage } from '@/composables/brandScope'
import { useBrandStore } from '@/stores/brand'
import { useUserStore } from '@/stores/user'
import { citationNeedsRefresh } from '@/utils/citationDomains'
import { ApiError, errorMessage } from '@/utils/request'
import type { CitationWindow } from '@/utils/window'
import { buildWindows } from '@/views/Insights/logic'
import {
  buildRecordsParams,
  filtersFromQuery,
  filtersToQuery,
  sameQuery,
  toCount,
  type AnswerFilters,
  type RecordView,
} from './logic'
/** 带令牌时显式筛选与快照不一致（后端 400 INVALID_FILTER）。 */
function isFilterMismatch(failure: unknown): boolean {
  return failure instanceof ApiError && failure.status === 400 && failure.code === 'INVALID_FILTER'
}

export function useAnswerList() {
  const user = useUserStore(),
    brand = useBrandStore()
  const route = useRoute(),
    router = useRouter()

  // 切换品牌后 URL 里的 checkId、监测问题 ID 与口碑快照属于原品牌：丢弃并立即同步 URL；按名称的筛选保留。
  const initial = filtersFromQuery(route.query)
  const switched = brandChangedSinceLastPage(brand.currentBrandId)
  const filters = ref<AnswerFilters>(
    switched ? { ...initial.filters, promptIds: [], snapshotToken: '', parentSnapshotToken: undefined } : initial.filters,
  )
  const selectedCheckId = ref(switched ? '' : initial.checkId)
  // 来自 URL 的选中项不要求出现在当前页；用户点选或改筛选后解除。
  let pinned = selectedCheckId.value !== ''
  if (
    switched &&
    (initial.checkId || initial.filters.promptIds.length || initial.filters.snapshotToken || initial.filters.parentSnapshotToken)
  )
    void router.replace({ query: filtersToQuery(filters.value) })
  // 旧链接里的设备、非 all 渠道与已删除的采集状态参数被忽略：初始化时从地址栏移除。
  else {
    const cleaned = withoutLegacyScope(route.query, ['status'])
    if (cleaned) void router.replace({ query: cleaned })
  }

  function syncQuery() {
    const query = filtersToQuery(filters.value, selectedCheckId.value)
    const current = filtersFromQuery(route.query)
    if (!sameQuery(query, filtersToQuery(current.filters, current.checkId)))
      void router.replace({ query })
  }

  const contextKey = () =>
    brand.currentBrandId ? `${user.contextKey}:${brand.currentBrandId}` : ''

  const snapshotToken = ref<string | null>(null)
  let pages: { items: RecordView[]; nextCursor: string | null }[] = []
  let window: CitationWindow | null = null
  const pageIndex = ref(0)
  const items = shallowRef<RecordView[]>([])
  const hasNext = ref(false)
  const totalCount = ref<number | null>(null)
  const loading = ref(false)
  const error = ref('')
  const loaded = ref(false)
  let generation = 0
  let controller: AbortController | undefined
  let failedPage = 0
  let recovering = false
  let lastRecoverAt = 0
  // recover() 自行重建时去掉失效令牌，筛选监听跳过这一次变化（只同步 URL）。
  let skipNextFilterChange = false
  /**
   * 任务透视「新回答」提示的基线：列表首页按新快照加载成功后，取第一份在该首页请求发出之后才发出的
   * 任务透视结果的已完成数（observeCompleted）。未加载或等待基线时为 null（不显示提示）。
   */
  const completedBaseline = ref<number | null>(null)
  let baselineArmed = false
  /** 最近一次成功的新快照首页请求的发出时刻（Date.now()）；早于它发出的任务透视结果不作基线。 */
  let baselineSince = 0
  /** 首页按新快照加载成功的次数；页面据此建立基线（必要时补请求一次任务透视）。 */
  const freshLoads = ref(0)

  function reset() {
    generation++
    controller?.abort()
    pages = []
    failedPage = 0
    snapshotToken.value = null
    window = null
    pageIndex.value = 0
    items.value = []
    hasNext.value = false
    totalCount.value = null
    loading.value = false
    error.value = ''
    loaded.value = false
    completedBaseline.value = null
    baselineArmed = false
  }

  function autoSelect() {
    const current = selectedCheckId.value
    if (pinned && current) return
    if (items.value.some((item) => item.checkId === current)) return
    selectedCheckId.value = items.value[0]?.checkId ?? ''
    syncQuery()
  }

  async function load(index: number): Promise<void> {
    if (!contextKey()) return
    controller?.abort()
    const id = ++generation
    const current = new AbortController()
    controller = current
    loading.value = true
    error.value = ''
    const fresh = !snapshotToken.value
    const startedAt = Date.now()
    // 口碑页下钻带来的快照令牌：首页直接复用，保证与口碑页同一快照（只收窄 sentiment / term / termPolarity）。
    const seed = fresh && index === 0 ? filters.value.snapshotToken : ''
    try {
      if (fresh || !window)
        window = buildWindows(filters.value.range, brand.currentBrand?.timeZone).current
      let page = pages[index]
      if (!page) {
        const seedOrToken = snapshotToken.value ?? (seed || null)
        const params = buildRecordsParams(filters.value, window, {
          snapshotToken: seedOrToken,
          cursor: pages[index - 1]?.nextCursor ?? undefined,
        })
        // 旧链接只有快照没有版本标记，时间、渠道等统计范围由服务端冻结值决定。
        if (filters.value.snapshotToken) {
          delete params.from
          delete params.to
          delete params.timeZone
        } else {
          params.collectionScope ??= 'all'
          if (!seedOrToken && filters.value.parentSnapshotToken)
            params.parentSnapshotToken = filters.value.parentSnapshotToken
          if (filters.value.parentSnapshotToken && (filters.value.citedDomain || 'preset' in filters.value.range)) {
            // 域名和提问榜沿用父窗口。口碑按具体日期下钻时才显式收窄窗口。
            delete params.from
            delete params.to
            delete params.timeZone
          }
        }
        const response = await monitoringApi.records(brand.currentBrandId, params, current.signal)
        if (id !== generation) return
        page = { items: response.items, nextCursor: response.nextCursor ?? null }
        pages[index] = page
        totalCount.value = toCount(response.totalCount)
        items.value = page.items
        autoSelect()
        snapshotToken.value = response.meta.snapshotToken
        if (index === 0 && fresh) {
          completedBaseline.value = null
          baselineArmed = true
          baselineSince = startedAt
          freshLoads.value++
        }
      } else {
        items.value = page.items
        autoSelect()
      }
      hasNext.value = !!page.nextCursor
      pageIndex.value = index
      loaded.value = true
    } catch (failure) {
      if (id !== generation || current.signal.aborted) return
      // 口碑快照已过期或与筛选不匹配（切换渠道已在筛选变化时丢弃令牌，这里处理其他原因）：
      // 丢弃令牌，按同样的筛选建立新快照（筛选变化的同步监听会重置并重载）。
      if ((seed || filters.value.parentSnapshotToken) && (citationNeedsRefresh(failure) || isFilterMismatch(failure))) {
        filters.value = { ...filters.value, snapshotToken: '', parentSnapshotToken: undefined }
        toast('原报表快照无法继续使用，已按相同筛选重新查询')
        return
      }
      // 首页请求不带快照，不会因过期失败；只有翻页会触发重建。
      if (snapshotToken.value && citationNeedsRefresh(failure) && recover())
        return
      failedPage = index
      error.value = errorMessage(failure)
    } finally {
      if (id === generation) loading.value = false
    }
  }

  /**
   * 快照过期（翻页或详情失败）：以当前筛选重建快照并回到第 1 页，保留选中的记录。
   * 10 秒内只重建一次，避免新快照仍被拒绝时列表与详情互相触发、无限循环；拒绝时返回 false，调用方改为显示错误。
   */
  function recover(): boolean {
    const now = Date.now()
    if (recovering || now - lastRecoverAt < 10_000) return false
    lastRecoverAt = now
    recovering = true
    pinned = selectedCheckId.value !== ''
    // 口碑令牌已失效：同步从筛选中去掉（不触发筛选监听的重置，下面自行重建）。
    if (filters.value.snapshotToken || filters.value.parentSnapshotToken) {
      skipNextFilterChange = true
      filters.value = { ...filters.value, snapshotToken: '', parentSnapshotToken: undefined }
    }
    reset()
    void load(0).finally(() => {
      recovering = false
      if (!error.value) toast('数据已刷新')
    })
    return true
  }

  /**
   * 任务透视每次成功响应时调用：列表首页加载后，第一份在首页请求发出之后才发出（requestedAt ≥ 首页请求时刻）的
   * 已完成数作为「新回答」基线；更早发出的结果可能少计列表已包含的回答，不采用。
   */
  function observeCompleted(completed: number | null, requestedAt: number) {
    if (!baselineArmed || completed === null || requestedAt < baselineSince) return
    completedBaseline.value = completed
    baselineArmed = false
  }

  /**
   * 「有 N 条新回答，点击刷新」：丢弃当前快照（含口碑页带来的种子 / 父快照），按当前筛选重新加载第 1 页，
   * 保留选中的记录，基线随首页加载重新建立。
   */
  function reloadFresh() {
    if (!contextKey()) return
    pinned = selectedCheckId.value !== ''
    if (filters.value.snapshotToken || filters.value.parentSnapshotToken) {
      skipNextFilterChange = true
      filters.value = { ...filters.value, snapshotToken: '', parentSnapshotToken: undefined }
    }
    reset()
    void load(0)
  }

  function next() {
    if (!hasNext.value || loading.value) return
    void load(pageIndex.value + 1)
  }
  function prev() {
    if (pageIndex.value === 0 || loading.value) return
    void load(pageIndex.value - 1)
  }
  function retry() {
    void load(failedPage)
  }
  function select(checkId: string) {
    pinned = false
    selectedCheckId.value = checkId
    syncQuery()
  }

  // 任一筛选变化：回到第 1 页、取消在途请求、清除选中（新列表自动选第一条）并写回 URL。
  // 同步执行：详情的 key 也依赖 filters 且为 sync 监听，必须先清掉选中与快照，否则会用旧 checkId 多发一次详情请求。
  watch(
    () => JSON.stringify(filters.value),
    (value, previous) => {
      if (value === previous) return
      if (skipNextFilterChange) {
        skipNextFilterChange = false
        syncQuery()
        return
      }
      // 切换渠道时，原报表的种子快照或父快照冻结的是旧渠道：先丢弃令牌再按新筛选查询，不等后端 400 再提示。
      // 同步重新赋值会立即再次触发本监听，由那一次重置并重载。
      if (
        (filters.value.snapshotToken || filters.value.parentSnapshotToken) &&
        previous !== undefined &&
        (JSON.parse(previous) as AnswerFilters).collectionScope !== filters.value.collectionScope
      ) {
        filters.value = { ...filters.value, snapshotToken: '', parentSnapshotToken: undefined }
        return
      }
      pinned = false
      selectedCheckId.value = ''
      reset()
      syncQuery()
      void load(0)
    },
    { flush: 'sync' },
  )
  watch(
    contextKey,
    (key) => {
      reset()
      if (key) void load(0)
    },
    { immediate: true, flush: 'sync' },
  )
  onScopeDispose(() => {
    generation++
    controller?.abort()
  })

  const empty = computed(() => loaded.value && items.value.length === 0)

  return {
    filters,
    selectedCheckId,
    snapshotToken,
    pageIndex,
    items,
    hasNext,
    totalCount,
    loading,
    error,
    loaded,
    empty,
    next,
    prev,
    retry,
    select,
    recover,
    reloadFresh,
    completedBaseline,
    freshLoads,
    /** 最近一次成功的新快照首页请求的发出时刻。 */
    baselineSince: () => baselineSince,
    observeCompleted,
    contextKey,
  }
}
