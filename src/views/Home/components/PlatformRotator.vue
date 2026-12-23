<script setup lang="ts">
/**
 * E1 Hero 标题中的平台名轮换：每 3s 切换，图标弹入回摆、文字从左向右擦出，宽度带回弹过渡；点击立即切换。
 * 平台名不加外框，文字使用流动炫光（style.css 的 .hero-shimmer）。
 * 预渲染与「减少动态效果」下只显示第一个平台，切换时无动画。
 */
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import ModelMark from '@/components/common/ModelMark.vue'
import { HERO_PLATFORMS } from '../homeData'
import { loadGsap, prefersReducedMotion, watchActive, type Gsap } from '../motion/env'

const INTERVAL = 3000
const ROTATIONS = [-6, 5, -4, 6, -5, 4]

const index = ref(0)
const pill = ref<HTMLElement>()
const textWindow = ref<HTMLElement>()
const words: HTMLElement[] = []
const icons: HTMLElement[] = []

const current = computed(() => HERO_PLATFORMS[index.value] ?? HERO_PLATFORMS[0])
const label = computed(() => {
  const next = HERO_PLATFORMS[(index.value + 1) % HERO_PLATFORMS.length]
  return `${current.value.name}，点击切换到${next?.name ?? ''}`
})

let gsap: Gsap | null = null
let timer: ReturnType<typeof setTimeout> | undefined
let active = false
let stopWatch: (() => void) | undefined
let reduced = true

function widthOf(i: number) {
  return Math.ceil(words[i]?.getBoundingClientRect().width ?? 0)
}

function show(next: number) {
  const prev = index.value
  if (next === prev) return
  index.value = next
  const [pw, nw, pi, ni, win] = [
    words[prev],
    words[next],
    icons[prev],
    icons[next],
    textWindow.value,
  ]
  if (!pw || !nw || !pi || !ni || !win) return
  const width = widthOf(next)

  if (!gsap || reduced) {
    pw.style.opacity = pi.style.opacity = '0'
    nw.style.opacity = ni.style.opacity = '1'
    win.style.width = `${width}px`
    return
  }

  const sign = Math.sign(ROTATIONS[next % ROTATIONS.length]!) || 1
  const rotation = ROTATIONS[next % ROTATIONS.length]!
  gsap.killTweensOf([pw, nw, pi, ni, win])
  gsap.set(nw, { opacity: 0 })
  gsap
    .timeline()
    .to(pw, { opacity: 0, y: -12, duration: 0.35, ease: 'power2.in' }, 0)
    .to(win, { width, duration: 0.4, ease: 'back.out(1.8)' }, 0.3)
    .fromTo(
      nw,
      { opacity: 1, y: 0, clipPath: 'inset(0 100% 0 0)' },
      { clipPath: 'inset(0 0% 0 0)', duration: 0.5, ease: 'power2.out', immediateRender: false },
      0.35,
    )
  gsap.to(pi, {
    opacity: 0,
    scale: 0.5,
    rotate: (ROTATIONS[prev % ROTATIONS.length] ?? 0) + 5 * sign,
    duration: 0.2,
    ease: 'power1.out',
  })
  gsap.fromTo(
    ni,
    { opacity: 0, scale: 0.4, rotate: rotation - 16 * sign },
    {
      keyframes: [
        { opacity: 1, scale: 1.2, rotate: rotation + 5 * sign, duration: 0.4, ease: 'power3.out' },
        { scale: 1, rotate: rotation, duration: 0.2, ease: 'power2.inOut' },
      ],
    },
  )
}

function schedule() {
  clearTimeout(timer)
  if (!reduced && active) timer = setTimeout(advance, INTERVAL)
}

function advance() {
  show((index.value + 1) % HERO_PLATFORMS.length)
  schedule()
}

onMounted(async () => {
  reduced = prefersReducedMotion()
  if (textWindow.value) textWindow.value.style.width = `${widthOf(index.value)}px`
  if (reduced || !pill.value) return
  stopWatch = watchActive(pill.value, (value) => {
    active = value
    schedule()
  })
  gsap = (await loadGsap()).gsap
})

onBeforeUnmount(() => {
  clearTimeout(timer)
  stopWatch?.()
  gsap?.killTweensOf([...words, ...icons, textWindow.value].filter(Boolean))
})
</script>

<template>
  <button
    ref="pill"
    type="button"
    class="inline-flex items-center gap-3 rounded-lg focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring"
    :aria-label="label"
    @click="advance"
  >
    <span class="relative grid size-9 place-items-center sm:size-11" aria-hidden="true">
      <span
        v-for="(platform, i) in HERO_PLATFORMS"
        :key="platform.engine"
        :ref="(el) => (icons[i] = el as HTMLElement)"
        class="absolute inset-0 grid place-items-center"
        :style="i === 0 ? undefined : { opacity: 0 }"
      >
        <ModelMark :engine="platform.engine" size="xl" />
      </span>
    </span>
    <span ref="textWindow" class="relative inline-grid overflow-hidden" aria-hidden="true">
      <span
        v-for="(platform, i) in HERO_PLATFORMS"
        :key="platform.engine"
        :ref="(el) => (words[i] = el as HTMLElement)"
        class="hero-shimmer col-start-1 row-start-1 justify-self-start pb-1 whitespace-nowrap"
        :style="i === 0 ? undefined : { opacity: 0 }"
      >
        {{ platform.name }}
      </span>
    </span>
  </button>
</template>
