import { effectScope } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useAnswerList } from '@/views/ModelAnswer/useAnswerList'
import { reportParams } from '@/utils/collectionScope'

const mocks = vi.hoisted(() => ({
  records: vi.fn(),
  toast: vi.fn(),
  route: { query: {} as Record<string, string> },
  brand: { currentBrandId: 'site', currentBrand: { timeZone: 'Asia/Shanghai' } },
  switched: false,
}))

vi.mock('vue-sonner', () => ({ toast: mocks.toast }))
vi.mock('@/api/answer', () => ({ monitoringApi: { records: mocks.records } }))
vi.mock('vue-router', () => ({
  useRoute: () => mocks.route,
  useRouter: () => ({ replace: vi.fn() }),
}))
vi.mock('@/stores/user', () => ({ useUserStore: () => ({ contextKey: 'team' }) }))
vi.mock('@/stores/brand', () => ({ useBrandStore: () => mocks.brand }))
vi.mock('@/composables/brandScope', () => ({ brandChangedSinceLastPage: () => mocks.switched }))

const page = (ids: string[], nextCursor: string | null = null, token = 'report') => ({
  items: ids.map((checkId) => ({ checkId })),
  totalCount: 3,
  nextCursor,
  meta: { snapshotToken: token },
})

describe('全渠道回答记录', () => {
  let scope = effectScope()
  beforeEach(() => {
    scope = effectScope()
    mocks.records.mockReset()
    mocks.route.query = {}
    mocks.switched = false
  })
  afterEach(() => scope.stop())

  it('每页只查一次，保留服务端排序与总数，下一页失败时重试同一游标，返回上一页复用缓存', async () => {
    mocks.records
      .mockResolvedValueOnce(page(['web', 'app'], 'next'))
      .mockRejectedValueOnce(new Error('暂时不可用'))
      .mockResolvedValueOnce(page(['api']))
    const list = scope.run(useAnswerList)!
    await vi.waitFor(() => expect(list.loaded.value).toBe(true))
    expect(mocks.records).toHaveBeenCalledTimes(1)
    expect(mocks.records.mock.calls[0]![1]).toMatchObject({ collectionScope: 'all' })
    expect(list.items.value.map((item) => item.checkId)).toEqual(['web', 'app'])
    expect(list.totalCount.value).toBe(3)
    list.next()
    await vi.waitFor(() => expect(list.error.value).toBeTruthy())
    list.retry()
    await vi.waitFor(() => expect(list.pageIndex.value).toBe(1))
    expect(mocks.records.mock.calls[1]![1]).toMatchObject({
      snapshotToken: 'report',
      cursor: 'next',
    })
    expect(mocks.records.mock.calls[2]![1]).toEqual(mocks.records.mock.calls[1]![1])
    expect(list.items.value.map((item) => item.checkId)).toEqual(['api'])
    list.prev()
    expect(list.items.value.map((item) => item.checkId)).toEqual(['web', 'app'])
    expect(mocks.records).toHaveBeenCalledTimes(3)
  })

  it('切换模型后新建快照（仍按全渠道），上一请求晚到不会覆盖当前结果', async () => {
    let resolveFirst!: (value: ReturnType<typeof page>) => void
    mocks.records
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveFirst = resolve
          }),
      )
      .mockResolvedValueOnce(page(['doubao'], null, 'doubao-token'))
    const list = scope.run(useAnswerList)!
    list.filters.value = { ...list.filters.value, engines: ['doubao'] }
    await vi.waitFor(() => expect(list.snapshotToken.value).toBe('doubao-token'))
    resolveFirst(page(['older']))
    await Promise.resolve()
    expect(mocks.records.mock.calls[1]![1]).toMatchObject({ collectionScope: 'all', engine: ['doubao'] })
    expect(mocks.records.mock.calls[1]![1]).not.toHaveProperty('snapshotToken')
    expect(list.items.value.map((item) => item.checkId)).toEqual(['doubao'])
  })

  it.each([
    ['种子快照', { snapshotToken: 'seed', collectionScope: 'web', device: 'android' }, { snapshotToken: 'seed' }],
    [
      '父快照',
      { parentSnapshotToken: 'parent', collectionScope: 'web', device: 'android', citedDomain: 'example.com' },
      { parentSnapshotToken: 'parent', collectionScope: 'all', citedDomain: 'example.com' },
    ],
  ])('旧链接带%s与非 all 口径、设备时丢弃口径与设备，按快照或全渠道查询', async (_, query, expected) => {
    mocks.route.query = query
    mocks.records.mockResolvedValueOnce(page(['one'], null, 'child'))
    const list = scope.run(useAnswerList)!
    await vi.waitFor(() => expect(list.loaded.value).toBe(true))
    const params = mocks.records.mock.calls[0]![1]
    expect(params).toMatchObject(expected)
    expect(params).not.toHaveProperty('device')
    expect(params.collectionScope).not.toBe('web')
    expect(list.filters.value.collectionScope).not.toBe('web')
    expect(list.filters.value).not.toHaveProperty('device')
    expect(mocks.toast).not.toHaveBeenCalled()
  })

  it('直接打开旧报表时按签发口径翻页', async () => {
    mocks.route.query = { snapshotToken: 'legacy' }
    mocks.records
      .mockResolvedValueOnce(page(['one'], 'next', 'legacy'))
      .mockResolvedValueOnce(page(['two'], null, 'legacy'))
    const list = scope.run(useAnswerList)!
    await vi.waitFor(() => expect(list.loaded.value).toBe(true))
    list.next()
    await vi.waitFor(() => expect(list.pageIndex.value).toBe(1))
    for (const [, params] of mocks.records.mock.calls) {
      expect(reportParams(params)).toMatchObject({ snapshotToken: 'legacy' })
      for (const key of ['collectionScope', 'from', 'to', 'timeZone'])
        expect(reportParams(params)).not.toHaveProperty(key)
    }
  })

  it('从报表收窄平台时承接父窗口并使用子快照翻页', async () => {
    mocks.route.query = {
      collectionScope: 'all',
      parentSnapshotToken: 'parent',
      citedDomain: 'example.com',
      engine: 'chatgpt',
    }
    mocks.records
      .mockResolvedValueOnce(page(['one'], 'next', 'child'))
      .mockResolvedValueOnce(page(['two'], null, 'child'))
    const list = scope.run(useAnswerList)!
    await vi.waitFor(() => expect(list.loaded.value).toBe(true))
    const first = mocks.records.mock.calls[0]![1]
    expect(first).toMatchObject({
      collectionScope: 'all',
      parentSnapshotToken: 'parent',
      engine: ['chatgpt'],
    })
    expect(first).not.toHaveProperty('from')
    list.next()
    await vi.waitFor(() => expect(list.pageIndex.value).toBe(1))
    expect(mocks.records.mock.calls[1]![1]).toMatchObject({
      snapshotToken: 'child',
      cursor: 'next',
    })
    expect(mocks.records.mock.calls[1]![1]).not.toHaveProperty('parentSnapshotToken')
  })

  it('换品牌后清理旧的父快照、回答和提问 ID', async () => {
    mocks.switched = true
    mocks.route.query = {
      parentSnapshotToken: 'old-site',
      checkId: 'old-check',
      promptId: 'old-prompt',
      collectionScope: 'api',
    }
    mocks.records.mockResolvedValueOnce(page(['new-check']))
    const list = scope.run(useAnswerList)!
    await vi.waitFor(() => expect(list.loaded.value).toBe(true))
    const params = mocks.records.mock.calls[0]![1]
    // 旧链接的 api 口径被忽略，按全渠道查询。
    expect(params.collectionScope).toBe('all')
    expect(params).not.toHaveProperty('parentSnapshotToken')
    expect(params).not.toHaveProperty('promptId')
    expect(list.selectedCheckId.value).toBe('new-check')
  })
})
