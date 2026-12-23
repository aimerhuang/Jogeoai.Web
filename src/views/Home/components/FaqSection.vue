<script setup lang="ts">
import { ArrowRight, ArrowUp, ChevronDown } from 'lucide-vue-next'
import BrandLogo from '@/components/common/BrandLogo.vue'
import { Button } from '@/components/ui/button'
import { FAQ_ITEMS } from '../homeData'

const emit = defineEmits<{ (e: 'open-check'): void }>()
</script>

<template>
  <!-- 双栏 FAQ -->
  <section
    id="faq"
    aria-labelledby="faq-title"
    data-reveal-section
    class="home-wrap grid scroll-mt-20 grid-cols-1 gap-8 border-t border-border py-16 sm:py-24 md:grid-cols-[minmax(0,0.72fr)_minmax(0,1.28fr)] md:gap-12"
  >
    <div data-reveal>
      <h2 id="faq-title" class="text-figure font-semibold tracking-tight text-foreground">
        常见问题
      </h2>
    </div>

    <div data-reveal class="border-t border-border">
      <details
        v-for="(item, index) in FAQ_ITEMS"
        :key="item.q"
        :open="index === 0"
        class="group border-b border-border"
      >
        <summary
          class="flex min-h-14 cursor-pointer list-none items-center justify-between gap-4 py-4 text-base font-medium text-foreground [&::-webkit-details-marker]:hidden"
        >
          <span>{{ item.q }}</span>
          <ChevronDown
            aria-hidden="true"
            class="size-4 shrink-0 text-muted-foreground transition-transform duration-200 group-open:rotate-180"
          />
        </summary>
        <p class="pb-5 text-sm leading-relaxed text-muted-foreground">
          {{ item.a }}
        </p>
      </details>
    </div>
  </section>

  <!-- 底部收口行动卡片 -->
  <section aria-labelledby="cta-title" data-reveal-section class="home-wrap pb-16 sm:pb-24">
    <div
      data-reveal
      class="flex flex-col items-start justify-between gap-6 rounded-xl bg-primary px-6 py-10 text-primary-foreground sm:px-12 sm:py-14 lg:flex-row lg:items-center"
    >
      <h2 id="cta-title" class="text-xl font-semibold tracking-tight sm:text-figure">
        看看你的品牌在 AI 回答中排第几
      </h2>
      <Button
        type="button"
        variant="secondary"
        class="h-11 shrink-0 rounded-full bg-card px-6 text-sm font-medium text-foreground hover:bg-card/90"
        @click="emit('open-check')"
      >
        立即免费体检
        <ArrowRight aria-hidden="true" class="size-4" />
      </Button>
    </div>
  </section>

  <!-- 页脚 -->
  <footer class="border-t border-border bg-card">
    <div class="home-wrap py-10">
      <div class="flex flex-col justify-between gap-8 sm:flex-row sm:items-start">
        <div class="space-y-2.5">
          <BrandLogo size="sm" />
          <p class="max-w-xs text-xs leading-relaxed text-muted-foreground">
            AI 搜索品牌可见度监测
          </p>
        </div>

        <nav
          aria-label="页脚导航"
          class="flex flex-wrap gap-x-8 gap-y-3 text-sm text-muted-foreground"
        >
          <a href="/blog" class="hover:text-foreground">文章</a>
          <a href="#faq" class="hover:text-foreground">常见问题</a>
          <RouterLink to="/free-check" class="hover:text-foreground">免费体检</RouterLink>
          <RouterLink to="/login" class="hover:text-foreground">登录</RouterLink>
        </nav>
      </div>

      <div
        class="mt-8 flex flex-wrap items-center justify-between gap-4 border-t border-border pt-6 text-xs text-muted-foreground"
      >
        <span>© {{ new Date().getFullYear() }} Jogeo AI</span>
        <a
          href="#top"
          class="inline-flex items-center gap-1 underline-offset-4 hover:text-foreground hover:underline"
        >
          回到顶部
          <ArrowUp aria-hidden="true" class="size-3.5" />
        </a>
      </div>
    </div>
  </footer>
</template>
