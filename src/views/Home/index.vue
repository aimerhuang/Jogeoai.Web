<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue'
import { ArrowRight } from 'lucide-vue-next'
import AuthDialog from '@/components/auth/AuthDialog.vue'
import { Button } from '@/components/ui/button'
import { recentFreeChecks } from '@/utils/freeCheckStorage'
import FaqSection from './components/FaqSection.vue'
import FeatureShowcase from './components/FeatureShowcase.vue'
import FreeCheckDialog from './components/FreeCheckDialog.vue'
import HeroDemo from './components/HeroDemo.vue'
import HomeHeader from './components/HomeHeader.vue'
import HowItWorks from './components/HowItWorks.vue'
import LatestArticles from './components/LatestArticles.vue'
import PlatformRotator from './components/PlatformRotator.vue'
import WorkflowComparison from './components/WorkflowComparison.vue'
import { loadGsap, prefersReducedMotion } from './motion/env'
import { setupHeroRipple } from './motion/heroRipple'
import { setupReveal } from './motion/reveal'

const freeCheckOpen = ref(false)
const authOpen = ref(false)
const authMode = ref<'login' | 'register'>('login')
const recent = ref(recentFreeChecks())
const hero = ref<HTMLElement>()
const rippleCanvas = ref<HTMLCanvasElement>()
const main = ref<HTMLElement>()

const cleanups: (() => void)[] = []
let unmounted = false

onMounted(async () => {
  recent.value = recentFreeChecks()
  if (hero.value && rippleCanvas.value)
    cleanups.push(setupHeroRipple(rippleCanvas.value, hero.value))
  if (prefersReducedMotion() || !main.value) return
  const { gsap } = await loadGsap()
  if (unmounted || !main.value) return
  cleanups.push(setupReveal(main.value, gsap))
})

onBeforeUnmount(() => {
  unmounted = true
  cleanups.forEach((dispose) => dispose())
})

function openCheck() {
  recent.value = recentFreeChecks()
  freeCheckOpen.value = true
}

function openAuth(mode: 'login' | 'register' = 'login') {
  authMode.value = mode
  authOpen.value = true
}
</script>

<template>
  <div id="top" class="min-h-screen bg-card text-foreground">
    <a
      href="#main-content"
      class="sr-only focus:not-sr-only focus:absolute focus:z-40 focus:bg-card focus:p-3"
    >
      跳至主要内容
    </a>

    <HomeHeader @open-check="openCheck" @open-auth="openAuth" />

    <main id="main-content" ref="main">
      <section
        ref="hero"
        aria-labelledby="hero-title"
        class="relative isolate overflow-hidden border-b border-border bg-background py-16 sm:py-24"
      >
        <canvas
          ref="rippleCanvas"
          aria-hidden="true"
          class="pointer-events-none absolute inset-0 -z-10 size-full"
        />
        <div class="home-wrap">
          <div class="mx-auto flex max-w-3xl flex-col items-center text-center">
            <h1
              id="hero-title"
              class="text-figure leading-tight font-semibold tracking-tight text-foreground sm:text-4xl sm:leading-tight"
            >
              <span class="block">让 AI 找到并推荐你的品牌</span>
              <span class="mt-3 flex flex-wrap items-center justify-center gap-x-3 gap-y-2">
                <span class="text-muted-foreground">当客户询问</span>
                <PlatformRotator />
              </span>
            </h1>

            <p class="mt-5 text-base text-muted-foreground">
              持续追踪大模型如何提及、评价与引用你的品牌
            </p>

            <Button type="button" class="mt-8 h-11 rounded-full px-6 text-sm" @click="openCheck">
              免费品牌体检
              <ArrowRight aria-hidden="true" class="size-4" />
            </Button>

            <RouterLink
              v-if="recent.length"
              :to="`/check/${recent[0]!.token}`"
              class="mt-4 text-xs text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
            >
              <template v-if="recent[0]!.brandName && recent[0]!.competitorName">
                上次体检：{{ recent[0]!.brandName }} vs {{ recent[0]!.competitorName }}
              </template>
              <template v-else>查看上次体检</template>
            </RouterLink>
          </div>

          <HeroDemo />
        </div>
      </section>

      <FeatureShowcase @open-check="openCheck" />
      <WorkflowComparison @open-check="openCheck" />
      <HowItWorks @open-check="openCheck" />
      <LatestArticles />
      <FaqSection @open-check="openCheck" />
    </main>

    <FreeCheckDialog v-model:open="freeCheckOpen" />
    <AuthDialog v-model:open="authOpen" v-model:mode="authMode" />
  </div>
</template>
