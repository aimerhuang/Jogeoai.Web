import { effectScope } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '@/utils/request'
import { useAnswerList } from '@/views/ModelAnswer/useAnswerList'
import { answerRecords } from './answer-records-fixture.mjs'

const mocks = vi.hoisted(() => ({
  records: vi.fn(),
  replace: vi.fn(),
  toast: vi.fn(),
  route: { query: {} as Record<string, string> },
  brand: { currentBrandId: 'site', currentBrand: { timeZone: 'Asia/Shanghai' } },
  switched: false,
}))

vi.mock('vue-sonner', () => ({ toast: mocks.toast }))
vi.mock('@/api/answer', () => ({ monitoringApi: { records: mocks.records } }))
vi.mock('vue-router', () => ({
  useRoute: () => mocks.route,
  useRouter: () => ({ replace: mocks.replace }),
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

describe('回答记录按平台合并', () => {
  let scope = effectScope()
  beforeEach(() => {
    scope = effectScope()
    mocks.records.mockReset()
    mocks.replace.mockReset()
    mocks.toast.mockReset()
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
    expect(mocks.records.mock.calls[0]![1]).not.toHaveProperty('collectionScope')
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

  it('切换模型后新建快照，上一请求晚到不会覆盖当前结果', async () => {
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
    expect(mocks.records.mock.calls[1]![1]).toMatchObject({ engine: ['doubao'] })
    expect(mocks.records.mock.calls[1]![1]).not.toHaveProperty('snapshotToken')
    expect(list.items.value.map((item) => item.checkId)).toEqual(['doubao'])
  })

  it.each([
    ['种子快照', { snapshotToken: 'seed', collectionScope: 'web', device: 'android', provider: 'app_collector' }, { snapshotToken: 'seed' }],
    [
      '父快照',
      { parentSnapshotToken: 'parent', collectionScope: 'web', captureMode: 'app', citedDomain: 'example.com' },
      { parentSnapshotToken: 'parent', citedDomain: 'example.com' },
    ],
  ])('旧链接带%s与渠道、设备参数时丢弃这些参数并改写地址，按快照查询', async (_, query, expected) => {
    mocks.route.query = query
    mocks.records.mockResolvedValueOnce(page(['one'], null, 'child'))
    const list = scope.run(useAnswerList)!
    await vi.waitFor(() => expect(list.loaded.value).toBe(true))
    const params = mocks.records.mock.calls[0]![1]
    expect(params).toMatchObject(expected)
    expect(mocks.replace).toHaveBeenCalledWith({ query: expected })
    for (const key of ['collectionScope', 'device', 'provider', 'captureMode']) {
      expect(params).not.toHaveProperty(key)
      expect(list.filters.value).not.toHaveProperty(key)
    }
    expect(mocks.toast).not.toHaveBeenCalled()
  })

  it.each([
    ['种子快照', { snapshotToken: 'v2.old', provider: 'app_collector', engine: 'doubao' }],
    ['父快照', { parentSnapshotToken: 'v2.old', collectionScope: 'web', engine: 'doubao' }],
  ])('发布前的旧链接带已过期的%s：按相同筛选重新查询，能正常打开', async (_, query) => {
    mocks.route.query = query
    // 夹具对旧快照返回 409，去掉令牌后正常返回；渠道参数即使带上也不影响结果。
    mocks.records.mockImplementation(async (_siteId: string, params: Record<string, unknown>) => {
      const search = new URLSearchParams()
      for (const [key, value] of Object.entries(params))
        for (const item of [value].flat()) search.append(key, String(item))
      const result = answerRecords<ReturnType<typeof page> & { error: { code: string } }>(search)
      if (result.status !== 200)
        throw new ApiError('快照已过期', result.status, result.body.error.code)
      return result.body
    })
    const list = scope.run(useAnswerList)!
    await vi.waitFor(() => expect(list.loaded.value).toBe(true))
    expect(list.error.value).toBe('')
    expect(list.items.value.length).toBeGreaterThan(0)
    expect(list.items.value.every((item) => item.engine === 'doubao')).toBe(true)
    expect(mocks.records).toHaveBeenCalledTimes(2)
    const retried = mocks.records.mock.calls[1]![1]
    expect(retried).toMatchObject({ engine: ['doubao'] })
    for (const key of ['snapshotToken', 'parentSnapshotToken', 'provider', 'collectionScope'])
      expect(retried).not.toHaveProperty(key)
    expect(mocks.toast).toHaveBeenCalledWith('原报表快照无法继续使用，已按相同筛选重新查询')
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
      expect(params).toMatchObject({ snapshotToken: 'legacy' })
      for (const key of ['collectionScope', 'from', 'to', 'timeZone'])
        expect(params).not.toHaveProperty(key)
    }
  })

  it('从报表收窄平台时承接父窗口并使用子快照翻页', async () => {
    mocks.route.query = {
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
    expect(params).not.toHaveProperty('collectionScope')
    expect(params).not.toHaveProperty('parentSnapshotToken')
    expect(params).not.toHaveProperty('promptId')
    expect(list.selectedCheckId.value).toBe('new-check')
  })
})
