import { computed, ref, shallowRef } from 'vue'
import { platformRoutesApi, type CitationCheck, type RouteChannel } from '@/api/platformRoutes'
import { useCursorList } from '@/composables/useCursorList'
import { ApiError } from '@/utils/request'
import { modelConfigError } from './logic'
import {
  CITATION_CHECKS_PAGE_SIZE,
  citationChecksQuery,
  defaultCheckFilters,
  type CitationCheckFilters,
} from './routes'

/** 引用判定明细：筛选变化即从第一页重查，迟到响应由 useCursorList 丢弃；读取失败只影响侧栏。 */
export function useCitationChecks(platformKey: string, channel: RouteChannel | null) {
  const filters = shallowRef<CitationCheckFilters>(defaultCheckFilters(channel))
  const loadedKey = ref('')
  const currentKey = () => JSON.stringify(filters.value)
  // 快捷日期按首页的时间换算一次，翻页沿用同一区间。
  let query = citationChecksQuery(platformKey, filters.value)
  const list = useCursorList<CitationCheck>(currentKey, async ({ cursor }, signal) => {
    const key = currentKey()
    if (!cursor) query = citationChecksQuery(platformKey, filters.value)
    const page = await platformRoutesApi.citationChecks(
      { ...query, cursor, limit: CITATION_CHECKS_PAGE_SIZE },
      signal,
    )
    if (key === currentKey()) loadedKey.value = key
    return page
  })
  return {
    filters,
    list,
    loaded: computed(() => loadedKey.value === currentKey() && !list.error.value),
    /** 只显示固定文案，不渲染服务端原文。 */
    error: computed(() => (list.failure.value ? modelConfigError(list.failure.value) : '')),
    update(patch: Partial<CitationCheckFilters>) {
      filters.value = { ...filters.value, ...patch }
    },
    /** 首页失败或游标失效时重查第一页，其余接着读下一页。 */
    retry() {
      const { failure, items } = list
      const stale = failure.value instanceof ApiError && failure.value.code === 'INVALID_CURSOR'
      return items.value.length && !stale ? list.loadMore() : list.reload()
    },
  }
}
