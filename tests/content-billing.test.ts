import { effectScope, nextTick, ref } from 'vue'
import { describe, expect, it, vi } from 'vitest'
import type { ArticleMonitoringBilling } from '@/api/content'
import { ApiError } from '@/utils/request'
import { useMonitoringBilling } from '@/views/Content/useMonitoringBilling'

const flush = async () => {
  for (let i = 0; i < 6; i++) await nextTick()
}

function billing(overrides: Partial<ArticleMonitoringBilling> = {}): ArticleMonitoringBilling {
  return {
    unitPrice: 10,
    billableLinkCount: 2,
    nextEstimate: 20,
    availableCredits: 5,
    timeZone: 'Asia/Shanghai',
    todayStatus: 'held',
    today: {
      roundId: 'r1',
      localDate: '2026-10-20',
      timeZone: 'Asia/Shanghai',
      status: 'held',
      linkCount: 2,
      estimatedCredits: 20,
      heldCredits: 20,
      capturedCredits: 0,
      releasedCredits: 0,
      skipCode: null,
      skipMessage: null,
      createdAt: '2026-10-19T16:05:00Z',
      settledAt: null,
    },
    recentRounds: [],
    ...overrides,
  }
}

function setup(
  responder: () => Promise<ArticleMonitoringBilling>,
  enabled = true,
) {
  const api = { monitoringBilling: vi.fn(() => responder()) }
  const context = ref('1:user-1:tenant-1:site-1')
  const allowed = ref(enabled)
  const scope = effectScope()
  const state = scope.run(() =>
    useMonitoringBilling({
      contextKey: () => context.value,
      siteId: () => 'site-1',
      enabled: () => allowed.value,
      api,
    }),
  )!
  return { state, api, context, allowed, scope }
}

describe('追踪计费卡片（useMonitoringBilling）', () => {
  it('成功：状态 ok、今日轮次与状态来自接口', async () => {
    const { state, api } = setup(() => Promise.resolve(billing()))
    await flush()
    expect(api.monitoringBilling).toHaveBeenCalledTimes(1)
    expect(state.state.value).toBe('ok')
    expect(state.visible.value).toBe(true)
    expect(state.todayStatus.value).toBe('held')
    expect(state.today.value?.estimatedCredits).toBe(20)
  })
  it('viewer（enabled=false）不请求且不可见', async () => {
    const { state, api } = setup(() => Promise.resolve(billing()), false)
    await flush()
    expect(api.monitoringBilling).not.toHaveBeenCalled()
    expect(state.state.value).toBe('forbidden')
    expect(state.visible.value).toBe(false)
  })
  it('403 隐藏、404 视为旧 API、其他错误可重试', async () => {
    const forbidden = setup(() => Promise.reject(new ApiError('无权', 403, 'CONTENT_FORBIDDEN')))
    await flush()
    expect(forbidden.state.state.value).toBe('forbidden')
    expect(forbidden.state.visible.value).toBe(false)

    const legacy = setup(() => Promise.reject(new ApiError('无路由', 404, 'NOT_FOUND')))
    await flush()
    expect(legacy.state.state.value).toBe('legacy')
    expect(legacy.state.visible.value).toBe(true)

    let fail = true
    const flaky = setup(() =>
      fail ? Promise.reject(new ApiError('坏了', 500, 'INTERNAL')) : Promise.resolve(billing()),
    )
    await flush()
    expect(flaky.state.state.value).toBe('error')
    expect(flaky.state.error.value).toBe('坏了')
    fail = false
    await flaky.state.reload()
    expect(flaky.state.state.value).toBe('ok')
  })
  it('切换品牌时丢弃迟到响应并重取', async () => {
    let resolveFirst: (value: ArticleMonitoringBilling) => void = () => {}
    let call = 0
    const { state, context, api } = setup(() => {
      call++
      return call === 1
        ? new Promise<ArticleMonitoringBilling>((resolve) => {
            resolveFirst = resolve
          })
        : Promise.resolve(billing({ billableLinkCount: 7 }))
    })
    await flush()
    context.value = '1:user-1:tenant-1:site-2'
    await flush()
    resolveFirst(billing({ billableLinkCount: 1 }))
    await flush()
    expect(api.monitoringBilling).toHaveBeenCalledTimes(2)
    expect(state.data.value?.billableLinkCount).toBe(7)
  })
})
