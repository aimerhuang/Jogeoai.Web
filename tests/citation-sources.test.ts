import { effectScope, nextTick, ref } from 'vue'
import { describe, expect, it, vi } from 'vitest'
import type { citationDomainsApi, CitationDomainPage, CitationSummary } from '@/api/citationDomains'
import { useCitationSources } from '@/views/Overview/useCitationSources'
import { websiteCategories } from '@/utils/citationDomains'
import { ApiError } from '@/utils/request'

const meta = (token = 'snap-1') => ({
  snapshotToken: token,
  releaseId: 'r1',
  analysisVersion: 1,
  analysisWatermark: 1,
  arrivalWatermark: 1,
  asOf: '2026-10-15T00:00:00Z',
  dataUpdatedAt: '2026-10-15T00:00:00Z',
  expiresAt: '2026-10-15T01:00:00Z',
  configurationOutdated: false,
  filters: {} as never,
  projectionVersion: 'domain-summary-v1',
  websiteCategoryRulesVersion: 'website-category-v2+d:0123456789abcdef',
  ownershipRulesVersion: 'v1',
  placeholderRulesVersion: 'v1',
  urlNormalizationVersion: 'v1',
  subjectConfigVersion: 1,
  scopeDescription: '',
  previousFrom: '2026-10-01T00:00:00Z',
  previousTo: '2026-10-08T00:00:00Z',
})
const summary = (): CitationSummary => ({
  meta: meta(),
  metrics: {
    citationEvents: 100,
    distinctDomains: 40,
    distinctUrls: 90,
    eligibleAnswers: 20,
    ownedCitationEvents: 5,
    ownedEventShare: { numerator: 5, denominator: 100, value: 0.05, unavailableReason: null },
    unknownOwnershipEvents: 0,
  },
  quality: {} as never,
  categoryDistribution: websiteCategories.map((category) => {
    const count = category.value === 'corporate' ? 70 : category.value === 'ecommerce' ? 30 : 0
    return {
      websiteCategory: category.value,
      citationEvents: count,
      eventShare: {
        numerator: count,
        denominator: 100,
        value: count / 100,
        unavailableReason: null,
      },
    }
  }),
})
const page = (offset: number, limit: number, total: number): CitationDomainPage => ({
  meta: meta(),
  filteredDomainCount: total,
  nextCursor: offset + limit < total ? String(offset + limit) : null,
  items: Array.from({ length: Math.min(limit, total - offset) }, (_, i) => ({
    rank: offset + i + 1,
    previousRank: offset + i + 2,
    domain: `d${offset + i}.com`,
    websiteCategory: 'corporate' as const,
    ownership: 'non_owned' as const,
    ownershipBasis: null,
    categoryBasis: { ruleId: 'r', description: '' },
    citationEvents: 1,
    eventShare: { numerator: 1, denominator: 100, value: 0.01, unavailableReason: null },
    answerCount: 1,
    answerCoverage: { numerator: 1, denominator: 20, value: 0.05, unavailableReason: null },
  })),
})
const flush = async () => {
  for (let i = 0; i < 6; i++) await nextTick()
}

function setup(api: Partial<typeof citationDomainsApi>, context = ref('u:t:s'), pageSize = 15) {
  const scope = effectScope()
  const sources = scope.run(() =>
    useCitationSources({
      contextKey: () => context.value,
      siteId: () => 'site',
      window: () => ({ from: 'a', to: 'b', days: 7 }),
      engines: () => [],
      api: api as typeof citationDomainsApi,
      now: () => Date.parse('2026-10-15T00:30:00Z'),
      pageSize,
    }),
  )!
  return { scope, sources, context }
}

describe('useCitationSources', () => {
  it('切换模型时取得新快照；汇总固定全渠道，下钻只回传快照里的 all 口径', async () => {
    const engines = ref<string[]>(['doubao'])
    const summaryApi = vi.fn(async (_site: string, params: { engine?: string[] }) => {
      const result = summary()
      const engine = params.engine?.[0] ?? ''
      // 旧前端签发的快照可能带 web 等口径，下钻时不回传。
      result.meta.filters = { ...result.meta.filters, collectionScope: engine === 'doubao' ? 'all' : 'web' }
      result.meta.snapshotToken = engine
      return result
    })
    const domains = vi.fn(async (_site: string, params: { snapshotToken?: string }) => {
      const result = page(0, 3, 1)
      result.meta.snapshotToken = params.snapshotToken!
      return result
    })
    const scope = effectScope()
    scope.run(() => useCitationSources({
      contextKey: () => 'team:site', siteId: () => 'site',
      window: () => ({ from: 'a', to: 'b', days: 7 }), engines: () => engines.value,
      api: { summary: summaryApi, domains } as unknown as typeof citationDomainsApi,
      now: () => Date.parse('2026-10-15T00:30:00Z'),
    }))
    try {
      await flush()
      engines.value = ['chatgpt']
      await flush()
      expect(summaryApi.mock.calls.map(([, p]) => p)).toEqual([
        expect.objectContaining({ collectionScope: 'all', engine: ['doubao'] }),
        expect.objectContaining({ collectionScope: 'all', engine: ['chatgpt'] }),
      ])
      for (const [, p] of summaryApi.mock.calls) expect(p).not.toHaveProperty('device')
      expect(domains.mock.calls.map(([, p]) => [p.snapshotToken, (p as { collectionScope?: string }).collectionScope])).toEqual([
        ['doubao', 'all'],
        ['chatgpt', undefined],
      ])
      for (const [, p] of domains.mock.calls) expect(p).not.toHaveProperty('device')
    } finally { scope.stop() }
  })

  it('summary 冻结快照后按同一快照分页，并缓存已加载页用于回退', async () => {
    const domains = vi.fn((_: string, params: { cursor?: string; limit?: number }) =>
      Promise.resolve(page(Number(params.cursor ?? 0), params.limit ?? 15, 40)),
    )
    const { sources, scope } = setup({ summary: () => Promise.resolve(summary()), domains })
    await flush()
    expect(sources.summary.value?.metrics.citationEvents).toBe(100)
    expect(sources.categories.value.filter((c) => c.count > 0).map((c) => c.value)).toEqual([
      'corporate',
      'ecommerce',
    ])
    expect(domains).toHaveBeenCalledTimes(1)
    expect(domains.mock.calls[0]![1]).toMatchObject({ snapshotToken: 'snap-1', limit: 15 })
    expect(sources.totalPages.value).toBe(3)
    expect(sources.currentPage.value?.items[0]?.domain).toBe('d0.com')

    sources.nextPage()
    await flush()
    expect(domains).toHaveBeenCalledTimes(2)
    expect(sources.pageIndex.value).toBe(1)
    expect(sources.currentPage.value?.items[0]?.domain).toBe('d15.com')

    sources.previousPage()
    sources.nextPage()
    await flush()
    // 已缓存的页不再请求
    expect(domains).toHaveBeenCalledTimes(2)
    expect(sources.hasNext.value).toBe(true)
    scope.stop()
  })

  it('筛选改变会清空页缓存并带上筛选参数重新请求第一页', async () => {
    const domains = vi.fn((_: string, params: { websiteCategory?: string }) =>
      Promise.resolve(page(0, 15, params.websiteCategory ? 3 : 40)),
    )
    const { sources, scope } = setup({ summary: () => Promise.resolve(summary()), domains })
    await flush()
    sources.applyFilters({ websiteCategory: 'ecommerce' })
    await flush()
    expect(domains).toHaveBeenCalledTimes(2)
    expect(domains.mock.calls[1]![1]).toMatchObject({ websiteCategory: 'ecommerce' })
    expect(sources.pageIndex.value).toBe(0)
    expect(sources.filteredCount.value).toBe(3)
    expect(sources.hasTableFilters.value).toBe(true)
    sources.applyFilters({ websiteCategory: 'ecommerce' })
    await flush()
    expect(domains).toHaveBeenCalledTimes(2)
    scope.stop()
  })

  it('快照不一致时要求整体刷新，刷新后恢复', async () => {
    let token = 'snap-1'
    const domains = vi.fn(() => Promise.resolve({ ...page(0, 15, 1), meta: meta(token) }))
    const { sources, scope } = setup({
      summary: () => Promise.resolve({ ...summary(), meta: meta('snap-1') }),
      domains,
    })
    await flush()
    expect(sources.requiresRefresh.value).toBe(false)
    token = 'snap-2'
    sources.applyFilters({ q: 'x' })
    await flush()
    expect(sources.requiresRefresh.value).toBe(true)
    expect(sources.domainsError.value).toContain('刷新')
    token = 'snap-1'
    await sources.reload()
    await flush()
    expect(sources.requiresRefresh.value).toBe(false)
    expect(sources.filters.value.q).toBe('x')
    scope.stop()
  })

  it('v1 令牌收到规则变化提示，重新统计后显示 v2 分布和新令牌的域名类别', async () => {
    const current = summary()
    const old = {
      ...current,
      meta: { ...meta('old'), websiteCategoryRulesVersion: 'website-category-v1' },
      categoryDistribution: [],
    }
    const summaries = vi.fn().mockResolvedValueOnce(old).mockResolvedValueOnce(current)
    const currentPage = page(0, 15, 1)
    currentPage.items[0]!.websiteCategory = 'ecommerce'
    const domains = vi
      .fn()
      .mockRejectedValueOnce(new ApiError('规则变化', 409, 'SNAPSHOT_REFRESH_REQUIRED'))
      .mockResolvedValueOnce(currentPage)
    const { sources, scope } = setup({ summary: summaries, domains })
    await flush()
    expect(sources.requiresRefresh.value).toBe(true)
    expect(sources.domainsError.value).toContain('请整体刷新')
    expect(sources.currentPage.value).toBeUndefined()

    await sources.reload()
    await flush()
    expect(domains.mock.calls.map(([, params]) => params.snapshotToken)).toEqual(['old', 'snap-1'])
    expect(sources.requiresRefresh.value).toBe(false)
    expect(sources.currentPage.value?.items[0]?.websiteCategory).toBe('ecommerce')
    expect(sources.categories.value.find((item) => item.value === 'ecommerce')).toMatchObject({
      short: '电商',
      label: '电商/B2B 平台',
      count: 30,
      share: 0.3,
    })
    scope.stop()
  })

  it('切换上下文时清空筛选并重新统计；无上下文时不请求', async () => {
    const summaryFn = vi.fn(() => Promise.resolve(summary()))
    const context = ref('')
    const { sources, scope } = setup(
      { summary: summaryFn, domains: () => Promise.resolve(page(0, 15, 1)) },
      context,
    )
    await flush()
    expect(summaryFn).not.toHaveBeenCalled()
    context.value = 'u:t:s1'
    await flush()
    expect(summaryFn).toHaveBeenCalledTimes(1)
    sources.applyFilters({ q: 'abc' })
    context.value = 'u:t:s2'
    await flush()
    expect(sources.filters.value.q).toBe('')
    expect(summaryFn).toHaveBeenCalledTimes(2)
    scope.stop()
  })

  it('首页 pageSize=5：第一页即 Top5，按名次排列，总数仍取 summary 母集', async () => {
    const domains = vi.fn((_: string, params: { cursor?: string; limit?: number }) =>
      Promise.resolve(page(Number(params.cursor ?? 0), params.limit ?? 15, 40)),
    )
    const { sources, scope } = setup(
      { summary: () => Promise.resolve(summary()), domains },
      ref('u:t:s'),
      5,
    )
    await flush()
    expect(domains.mock.calls[0]![1]).toMatchObject({ snapshotToken: 'snap-1', limit: 5 })
    expect(sources.currentPage.value?.items.map((row) => row.rank)).toEqual([1, 2, 3, 4, 5])
    expect(sources.totalPages.value).toBe(8)
    expect(sources.summary.value?.metrics.distinctDomains).toBe(40)
    scope.stop()
  })

  it('第一页失败后 retryDomains 重拉第一页（同一快照）', async () => {
    const domains = vi
      .fn()
      .mockImplementationOnce(() => Promise.reject(new ApiError('服务暂不可用', 503, 'X')))
      .mockImplementation(() => Promise.resolve(page(0, 5, 3)))
    const { sources, scope } = setup(
      { summary: () => Promise.resolve(summary()), domains },
      ref('u:t:s'),
      5,
    )
    await flush()
    expect(sources.domainsError.value).toBe('服务暂不可用')
    expect(sources.currentPage.value).toBeUndefined()
    sources.retryDomains()
    await flush()
    expect(domains).toHaveBeenCalledTimes(2)
    expect(domains.mock.calls[1]![1]).toMatchObject({ snapshotToken: 'snap-1', cursor: undefined })
    expect(sources.currentPage.value?.items).toHaveLength(3)
    expect(sources.domainsError.value).toBe('')
    scope.stop()
  })
})
