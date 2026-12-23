import { computed, onScopeDispose, ref, shallowRef, watch } from 'vue'
import {
  citationDomainsApi,
  snapshotScope,
  type CitationDomainDetail,
  type CitationMeta,
  type CitationSnapshot,
} from '@/api/citationDomains'
import { citationFailure, citationNeedsRefresh } from '@/utils/citationDomains'
import { ApiError } from '@/utils/request'
import { assertMeta, incompatible } from './useCitationSources'

export interface DomainDetailDependencies {
  /** 榜单当前的 summary 快照；抽屉关闭、未加载或切换上下文时为 undefined。 */
  summary: () => CitationSnapshot | undefined
  siteId: () => string
  /** 规范化域名；空串表示没有选中域名。 */
  domain: () => string
  /** 选中的平台芯片；空串为「全部」。 */
  engine: () => string
  api?: typeof citationDomainsApi
  now?: () => number
}

function assertDetail(detail: CitationDomainDetail, expected: CitationMeta) {
  assertMeta(detail?.meta, expected)
  if (
    !Array.isArray(detail.engines) ||
    !Array.isArray(detail.trend) ||
    detail.citationEvents == null ||
    detail.myCitationEvents == null
  )
    throw incompatible()
}

/**
 * 域名详情（抽屉的芯片 / 平台分布 / 引用趋势）：绑定榜单的 summary 快照，不重新统计。
 * - 不带 engine 的详情给出总数、平台分布和「全部」趋势（后端总数与 engines[] 不受 engine 影响）；
 *   同一快照与域名下只请求一次，切换芯片不闪烁。
 * - 选中平台时再请求带 engine 的详情，只用它的 trend；按平台缓存，来回切换不重复请求。
 * - summary / 域名变化时取消请求、丢弃迟到响应；409 等快照问题置 requiresRefresh，401/403/404 置 denied。
 */
export function useDomainDetail(deps: DomainDetailDependencies) {
  const api = deps.api ?? citationDomainsApi
  const now = deps.now ?? Date.now

  const detail = shallowRef<CitationDomainDetail>()
  const loading = ref(false)
  const error = ref('')
  const engineTrends = shallowRef<Record<string, CitationDomainDetail['trend']>>({})
  const trendLoading = ref(false)
  const trendError = ref('')
  const requiresRefresh = ref(false)
  const denied = ref(false)

  let bound: CitationSnapshot | undefined
  let boundDomain = ''
  let generation = 0
  let trendGeneration = 0
  let controller: AbortController | undefined
  let trendController: AbortController | undefined
  let disposed = false

  /** 当前芯片对应的趋势：「全部」取基础详情，平台取已加载的平台趋势；未加载为 undefined。 */
  const trend = computed(() => {
    const engine = deps.engine()
    return engine ? engineTrends.value[engine] : detail.value?.trend
  })

  function clearTrend() {
    trendGeneration++
    trendController?.abort()
    trendLoading.value = false
    trendError.value = ''
  }
  function clear() {
    generation++
    controller?.abort()
    clearTrend()
    detail.value = undefined
    engineTrends.value = {}
    loading.value = false
    error.value = ''
    requiresRefresh.value = false
    denied.value = false
  }
  function validSnapshot(): CitationMeta | undefined {
    const meta = bound?.meta
    if (!meta || !boundDomain || requiresRefresh.value || disposed) return
    if (Date.parse(meta.expiresAt) <= now()) {
      requiresRefresh.value = true
      error.value = '来源快照已过期，请刷新引用来源。'
      return
    }
    return meta
  }
  function accept(failure: unknown, target: typeof error) {
    if (citationNeedsRefresh(failure)) requiresRefresh.value = true
    if (failure instanceof ApiError && [401, 403, 404].includes(failure.status)) denied.value = true
    target.value = citationFailure(failure)
  }

  async function loadBase() {
    const meta = validSnapshot()
    if (!meta) return
    controller?.abort()
    const id = ++generation,
      owner = bound,
      domain = boundDomain
    const current = new AbortController()
    controller = current
    loading.value = true
    error.value = ''
    try {
      const result = await api.domainDetail(
        deps.siteId(),
        { snapshotToken: meta.snapshotToken, collectionScope: snapshotScope(meta), domain },
        current.signal,
      )
      if (disposed || id !== generation || owner !== bound || domain !== boundDomain) return
      assertDetail(result, meta)
      detail.value = result
    } catch (failure) {
      if (
        disposed ||
        id !== generation ||
        owner !== bound ||
        domain !== boundDomain ||
        current.signal.aborted
      )
        return
      accept(failure, error)
    } finally {
      if (id === generation) loading.value = false
    }
  }

  async function loadEngineTrend(engine: string) {
    clearTrend()
    if (!engine || engineTrends.value[engine]) return
    const meta = validSnapshot()
    if (!meta) return
    const id = ++trendGeneration,
      parent = generation,
      domain = boundDomain
    const current = new AbortController()
    trendController = current
    trendLoading.value = true
    try {
      const result = await api.domainDetail(
        deps.siteId(),
        { snapshotToken: meta.snapshotToken, collectionScope: snapshotScope(meta), domain, engine },
        current.signal,
      )
      if (disposed || id !== trendGeneration || parent !== generation) return
      assertDetail(result, meta)
      engineTrends.value = { ...engineTrends.value, [engine]: result.trend }
    } catch (failure) {
      if (disposed || id !== trendGeneration || parent !== generation || current.signal.aborted)
        return
      accept(failure, trendError)
    } finally {
      if (id === trendGeneration) trendLoading.value = false
    }
  }

  /** 失败后重试：基础详情未加载时重拉基础详情，否则重拉当前平台的趋势。 */
  function retry() {
    if (requiresRefresh.value) return
    if (!detail.value) void loadBase()
    if (deps.engine()) void loadEngineTrend(deps.engine())
  }

  watch(
    [() => deps.summary(), () => deps.domain()],
    ([summary, domain]) => {
      clear()
      bound = summary
      boundDomain = domain
      if (!summary || !domain) return
      void loadBase()
      if (deps.engine()) void loadEngineTrend(deps.engine())
    },
    { immediate: true, flush: 'sync' },
  )
  watch(
    () => deps.engine(),
    (engine) => {
      if (bound && boundDomain) void loadEngineTrend(engine)
    },
    { flush: 'sync' },
  )
  onScopeDispose(() => {
    disposed = true
    clear()
    bound = undefined
  })

  return {
    detail,
    trend,
    loading,
    error,
    trendLoading,
    trendError,
    requiresRefresh,
    denied,
    retry,
  }
}

export type DomainDetailInstance = ReturnType<typeof useDomainDetail>
