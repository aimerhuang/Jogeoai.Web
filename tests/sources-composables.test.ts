import { effectScope, nextTick, ref } from 'vue'
import { describe, expect, it, vi } from 'vitest'
import type { OwnedDomainList, SourceItem, SourceListPage, SourceListParams } from '@/api/sources'
import type { MonitoringEvidence } from '@/views/Content/detail/logic'
import { DEFAULT_FILTERS, type SourceFilters } from '@/views/Sources/logic'
import { useOwnedDomains } from '@/views/Sources/useOwnedDomains'
import { EVIDENCE_AUTO_PAGES, useSourceEvidence } from '@/views/Sources/useSourceEvidence'
import { useSourceList } from '@/views/Sources/useSourceList'
import { ApiError } from '@/utils/request'

const flush = async () => {
  for (let i = 0; i < 6; i++) {
    await Promise.resolve()
    await nextTick()
  }
}

const source = (overrides: Partial<SourceItem> = {}): SourceItem => ({
  linkId: 'l1',
  articleId: 'a1',
  url: 'https://www.ulinktek.com/news/a',
  urlHash: 'a'.repeat(64),
  title: '标题',
  sourceKind: 'published_import',
  ownershipMatch: true,
  matchedDomain: 'ulinktek.com',
  publishedAt: null,
  citationCount: 3,
  engines: [{ engine: 'doubao', count: 2 }],
  firstCitedAt: '2026-11-03T02:00:00Z',
  lastCitedAt: '2026-12-12T02:00:00Z',
  monitorStatus: 'active',
  canEdit: true,
  ...overrides,
})

const evidence = (linkId: string, engine: string, checkId: string): MonitoringEvidence =>
  ({
    articleId: 'a1',
    publicationLinkId: linkId,
    checkId,
    checkPath: '',
    engine,
    url: 'https://www.ulinktek.com/news/a',
    capturedAt: '2026-12-01T00:00:00Z',
  }) as unknown as MonitoringEvidence

describe('useSourceList：游标失效', () => {
  it('追加页返回 INVALID_CURSOR 时从第一页重新加载', async () => {
    const calls: SourceListParams[] = []
    const page = (cursor: string | null, id: string): SourceListPage => ({
      items: [source({ linkId: id })],
      nextCursor: cursor,
      counts: { all: 2, cited: 2, uncited: 0 },
      totalLinks: 2,
      citedLinks: 2,
    })
    const list = vi.fn(async (_site: string, params: SourceListParams = {}) => {
      calls.push(params)
      if (params.cursor) throw new ApiError('cursor', 400, 'INVALID_CURSOR')
      return page('c1', 'l1')
    })
    const filters = ref<SourceFilters>({ ...DEFAULT_FILTERS })
    const scope = effectScope()
    const state = scope.run(() =>
      useSourceList({ contextKey: () => 'k', siteId: () => 's', filters, api: { list } }),
    )!
    await flush()
    expect(state.items.value).toHaveLength(1)
    await state.loadMore()
    await flush()
    // 第一页 → 追加失败 → 第一页重新加载（不带游标，不会循环）。
    expect(calls.map((params) => params.cursor ?? null)).toEqual([null, 'c1', null])
    expect(state.items.value).toHaveLength(1)
    expect(state.pageError.value).toBe('')
    scope.stop()
  })
})

describe('useSourceEvidence：单条链接的数据详情', () => {
  it('只保留该链接（与打开时的引用平台）的回答；无匹配时自动续取有上限', async () => {
    const calls: (string | undefined)[] = []
    const monitoringEvidence = vi.fn(
      async (_site: string, params: { cursor?: string }, _signal?: AbortSignal) => {
        calls.push(params.cursor)
        const index = calls.length
        return {
          items: [evidence('other', 'doubao', `x${index}`)],
          nextCursor: `p${index}`,
        }
      },
    )
    const scope = effectScope()
    const state = scope.run(() =>
      useSourceEvidence({ siteId: () => 's', api: { monitoringEvidence } }),
    )!
    state.open(source())
    await flush()
    expect(calls).toHaveLength(EVIDENCE_AUTO_PAGES)
    expect(state.items.value).toEqual([])
    expect(state.loaded.value).toBe(true)
    expect(state.hasMore.value).toBe(true)
    scope.stop()
  })

  it('按引用平台筛选打开时只计该平台；关闭不清空已显示的数据', async () => {
    const monitoringEvidence = vi.fn(async () => ({
      items: [
        evidence('l1', 'doubao', 'c1'),
        evidence('l1', 'ChatGPT', 'c2'),
        evidence('l2', 'chatgpt', 'c3'),
      ],
      nextCursor: null,
    }))
    const scope = effectScope()
    const state = scope.run(() =>
      useSourceEvidence({ siteId: () => 's', api: { monitoringEvidence } }),
    )!
    state.open(source(), 'chatgpt')
    await flush()
    expect(state.items.value.map((row) => row.checkId)).toEqual(['c2'])
    state.close()
    expect(state.items.value.map((row) => row.checkId)).toEqual(['c2'])
    state.open(source())
    await flush()
    expect(state.items.value.map((row) => row.checkId)).toEqual(['c1', 'c2'])
    scope.stop()
  })

  it('关闭后迟到的响应被忽略', async () => {
    let resolve!: (value: { items: MonitoringEvidence[]; nextCursor: null }) => void
    const monitoringEvidence = vi.fn(
      () => new Promise<{ items: MonitoringEvidence[]; nextCursor: null }>((r) => (resolve = r)),
    )
    const scope = effectScope()
    const state = scope.run(() =>
      useSourceEvidence({ siteId: () => 's', api: { monitoringEvidence } }),
    )!
    state.open(source())
    await flush()
    state.close()
    resolve({ items: [evidence('l1', 'doubao', 'late')], nextCursor: null })
    await flush()
    expect(state.items.value).toEqual([])
    expect(state.loading.value).toBe(false)
    scope.stop()
  })
})

describe('useOwnedDomains：版本冲突', () => {
  const view = (version: number, domains: string[]): OwnedDomainList => ({
    analysisPending: false,
    configVersion: version,
    includeSubdomains: false,
    items: domains.map((domain, index) => ({
      domain,
      kind: index ? 'additional' : 'primary',
      note: null,
      citedSourceCount: 0,
      citationCount: 0,
      firstSeenAt: null,
      lastSeenAt: null,
    })),
    summary: { domainCount: domains.length, citedSourceCount: 0, citationCount: 0 },
  })

  it('409 后重新读取列表，下一次提交使用新的 configVersion', async () => {
    let version = 3
    const domains = ['a.com']
    const expected: unknown[] = []
    const api = {
      ownedDomains: vi.fn(async () => view(version, [...domains])),
      addOwnedDomain: vi.fn(
        async (_site: string, body: { domain: string; expectedVersion?: unknown }) => {
          expected.push(body.expectedVersion)
          if (body.expectedVersion !== version)
            throw new ApiError('conflict', 409, 'CONFIG_VERSION_CONFLICT')
          version++
          domains.push(body.domain)
          return view(version, [...domains])
        },
      ),
      setOwnedDomainNote: vi.fn(),
      removeOwnedDomain: vi.fn(),
    }
    const scope = effectScope()
    const state = scope.run(() =>
      useOwnedDomains({ contextKey: () => 'k', siteId: () => 's', api }),
    )!
    await flush()
    version = 4 // 其他人改过品牌配置
    await expect(state.add('b.com', '')).rejects.toMatchObject({ code: 'CONFIG_VERSION_CONFLICT' })
    expect(state.data.value?.configVersion).toBe(4)
    const readsBefore = api.ownedDomains.mock.calls.length
    await state.add('b.com', '')
    expect(expected).toEqual([3, 4])
    expect(state.data.value?.items.map((item) => item.domain)).toEqual(['a.com', 'b.com'])
    // 写入成功后按 GET 口径重读一次。
    await flush()
    expect(api.ownedDomains.mock.calls.length).toBe(readsBefore + 1)
    expect(state.data.value?.items.map((item) => item.domain)).toEqual(['a.com', 'b.com'])
    scope.stop()
  })
})
