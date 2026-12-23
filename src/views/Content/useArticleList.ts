import { computed, onScopeDispose, ref, shallowRef, watch, type Ref } from 'vue'
import { contentApi, type Article, type ArticleListPage } from '@/api/content'
import { useCursorList } from '@/composables/useCursorList'
import {
  buildListParams,
  citedCountsKey,
  citedCountsOf,
  hasBaseFilters,
  hasLegacyRows,
  mergeArticles,
  needsPolling,
  PAGE_SIZE,
  patchArticleRow,
  POLL_INTERVAL_MS,
  POLL_LIMIT_MAX,
  toCount,
  type ArticleFilters,
  type CitedCounts,
} from './logic'

/** detail 可选：缺省时 refreshOne 只按列表重取，不做详情回退。 */
export type ArticleListApi = Pick<typeof contentApi, 'list' | 'cancelBatch'> &
  Partial<Pick<typeof contentApi, 'detail'>>

export interface ArticleListOptions {
  /** 空串表示没有可用上下文（不请求）。 */
  contextKey: () => string
  siteId: () => string
  /** 筛选；任何变化回到第一页并只发一次请求。URL 同步由页面负责。 */
  filters: Ref<ArticleFilters>
  api?: ArticleListApi
  pollIntervalMs?: number
  /** 页面可见性；默认跟随 document.visibilityState。 */
  visible?: Ref<boolean>
}

function documentVisibility(): Ref<boolean> {
  const visible = ref(typeof document === 'undefined' || document.visibilityState === 'visible')
  if (typeof document !== 'undefined') {
    const update = () => {
      visible.value = document.visibilityState === 'visible'
    }
    document.addEventListener('visibilitychange', update)
    onScopeDispose(() => document.removeEventListener('visibilitychange', update))
  }
  return visible
}

/**
 * 文章列表：useCursorList 追加分页（limit 20）；被引计数与总数取自第一页响应，翻页不改。
 * 已加载行中有「生成中」且页面可见时，每 10 秒以同一筛选重取第一页（覆盖已加载行数，最多 100），
 * 按 articleId 原位合并并刷新计数；没有生成中行、页面隐藏或卸载时停止。
 */
export function useArticleList(options: ArticleListOptions) {
  const api = options.api ?? contentApi
  const interval = options.pollIntervalMs ?? POLL_INTERVAL_MS
  const visible = options.visible ?? documentVisibility()
  const { filters } = options

  const citedCounts = shallowRef<CitedCounts | null>(null)
  const totalCount = ref<number | null>(null)
  const activeLinkCount = ref<number | null>(null)
  const loaded = ref(false)

  function applyCounts(page: ArticleListPage) {
    citedCounts.value = citedCountsOf(page)
    totalCount.value = toCount(page.totalCount)
    activeLinkCount.value = toCount(page.activeLinkCount)
  }
  /** keepCited：只有「是否被引用」或排序变化时，被引计数口径不变，沿用旧值直到新首页返回。 */
  function clearCounts(keepCited: boolean) {
    if (!keepCited) citedCounts.value = null
    totalCount.value = null
    activeLinkCount.value = null
    loaded.value = false
  }

  // key 含筛选：筛选变化由 useCursorList 的同步监听重置并只发一次首页请求。
  const listKey = () => {
    const context = options.contextKey()
    return context ? `${context}|${JSON.stringify(filters.value)}` : ''
  }
  const countsKey = () => `${options.contextKey()}|${citedCountsKey(filters.value)}`

  // 第一页快照的先后：首页加载、轮询、单行刷新各自在发请求时取号；轮询与单行刷新的响应只在
  // 没有更晚发出的第一页已被应用时才合并，避免迟到的旧快照覆盖较新的行与计数（如归档后重取）。
  let firstPageSeq = 0
  let appliedSeq = 0
  const list = useCursorList<Article>(listKey, async (params, signal) => {
    const seq = params.cursor ? 0 : ++firstPageSeq
    const page = await api.list(
      options.siteId(),
      buildListParams(filters.value, { cursor: params.cursor, limit: PAGE_SIZE }),
      signal,
    )
    if (!params.cursor && !signal.aborted) {
      appliedSeq = Math.max(appliedSeq, seq)
      applyCounts(page)
      loaded.value = true
    }
    return page
  })
  /** 轮询 / 单行刷新：该快照之后没有更晚发出的第一页被应用时记为已应用并返回 true。 */
  function claimSnapshot(seq: number): boolean {
    if (seq < appliedSeq) return false
    appliedSeq = seq
    return true
  }

  // ---------- 生成中轮询 ----------
  let timer: ReturnType<typeof setTimeout> | undefined
  let pollGeneration = 0
  let pollController: AbortController | undefined
  let inFlight = false
  let disposed = false
  const shouldPoll = computed(() => needsPolling(list.items.value, visible.value))

  function stopPolling() {
    clearTimeout(timer)
    timer = undefined
    pollGeneration++
    pollController?.abort()
    pollController = undefined
    inFlight = false
  }
  function schedule() {
    clearTimeout(timer)
    timer = disposed ? undefined : setTimeout(() => void poll(), interval)
  }
  /** 行或可见性变化后调用：需要轮询且没有计时/在途请求时开始计时，不需要时停止。 */
  function ensurePolling() {
    if (disposed) return
    if (!shouldPoll.value) stopPolling()
    else if (!timer && !inFlight) schedule()
  }
  async function poll() {
    timer = undefined
    if (disposed || !shouldPoll.value) return
    // 首页或翻页请求进行中：本轮跳过，等下一轮。
    if (list.loading.value || !options.contextKey()) {
      schedule()
      return
    }
    const id = ++pollGeneration
    const seq = ++firstPageSeq
    const controller = new AbortController()
    pollController = controller
    inFlight = true
    try {
      const limit = Math.min(POLL_LIMIT_MAX, Math.max(PAGE_SIZE, list.items.value.length))
      const page = await api.list(
        options.siteId(),
        buildListParams(filters.value, { limit }),
        controller.signal,
      )
      if (id !== pollGeneration || controller.signal.aborted || disposed) return
      if (!claimSnapshot(seq)) return
      list.items.value = mergeArticles(list.items.value, page.items ?? [])
      applyCounts(page)
    } catch {
      // 轮询失败静默，下一轮重试；不覆盖列表错误状态。
    } finally {
      if (id === pollGeneration) {
        inFlight = false
        pollController = undefined
        if (!disposed && shouldPoll.value) schedule()
      }
    }
  }
  // items 每次赋值都是新数组：首页、追加、合并后都会重新判断是否需要轮询。
  watch([shouldPoll, list.items], ensurePolling, { immediate: true })
  // ---------- 行操作后的单行刷新 ----------
  const refreshControllers = new Set<AbortController>()
  function stopRefreshes() {
    for (const controller of refreshControllers) controller.abort()
    refreshControllers.clear()
  }
  /**
   * 行操作（链接、追踪、标签）成功后刷新该行，不重置分页与滚动位置：
   * 1. 以当前筛选重取第一页（覆盖已加载行数，最多 100），与轮询同样按 articleId 原位合并并更新计数——
   *    引用统计仍是所选区间 / 平台口径；
   * 2. 该文章不在结果中（已不符合筛选，或位于第 100 行之后）时改取详情，只更新该行的非统计字段
   *    （patchArticleRow）。**不再符合筛选的行保留到下次重载**，避免操作后行突然消失；
   *    计数已按第 1 步更新，因此计数可能暂时比可见行少。
   * 筛选或品牌变化、卸载时取消并丢弃结果；之后发出的首页重载 / 轮询 / 单行刷新已先返回时也丢弃
   * （它们晚于本次操作，已包含其结果）。失败静默（成功提示已由调用方给出，下次重载会更新）。
   */
  async function refreshOne(articleId: string): Promise<void> {
    const key = listKey()
    if (!key || disposed) return
    const seq = ++firstPageSeq
    const controller = new AbortController()
    refreshControllers.add(controller)
    const stale = () => controller.signal.aborted || disposed || listKey() !== key
    try {
      const limit = Math.min(POLL_LIMIT_MAX, Math.max(PAGE_SIZE, list.items.value.length))
      const page = await api.list(
        options.siteId(),
        buildListParams(filters.value, { limit }),
        controller.signal,
      )
      if (stale() || !claimSnapshot(seq)) return
      const fresh = page.items ?? []
      list.items.value = mergeArticles(list.items.value, fresh)
      applyCounts(page)
      if (fresh.some((item) => item.articleId === articleId) || !api.detail) return
      if (!list.items.value.some((item) => item.articleId === articleId)) return
      const detail = await api.detail(options.siteId(), articleId, controller.signal)
      if (stale()) return
      list.items.value = list.items.value.map((item) =>
        item.articleId === articleId ? patchArticleRow(item, detail) : item,
      )
    } catch {
      // 静默：保留当前行，下次重载或轮询会更新。
    } finally {
      refreshControllers.delete(controller)
    }
  }

  // 筛选或上下文变化：同一同步批次内取消在途轮询与单行刷新、清空计数（列表本身由 useCursorList 重置）。
  watch(
    [listKey, countsKey],
    ([, nextCounts], [, previousCounts]) => {
      stopPolling()
      stopRefreshes()
      clearCounts(nextCounts === previousCounts && !!options.contextKey())
    },
    { flush: 'sync' },
  )
  onScopeDispose(() => {
    disposed = true
    stopPolling()
    stopRefreshes()
  })

  // ---------- 等待超时取消 ----------
  const cancelling = ref<ReadonlySet<string>>(new Set())
  /** 取消尚未开始的生成批次（释放预占积分），成功后重取列表；失败抛出由调用方提示。 */
  async function cancelQueued(article: Article): Promise<void> {
    const batchId = article.generation?.batchId
    if (!batchId || cancelling.value.has(article.articleId)) return
    cancelling.value = new Set([...cancelling.value, article.articleId])
    try {
      await api.cancelBatch(options.siteId(), batchId)
      await list.reload()
    } finally {
      const next = new Set(cancelling.value)
      next.delete(article.articleId)
      cancelling.value = next
    }
  }

  const items = list.items
  const hasMore = computed(() => list.nextCursor.value !== null)
  /** 首页失败（没有任何行）与追加失败分开展示。 */
  const pageError = computed(() => (items.value.length ? '' : list.error.value))
  const loadMoreError = computed(() => (items.value.length ? list.error.value : ''))
  const empty = computed(() => loaded.value && !list.loading.value && items.value.length === 0)
  /** 没有会减少行数的筛选时仍为空：当前品牌还没有未归档文章，显示创建引导而不是「筛选无结果」。 */
  const noArticles = computed(() => empty.value && !hasBaseFilters(filters.value))
  const legacy = computed(() => hasLegacyRows(items.value))

  return {
    items,
    loading: list.loading,
    error: list.error,
    failure: list.failure,
    pageError,
    loadMoreError,
    loaded,
    empty,
    noArticles,
    legacy,
    hasMore,
    citedCounts,
    totalCount,
    activeLinkCount,
    polling: shouldPoll,
    cancelling,
    reload: list.reload,
    loadMore: list.loadMore,
    cancelQueued,
    refreshOne,
  }
}

export type ArticleListState = ReturnType<typeof useArticleList>
