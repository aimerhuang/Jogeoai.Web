import { createSSRApp, effectScope, h, nextTick, ref, shallowRef } from 'vue'
import { renderToString } from 'vue/server-renderer'
import { createPinia } from 'pinia'
import { createMemoryHistory, createRouter } from 'vue-router'
import { TooltipProvider } from '@/components/ui/tooltip'
import { describe, expect, it, vi } from 'vitest'
import type {
  citationDomainsApi,
  CitationDomainPage,
  CitationSummary,
  CitationUrlPage,
} from '@/api/citationDomains'
import { ApiError } from '@/utils/request'
import { useCitationSources } from '@/views/Overview/useCitationSources'
import * as sourcesModule from '@/views/Overview/useCitationSources'
import CitationRankings from '@/views/Overview/components/CitationRankings.vue'
import { useCitationUrls } from '@/views/Overview/useCitationUrls'
import { deferred } from './fixtures'

const NOW = Date.parse('2026-10-20T00:30:00Z')
const meta = (token = 'snap-1', expiresAt = '2026-10-20T01:00:00Z') => ({
  snapshotToken: token,
  releaseId: 'r1',
  analysisVersion: 1,
  analysisWatermark: 1,
  arrivalWatermark: 1,
  asOf: '2026-10-20T00:00:00Z',
  dataUpdatedAt: '2026-10-20T00:00:00Z',
  expiresAt,
  configurationOutdated: false,
  filters: {} as never,
  projectionVersion: 'domain-summary-v1',
  websiteCategoryRulesVersion: 'website-category-v2+d:0123456789abcdef',
  ownershipRulesVersion: 'v1',
  placeholderRulesVersion: 'v1',
  urlNormalizationVersion: 'v1',
  subjectConfigVersion: 1,
  scopeDescription: '',
  previousFrom: '2026-09-22T00:00:00Z',
  previousTo: '2026-10-06T00:00:00Z',
})
const ratio = (value: number) => ({
  numerator: 0,
  denominator: 100,
  value,
  unavailableReason: null,
})
const summary = (token = 'snap-1', expiresAt?: string): CitationSummary => ({
  meta: meta(token, expiresAt),
  metrics: {
    citationEvents: 100,
    distinctDomains: 12,
    distinctUrls: 37,
    eligibleAnswers: 20,
    ownedCitationEvents: 5,
    ownedEventShare: ratio(0.05),
    unknownOwnershipEvents: 0,
  },
  quality: {} as never,
  categoryDistribution: [],
})
const urlPage = (
  offset: number,
  limit: number,
  total: number,
  token = 'snap-1',
): CitationUrlPage => ({
  meta: meta(token),
  filteredUrlCount: total,
  nextCursor: offset + limit < total ? String(offset + limit) : null,
  items: Array.from({ length: Math.max(0, Math.min(limit, total - offset)) }, (_, i) => ({
    rank: offset + i + 1,
    url: `https://d${offset + i}.com/a`,
    urlHash: `h${offset + i}`,
    domain: `d${offset + i}.com`,
    title: i === 1 ? null : `文章 ${offset + i}`,
    citationEvents: 10 - i,
    eventShare: ratio(0.1),
    answerCount: 3,
  })),
})
const domainPage = (
  offset: number,
  limit: number,
  total: number,
  token = 'snap-1',
): CitationDomainPage => ({
  meta: meta(token),
  filteredDomainCount: total,
  nextCursor: offset + limit < total ? String(offset + limit) : null,
  items: Array.from({ length: Math.min(limit, total - offset) }, (_, i) => ({
    rank: offset + i + 1,
    previousRank: i === 0 ? null : offset + i,
    domain: `d${offset + i}.com`,
    websiteCategory: (
      ['corporate', 'ecommerce', 'unclassified', 'video', 'community_forum'] as const
    )[i % 5]!,
    ownership: 'non_owned' as const,
    ownershipBasis: null,
    categoryBasis: { ruleId: 'r', description: '' },
    citationEvents: 1,
    eventShare: ratio(0.01),
    answerCount: 1,
    answerCoverage: ratio(0.05),
  })),
})
const flush = async () => {
  for (let i = 0; i < 6; i++) await nextTick()
}
type UrlParams = { snapshotToken: string; cursor?: string; limit?: number }

function setupUrls(api: Partial<typeof citationDomainsApi>, initial?: CitationSummary, limit = 5) {
  const source = shallowRef<CitationSummary | undefined>(initial)
  const scope = effectScope()
  const urls = scope.run(() =>
    useCitationUrls({
      summary: () => source.value,
      siteId: () => 'site',
      api: api as typeof citationDomainsApi,
      now: () => NOW,
      limit,
    }),
  )!
  return { scope, urls, source }
}

describe('useCitationUrls', () => {
  it('绑定 summary 快照分页，已加载页可回看', async () => {
    const urlsApi = vi.fn((_: string, params: UrlParams) =>
      Promise.resolve(urlPage(Number(params.cursor ?? 0), params.limit ?? 5, 12)),
    )
    const { urls, scope, source } = setupUrls({ urls: urlsApi })
    await flush()
    expect(urlsApi).not.toHaveBeenCalled()
    source.value = summary()
    await flush()
    expect(urlsApi).toHaveBeenCalledTimes(1)
    expect(urlsApi.mock.calls[0]![1]).toEqual({
      snapshotToken: 'snap-1',
      cursor: undefined,
      limit: 5,
    })
    expect(urls.currentPage.value?.items).toHaveLength(5)
    expect(urls.filteredCount.value).toBe(12)
    expect(urls.totalPages.value).toBe(3)

    urls.nextPage()
    await flush()
    expect(urlsApi.mock.calls[1]![1]).toMatchObject({ snapshotToken: 'snap-1', cursor: '5' })
    expect(urls.pageIndex.value).toBe(1)
    urls.previousPage()
    urls.nextPage()
    await flush()
    expect(urlsApi).toHaveBeenCalledTimes(2)
    expect(urls.currentPage.value?.items[0]?.rank).toBe(6)
    scope.stop()
  })

  it('summary 变化时取消旧请求并丢弃迟到响应', async () => {
    const first = deferred<CitationUrlPage>()
    const signals: AbortSignal[] = []
    const urlsApi = vi.fn((_: string, params: UrlParams, signal?: AbortSignal) => {
      signals.push(signal!)
      return params.snapshotToken === 'snap-1'
        ? first.promise
        : Promise.resolve(urlPage(0, 5, 2, 'snap-2'))
    })
    const { urls, scope, source } = setupUrls({ urls: urlsApi }, summary('snap-1'))
    await flush()
    expect(urls.loading.value).toBe(true)
    source.value = summary('snap-2')
    await flush()
    expect(signals[0]!.aborted).toBe(true)
    expect(urls.filteredCount.value).toBe(2)
    first.resolve(urlPage(0, 5, 99, 'snap-1'))
    await flush()
    expect(urls.filteredCount.value).toBe(2)
    expect(urls.currentPage.value?.meta.snapshotToken).toBe('snap-2')

    // 切换上下文：summary 被清空，列表同步清空且不再请求
    source.value = undefined
    await flush()
    expect(urls.currentPage.value).toBeUndefined()
    expect(urls.loading.value).toBe(false)
    expect(urlsApi).toHaveBeenCalledTimes(2)
    scope.stop()
  })

  it('响应快照与 summary 不一致时报错并要求整体刷新', async () => {
    const urlsApi = vi.fn(() => Promise.resolve(urlPage(0, 5, 3, 'snap-other')))
    const { urls, scope, source } = setupUrls({ urls: urlsApi }, summary('snap-1'))
    await flush()
    expect(urls.currentPage.value).toBeUndefined()
    expect(urls.requiresRefresh.value).toBe(true)
    expect(urls.error.value).toContain('刷新')
    urls.reload()
    await flush()
    expect(urlsApi).toHaveBeenCalledTimes(1)
    // 上层重新统计后恢复
    urlsApi.mockImplementation(() => Promise.resolve(urlPage(0, 5, 3, 'snap-3')))
    source.value = summary('snap-3')
    await flush()
    expect(urls.requiresRefresh.value).toBe(false)
    expect(urls.filteredCount.value).toBe(3)
    scope.stop()
  })

  it('快照已过期时不请求；409 SNAPSHOT_EXPIRED 标记需刷新；其他失败可重试', async () => {
    const urlsApi = vi.fn(() => Promise.resolve(urlPage(0, 5, 3)))
    const expired = setupUrls({ urls: urlsApi }, summary('snap-1', '2026-10-20T00:00:00Z'))
    await flush()
    expect(urlsApi).not.toHaveBeenCalled()
    expect(expired.urls.requiresRefresh.value).toBe(true)
    expired.scope.stop()

    urlsApi.mockImplementationOnce(() =>
      Promise.reject(new ApiError('快照已过期', 409, 'SNAPSHOT_EXPIRED')),
    )
    const conflict = setupUrls({ urls: urlsApi }, summary())
    await flush()
    expect(conflict.urls.requiresRefresh.value).toBe(true)
    conflict.scope.stop()

    urlsApi.mockClear()
    urlsApi.mockImplementationOnce(() => Promise.reject(new ApiError('服务暂不可用', 503, 'X')))
    const failed = setupUrls({ urls: urlsApi }, summary())
    await flush()
    expect(failed.urls.error.value).toBe('服务暂不可用')
    expect(failed.urls.requiresRefresh.value).toBe(false)
    failed.urls.retry()
    await flush()
    expect(urlsApi).toHaveBeenCalledTimes(2)
    expect(failed.urls.error.value).toBe('')
    expect(failed.urls.currentPage.value?.items).toHaveLength(3)
    failed.scope.stop()
  })
})

describe('首页引用排行榜：域名与文章 Top5 共用同一快照', () => {
  function setupRankings(context = ref('u:t:s'), size = 5) {
    let call = 0
    const summaryApi = vi.fn(() => Promise.resolve(summary(`snap-${++call}`)))
    const domainsApi = vi.fn((_: string, params: UrlParams) =>
      Promise.resolve(domainPage(0, params.limit ?? 15, 12, params.snapshotToken)),
    )
    const urlsApi = vi.fn((_: string, params: UrlParams) =>
      Promise.resolve(
        urlPage(Number(params.cursor ?? 0), params.limit ?? 15, 37, params.snapshotToken),
      ),
    )
    const api = {
      summary: summaryApi,
      domains: domainsApi,
      urls: urlsApi,
    } as unknown as typeof citationDomainsApi
    const scope = effectScope()
    const result = scope.run(() => {
      const sources = useCitationSources({
        contextKey: () => context.value,
        siteId: () => 'site',
        window: () => ({ from: 'a', to: 'b', days: 14 }),
        engines: () => [],
        api,
        now: () => NOW,
        pageSize: size,
      })
      const urls = useCitationUrls({
        summary: () => sources.summary.value,
        siteId: () => 'site',
        api,
        now: () => NOW,
        limit: size,
      })
      return { sources, urls }
    })!
    return { ...result, scope, context, summaryApi, domainsApi, urlsApi }
  }

  it('在五条域名所在单元格渲染各自的类别简称，包括电商和未分类', async () => {
    const { sources, scope } = setupRankings()
    await flush()
    const source = vi.spyOn(sourcesModule, 'useCitationSources').mockReturnValueOnce(sources)
    try {
      const router = createRouter({
        history: createMemoryHistory(),
        routes: [{ path: '/', name: 'OverviewCitations', component: CitationRankings }],
      })
      await router.push('/')
      const app = createSSRApp({
        render: () => h(TooltipProvider, () => h(CitationRankings, { preset: '14d', engines: [] })),
      })
      app.use(createPinia()).use(router)
      const html = await renderToString(app)
      const rows = [...html.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/g)]
        .map((match) => match[1]!)
        .filter((row) => row.includes('查看 d'))
      expect(rows).toHaveLength(5)
      for (const [index, label] of ['品牌', '电商', '未分类', '视频', '社区'].entries()) {
        const cells = [...rows[index]!.matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/g)]
        expect(cells).toHaveLength(3)
        expect(cells[1]![1]).toContain(`d${index}.com`)
        expect(cells[1]![1]).toMatch(new RegExp(`>\\s*${label}\\s*</span>`))
      }
    } finally {
      source.mockRestore()
      scope.stop()
    }
  })

  it('一次 summary 驱动 /domains 与 /urls（limit 5、相同 token），总数取自 summary.metrics', async () => {
    const { sources, urls, scope, summaryApi, domainsApi, urlsApi } = setupRankings()
    await flush()
    expect(summaryApi).toHaveBeenCalledTimes(1)
    expect(domainsApi.mock.calls[0]![1]).toMatchObject({ snapshotToken: 'snap-1', limit: 5 })
    expect(urlsApi.mock.calls[0]![1]).toMatchObject({ snapshotToken: 'snap-1', limit: 5 })
    expect(sources.currentPage.value?.items).toHaveLength(5)
    expect(urls.currentPage.value?.items).toHaveLength(5)
    expect(sources.currentPage.value?.meta.snapshotToken).toBe(
      sources.summary.value?.meta.snapshotToken,
    )
    expect(urls.currentPage.value?.meta.snapshotToken).toBe(
      sources.summary.value?.meta.snapshotToken,
    )
    expect(Number(sources.summary.value?.metrics.distinctDomains)).toBe(12)
    expect(Number(sources.summary.value?.metrics.distinctUrls)).toBe(37)

    // 重新统计：两张榜单都切到新快照
    await sources.reload()
    await flush()
    expect(domainsApi.mock.calls.at(-1)![1]).toMatchObject({ snapshotToken: 'snap-2' })
    expect(urlsApi.mock.calls.at(-1)![1]).toMatchObject({ snapshotToken: 'snap-2' })
    expect(urls.currentPage.value?.meta.snapshotToken).toBe('snap-2')
    scope.stop()
  })

  it('切换品牌时文章榜随 summary 清空，旧品牌的迟到响应被丢弃', async () => {
    const { sources, urls, scope, context, urlsApi } = setupRankings()
    const late = deferred<CitationUrlPage>()
    urlsApi.mockImplementationOnce(() => late.promise)
    await flush()
    expect(urls.loading.value).toBe(true)
    context.value = 'u:t:other'
    await flush()
    late.resolve(urlPage(0, 5, 99, 'snap-1'))
    await flush()
    expect(sources.summary.value?.meta.snapshotToken).toBe('snap-2')
    expect(urls.currentPage.value?.meta.snapshotToken).toBe('snap-2')
    expect(urls.filteredCount.value).toBe(37)
    context.value = ''
    await flush()
    expect(sources.summary.value).toBeUndefined()
    expect(urls.currentPage.value).toBeUndefined()
    scope.stop()
  })

  it('引用来源页（每页 15）：两个 Tab 各自翻页、域名筛选都不重新统计，也不清空文章页', async () => {
    const { sources, urls, scope, summaryApi, domainsApi, urlsApi } = setupRankings(
      ref('u:t:s'),
      15,
    )
    await flush()
    expect(urlsApi.mock.calls[0]![1]).toMatchObject({ snapshotToken: 'snap-1', limit: 15 })
    expect(urls.totalPages.value).toBe(3)
    urls.nextPage()
    await flush()
    urls.nextPage()
    await flush()
    expect(urls.pageIndex.value).toBe(2)
    expect(urls.currentPage.value?.items.map((row) => row.rank)).toEqual([
      31, 32, 33, 34, 35, 36, 37,
    ])
    expect(urls.hasNext.value).toBe(false)
    urls.goToPage(0)
    expect(urlsApi).toHaveBeenCalledTimes(3)
    expect(urlsApi.mock.calls.map((call) => call[1].cursor)).toEqual([undefined, '15', '30'])

    sources.applyFilters({ q: 'd1' })
    await flush()
    expect(domainsApi).toHaveBeenCalledTimes(2)
    expect(domainsApi.mock.calls[1]![1]).toMatchObject({ snapshotToken: 'snap-1', q: 'd1' })
    expect(summaryApi).toHaveBeenCalledTimes(1)
    expect(urls.pages.value).toHaveLength(3)
    expect(urls.pageIndex.value).toBe(0)
    scope.stop()
  })
})
