import { onScopeDispose, readonly, ref, watch, type Ref } from 'vue'

/** 数字滚动时长（毫秒）。 */
export const COUNT_UP_MS = 700

/** 先快后慢的缓动；t 超出 [0, 1] 时取端点。 */
export function easeOutCubic(t: number): number {
  const clamped = Math.min(1, Math.max(0, t))
  return 1 - (1 - clamped) ** 3
}

/** 进度 t 时的中间值。 */
export function tweenValue(from: number, to: number, t: number): number {
  return from + (to - from) * easeOutCubic(t)
}

export function prefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
  )
}

/** 0–100 的比例条宽度；无值为 0。 */
export function barWidth(value: number | null | undefined): number {
  if (value === null || value === undefined || !Number.isFinite(value)) return 0
  return Math.min(100, Math.max(0, value))
}

export interface CountUpOptions {
  /** 首个数值从哪里开始：'zero' 从 0 滚到目标（默认）；'self' 直接显示（如名次，从 0 起没有意义）。 */
  from?: 'zero' | 'self'
  duration?: number
}

/**
 * 数字滚动：source 为 null 时立即为 null（未加载、不可用不会显示成 0）；
 * 首个数值从 0 滚到目标，之后的变化从当前显示值滚到新值。
 * 没有 requestAnimationFrame（预渲染、测试）或用户开启「减少动态效果」时直接给出最终值。
 * 切换品牌 / 团队时页面会先清空数据并卸载卡片，重新挂载后从 0 开始，不会从旧品牌的数值过渡。
 */
export function useCountUp(
  source: () => number | null,
  options: CountUpOptions = {},
): Readonly<Ref<number | null>> {
  const duration = options.duration ?? COUNT_UP_MS
  const display = ref<number | null>(null)
  let frame = 0
  let fallback: ReturnType<typeof setTimeout> | undefined

  function stop() {
    if (frame && typeof cancelAnimationFrame !== 'undefined') cancelAnimationFrame(frame)
    frame = 0
    clearTimeout(fallback)
    fallback = undefined
  }

  watch(
    source,
    (target) => {
      stop()
      if (target === null) {
        display.value = null
        return
      }
      const start = display.value ?? (options.from === 'self' ? target : 0)
      if (
        start === target ||
        duration <= 0 ||
        typeof requestAnimationFrame === 'undefined' ||
        prefersReducedMotion()
      ) {
        display.value = target
        return
      }
      display.value = start
      let begin = 0
      const step = (now: number) => {
        begin ||= now
        const t = (now - begin) / duration
        display.value = t >= 1 ? target : tweenValue(start, target, t)
        if (t < 1) frame = requestAnimationFrame(step)
        else stop()
      }
      frame = requestAnimationFrame(step)
      // 后台标签页等场景 requestAnimationFrame 会暂停：到时仍未结束就直接落到最终值，数字不会停在中途。
      fallback = setTimeout(() => {
        stop()
        display.value = target
      }, duration + 100)
    },
    { immediate: true },
  )
  onScopeDispose(stop)
  return readonly(display)
}
