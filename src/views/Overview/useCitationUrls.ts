import { computed, onScopeDispose, ref, shallowRef, watch } from 'vue'
import {
  citationDomainsApi,
  snapshotScope,
  type CitationMeta,
  type CitationSnapshot,
  type CitationUrlFilters,
  type CitationUrlPage,
} from '@/api/citationDomains'
import { citationFailure, citationNeedsRefresh } from '@/utils/citationDomains'
import { ApiError } from '@/utils/request'
import { assertMeta, incompatible } from './useCitationSources'

export interface CitationUrlDependencies {
  /** 绑定的域名汇总；未加载、失败或切换团队/品牌后为 undefined。 */
  summary: () => CitationSnapshot | undefined
  siteId: () => string
  api?: typeof citationDomainsApi
  now?: () => number
  limit?: number
  /**
   * 可选的域名内筛选（域名详情抽屉：domain / engine / q / mine）。变化时与 summary 变化相同：
   * 取消请求、丢弃迟到响应、清空页缓存并回到第一页。空值不发送；未提供时与首页榜单一致。
   */
  filters?: () => CitationUrlFilters
}

/** 只保留有值的筛选键；engine/q/mine 没有 domain 时后端返回 400，这里一并丢弃。 */
export function urlFilterParams(filters: CitationUrlFilters | undefined): CitationUrlFilters {
  const domain = filters?.domain?.trim()
  if (!domain) return {}
  const params: CitationUrlFilters = { domain }
  const engine = filters?.engine?.trim()
  const q = filters?.q?.trim()
  if (engine) params.engine = engine
  if (q) params.q = q
  if (filters?.mine === true) params.mine = true
  return params
}

/**
 * 引用文章（URL）榜：跟随 useCitationSources 的 summary 快照分页拉取 /urls，不自行重新统计。
 * summary 变化（重新统计、切换上下文、清空）时取消请求、丢弃迟到响应并清空页缓存；
 * 已加载的页缓存在本地，可前后翻页。快照过期或不一致时要求整体刷新 summary。
 */
export function useCitationUrls(deps: CitationUrlDependencies) {
  const api = deps.api ?? citationDomainsApi
  const now = deps.now ?? Date.now
  const limit = deps.limit ?? 15

  const pages = shallowRef<CitationUrlPage[]>([])
  const pageIndex = ref(0)
  const loading = ref(false)
  const error = ref('')
  const requiresRefresh = ref(false)
  /** 401/403/404：当前账号或品牌无权访问（抽屉据此关闭）。 */
  const denied = ref(false)
  let bound: CitationSnapshot | undefined
  let boundFilters: CitationUrlFilters = {}
  let generation = 0
  let controller: AbortController | undefined
  let disposed = false

  const currentPage = computed(() => pages.value[pageIndex.value])
  const filteredCount = computed(() =>
    currentPage.value ? Number(currentPage.value.filteredUrlCount) : null,
  )
  const totalPages = computed(() =>
    filteredCount.value === null ? 0 : Math.max(1, Math.ceil(filteredCount.value / limit)),
  )
  const hasNext = computed(
    () => pageIndex.value + 1 < pages.value.length || !!currentPage.value?.nextCursor,
  )
  const hasPrevious = computed(() => pageIndex.value > 0)

  function clear() {
    generation++
    controller?.abort()
    pages.value = []
    pageIndex.value = 0
    loading.value = false
    error.value = ''
    requiresRefresh.value = false
    denied.value = false
  }
  function validSnapshot(): CitationMeta | undefined {
    const meta = bound?.meta
    if (!meta || requiresRefresh.value || disposed) return
    if (Date.parse(meta.expiresAt) <= now()) {
      requiresRefresh.value = true
      error.value = '来源快照已过期，请刷新引用来源。'
      return
    }
    return meta
  }

  /** force：取代在途请求（标记后重拉必须反映刚提交的写入，不能因翻页 / 上一次重拉在途而跳过）。 */
  async function loadPage(cursor: string | undefined, appendIndex: number, force = false) {
    const meta = validSnapshot()
    if (!meta || (loading.value && !force)) return
    controller?.abort()
    const id = ++generation,
      owner = bound,
      filters = boundFilters
    const current = new AbortController()
    controller = current
    loading.value = true
    error.value = ''
    try {
      const page = await api.urls(
        deps.siteId(),
        {
          snapshotToken: meta.snapshotToken,
          collectionScope: snapshotScope(meta),
          ...filters,
          cursor,
          limit,
        },
        current.signal,
      )
      if (disposed || id !== generation || owner !== bound || filters !== boundFilters) return
      assertMeta(page.meta, meta)
      if (!Array.isArray(page.items) || page.filteredUrlCount == null) throw incompatible()
      pages.value = [...pages.value.slice(0, appendIndex), page]
      pageIndex.value = appendIndex
    } catch (failure) {
      if (
        disposed ||
        id !== generation ||
        owner !== bound ||
        filters !== boundFilters ||
        current.signal.aborted
      )
        return
      if (citationNeedsRefresh(failure)) requiresRefresh.value = true
      if (failure instanceof ApiError && [401, 403, 404].includes(failure.status))
        denied.value = true
      error.value = citationFailure(failure)
    } finally {
      if (id === generation) loading.value = false
    }
  }

  /** 重新拉取第一页（同一快照）；快照已失效时需由上层整体刷新 summary。 */
  function reload() {
    if (requiresRefresh.value) return
    const keep = bound
    clear()
    bound = keep
    void loadPage(undefined, 0)
  }
  /**
   * 原位重拉当前页（同一快照、同一游标，保留页码；自有标记变化后使用）。之后的缓存页一并丢弃
   * （「仅看我的」下行可能移动），翻页时按新游标重新拉取。当前页重拉后为空且不是第一页时回到上一页。
   * 在途请求（翻页或另一行标记触发的重拉）可能早于本次写入，因此直接取代它而不是跳过。
   */
  async function reloadCurrentPage() {
    if (requiresRefresh.value) return
    if (!pages.value.length) return reload()
    const index = pageIndex.value
    const cursor = index > 0 ? (pages.value[index - 1]?.nextCursor ?? undefined) : undefined
    const owner = bound
    await loadPage(cursor, index, true)
    if (owner !== bound || disposed || index === 0) return
    const page = pages.value[index]
    if (page && pageIndex.value === index && !page.items.length) {
      pages.value = pages.value.slice(0, index)
      pageIndex.value = index - 1
    }
  }
  /** 失败后重试：尚无已加载页时重拉第一页，否则继续加载下一页。 */
  function retry() {
    if (!pages.value.length) reload()
    else nextPage()
  }
  function nextPage() {
    if (!hasNext.value || loading.value) return
    if (pageIndex.value + 1 < pages.value.length) {
      pageIndex.value++
      return
    }
    void loadPage(currentPage.value?.nextCursor ?? undefined, pages.value.length)
  }
  function previousPage() {
    if (hasPrevious.value) pageIndex.value--
  }
  function goToPage(index: number) {
    if (index >= 0 && index < pages.value.length) pageIndex.value = index
  }

  const filterKey = () => JSON.stringify(urlFilterParams(deps.filters?.()))
  watch(
    [() => deps.summary(), filterKey],
    ([value]) => {
      clear()
      bound = value
      boundFilters = urlFilterParams(deps.filters?.())
      if (value) void loadPage(undefined, 0)
    },
    { immediate: true, flush: 'sync' },
  )
  onScopeDispose(() => {
    disposed = true
    clear()
    bound = undefined
  })

  return {
    pages,
    pageIndex,
    currentPage,
    filteredCount,
    totalPages,
    hasNext,
    hasPrevious,
    limit,
    loading,
    error,
    requiresRefresh,
    denied,
    reload,
    reloadCurrentPage,
    retry,
    nextPage,
    previousPage,
    goToPage,
  }
}

export type CitationUrlsInstance = ReturnType<typeof useCitationUrls>
