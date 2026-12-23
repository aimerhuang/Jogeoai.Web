import { effectScope, isReadonly, ref, watch } from 'vue'
import { describe, expect, it, vi } from 'vitest'
import { useCursorList } from '../src/composables/useCursorList'
import { useResource } from '../src/composables/useResource'
import type { PageParams } from '../src/composables/useCursorList'
import { deferred } from './fixtures'
import { ApiError } from '../src/utils/request'
describe('游标分页和请求生命周期', () => {
  it('后续页复用快照，刷新清空游标与快照', async () => {
    const fetcher = vi.fn(async (_params: PageParams, _signal: AbortSignal) => ({
      items: ['one'],
      nextCursor: 'cursor-a',
      meta: { snapshotToken: 'snapshot-a' },
    }))
    const scope = effectScope()
    const list = scope.run(() => useCursorList(() => 'tenant:brand', fetcher))!
    await vi.waitFor(() => expect(list.loading.value).toBe(false))
    expect(list.snapshotToken.value).toBe('snapshot-a')
    expect(isReadonly(list.snapshotToken)).toBe(true)
    fetcher.mockResolvedValueOnce({
      items: ['two'],
      nextCursor: 'cursor-b',
      meta: { snapshotToken: 'snapshot-a' },
    })
    await list.loadMore()
    expect(fetcher.mock.calls[1]?.[0]).toMatchObject({
      cursor: 'cursor-a',
      snapshotToken: 'snapshot-a',
    })
    expect(list.items.value).toEqual(['one', 'two'])
    await list.reload()
    expect(fetcher.mock.calls[2]?.[0]).toMatchObject({
      cursor: undefined,
      snapshotToken: undefined,
    })
    expect(list.items.value).toEqual(['one'])
    scope.stop()
  })
  it('切换品牌取消旧请求，忽略旧数据；组件销毁终止请求', async () => {
    const key = ref('a'),
      pending = deferred<{ items: string[]; nextCursor: null }>()
    const fetcher = vi
      .fn<
        (params: PageParams, signal: AbortSignal) => Promise<{ items: string[]; nextCursor: null }>
      >()
      .mockReturnValueOnce(pending.promise)
      .mockResolvedValueOnce({ items: ['brand-b'], nextCursor: null })
    const scope = effectScope(),
      list = scope.run(() => useCursorList(() => key.value, fetcher))!
    key.value = 'b'
    await vi.waitFor(() => expect(list.items.value).toEqual(['brand-b']))
    pending.resolve({ items: ['brand-a'], nextCursor: null })
    await Promise.resolve()
    await Promise.resolve()
    expect(list.items.value).toEqual(['brand-b'])
    expect(fetcher.mock.calls[0]?.[1].aborted).toBe(true)
    scope.stop()
    expect(fetcher.mock.calls[1]?.[1].aborted).toBe(true)
  })
  it('下一页失败保留已加载数据与游标，允许再次加载', async () => {
    const reason = new ApiError('快照过期，请刷新', 409, 'SNAPSHOT_EXPIRED')
    const fetcher = vi
      .fn()
      .mockResolvedValueOnce({ items: ['one'], nextCursor: 'next' })
      .mockRejectedValueOnce(reason)
      .mockResolvedValueOnce({ items: ['two'], nextCursor: null })
    const scope = effectScope(),
      list = scope.run(() => useCursorList<string>(() => 'scope', fetcher))!
    await vi.waitFor(() => expect(list.loading.value).toBe(false))
    await list.loadMore()
    expect(list.items.value).toEqual(['one'])
    expect(list.error.value).toBe('快照过期，请刷新')
    expect(list.failure.value).toBe(reason)
    expect(list.nextCursor.value).toBe('next')
    await list.loadMore()
    expect(list.items.value).toEqual(['one', 'two'])
    expect(list.nextCursor.value).toBeNull()
    expect(list.failure.value).toBeUndefined()
    scope.stop()
  })
  it('快照响应式暴露，刷新立即清空快照和结构化错误', async () => {
    const pending = deferred<{
      items: string[]
      nextCursor: null
      meta: { snapshotToken: string }
    }>()
    const fetcher = vi
      .fn()
      .mockResolvedValueOnce({ items: ['one'], nextCursor: 'next', meta: { snapshotToken: 'old' } })
      .mockRejectedValueOnce(new ApiError('不可用', 503, 'UNAVAILABLE'))
      .mockReturnValueOnce(pending.promise)
    const scope = effectScope()
    const list = scope.run(() => useCursorList<string>(() => 'context', fetcher))!
    await vi.waitFor(() => expect(list.snapshotToken.value).toBe('old'))
    const seen: (string | undefined)[] = []
    scope.run(() => watch(list.snapshotToken, (token) => seen.push(token), { flush: 'sync' }))
    await list.loadMore()
    expect(list.failure.value).toBeInstanceOf(ApiError)
    const refresh = list.reload()
    expect(list.snapshotToken.value).toBeUndefined()
    expect(list.failure.value).toBeUndefined()
    expect(list.items.value).toEqual([])
    pending.resolve({ items: ['new'], nextCursor: null, meta: { snapshotToken: 'new' } })
    await refresh
    expect(seen).toEqual([undefined, 'new'])
    scope.stop()
  })
  it('切换上下文后旧错误不能污染当前结构化失败', async () => {
    const pending = deferred<{ items: string[]; nextCursor: null }>()
    const key = ref('old')
    const fetcher = vi
      .fn()
      .mockReturnValueOnce(pending.promise)
      .mockResolvedValueOnce({ items: ['new'], nextCursor: null })
    const scope = effectScope()
    const list = scope.run(() => useCursorList<string>(() => key.value, fetcher))!
    key.value = 'new'
    await vi.waitFor(() => expect(list.items.value).toEqual(['new']))
    pending.reject(new ApiError('旧权限错误', 403, 'FORBIDDEN'))
    await Promise.resolve()
    expect(list.error.value).toBe('')
    expect(list.failure.value).toBeUndefined()
    scope.stop()
  })
  it('无上下文不请求，资源切换立即清空旧数据显示加载状态', async () => {
    const key = ref(''),
      scope = effectScope(),
      fetcher = vi.fn().mockResolvedValue('old')
    const resource = scope.run(() => useResource(() => key.value, fetcher))!
    expect(fetcher).not.toHaveBeenCalled()
    key.value = 'a'
    await vi.waitFor(() => expect(resource.data.value).toBe('old'))
    key.value = ''
    expect(resource.data.value).toBeUndefined()
    expect(resource.loading.value).toBe(false)
    scope.stop()
  })
})
