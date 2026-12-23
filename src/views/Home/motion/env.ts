/**
 * 首页动效的环境判断与按需加载。动效只在浏览器挂载后启用：预渲染 HTML 与「减少动态效果」下内容始终完整可见。
 * 颜色一律运行时读取 src/style.css 的 CSS 变量，不在脚本里写色值。
 */
import type { gsap as GsapInstance } from 'gsap'
import type { ScrollTrigger as ScrollTriggerClass } from 'gsap/ScrollTrigger'

export type Gsap = typeof GsapInstance
export type ScrollTriggerStatic = typeof ScrollTriggerClass

function media(query: string) {
  return typeof window !== 'undefined' && !!window.matchMedia?.(query).matches
}

export const prefersReducedMotion = () => media('(prefers-reduced-motion: reduce)')
export const isCoarsePointer = () => media('(pointer: coarse)')

export function saveData() {
  if (typeof navigator === 'undefined') return false
  return Boolean(
    (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData,
  )
}

let gsapPromise: Promise<{ gsap: Gsap; ScrollTrigger: ScrollTriggerStatic }> | undefined

/** 动态加载 GSAP 与 ScrollTrigger，只进入首页的异步分包。 */
export function loadGsap() {
  gsapPromise ??= Promise.all([import('gsap'), import('gsap/ScrollTrigger')]).then(
    ([core, plugin]) => {
      core.gsap.registerPlugin(plugin.ScrollTrigger)
      return { gsap: core.gsap, ScrollTrigger: plugin.ScrollTrigger }
    },
  )
  return gsapPromise
}

/** 读取 CSS 变量（如 `--primary`）的原始值。 */
export function cssVar(name: string, el: Element = document.documentElement) {
  return getComputedStyle(el).getPropertyValue(name).trim()
}

/** 把任意 CSS 颜色（含 oklch）解析为 0–1 的 RGB，供着色器使用。 */
export function cssColorToRgb(color: string): [number, number, number] {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 1
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (!ctx) return [0, 0, 0]
  ctx.fillStyle = color
  ctx.fillRect(0, 0, 1, 1)
  const [r = 0, g = 0, b = 0] = ctx.getImageData(0, 0, 1, 1).data
  return [r / 255, g / 255, b / 255]
}

/** 在页面可见且元素处于视口内时回调 true，否则 false；返回清理函数。 */
export function watchActive(el: Element, onChange: (active: boolean) => void) {
  let inView = false
  const emit = () => onChange(inView && !document.hidden)
  const observer = new IntersectionObserver(([entry]) => {
    inView = !!entry?.isIntersecting
    emit()
  })
  observer.observe(el)
  document.addEventListener('visibilitychange', emit)
  return () => {
    observer.disconnect()
    document.removeEventListener('visibilitychange', emit)
  }
}
