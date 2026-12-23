import { describe, expect, it, vi } from 'vitest'
import request from '@/utils/request'
import { brandApi } from '@/api/brand'
vi.mock('@/utils/request', () => ({ default: { post: vi.fn().mockResolvedValue({}) } }))
describe('品牌API边界', () => {
  it('识别单独使用150秒超时和取消信号，不调用创建API', async () => {
    const signal = new AbortController().signal
    await brandApi.recognize({ description: '材料', url: null }, signal)
    expect(request.post).toHaveBeenCalledExactlyOnceWith(
      '/brands/recognize',
      { description: '材料', url: null },
      { signal, timeout: 150000 },
    )
  })
  it('独立和首次创建共用真实sites接口，携带创建标识和可空官网', async () => {
    const signal = new AbortController().signal
    const body = {
      name: '品牌',
      description: '品牌介绍',
      primaryDomain: null,
      creationRequestId: crypto.randomUUID(),
    }
    await brandApi.create(body, signal)
    expect(request.post).toHaveBeenLastCalledWith('/sites', body, { signal })
  })
})
