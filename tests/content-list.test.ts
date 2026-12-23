import { effectScope, nextTick, ref } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Article, ArticleListPage, ArticleListParams } from '@/api/content'
import { DEFAULT_FILTERS, type ArticleFilters } from '@/views/Content/logic'
import { useArticleList, type ArticleListApi } from '@/views/Content/useArticleList'

function article(id: string, overrides: Partial<Article> = {}): Article {
  return {
    articleId: id,
    siteId: 'site-1',
    tenantId: 'tenant-1',
    title: `文章 ${id}`,
    sourceKind: 'ai_generated',
    status: 'active',
    stage: 'pending_publish',
    language: 'zh-CN',
    monitorStatus: 'inactive',
    currentVersionNo: 1,
    publicationLinkCount: 0,
    tags: [],
    createdBy: 'user-1',
    createdAt: '2026-10-18T00:00:00Z',
    updatedAt: '2026-10-18T00:00:00Z',
    citationSummary: { citationCount: null, lastObservedAt: null, quality: 'NO_SAMPLE', trend: [] },
    ...overrides,
  }
}
function page(items: Article[], overrides: Partial<ArticleListPage> = {}): ArticleListPage {
  return {
    items,
    nextCursor: null,
    totalCount: items.length,
    activeLinkCount: 0,
    stageCounts: {
      generating: 0,
      generation_failed: 0,
      pending_publish: items.length,
      publishing: 0,
      tracking: 0,
      archived: 0,
    },
    citedCounts: { all: items.length, cited: 0, uncited: items.length },
    ...overrides,
  }
}

const flush = async () => {
  for (let i = 0; i < 6; i++) await nextTick()
}

function setup(
  responder: (params: ArticleListParams, call: number) => ArticleListPage,
  init: Partial<ArticleFilters> = {},
) {
  const calls: ArticleListParams[] = []
  const list = vi.fn((_siteId: string, params: ArticleListParams = {}) => {
    calls.push(params)
    return Promise.resolve(responder(params, calls.length))
  })
  const cancelBatch = vi.fn(() => Promise.resolve({} as never))
  const api = { list, cancelBatch } as unknown as ArticleListApi
  const filters = ref<ArticleFilters>({ ...DEFAULT_FILTERS, ...init })
  const context = ref('1:user-1:tenant-1:site-1')
  const visible = ref(true)
  const scope = effectScope()
  const state = scope.run(() =>
    useArticleList({
      contextKey: () => context.value,
      siteId: () => 'site-1',
      filters,
      api,
      visible,
      pollIntervalMs: 10_000,
    }),
  )!
  return { state, filters, context, visible, scope, calls, list, cancelBatch }
}

beforeEach(() => {
  vi.useFakeTimers()
})
afterEach(() => {
  vi.useRealTimers()
})

describe('useArticleList：筛选与分页', () => {
  it('首屏一次请求；每次筛选变化只发一次请求；相同值不请求', async () => {
    const { state, filters, calls } = setup(() => page([article('a')]))
    await flush()
    expect(calls).toHaveLength(1)
    expect(calls[0]).toEqual({
      status: 'active',
      sourceKind: 'ai_generated',
      sort: 'citation_desc',
      citationDays: 30,
      limit: 20,
    })
    expect(state.items.value.map((item) => item.articleId)).toEqual(['a'])

    filters.value = { ...filters.value, cited: 'no' }
    expect(calls).toHaveLength(2)
    expect(calls[1]).toMatchObject({ status: 'active', cited: false })

    filters.value = { ...filters.value, ownership: 'owned', engine: 'kimi', days: 90, q: '耳机' }
    expect(calls).toHaveLength(3)
    expect(calls[2]).toMatchObject({
      status: 'active',
      ownership: 'owned',
      citationEngine: 'kimi',
      citationDays: 90,
      q: '耳机',
    })

    filters.value = { ...filters.value }
    await flush()
    expect(calls).toHaveLength(3)
  })

  it('没有上下文时不请求', async () => {
    const { calls, context, filters } = setup(() => page([]))
    context.value = ''
    await flush()
    const before = calls.length
    filters.value = { ...filters.value, cited: 'yes' }
    await flush()
    expect(calls).toHaveLength(before)
  })

  it('被引计数与总数取自第一页；追加页沿用筛选与游标，不改计数', async () => {
    const { state, calls } = setup(
      (params) =>
        params.cursor
          ? page([article('c')], {
              totalCount: 999,
              citedCounts: { all: 999, cited: 999, uncited: 0 },
            })
          : page([article('a'), article('b')], {
              nextCursor: 'cursor-2',
              totalCount: '3',
              activeLinkCount: '4',
              citedCounts: { all: '7', cited: '3', uncited: 4 },
            }),
      { days: 7, sort: 'first_cited_desc' },
    )
    await flush()
    expect(state.totalCount.value).toBe(3)
    expect(state.activeLinkCount.value).toBe(4)
    expect(state.citedCounts.value).toEqual({ all: 7, cited: 3, uncited: 4 })
    expect(state.hasMore.value).toBe(true)

    await state.loadMore()
    expect(calls[1]).toMatchObject({
      cursor: 'cursor-2',
      citationDays: 7,
      sort: 'first_cited_desc',
    })
    expect(state.items.value.map((item) => item.articleId)).toEqual(['a', 'b', 'c'])
    expect(state.totalCount.value).toBe(3)
    expect(state.citedCounts.value).toEqual({ all: 7, cited: 3, uncited: 4 })
    expect(state.hasMore.value).toBe(false)
  })

  it('只切换是否被引用或排序时沿用被引计数，其他筛选变化时清空', async () => {
    let release: (() => void) | undefined
    const calls: ArticleListParams[] = []
    const list = vi.fn((_siteId: string, params: ArticleListParams = {}) => {
      calls.push(params)
      if (calls.length === 1)
        return Promise.resolve(
          page([article('a')], { citedCounts: { all: 5, cited: 2, uncited: 3 } }),
        )
      return new Promise<ArticleListPage>((resolve) => {
        release = () => resolve(page([]))
      })
    })
    const filters = ref<ArticleFilters>({ ...DEFAULT_FILTERS })
    const scope = effectScope()
    const state = scope.run(() =>
      useArticleList({
        contextKey: () => 'k',
        siteId: () => 's',
        filters,
        api: { list, cancelBatch: vi.fn() } as unknown as ArticleListApi,
        visible: ref(true),
      }),
    )!
    await flush()
    expect(state.citedCounts.value).toEqual({ all: 5, cited: 2, uncited: 3 })
    filters.value = { ...filters.value, cited: 'yes', sort: 'citation_desc' }
    expect(state.citedCounts.value).toEqual({ all: 5, cited: 2, uncited: 3 })
    expect(state.totalCount.value).toBeNull()
    filters.value = { ...filters.value, ownership: 'external' }
    expect(state.citedCounts.value).toBeNull()
    release?.()
    scope.stop()
  })

  it.each([
    ['q', { q: '降噪' }],
    ['engine', { engine: 'kimi' }],
    ['days', { days: 7 }],
    ['ownership', { ownership: 'owned' }],
    ['tagId', { tagId: 'tag-1' }],
  ] as const)('%s 变化时立即清空被引计数，并以新首页的计数刷新', async (_key, patch) => {
    const { state, filters, scope } = setup((_params, call) =>
      page([article('a')], { citedCounts: { all: call, cited: call, uncited: 0 } }),
    )
    await flush()
    expect(state.citedCounts.value).toEqual({ all: 1, cited: 1, uncited: 0 })
    filters.value = { ...filters.value, ...patch }
    expect(state.citedCounts.value).toBeNull()
    await flush()
    expect(state.citedCounts.value).toEqual({ all: 2, cited: 2, uncited: 0 })
    scope.stop()
  })

  it('切换品牌（上下文）时清空被引计数', async () => {
    const { state, context, scope } = setup(() => page([article('a')]))
    await flush()
    expect(state.citedCounts.value).not.toBeNull()
    context.value = '1:user-1:tenant-1:site-2'
    expect(state.citedCounts.value).toBeNull()
    expect(state.items.value).toEqual([])
    scope.stop()
  })

  it('区分「还没有文章」与「筛选无结果」', async () => {
    const empty = setup(() => page([]))
    await flush()
    expect(empty.state.empty.value).toBe(true)
    expect(empty.state.noArticles.value).toBe(true)

    const filtered = setup(() => page([]), { cited: 'yes' })
    await flush()
    expect(filtered.state.empty.value).toBe(true)
    expect(filtered.state.noArticles.value).toBe(false)

    // 引用平台与统计区间不删行：为空仍是「还没有文章」
    const statsOnly = setup(() => page([]), { engine: 'kimi', days: 7 })
    await flush()
    expect(statsOnly.state.noArticles.value).toBe(true)
  })

  it('首页失败显示可重试错误', async () => {
    const list = vi.fn(() => Promise.reject(new Error('网络错误')))
    const scope = effectScope()
    const state = scope.run(() =>
      useArticleList({
        contextKey: () => 'k',
        siteId: () => 's',
        filters: ref({ ...DEFAULT_FILTERS }),
        api: { list, cancelBatch: vi.fn() } as unknown as ArticleListApi,
        visible: ref(true),
      }),
    )!
    await flush()
    expect(state.pageError.value).toBe('网络错误')
    expect(state.loadMoreError.value).toBe('')
    expect(state.empty.value).toBe(false)
    scope.stop()
  })
})

describe('useArticleList：生成中轮询', () => {
  it('没有生成中行时不轮询', async () => {
    const { calls } = setup(() => page([article('a'), article('b')]))
    await flush()
    await vi.advanceTimersByTimeAsync(35_000)
    expect(calls).toHaveLength(1)
  })

  it('有生成中行时每 10 秒重取第一页，按 articleId 原位合并；全部完成后停止', async () => {
    let round = 0
    const { state, calls } = setup((params) => {
      if (params.cursor) return page([])
      round++
      if (round === 1)
        return page(
          [article('a'), article('g', { stage: 'generating', title: '' }), article('c')],
          {
            stageCounts: { generating: 1, pending_publish: 2 },
          },
        )
      if (round === 2)
        return page([
          article('g', { stage: 'generating', title: '' }),
          article('new'),
          article('a'),
        ])
      return page([article('g', { stage: 'pending_publish', title: '完成的文章' })], {
        totalCount: 3,
        stageCounts: { generating: 0, pending_publish: 3 },
      })
    })
    await flush()
    expect(state.polling.value).toBe(true)
    expect(calls).toHaveLength(1)

    await vi.advanceTimersByTimeAsync(9_999)
    expect(calls).toHaveLength(1)
    await vi.advanceTimersByTimeAsync(1)
    expect(calls).toHaveLength(2)
    expect(calls[1]).not.toHaveProperty('cursor')
    expect(calls[1]!.limit).toBeGreaterThanOrEqual(20)
    // 不插入新行、不改顺序
    expect(state.items.value.map((item) => item.articleId)).toEqual(['a', 'g', 'c'])

    await vi.advanceTimersByTimeAsync(10_000)
    expect(calls).toHaveLength(3)
    expect(state.items.value.map((item) => item.articleId)).toEqual(['a', 'g', 'c'])
    expect(state.items.value[1]).toMatchObject({ stage: 'pending_publish', title: '完成的文章' })
    expect(state.totalCount.value).toBe(3)
    expect(state.polling.value).toBe(false)

    await vi.advanceTimersByTimeAsync(40_000)
    expect(calls).toHaveLength(3)
  })

  it('页面隐藏时停止，重新可见后恢复', async () => {
    const { calls, visible } = setup(() => page([article('g', { stage: 'generating' })]))
    await flush()
    visible.value = false
    await flush()
    await vi.advanceTimersByTimeAsync(30_000)
    expect(calls).toHaveLength(1)

    visible.value = true
    await flush()
    await vi.advanceTimersByTimeAsync(10_000)
    expect(calls).toHaveLength(2)
  })

  it('筛选变化取消轮询计时，并按新列表重新判断', async () => {
    const { calls, filters } = setup((params) =>
      params.cited === true ? page([article('t')]) : page([article('g', { stage: 'generating' })]),
    )
    await flush()
    await vi.advanceTimersByTimeAsync(5_000)
    filters.value = { ...filters.value, cited: 'yes' }
    await flush()
    expect(calls).toHaveLength(2)
    await vi.advanceTimersByTimeAsync(30_000)
    expect(calls).toHaveLength(2)
  })

  it('卸载后停止轮询', async () => {
    const { calls, scope } = setup(() => page([article('g', { stage: 'generating' })]))
    await flush()
    scope.stop()
    await vi.advanceTimersByTimeAsync(30_000)
    expect(calls).toHaveLength(1)
  })

  it('取消排队任务：调用 cancelBatch 后重取列表', async () => {
    const queued = article('g', {
      stage: 'generating',
      generation: {
        taskId: 't',
        batchId: 'batch-1',
        status: 'pending',
        attemptCount: 0,
        errorCode: null,
        errorMessage: null,
        queuedAt: '2026-10-18T00:00:00Z',
        updatedAt: '2026-10-18T00:00:00Z',
        reservationStatus: 'held',
      },
    })
    const { state, calls, cancelBatch } = setup(() => page([queued]))
    await flush()
    const pending = state.cancelQueued(queued)
    expect(state.cancelling.value.has('g')).toBe(true)
    await pending
    expect(cancelBatch).toHaveBeenCalledWith('site-1', 'batch-1')
    expect(calls).toHaveLength(2)
    expect(state.cancelling.value.has('g')).toBe(false)
  })
})
