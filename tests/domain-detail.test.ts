import { readFileSync } from 'node:fs'
import { createApp, defineComponent, effectScope, nextTick, ref, shallowRef } from 'vue'
import { createMemoryHistory, createRouter } from 'vue-router'
import { describe, expect, it, vi } from 'vitest'
import { parse } from '@vue/compiler-sfc'
import type {
  citationDomainsApi,
  CitationDomainDetail,
  CitationSummary,
  CitationUrlFilters,
  CitationUrlPage,
} from '@/api/citationDomains'
import { ApiError } from '@/utils/request'
import {
  answerRecordsLink,
  domainOptions,
  platformFooter,
  platformRows,
  promptCountLabel,
  queryDomain,
  setDomainQuery,
  shareLabel,
  snapshotPeriod,
  trendSeries,
  withDomainQuery,
} from '@/views/Overview/domainDetail'
import { urlFilterParams, useCitationUrls } from '@/views/Overview/useCitationUrls'
import { useDomainDetail } from '@/views/Overview/useDomainDetail'
import { useDomainDrawer } from '@/views/Overview/useDomainDrawer'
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
  filters: {
    from: '2026-10-05T16:00:00Z',
    to: '2026-10-19T16:00:00Z',
    timeZone: 'Asia/Shanghai',
  } as never,
  projectionVersion: 'domain-summary-v1',
  websiteCategoryRulesVersion: 'v1',
  ownershipRulesVersion: 'v1',
  placeholderRulesVersion: 'v1',
  urlNormalizationVersion: 'v1',
  subjectConfigVersion: 1,
  scopeDescription: '',
  previousFrom: '2026-09-21T16:00:00Z',
  previousTo: '2026-10-05T16:00:00Z',
})
const summary = (token = 'snap-1', expiresAt?: string): CitationSummary => ({
  meta: meta(token, expiresAt),
  metrics: {
    citationEvents: 100,
    distinctDomains: 12,
    distinctUrls: 37,
    eligibleAnswers: 20,
    ownedCitationEvents: 5,
    ownedEventShare: { numerator: 5, denominator: 100, value: 0.05, unavailableReason: null },
    unknownOwnershipEvents: 0,
  },
  quality: {} as never,
  categoryDistribution: [],
})
const detailView = (
  domain: string,
  engine: string | null = null,
  token = 'snap-1',
): CitationDomainDetail => ({
  meta: meta(token),
  domain,
  engine,
  citationEvents: 9,
  myCitationEvents: 4,
  engines: [
    { engine: 'doubao', citationEvents: 6, myCitationEvents: 4 },
    { engine: 'deepseek', citationEvents: 3, myCitationEvents: 0 },
  ],
  trend: [
    { date: '2026-10-18', citationEvents: engine === 'deepseek' ? 1 : 5, myCitationEvents: 2 },
    { date: '2026-10-19', citationEvents: engine === 'deepseek' ? 2 : 4, myCitationEvents: 2 },
  ],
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
    rank: offset + i + 3,
    domainRank: offset + i + 1,
    url: `https://d.com/a${offset + i}`,
    urlHash: `h${offset + i}`,
    domain: 'd.com',
    title: `文章 ${offset + i}`,
    citationEvents: 10 - i,
    eventShare: { numerator: 1, denominator: 10, value: 0.1, unavailableReason: null },
    answerCount: 3,
    isMine: i === 0,
    myCitationEvents: i === 0 ? 2 : 0,
    promptCount: i + 1,
  })),
})
const flush = async () => {
  for (let i = 0; i < 6; i++) await nextTick()
}
/** 路由导航在微任务链之后才完成，再等一个宏任务。 */
const settle = async () => {
  await flush()
  await new Promise((resolve) => setTimeout(resolve, 0))
}
type DetailParams = { snapshotToken: string; domain: string; engine?: string }
type UrlParams = CitationUrlFilters & { snapshotToken: string; cursor?: string; limit?: number }

function setupDetail(api: Partial<typeof citationDomainsApi>, initial?: CitationSummary) {
  const source = shallowRef<CitationSummary | undefined>(initial)
  const domain = ref('d.com')
  const engine = ref('')
  const scope = effectScope()
  const detail = scope.run(() =>
    useDomainDetail({
      summary: () => source.value,
      siteId: () => 'site',
      domain: () => domain.value,
      engine: () => engine.value,
      api: api as typeof citationDomainsApi,
      now: () => NOW,
    }),
  )!
  return { detail, scope, source, domain, engine }
}

describe('useDomainDetail：同一快照的芯片 / 平台分布 / 趋势', () => {
  it('不带 engine 请求基础详情；选中平台只为趋势再请求一次并缓存，基础详情不重拉', async () => {
    const domainDetail = vi.fn((_: string, params: DetailParams) =>
      Promise.resolve(detailView(params.domain, params.engine ?? null, params.snapshotToken)),
    )
    const { detail, scope, engine } = setupDetail({ domainDetail }, summary())
    await flush()
    expect(domainDetail).toHaveBeenCalledTimes(1)
    expect(domainDetail.mock.calls[0]![1]).toEqual({ snapshotToken: 'snap-1', domain: 'd.com' })
    expect(detail.detail.value?.citationEvents).toBe(9)
    expect(detail.trend.value?.map((point) => point.citationEvents)).toEqual([5, 4])

    engine.value = 'deepseek'
    expect(detail.trendLoading.value).toBe(true)
    await flush()
    expect(domainDetail).toHaveBeenCalledTimes(2)
    expect(domainDetail.mock.calls[1]![1]).toEqual({
      snapshotToken: 'snap-1',
      domain: 'd.com',
      engine: 'deepseek',
    })
    expect(detail.trend.value?.map((point) => point.citationEvents)).toEqual([1, 2])
    // 芯片与平台分布仍来自不带 engine 的详情
    expect(detail.detail.value?.engine).toBeNull()
    expect(detail.detail.value?.engines).toHaveLength(2)

    engine.value = ''
    engine.value = 'deepseek'
    await flush()
    expect(domainDetail).toHaveBeenCalledTimes(2)
    scope.stop()
  })

  it('切换域名时取消在途请求并丢弃迟到响应', async () => {
    const late = deferred<CitationDomainDetail>()
    const signals: AbortSignal[] = []
    const domainDetail = vi.fn((_: string, params: DetailParams, signal?: AbortSignal) => {
      signals.push(signal!)
      return params.domain === 'old.com' ? late.promise : Promise.resolve(detailView(params.domain))
    })
    // 没有 summary（抽屉未打开）时不请求
    const { detail, scope, source, domain } = setupDetail({ domainDetail })
    domain.value = 'old.com'
    await flush()
    expect(domainDetail).not.toHaveBeenCalled()

    source.value = summary()
    await flush()
    expect(detail.loading.value).toBe(true)
    domain.value = 'new.com'
    await flush()
    expect(signals[0]!.aborted).toBe(true)
    expect(detail.detail.value?.domain).toBe('new.com')
    late.resolve(detailView('old.com'))
    await flush()
    expect(detail.detail.value?.domain).toBe('new.com')
    // 关闭抽屉（summary 置空）：清空且不再请求
    const calls = domainDetail.mock.calls.length
    source.value = undefined
    await flush()
    expect(detail.detail.value).toBeUndefined()
    expect(domainDetail).toHaveBeenCalledTimes(calls)
    scope.stop()
  })

  it('切换平台时取消上一平台的趋势请求，迟到的趋势不写入', async () => {
    const slow = deferred<CitationDomainDetail>()
    const domainDetail = vi.fn((_: string, params: DetailParams) =>
      params.engine === 'doubao'
        ? slow.promise
        : Promise.resolve(detailView(params.domain, params.engine ?? null)),
    )
    const { detail, scope, engine } = setupDetail({ domainDetail }, summary())
    await flush()
    engine.value = 'doubao'
    await flush()
    engine.value = 'deepseek'
    await flush()
    slow.resolve(detailView('d.com', 'doubao'))
    await flush()
    expect(detail.trend.value?.map((point) => point.citationEvents)).toEqual([1, 2])
    engine.value = 'doubao'
    await flush()
    // 被取消的平台没有缓存，重新请求
    expect(domainDetail.mock.calls.filter((call) => call[1].engine === 'doubao')).toHaveLength(2)
    scope.stop()
  })

  it('409 / 快照不一致要求整体刷新且不再请求；summary 换新后恢复', async () => {
    const domainDetail = vi.fn(() =>
      Promise.reject(new ApiError('快照已过期', 409, 'SNAPSHOT_EXPIRED')),
    )
    const { detail, scope, source, engine } = setupDetail({ domainDetail }, summary())
    await flush()
    expect(detail.requiresRefresh.value).toBe(true)
    expect(detail.error.value).toContain('刷新')
    engine.value = 'deepseek'
    detail.retry()
    await flush()
    expect(domainDetail).toHaveBeenCalledTimes(1)

    domainDetail.mockImplementation(() => Promise.resolve(detailView('d.com', null, 'snap-2')))
    source.value = summary('snap-2')
    await flush()
    expect(detail.requiresRefresh.value).toBe(false)
    expect(detail.detail.value?.meta.snapshotToken).toBe('snap-2')

    domainDetail.mockImplementation(() => Promise.resolve(detailView('d.com', null, 'other')))
    source.value = summary('snap-3')
    await flush()
    expect(detail.requiresRefresh.value).toBe(true)
    expect(detail.detail.value).toBeUndefined()
    scope.stop()
  })

  it('快照已过期时不请求；401/403/404 标记 denied；其他失败可重试', async () => {
    const domainDetail = vi.fn(() => Promise.resolve(detailView('d.com')))
    const expired = setupDetail({ domainDetail }, summary('snap-1', '2026-10-20T00:00:00Z'))
    await flush()
    expect(domainDetail).not.toHaveBeenCalled()
    expect(expired.detail.requiresRefresh.value).toBe(true)
    expired.scope.stop()

    for (const status of [401, 403, 404]) {
      domainDetail.mockImplementationOnce(() => Promise.reject(new ApiError('无权', status, 'X')))
      const denied = setupDetail({ domainDetail }, summary())
      await flush()
      expect(denied.detail.denied.value).toBe(true)
      denied.scope.stop()
    }

    domainDetail.mockClear()
    domainDetail.mockImplementationOnce(() =>
      Promise.reject(new ApiError('服务暂不可用', 503, 'X')),
    )
    const failed = setupDetail({ domainDetail }, summary())
    await flush()
    expect(failed.detail.error.value).toBe('服务暂不可用')
    expect(failed.detail.denied.value).toBe(false)
    failed.detail.retry()
    await flush()
    expect(domainDetail).toHaveBeenCalledTimes(2)
    expect(failed.detail.detail.value?.citationEvents).toBe(9)
    failed.scope.stop()
  })
})

describe('useCitationUrls 域名内筛选（抽屉文章排行）', () => {
  function setup(api: Partial<typeof citationDomainsApi>, initial = summary()) {
    const source = shallowRef<CitationSummary | undefined>(initial)
    const filters = ref<CitationUrlFilters>({ domain: 'd.com' })
    const scope = effectScope()
    const urls = scope.run(() =>
      useCitationUrls({
        summary: () => source.value,
        siteId: () => 'site',
        api: api as typeof citationDomainsApi,
        now: () => NOW,
        limit: 10,
        filters: () => filters.value,
      }),
    )!
    return { urls, scope, source, filters }
  }

  it('只发送有值的筛选：mine 只在开启时传 true，没有 domain 时不发 engine / q / mine', () => {
    expect(urlFilterParams(undefined)).toEqual({})
    expect(urlFilterParams({ engine: 'doubao', q: 'x', mine: true })).toEqual({})
    expect(urlFilterParams({ domain: ' d.com ', engine: '', q: '  ', mine: undefined })).toEqual({
      domain: 'd.com',
    })
    expect(urlFilterParams({ domain: 'd.com', engine: 'doubao', q: ' 管道 ', mine: true })).toEqual(
      { domain: 'd.com', engine: 'doubao', q: '管道', mine: true },
    )
  })

  it('请求参数带 snapshotToken / domain / engine / q / mine / cursor；已加载页可回看', async () => {
    const urlsApi = vi.fn((_: string, params: UrlParams) =>
      Promise.resolve(urlPage(Number(params.cursor ?? 0), params.limit ?? 10, 23)),
    )
    const { urls, scope, filters } = setup({ urls: urlsApi })
    await flush()
    expect(urlsApi.mock.calls[0]![1]).toEqual({
      snapshotToken: 'snap-1',
      domain: 'd.com',
      limit: 10,
    })
    expect(urls.totalPages.value).toBe(3)
    urls.nextPage()
    await flush()
    expect(urlsApi.mock.calls[1]![1]).toEqual({
      snapshotToken: 'snap-1',
      domain: 'd.com',
      cursor: '10',
      limit: 10,
    })
    urls.previousPage()
    urls.nextPage()
    await flush()
    expect(urlsApi).toHaveBeenCalledTimes(2)
    expect(urls.currentPage.value?.items[0]?.domainRank).toBe(11)

    filters.value = { domain: 'd.com', engine: 'doubao', q: '管道', mine: true }
    await flush()
    expect(urlsApi.mock.calls[2]![1]).toEqual({
      snapshotToken: 'snap-1',
      domain: 'd.com',
      engine: 'doubao',
      q: '管道',
      mine: true,
      limit: 10,
    })
    expect(urls.pageIndex.value).toBe(0)
    expect(urls.pages.value).toHaveLength(1)
    scope.stop()
  })

  it('筛选变化时取消请求、丢弃迟到响应并清空页缓存；同值不重新请求', async () => {
    const late = deferred<CitationUrlPage>()
    const signals: AbortSignal[] = []
    const urlsApi = vi.fn((_: string, params: UrlParams, signal?: AbortSignal) => {
      signals.push(signal!)
      return params.q === 'old' ? late.promise : Promise.resolve(urlPage(0, 10, 2))
    })
    const { urls, scope, filters } = setup({ urls: urlsApi })
    await flush()
    filters.value = { domain: 'd.com', q: 'old' }
    await flush()
    expect(urls.loading.value).toBe(true)
    filters.value = { domain: 'd.com', q: 'new' }
    await flush()
    expect(signals[1]!.aborted).toBe(true)
    late.resolve(urlPage(0, 10, 99))
    await flush()
    expect(urls.filteredCount.value).toBe(2)
    filters.value = { domain: 'd.com', q: 'new' }
    await flush()
    expect(urlsApi).toHaveBeenCalledTimes(3)
    scope.stop()
  })

  it('409 要求整体刷新；401/403/404 标记 denied', async () => {
    const urlsApi = vi.fn(() => Promise.reject(new ApiError('游标无效', 400, 'INVALID_CURSOR')))
    const conflict = setup({ urls: urlsApi })
    await flush()
    expect(conflict.urls.requiresRefresh.value).toBe(true)
    conflict.scope.stop()
    urlsApi.mockImplementationOnce(() => Promise.reject(new ApiError('无权', 403, 'FORBIDDEN')))
    const denied = setup({ urls: urlsApi })
    await flush()
    expect(denied.urls.denied.value).toBe(true)
    denied.scope.stop()
  })
})

describe('域名详情纯函数', () => {
  it('时间周期按快照时区：起始为 from 当天，结束为 to − 1ms 当天', () => {
    expect(snapshotPeriod(meta())).toEqual({ from: '2026-10-06', to: '2026-10-19' })
    // 滚动窗口（非整点）：首尾两天都计入
    expect(
      snapshotPeriod({
        filters: {
          from: '2026-10-09T08:00:00Z',
          to: '2026-10-23T08:00:00Z',
          timeZone: 'Asia/Shanghai',
        } as never,
      }),
    ).toEqual({ from: '2026-10-09', to: '2026-10-23' })
    expect(snapshotPeriod({ filters: {} as never })).toBeNull()
    expect(snapshotPeriod(undefined)).toBeNull()
  })

  it('查看回答记录：citedDomain + 本地日期区间，选中平台时带 engine', () => {
    const period = { from: '2026-10-06', to: '2026-10-19' }
    expect(answerRecordsLink('d.com', period)).toEqual({
      name: 'ModelAnswer',
      query: { citedDomain: 'd.com', from: '2026-10-06', to: '2026-10-19' },
    })
    expect(answerRecordsLink('d.com', period, 'doubao').query.engine).toBe('doubao')
    // 带快照 meta 时只承接 all 口径；同一模型复用快照，换模型时作为父快照。旧前端签发的口径不回传。
    const scoped = (filters: Record<string, unknown>) =>
      ({ ...meta(), filters: { ...(meta().filters as object), ...filters } }) as never
    const all = scoped({ collectionScope: 'all', engines: ['doubao'] })
    expect(answerRecordsLink('d.com', period, 'doubao', all).query).toEqual({
      citedDomain: 'd.com',
      from: '2026-10-06',
      to: '2026-10-19',
      collectionScope: 'all',
      snapshotToken: 'snap-1',
      engine: 'doubao',
    })
    expect(answerRecordsLink('d.com', period, 'qwen', all).query).toMatchObject({
      collectionScope: 'all',
      parentSnapshotToken: 'snap-1',
      engine: 'qwen',
    })
    const legacy = scoped({ collectionScope: 'web', engines: [] })
    expect(answerRecordsLink('d.com', period, '', legacy).query).toEqual({
      citedDomain: 'd.com',
      from: '2026-10-06',
      to: '2026-10-19',
    })
    expect(answerRecordsLink('d.com', period, '', all).query).not.toHaveProperty('device')
    expect(answerRecordsLink('d.com', null).query).toEqual({ citedDomain: 'd.com' })
  })

  it('平台分布：我的 / 全部、占比与页脚（只数我的 > 0 的平台）', () => {
    const rows = platformRows(detailView('d.com').engines)
    expect(rows).toEqual([
      { engine: 'doubao', total: 6, mine: 4, share: 4 / 6 },
      { engine: 'deepseek', total: 3, mine: 0, share: 0 },
    ])
    expect(platformFooter(rows)).toEqual({ platforms: 1, mine: 4 })
    expect(
      platformRows([{ engine: 'x', citationEvents: '0', myCitationEvents: '0' }])[0]!.share,
    ).toBe(null)
    expect(shareLabel(null)).toBe('—')
    expect(shareLabel(0)).toBe('0%')
    expect(shareLabel(4 / 6)).toBe('66.7%')
    expect(shareLabel(0.5)).toBe('50%')
    expect(shareLabel(0.0004)).toBe('<0.1%')
  })

  it('趋势两条序列、域名下拉、提问数标签', () => {
    expect(trendSeries(detailView('d.com').trend)).toEqual({
      dates: ['2026-10-18', '2026-10-19'],
      all: [5, 4],
      mine: [2, 2],
    })
    expect(trendSeries(undefined)).toEqual({ dates: [], all: [], mine: [] })
    expect(domainOptions(['a.com', 'b.com', 'a.com'], 'b.com')).toEqual(['a.com', 'b.com'])
    expect(domainOptions(['a.com'], 'shared.com')).toEqual(['shared.com', 'a.com'])
    expect(promptCountLabel(1)).toBeNull()
    expect(promptCountLabel('3')).toBe('3个提问引用')
  })

  it('domain query：只接受规范化主机；同步筛选时保留，设置/移除不影响其他键', () => {
    expect(queryDomain({ domain: 'Sohu.COM' })).toBe('sohu.com')
    expect(queryDomain({ domain: ['b2bwiki.baidu.com'] })).toBe('b2bwiki.baidu.com')
    for (const bad of ['', 'localhost', 'a b.com', 'javascript:alert(1)', '-a.com', 'a..com'])
      expect(queryDomain({ domain: bad })).toBe('')
    expect(withDomainQuery({ range: '30d' }, { range: '7d', domain: 'sohu.com' })).toEqual({
      range: '30d',
      domain: 'sohu.com',
    })
    expect(withDomainQuery({ range: '30d' }, { domain: 'bad host' })).toEqual({ range: '30d' })
    expect(setDomainQuery({ tab: 'domains', domain: 'a.com' }, 'b.com')).toEqual({
      tab: 'domains',
      domain: 'b.com',
    })
    expect(setDomainQuery({ tab: 'domains', domain: 'a.com' }, '')).toEqual({ tab: 'domains' })
  })
})

describe('useDomainDrawer：分享链接自动打开与 query 同步', () => {
  async function setup(url: string) {
    const page = defineComponent({ render: () => null })
    const router = createRouter({
      history: createMemoryHistory(),
      routes: [
        { path: '/', name: 'Overview', component: page },
        { path: '/other', name: 'Other', component: page },
      ],
    })
    await router.push(url)
    await router.isReady()
    const app = createApp(page)
    app.use(router)
    const ready = ref(false)
    const scope = effectScope()
    const drawer = app.runWithContext(() =>
      scope.run(() => useDomainDrawer({ ready: () => ready.value }))!,
    )
    return { router, drawer, ready, scope }
  }

  it('带 domain 进入：summary 就绪后自动打开一次；关闭移除 domain 并保留其他 query', async () => {
    const { router, drawer, ready, scope } = await setup('/?range=30d&domain=Sohu.com')
    expect(drawer.open.value).toBe(false)
    ready.value = true
    await settle()
    expect(drawer.open.value).toBe(true)
    expect(drawer.domain.value).toBe('sohu.com')
    await settle()
    expect(router.currentRoute.value.query).toEqual({ range: '30d', domain: 'sohu.com' })

    drawer.close()
    await settle()
    expect(drawer.open.value).toBe(false)
    expect(router.currentRoute.value.query).toEqual({ range: '30d' })
    // summary 重新统计后不再自动打开
    ready.value = false
    ready.value = true
    await settle()
    expect(drawer.open.value).toBe(false)
    scope.stop()
  })

  it('点击打开 / 切换域名写入 domain；离开页面后不再改写 query；非法 domain 不打开', async () => {
    const { router, drawer, ready, scope } = await setup('/?engine=doubao')
    ready.value = true
    await settle()
    expect(drawer.open.value).toBe(false)
    drawer.show('a.com')
    await settle()
    expect(router.currentRoute.value.query).toEqual({ engine: 'doubao', domain: 'a.com' })
    drawer.show('b.com')
    await settle()
    expect(router.currentRoute.value.query.domain).toBe('b.com')
    await router.push('/other?x=1')
    drawer.close()
    await settle()
    expect(router.currentRoute.value.query).toEqual({ x: '1' })
    scope.stop()

    const invalid = await setup('/?domain=bad%20host')
    invalid.ready.value = true
    await settle()
    expect(invalid.drawer.open.value).toBe(false)
    invalid.scope.stop()
  })
})

describe('抽屉组件与入口（静态检查）', () => {
  const read = (path: string) => readFileSync(new URL(`../src/${path}`, import.meta.url), 'utf8')
  it('组件只经 composable 请求，SFC 可解析，不含 Element Plus', () => {
    for (const file of [
      'views/Overview/components/DomainDetailSheet.vue',
      'views/Overview/components/DomainArticleList.vue',
      'views/Overview/components/DomainPlatformCard.vue',
      'views/Overview/components/CitationCountChart.vue',
    ]) {
      const source = read(file)
      expect(source, file).not.toMatch(/citationDomainsApi|request\.get|axios|element-plus|<el-/)
      expect(parse(source).errors, file).toEqual([])
      expect(source, file).toMatch(/tabular-nums|VChart/)
    }
    const sheet = read('views/Overview/components/DomainDetailSheet.vue')
    expect(sheet).toMatch(/useDomainDetail\(/)
    expect(sheet).toMatch(/useCitationUrls\(/)
    expect(sheet).toMatch(/limit: DOMAIN_URL_PAGE_SIZE/)
    expect(sheet).toMatch(/查看回答记录/)
    expect(sheet).toMatch(/emit\('refresh'\)/)
    expect(sheet).toMatch(/两指标统计维度可能不同，数值请以服务端口径为准/)
    // 关闭动画期间保留已渲染数据：请求绑定的快照只在重新打开或 summary 变化时清空。
    expect(sheet).toMatch(/const active = \(\) => snapshot\.value/)
    expect(sheet).toMatch(/if \(reopened\) snapshot\.value = undefined/)
    expect(sheet).toMatch(/else if \(summary !== snapshot\.value\) snapshot\.value = undefined/)
    // 切换域名重建文章排行（丢弃未提交的搜索草稿）；关闭后不再改筛选；自动刷新限频。
    expect(sheet).toMatch(/<DomainArticleList\s+:key="viewKey"/)
    expect(sheet).toMatch(/if \(!props\.open\) return\s+view\.value =/)
    expect(sheet).toMatch(/AUTO_REFRESH_INTERVAL_MS/)
    const list = read('views/Overview/components/DomainArticleList.vue')
    expect(list).toMatch(/SEARCH_DEBOUNCE_MS/)
    expect(list).toMatch(/row\.domainRank/)
    expect(list).toMatch(/仅看我的/)
    expect(list).toMatch(/<CursorPager\b/)
    expect(list.match(/target="_blank"/g)?.length).toBe(
      list.match(/rel="noopener noreferrer"/g)?.length,
    )
  })

  it('首页榜单与引用来源页域名 Tab 都接入抽屉；两处 query 同步保留 domain', () => {
    for (const file of [
      'views/Overview/components/CitationRankings.vue',
      'views/Overview/components/CitationSources.vue',
    ]) {
      const source = read(file)
      expect(source, file).toMatch(/useDomainDrawer\(\{ ready: \(\) => !!summary\.value \}\)/)
      expect(source, file).toMatch(/<DomainDetailSheet\b/)
      expect(source, file).toMatch(/@click="drawer\.show\(row\.domain\)"/)
      expect(source, file).toMatch(/@refresh="sources\.reload\(\)"/)
    }
    expect(read('views/Overview/useDashboard.ts').match(/withDomainQuery\(/g)).toHaveLength(2)
    const citations = read('views/Overview/Citations/index.vue')
    expect(citations).toMatch(/withDomainQuery\(canonical, route\.query\)/)
    // 带 domain 的链接（含 tab=articles）落到域名 Tab，抽屉才能自动打开。
    expect(citations).toMatch(/queryDomain\(route\.query\) \? 'domains' : citationTabFromQuery/)
  })
})
