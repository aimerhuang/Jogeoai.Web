import { computed, onScopeDispose, ref, shallowRef } from 'vue'
import { contentApi } from '@/api/content'
import type { SourceItem } from '@/api/sources'
import { citationNeedsRefresh } from '@/utils/citationDomains'
import { errorMessage } from '@/utils/request'
import type { MonitoringEvidence } from '../Content/detail/logic'
import { evidenceRange } from './logic'

/** 证据接口一次取的条数；页内按 linkId 过滤后可能为空，所以比列表大。 */
export const EVIDENCE_PAGE_SIZE = 50
/** 一页过滤后没有这条链接的回答时，自动续取的最大页数（之后由用户点「加载更多」）。 */
export const EVIDENCE_AUTO_PAGES = 4

export interface SourceEvidenceOptions {
  siteId: () => string
  api?: Pick<typeof contentApi, 'monitoringEvidence'>
}

/**
 * 信源「数据详情」：复用文章引用证据接口（article-monitoring/evidence，按文章、从最早被引当天到现在），
 * 只保留 publicationLinkId 等于这条信源的回答。打开新的信源、关闭后再打开都重新开始；
 * 翻页游标失效 / 快照过期时（10 秒内最多一次）从第一页重新取。
 */
export function useSourceEvidence(options: SourceEvidenceOptions) {
  const api = options.api ?? contentApi
  const target = shallowRef<SourceItem | null>(null)
  /** 打开时清单的「引用平台」筛选：行内统计（含最早被引）只计该平台，证据也只保留该平台的回答。 */
  const engine = ref('')
  const items = shallowRef<MonitoringEvidence[]>([])
  const cursor = ref<string | null>(null)
  const loading = ref(false)
  const loaded = ref(false)
  const error = ref('')
  let range: { from: string; to: string } | null = null
  let generation = 0
  let controller: AbortController | undefined
  let lastRecovery = 0

  function reset() {
    controller?.abort()
    generation++
    items.value = []
    cursor.value = null
    loading.value = false
    loaded.value = false
    error.value = ''
  }

  async function load(fresh: boolean): Promise<void> {
    const item = target.value
    if (!item) return
    if (!fresh && (loading.value || !cursor.value)) return
    if (fresh) {
      reset()
      range = evidenceRange(item)
      // 从未被引用：不请求，直接显示空态。
      if (!range) {
        loaded.value = true
        return
      }
    }
    const id = generation
    const current = new AbortController()
    controller = current
    loading.value = true
    error.value = ''
    try {
      let next = fresh ? undefined : (cursor.value ?? undefined)
      for (let page = 0; page < EVIDENCE_AUTO_PAGES; page++) {
        const result = await api.monitoringEvidence(
          options.siteId(),
          {
            articleId: item.articleId,
            from: range!.from,
            to: range!.to,
            cursor: next,
            limit: EVIDENCE_PAGE_SIZE,
          },
          current.signal,
        )
        if (id !== generation) return
        const matched = result.items.filter(
          (row) =>
            row.publicationLinkId === item.linkId &&
            (!engine.value || row.engine?.toLowerCase() === engine.value),
        )
        items.value = [...items.value, ...matched]
        cursor.value = result.nextCursor
        next = result.nextCursor ?? undefined
        if (matched.length || !next) break
      }
      loaded.value = true
    } catch (failure) {
      if (id !== generation || current.signal.aborted) return
      if (citationNeedsRefresh(failure) && Date.now() - lastRecovery > 10_000) {
        lastRecovery = Date.now()
        void load(true)
        return
      }
      error.value = errorMessage(failure)
    } finally {
      if (id === generation) loading.value = false
    }
  }

  function open(item: SourceItem, engineFilter = '') {
    target.value = item
    engine.value = engineFilter.trim().toLowerCase()
    void load(true)
  }
  /** 关闭：取消进行中的请求，保留已显示的数据直到关闭动画结束（下次打开会重新开始）。 */
  function close() {
    controller?.abort()
    generation++
    loading.value = false
  }

  onScopeDispose(() => {
    generation++
    controller?.abort()
  })

  return {
    target,
    engine,
    items,
    loading,
    loaded,
    error,
    hasMore: computed(() => !!cursor.value),
    open,
    close,
    loadMore: () => load(false),
    retry: () => load(true),
  }
}
