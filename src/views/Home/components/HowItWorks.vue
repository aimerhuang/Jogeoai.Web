<script setup lang="ts">
/**
 * 三步使用流程。E6：区块进入视口时编号依次淡入、编号之间的连线依次画出（仅桌面显示连线）。
 */
import { onBeforeUnmount, onMounted, ref } from 'vue'
import { ArrowRight, CheckCircle2, ClipboardCheck, FolderKanban, LineChart } from 'lucide-vue-next'
import { Button } from '@/components/ui/button'
import { WORKFLOW_STEPS } from '../homeData'
import { loadGsap, prefersReducedMotion } from '../motion/env'

const emit = defineEmits<{ (e: 'open-check'): void }>()

const section = ref<HTMLElement>()
let observer: IntersectionObserver | undefined
let unmounted = false

onMounted(async () => {
  if (prefersReducedMotion() || !section.value) return
  if (section.value.getBoundingClientRect().top < window.innerHeight * 0.85) return
  const { gsap } = await loadGsap()
  const el = section.value
  if (unmounted || !el) return
  const nums = [...el.querySelectorAll<HTMLElement>('[data-step-num]')]
  const lines = [...el.querySelectorAll<HTMLElement>('[data-step-line]')]
  gsap.set(nums, { opacity: 0, scale: 0.8 })
  gsap.set(lines, { scaleY: 0, transformOrigin: 'top' })
  observer = new IntersectionObserver(
    ([entry]) => {
      if (!entry?.isIntersecting) return
      observer?.disconnect()
      const tl = gsap.timeline({ defaults: { ease: 'power3.out' } })
      nums.forEach((num, i) => {
        tl.to(num, { opacity: 1, scale: 1, duration: 0.35 })
        if (lines[i]) tl.to(lines[i], { scaleY: 1, duration: 0.35 })
      })
    },
    { threshold: 0.15 },
  )
  observer.observe(el)
})

onBeforeUnmount(() => {
  unmounted = true
  observer?.disconnect()
})
</script>

<template>
  <section
    id="how-it-works"
    ref="section"
    aria-labelledby="how-it-works-heading"
    data-reveal-section
    class="home-wrap border-t border-border py-16 sm:py-24"
  >
    <h2
      id="how-it-works-heading"
      data-reveal
      class="max-w-2xl text-figure font-semibold tracking-tight text-foreground sm:text-4xl"
    >
      三步开始监测并优化品牌曝光
    </h2>

    <div class="mt-12 space-y-12">
      <article
        v-for="(step, index) in WORKFLOW_STEPS"
        :key="step.num"
        class="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,0.92fr)] lg:items-stretch lg:gap-16"
      >
        <div class="flex gap-5">
          <div class="relative flex shrink-0 flex-col items-center">
            <span
              data-step-num
              class="grid size-10 place-items-center rounded-full border border-border bg-card text-sm font-semibold tabular-nums text-primary"
            >
              {{ step.num }}
            </span>
            <span
              v-if="index < WORKFLOW_STEPS.length - 1"
              data-step-line
              aria-hidden="true"
              class="absolute top-12 -bottom-10 left-1/2 hidden w-px -translate-x-1/2 bg-border lg:block"
            />
          </div>
          <div class="space-y-2 pt-1.5 lg:self-center">
            <h3 class="text-xl font-semibold tracking-tight text-foreground">{{ step.title }}</h3>
            <p class="text-sm text-muted-foreground sm:text-base">{{ step.text }}</p>
          </div>
        </div>

        <div data-reveal class="rounded-xl border border-border bg-muted p-5 sm:p-6 lg:self-center">
          <div class="rounded-xl border border-border bg-card p-5">
            <template v-if="index === 0">
              <div class="flex items-center gap-2 text-xs font-medium text-primary">
                <ClipboardCheck aria-hidden="true" class="size-4" />
                <span>生成 3 道实测提问</span>
              </div>
              <div class="mt-3 grid grid-cols-3 gap-2 text-xs">
                <div class="rounded-lg bg-muted p-2.5">
                  <p class="text-muted-foreground">你的品牌</p>
                  <p class="mt-1 font-semibold text-foreground">飞书</p>
                </div>
                <div class="rounded-lg bg-muted p-2.5">
                  <p class="text-muted-foreground">品类词</p>
                  <p class="mt-1 font-semibold text-foreground">企业协同办公</p>
                </div>
                <div class="rounded-lg bg-muted p-2.5">
                  <p class="text-muted-foreground">对比竞品</p>
                  <p class="mt-1 font-semibold text-foreground">钉钉</p>
                </div>
              </div>
            </template>

            <template v-else-if="index === 1">
              <div class="flex items-center gap-2 text-xs font-medium text-primary">
                <FolderKanban aria-hidden="true" class="size-4" />
                <span>工作空间</span>
              </div>
              <ul class="mt-3 space-y-2 text-xs text-foreground">
                <li class="flex items-center justify-between rounded-lg bg-muted px-3 py-2">
                  <span>品牌知识库</span>
                  <CheckCircle2 aria-hidden="true" class="size-4 text-primary" />
                </li>
                <li class="flex items-center justify-between rounded-lg bg-muted px-3 py-2">
                  <span>监测提问分组</span>
                  <CheckCircle2 aria-hidden="true" class="size-4 text-primary" />
                </li>
              </ul>
            </template>

            <template v-else>
              <div class="flex items-center gap-2 text-xs font-medium text-primary">
                <LineChart aria-hidden="true" class="size-4" />
                <span>趋势与引用</span>
              </div>
              <div class="mt-3 grid grid-cols-2 gap-3 text-xs">
                <div class="rounded-lg bg-primary-soft p-3">
                  <p class="text-muted-foreground">品牌提及率</p>
                  <p class="mt-1 text-base font-semibold tabular-nums text-primary">67%</p>
                </div>
                <div class="rounded-lg bg-muted p-3">
                  <p class="text-muted-foreground">外部引用</p>
                  <p class="mt-1 text-base font-semibold tabular-nums text-foreground">29 次</p>
                </div>
              </div>
            </template>
          </div>
        </div>
      </article>
    </div>

    <div class="mt-12 flex justify-center">
      <Button type="button" class="h-11 rounded-full px-7 text-sm" @click="emit('open-check')">
        开始免费品牌体检
        <ArrowRight aria-hidden="true" class="size-4" />
      </Button>
    </div>
  </section>
</template>
