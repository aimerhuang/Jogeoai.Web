import { afterEach, describe, expect, it, vi } from 'vitest'
import { effectScope, nextTick, ref } from 'vue'
import { barWidth, COUNT_UP_MS, easeOutCubic, tweenValue, useCountUp } from '@/composables/useCountUp'
import { KPI_BAR_KEYS, KPI_CARDS, KPI_TREND_METRIC, METRICS } from '@/views/Overview/logic'

describe('数字滚动', () => {
  it('缓动先快后慢，端点精确', () => {
    expect(easeOutCubic(0)).toBe(0)
    expect(easeOutCubic(1)).toBe(1)
    expect(easeOutCubic(2)).toBe(1)
    expect(easeOutCubic(0.5)).toBeGreaterThan(0.5)
    expect(tweenValue(10, 20, 0)).toBe(10)
    expect(tweenValue(10, 20, 1)).toBe(20)
    expect(tweenValue(20, 10, 1)).toBe(10)
  })
  it('比例条宽度限制在 0–100，无值为 0', () => {
    expect(barWidth(null)).toBe(0)
    expect(barWidth(Number.NaN)).toBe(0)
    expect(barWidth(-3)).toBe(0)
    expect(barWidth(42.5)).toBe(42.5)
    expect(barWidth(130)).toBe(100)
  })
  it('没有 requestAnimationFrame 时直接给最终值；null 保持为 null，不显示成 0', async () => {
    const source = ref<number | null>(null)
    const scope = effectScope()
    const value = scope.run(() => useCountUp(() => source.value))!
    expect(value.value).toBeNull()
    source.value = 0
    await nextTick()
    expect(value.value).toBe(0)
    source.value = 37.5
    await nextTick()
    expect(value.value).toBe(37.5)
    source.value = null
    await nextTick()
    expect(value.value).toBeNull()
    scope.stop()
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.useRealTimers()
  })
  it('首个数值从 0 滚到目标，中途是中间值，结束时精确等于目标', async () => {
    vi.useFakeTimers()
    let now = 0
    const queue: FrameRequestCallback[] = []
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => queue.push(cb))
    vi.stubGlobal('cancelAnimationFrame', () => {})
    const frame = (time: number) => {
      now = time
      queue.splice(0).forEach((cb) => cb(now))
    }
    const source = ref<number | null>(80)
    const scope = effectScope()
    const value = scope.run(() => useCountUp(() => source.value))!
    expect(value.value).toBe(0)
    frame(1)
    frame(1 + COUNT_UP_MS / 2)
    expect(value.value).toBeGreaterThan(40)
    expect(value.value).toBeLessThan(80)
    frame(1 + COUNT_UP_MS)
    expect(value.value).toBe(80)
    scope.stop()
  })
  it('requestAnimationFrame 被暂停（后台标签页）时，到时直接落到最终值', async () => {
    vi.useFakeTimers()
    vi.stubGlobal('requestAnimationFrame', () => 1)
    vi.stubGlobal('cancelAnimationFrame', () => {})
    const scope = effectScope()
    const value = scope.run(() => useCountUp(() => 42))!
    expect(value.value).toBe(0)
    vi.advanceTimersByTime(COUNT_UP_MS + 100)
    expect(value.value).toBe(42)
    scope.stop()
  })
  it('名次类 from: self 首个数值直接显示', () => {
    vi.stubGlobal('requestAnimationFrame', () => 1)
    const scope = effectScope()
    const value = scope.run(() => useCountUp(() => 2.4, { from: 'self' }))!
    expect(value.value).toBe(2.4)
    scope.stop()
  })
})

describe('概览 KPI 卡联动', () => {
  it('只有口径对应逐日趋势的卡可点，且指向已有的趋势指标', () => {
    const keys = KPI_CARDS.map((card) => card.key)
    const metrics = METRICS.map((metric) => metric.key)
    for (const [key, metric] of Object.entries(KPI_TREND_METRIC)) {
      expect(keys).toContain(key)
      expect(metrics).toContain(metric)
    }
    expect(KPI_TREND_METRIC).toEqual({
      health: 'exposure',
      mentionRate: 'mentionRate',
      positionScore: 'ranking',
    })
  })
  it('对话次数没有上限，不画比例条', () => {
    expect(KPI_BAR_KEYS.has('conversations')).toBe(false)
    expect(KPI_BAR_KEYS.has('mentionRate')).toBe(true)
  })
})
