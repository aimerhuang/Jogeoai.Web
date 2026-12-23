import type { CollectionScope } from '@/utils/collectionScope'
import { onScopeDispose, ref, shallowRef, watch } from 'vue'
import { citationDomainsApi, type CitationUrlPromptBreakdown } from '@/api/citationDomains'
import { citationFailure, citationNeedsRefresh } from '@/utils/citationDomains'
import { ApiError } from '@/utils/request'
import { incompatible } from './useCitationSources'

export interface UrlPromptDependencies {
  siteId: () => string
  /** 文章排行同一快照；为空表示不请求。 */
  collectionScope?: () => CollectionScope | undefined
  snapshotToken: () => string
  /** 选中行的 urlHash；面板关闭或没有行时为空串（取消在途请求并清空）。 */
  urlHash: () => string
  /** 域名详情抽屉选中的平台芯片；空串为全部平台。 */
  engine: () => string
  api?: Pick<typeof citationDomainsApi, 'urlPrompts'>
}

/** 快照内没有该 URL（或品牌不可访问）时的提示。 */
export const URL_PROMPTS_NOT_FOUND = '该文章不在当前统计快照中，请刷新后重试。'

/**
 * 文章「数据详情」：按提问分组列出引用该 URL 的监测问题与次数（url-prompts）。
 * 快照 / URL / 平台任一变化都取消在途请求、清空旧结果并丢弃迟到响应；
 * 快照问题（409 等 citationNeedsRefresh）置 requiresRefresh，由抽屉整体刷新。
 */
export function useUrlPrompts(deps: UrlPromptDependencies) {
  const api = deps.api ?? citationDomainsApi

  const data = shallowRef<CitationUrlPromptBreakdown>()
  const loading = ref(false)
  const error = ref('')
  const requiresRefresh = ref(false)
  let generation = 0
  let controller: AbortController | undefined
  let disposed = false

  function clear() {
    generation++
    controller?.abort()
    controller = undefined
    data.value = undefined
    loading.value = false
    error.value = ''
    requiresRefresh.value = false
  }

  async function load() {
    const siteId = deps.siteId(),
      snapshotToken = deps.snapshotToken(),
      urlHash = deps.urlHash(),
      engine = deps.engine()
    if (disposed || !siteId || !snapshotToken || !urlHash) return
    controller?.abort()
    const id = ++generation
    const current = new AbortController()
    controller = current
    loading.value = true
    error.value = ''
    requiresRefresh.value = false
    try {
      const result = await api.urlPrompts(
        siteId,
        { snapshotToken, collectionScope: deps.collectionScope?.(), urlHash, engine: engine || undefined },
        current.signal,
      )
      if (disposed || id !== generation) return
      if (
        !result ||
        !Array.isArray(result.groups) ||
        result.urlHash?.toLowerCase() !== urlHash.toLowerCase()
      )
        throw incompatible()
      if (result.meta?.snapshotToken !== snapshotToken)
        throw new ApiError('服务返回了不同快照，请刷新。', 409, 'SNAPSHOT_REFRESH_REQUIRED')
      data.value = result
    } catch (failure) {
      if (disposed || id !== generation || current.signal.aborted) return
      if (citationNeedsRefresh(failure)) {
        requiresRefresh.value = true
        error.value = '数据已更新，请刷新'
      } else if (failure instanceof ApiError && failure.status === 404) {
        error.value = URL_PROMPTS_NOT_FOUND
      } else error.value = citationFailure(failure)
    } finally {
      if (id === generation) loading.value = false
    }
  }

  /** 失败后重试（快照需刷新时由抽屉处理，不在这里重试）。 */
  function retry() {
    if (!requiresRefresh.value) void load()
  }

  watch(
    () => [deps.siteId(), deps.snapshotToken(), deps.urlHash(), deps.engine()].join('\u0000'),
    () => {
      clear()
      void load()
    },
    { immediate: true, flush: 'sync' },
  )
  onScopeDispose(() => {
    disposed = true
    clear()
  })

  return { data, loading, error, requiresRefresh, retry }
}

export type UrlPromptsInstance = ReturnType<typeof useUrlPrompts>
