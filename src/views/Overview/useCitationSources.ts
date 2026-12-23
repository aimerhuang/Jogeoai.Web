import { computed, onScopeDispose, ref, shallowRef, watch } from 'vue'
import {
  citationDomainsApi,
  snapshotScope,
  type CitationDomainPage,
  type CitationMeta,
  type CitationSummary,
} from '@/api/citationDomains'
import { ApiError } from '@/utils/request'
import {
  citationFailure,
  citationNeedsRefresh,
  websiteCategories,
  type CitationWindow,
  type WebsiteCategory,
} from '@/utils/citationDomains'

export interface CitationSourceFilters {
  q: string
  websiteCategory: WebsiteCategory | ''
}
export interface CitationSourceDependencies {
  /** 空字符串表示没有可用上下文（未登录或未选品牌）。 */
  contextKey: () => string
  siteId: () => string
  window: () => CitationWindow
  engines: () => string[]
  api?: typeof citationDomainsApi
  now?: () => number
  pageSize?: number
}

const emptyFilters = (): CitationSourceFilters => ({ q: '', websiteCategory: '' })

export function incompatible(): ApiError {
  return new ApiError(
    '引用域名汇总能力不匹配，请部署支持完整分类、归属与覆盖率的 API。',
    0,
    'CITATION_CAPABILITY_UNSUPPORTED',
  )
}
/** 快照元数据必须完整；分页响应必须与冻结的 summary 快照一致。 */
export function assertMeta(meta: CitationMeta | undefined, expected?: CitationMeta) {
  if (!meta?.snapshotToken || !Number.isFinite(Date.parse(meta.expiresAt))) throw incompatible()
  if (expected && meta.snapshotToken !== expected.snapshotToken)
    throw new ApiError('服务返回了不同快照，请刷新域名来源。', 409, 'SNAPSHOT_REFRESH_REQUIRED')
}
function assertSummary(summary: CitationSummary) {
  assertMeta(summary?.meta)
  if (
    !summary.metrics ||
    !Array.isArray(summary.categoryDistribution) ||
    summary.metrics.citationEvents == null ||
    summary.metrics.eligibleAnswers == null
  )
    throw incompatible()
}

/**
 * 域名来源：summary 一次拿到类别分布与母集指标，并冻结快照；域名列表按同一快照分页，
 * 已加载的页缓存在本地可前后翻页，筛选改变时清空页缓存。
 */
export function useCitationSources(deps: CitationSourceDependencies) {
  const api = deps.api ?? citationDomainsApi
  const now = deps.now ?? Date.now
  const pageSize = deps.pageSize ?? 15

  const filters = ref<CitationSourceFilters>(emptyFilters())
  const searchDraft = ref('')
  const summary = shallowRef<CitationSummary>()
  const pages = shallowRef<CitationDomainPage[]>([])
  const pageIndex = ref(0)
  const summaryLoading = ref(false)
  const domainsLoading = ref(false)
  const summaryError = ref('')
  const domainsError = ref('')
  const requiresRefresh = ref(false)
  let generation = 0
  let domainsGeneration = 0
  let summaryController: AbortController | undefined
  let domainsController: AbortController | undefined
  let disposed = false

  const populationKey = computed(() =>
    deps.contextKey()
      ? JSON.stringify([
          deps.contextKey(),
          deps.window(),
          [...deps.engines()].sort(),
        ])
      : '',
  )
  const currentPage = computed(() => pages.value[pageIndex.value])
  const filteredCount = computed(() =>
    currentPage.value ? Number(currentPage.value.filteredDomainCount) : null,
  )
  const totalPages = computed(() =>
    filteredCount.value === null ? 0 : Math.max(1, Math.ceil(filteredCount.value / pageSize)),
  )
  const hasNext = computed(
    () => pageIndex.value + 1 < pages.value.length || !!currentPage.value?.nextCursor,
  )
  const hasPrevious = computed(() => pageIndex.value > 0)
  const hasTableFilters = computed(() => Boolean(filters.value.q || filters.value.websiteCategory))
  const categories = computed(() => {
    const total = Number(summary.value?.metrics.citationEvents ?? 0)
    return websiteCategories.map((category) => {
      const row = summary.value?.categoryDistribution.find(
        (entry) => entry.websiteCategory === category.value,
      )
      const count = Number(row?.citationEvents ?? 0)
      return {
        ...category,
        count,
        share: total > 0 ? count / total : null,
        ratio: row?.eventShare,
      }
    })
  })

  function clearDomains() {
    domainsGeneration++
    domainsController?.abort()
    pages.value = []
    pageIndex.value = 0
    domainsLoading.value = false
    domainsError.value = ''
  }
  function clearAll() {
    generation++
    summaryController?.abort()
    summary.value = undefined
    summaryLoading.value = false
    summaryError.value = ''
    requiresRefresh.value = false
    clearDomains()
  }
  function acceptFailure(failure: unknown, target: 'summary' | 'domains') {
    const message = citationFailure(failure)
    if (failure instanceof ApiError && [401, 403, 404].includes(failure.status)) {
      clearAll()
      summaryError.value = message
      return
    }
    if (citationNeedsRefresh(failure)) requiresRefresh.value = true
    if (target === 'summary') summaryError.value = message
    else domainsError.value = message
  }
  function validSnapshot(): CitationMeta | undefined {
    const meta = summary.value?.meta
    if (!meta || requiresRefresh.value || disposed) return
    if (Date.parse(meta.expiresAt) <= now()) {
      requiresRefresh.value = true
      summaryError.value = '来源快照已过期，请刷新域名来源。'
      return
    }
    return meta
  }

  async function loadPage(cursor: string | undefined, appendIndex: number) {
    const meta = validSnapshot()
    if (!meta || domainsLoading.value) return
    domainsController?.abort()
    const id = ++domainsGeneration,
      parent = generation,
      key = populationKey.value
    const controller = new AbortController()
    domainsController = controller
    domainsLoading.value = true
    domainsError.value = ''
    try {
      const page = await api.domains(
        deps.siteId(),
        {
          snapshotToken: meta.snapshotToken,
          collectionScope: snapshotScope(meta),
          q: filters.value.q || undefined,
          websiteCategory: filters.value.websiteCategory || undefined,
          cursor,
          limit: pageSize,
        },
        controller.signal,
      )
      if (
        disposed ||
        id !== domainsGeneration ||
        parent !== generation ||
        key !== populationKey.value
      )
        return
      assertMeta(page.meta, meta)
      if (!Array.isArray(page.items) || page.filteredDomainCount == null) throw incompatible()
      pages.value = [...pages.value.slice(0, appendIndex), page]
      pageIndex.value = appendIndex
    } catch (failure) {
      if (
        !disposed &&
        id === domainsGeneration &&
        parent === generation &&
        key === populationKey.value &&
        !controller.signal.aborted
      )
        acceptFailure(failure, 'domains')
    } finally {
      if (id === domainsGeneration && parent === generation) domainsLoading.value = false
    }
  }
  function loadDomains() {
    clearDomains()
    void loadPage(undefined, 0)
  }
  function nextPage() {
    if (!hasNext.value || domainsLoading.value) return
    if (pageIndex.value + 1 < pages.value.length) {
      pageIndex.value++
      return
    }
    void loadPage(currentPage.value?.nextCursor ?? undefined, pages.value.length)
  }
  /** 失败后重试：尚无已加载页时重拉第一页，否则继续加载下一页。 */
  function retryDomains() {
    if (!pages.value.length) {
      if (!domainsLoading.value) void loadPage(undefined, 0)
      return
    }
    nextPage()
  }
  function previousPage() {
    if (hasPrevious.value) pageIndex.value--
  }
  function goToPage(index: number) {
    if (index >= 0 && index < pages.value.length) pageIndex.value = index
  }

  async function reload() {
    clearAll()
    if (!populationKey.value || disposed) return
    const id = generation,
      key = populationKey.value
    const controller = new AbortController()
    summaryController = controller
    summaryLoading.value = true
    try {
      const window = deps.window()
      const engines = deps.engines()
      const result = await api.summary(
        deps.siteId(),
        {
          from: window.from,
          to: window.to,
          timeZone: window.timeZone,
          collectionScope: 'all',
          engine: engines.length ? [...engines] : undefined,
        },
        controller.signal,
      )
      if (disposed || id !== generation || key !== populationKey.value) return
      assertSummary(result)
      summary.value = result
      loadDomains()
    } catch (failure) {
      if (
        !disposed &&
        id === generation &&
        key === populationKey.value &&
        !controller.signal.aborted
      )
        acceptFailure(failure, 'summary')
    } finally {
      if (id === generation) summaryLoading.value = false
    }
  }
  function applyFilters(value: Partial<CitationSourceFilters>) {
    const next = {
      ...filters.value,
      ...value,
      q: (value.q ?? filters.value.q).trim().slice(0, 200),
    }
    if (JSON.stringify(next) === JSON.stringify(filters.value)) return
    filters.value = next
    searchDraft.value = next.q
    loadDomains()
  }
  function resetFilters() {
    searchDraft.value = ''
    applyFilters(emptyFilters())
  }

  watch(
    () => deps.contextKey(),
    () => {
      filters.value = emptyFilters()
      searchDraft.value = ''
    },
    { flush: 'sync' },
  )
  watch(
    populationKey,
    () => {
      void reload()
    },
    { immediate: true, flush: 'sync' },
  )
  onScopeDispose(() => {
    disposed = true
    clearAll()
  })

  return {
    filters,
    searchDraft,
    summary,
    categories,
    currentPage,
    pageIndex,
    pages,
    pageSize,
    totalPages,
    filteredCount,
    hasNext,
    hasPrevious,
    summaryLoading,
    domainsLoading,
    summaryError,
    domainsError,
    requiresRefresh,
    hasTableFilters,
    reload,
    retryDomains,
    nextPage,
    previousPage,
    goToPage,
    applyFilters,
    resetFilters,
  }
}

/** 一次 useCitationSources 的实例；引用来源页由页面持有，两个 Tab 共用同一 summary 快照。 */
export type CitationSourcesInstance = ReturnType<typeof useCitationSources>
