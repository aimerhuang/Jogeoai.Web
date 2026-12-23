/**
 * E4 区块进场：带 `data-reveal-section` 的区块进入视口 15% 时，其中的 `[data-reveal]` 上移 18px 淡入，
 * 交错约 0.1s，只播放一次。挂载时已在视口内或在视口上方的区块不隐藏，避免回到页面中段时出现空白。
 */
import type { Gsap } from './env'

export function setupReveal(root: HTMLElement, gsap: Gsap): () => void {
  const sections = [...root.querySelectorAll<HTMLElement>('[data-reveal-section]')]
  const pending = new Map<Element, HTMLElement[]>()

  for (const section of sections) {
    if (section.getBoundingClientRect().top < window.innerHeight * 0.85) continue
    const targets = [...section.querySelectorAll<HTMLElement>('[data-reveal]')]
    if (!targets.length) continue
    gsap.set(targets, { opacity: 0, y: 18 })
    pending.set(section, targets)
  }

  const observer = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue
        const targets = pending.get(entry.target)
        if (!targets) continue
        pending.delete(entry.target)
        observer.unobserve(entry.target)
        gsap.to(targets, { opacity: 1, y: 0, duration: 0.65, stagger: 0.1, ease: 'power3.out' })
        entry.target.dispatchEvent(new CustomEvent('home:reveal'))
      }
    },
    { threshold: 0.15 },
  )
  pending.forEach((_, section) => observer.observe(section))

  return () => {
    observer.disconnect()
    pending.forEach((targets) => gsap.set(targets, { clearProps: 'opacity,transform' }))
    pending.clear()
  }
}
