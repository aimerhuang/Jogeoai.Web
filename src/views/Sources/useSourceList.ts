import { computed, ref, shallowRef, watch, type Ref } from 'vue'
import { sourcesApi, type SourceCounts, type SourceItem } from '@/api/sources'
import { useCursorList } from '@/composables/useCursorList'
import {
  buildSourceParams,
  countsKey,
  hasRowFilters,
  isInvalidCursor,
  PAGE_SIZE,
  sourceListErrorText,
  toCount,
  type SourceFilters,
} from './logic'

export interface SourceListOptions {
  /** 空串表示没有可用上下文（不请求）。 */
  contextKey: () => string
  siteId: () => string
  /** 筛选；任何变化回到第一页并只发一次请求。URL 同步由页面负责。 */
  filters: Ref<SourceFilters>
  api?: Pick<typeof sourcesApi, 'list'>
}

/**
 * 信源清单：useCursorList 追加分页（limit 20）。计数（counts）与顶部统计（totalLinks / citedLinks）取自第一页，
 * 翻页不改；只有「是否被引用」或排序变化时沿用旧计数直到新首页返回，避免数字闪烁。
 * 顶部统计不受筛选影响，筛选变化时保留旧值。
 */
export function useSourceList(options: SourceListOptions) {
  const api = options.api ?? sourcesApi
  const { filters } = options

  const counts = shallowRef<SourceCounts | null>(null)
  const totalLinks = ref<number | null>(null)
  const citedLinks = ref<number | null>(null)
  const loaded = ref(false)

  const listKey = () => {
    const context = options.contextKey()
    return context ? `${context}|${JSON.stringify(filters.value)}` : ''
  }
  // 计数口径变化（cited / 排序以外的筛选）时先清空，避免显示上一组筛选的数字。
  watch(
    () => countsKey(filters.value),
    () => {
      counts.value = null
    },
    { flush: 'sync' },
  )
  watch(
    listKey,
    () => {
      loaded.value = false
    },
    { flush: 'sync' },
  )

  const list = useCursorList<SourceItem>(listKey, async (params, signal) => {
    const page = await api.list(
      options.siteId(),
      buildSourceParams(filters.value, { cursor: params.cursor, limit: PAGE_SIZE }),
      signal,
    )
    if (!params.cursor && !signal.aborted) {
      const raw = page.counts
      counts.value = raw
        ? {
            all: toCount(raw.all) ?? 0,
            cited: toCount(raw.cited) ?? 0,
            uncited: toCount(raw.uncited) ?? 0,
          }
        : null
      totalLinks.value = toCount(page.totalLinks)
      citedLinks.value = toCount(page.citedLinks)
      loaded.value = true
    }
    return page
  })

  const items = list.items
  const hasMore = computed(() => list.nextCursor.value !== null)
  // 400 INVALID_CURSOR（游标与当前筛选不匹配）：丢弃已加载的页，从第一页重新加载。首页不带游标，不会循环。
  watch(list.failure, (failure) => {
    if (isInvalidCursor(failure) && items.value.length) void list.reload()
  })
  /** 422 SOURCE_LIST_TOO_LARGE 等错误码转成中文文案。 */
  const errorText = computed(() =>
    list.error.value ? sourceListErrorText(list.failure.value) : '',
  )
  /** 首页失败（没有任何行）与追加失败分开展示。 */
  const pageError = computed(() => (items.value.length ? '' : errorText.value))
  const loadMoreError = computed(() => (items.value.length ? errorText.value : ''))
  const empty = computed(() => loaded.value && !list.loading.value && items.value.length === 0)
  /** 没有会减少行数的筛选时仍为空：当前品牌还没有任何信源。 */
  const noSources = computed(() => empty.value && !hasRowFilters(filters.value))

  return {
    items,
    loading: list.loading,
    error: errorText,
    pageError,
    loadMoreError,
    loaded,
    empty,
    noSources,
    hasMore,
    counts,
    totalLinks,
    citedLinks,
    reload: list.reload,
    loadMore: list.loadMore,
  }
}

export type SourceListState = ReturnType<typeof useSourceList>
