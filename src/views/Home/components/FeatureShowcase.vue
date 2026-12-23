<script setup lang="ts">
/**
 * E3 滚动钉住切换：桌面端区块在视口顶部钉住约 1.5 屏，按滚动进度依次激活三个阶段，右侧示意卡片元素依次浮现、
 * 进度条从左向右画出；点击阶段把页面滚到对应进度。窄屏或「减少动态效果」下不钉住，点击直接切换。
 */
import { nextTick, onBeforeUnmount, onMounted, ref } from 'vue'
import {
  ArrowRight,
  CheckCircle2,
  ExternalLink,
  FilePen,
  MessageSquareQuote,
} from 'lucide-vue-next'
import ModelMark from '@/components/common/ModelMark.vue'
import { SHOWCASE_STAGES } from '../homeData'
import { loadGsap, prefersReducedMotion, type Gsap } from '../motion/env'

const emit = defineEmits<{ (e: 'open-check'): void }>()

const activeIndex = ref(0)
const pinBox = ref<HTMLElement>()
const panel = ref<HTMLElement>()

const visibilityRows = [
  { engine: 'doubao', label: '豆包', rank: '第 1 位', hit: true },
  { engine: 'deepseek', label: 'DeepSeek', rank: '第 2 位', hit: true },
  { engine: 'qwen', label: '千问', rank: '未提及', hit: false },
] as const

const citationDomains = [
  { domain: 'yourbrand.cn/solutions', count: 14 },
  { domain: 'zhihu.com', count: 9 },
  { domain: '36kr.com', count: 6 },
] as const

const knowledgeDims = [
  { label: '品牌定位与核心卖点', status: '12 条事实' },
  { label: '目标客户与采购场景', status: '8 组提问' },
  { label: '常见问题与对比口径', status: '已用于创作' },
] as const

let gsap: Gsap | null = null
let trigger: { start: number; end: number; kill: () => void } | null = null
let media: { revert: () => void } | null = null
let unmounted = false

async function animatePanel() {
  await nextTick()
  if (!gsap || !panel.value) return
  const items = panel.value.querySelectorAll('[data-stage-item]')
  const bars = panel.value.querySelectorAll('[data-stage-bar]')
  gsap.fromTo(
    items,
    { opacity: 0, y: 14 },
    { opacity: 1, y: 0, duration: 0.55, stagger: 0.12, ease: 'power3.out' },
  )
  gsap.fromTo(
    bars,
    { clipPath: 'inset(0 100% 0 0)' },
    { clipPath: 'inset(0 0% 0 0)', duration: 0.6, stagger: 0.16, delay: 0.2, ease: 'power3.out' },
  )
}

function setIndex(index: number) {
  if (index === activeIndex.value) return
  activeIndex.value = index
  void animatePanel()
}

function select(index: number) {
  if (trigger) {
    const top =
      trigger.start + ((trigger.end - trigger.start) * (index + 0.2)) / SHOWCASE_STAGES.length
    window.scrollTo({ top, behavior: 'smooth' })
    return
  }
  setIndex(index)
}

onMounted(async () => {
  if (prefersReducedMotion()) return
  const loaded = await loadGsap()
  if (unmounted || !pinBox.value) return
  gsap = loaded.gsap
  const mm = gsap.matchMedia()
  media = mm
  mm.add('(min-width: 601px) and (min-height: 640px)', () => {
    const created = loaded.ScrollTrigger.create({
      trigger: pinBox.value,
      start: 'top 88px',
      end: () => `+=${Math.max(window.innerHeight * 1.5, 1200)}`,
      pin: true,
      invalidateOnRefresh: true,
      onUpdate(self) {
        setIndex(
          Math.min(SHOWCASE_STAGES.length - 1, Math.floor(self.progress * SHOWCASE_STAGES.length)),
        )
      },
    })
    trigger = created
    return () => {
      trigger = null
    }
  })
})

onBeforeUnmount(() => {
  unmounted = true
  media?.revert()
  trigger?.kill()
})
</script>

<template>
  <section id="showcase" aria-labelledby="showcase-heading" class="home-wrap py-16 sm:py-24">
    <div ref="pinBox">
      <h2
        id="showcase-heading"
        class="mx-auto max-w-2xl text-center text-figure font-semibold tracking-tight text-foreground sm:text-4xl"
      >
        把 AI 搜索表现变成看得见的增长线索
      </h2>

      <div
        class="mt-10 grid grid-cols-1 gap-8 sm:mt-12 lg:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)] lg:items-center lg:gap-12"
      >
        <div>
          <ol class="space-y-2">
            <li v-for="(stage, index) in SHOWCASE_STAGES" :key="stage.id">
              <button
                type="button"
                class="relative block w-full rounded-xl border px-5 py-4 text-left transition-colors"
                :class="
                  activeIndex === index
                    ? 'border-border bg-card'
                    : 'border-transparent hover:bg-muted'
                "
                :aria-current="activeIndex === index ? 'step' : undefined"
                @click="select(index)"
              >
                <span
                  aria-hidden="true"
                  class="absolute top-4 bottom-4 left-0 w-0.5 rounded-full transition-colors"
                  :class="activeIndex === index ? 'bg-primary' : 'bg-transparent'"
                />
                <span
                  class="block text-base font-medium transition-colors"
                  :class="activeIndex === index ? 'text-foreground' : 'text-muted-foreground'"
                >
                  {{ stage.tab }}
                </span>
                <span class="mt-1 block text-sm text-muted-foreground">{{
                  stage.description
                }}</span>
              </button>
            </li>
          </ol>
          <button
            type="button"
            class="mt-5 inline-flex items-center gap-1.5 px-5 text-sm font-medium text-primary underline-offset-4 hover:underline"
            @click="emit('open-check')"
          >
            免费体检看看现状
            <ArrowRight aria-hidden="true" class="size-4" />
          </button>
        </div>

        <div ref="panel" class="rounded-xl border border-border bg-muted p-4 sm:p-8">
          <div class="rounded-xl border border-border bg-card p-5 sm:p-6">
            <!-- 阶段 1：提及与排名 -->
            <div v-if="activeIndex === 0" class="space-y-4">
              <div
                data-stage-item
                class="flex items-center justify-between gap-2 border-b border-border pb-3"
              >
                <p class="text-sm font-semibold text-foreground">「中小企业协同办公平台推荐」</p>
                <span
                  class="rounded-sm bg-primary-soft px-2 py-0.5 text-xs font-medium text-primary"
                >
                  提及率 67%
                </span>
              </div>
              <div data-stage-item class="space-y-2.5 text-xs">
                <div class="flex items-center gap-3">
                  <span class="w-16 shrink-0 font-medium text-primary">你的品牌</span>
                  <span data-stage-bar class="h-2 flex-1 rounded-sm bg-primary" />
                  <span class="w-8 text-right tabular-nums text-foreground">14</span>
                </div>
                <div class="flex items-center gap-3">
                  <span class="w-16 shrink-0 text-muted-foreground">对标竞品</span>
                  <span class="flex-1">
                    <span data-stage-bar class="block h-2 w-[64%] rounded-sm bg-border" />
                  </span>
                  <span class="w-8 text-right tabular-nums text-foreground">9</span>
                </div>
              </div>
              <ul class="space-y-2">
                <li
                  v-for="row in visibilityRows"
                  :key="row.engine"
                  data-stage-item
                  class="flex items-center justify-between gap-3 rounded-lg border border-border px-3.5 py-2.5 text-xs"
                >
                  <span class="flex items-center gap-2 font-medium text-foreground">
                    <ModelMark :engine="row.engine" size="sm" />
                    {{ row.label }}
                  </span>
                  <span :class="row.hit ? 'font-medium text-primary' : 'text-muted-foreground'">
                    {{ row.rank }}
                  </span>
                </li>
              </ul>
            </div>

            <!-- 阶段 2：口碑与引用 -->
            <div v-else-if="activeIndex === 1" class="space-y-4">
              <div
                data-stage-item
                class="flex items-center gap-2 border-b border-border pb-3 text-sm font-semibold text-foreground"
              >
                <MessageSquareQuote aria-hidden="true" class="size-4 text-primary" />
                近 30 天口碑
              </div>
              <div data-stage-item class="space-y-2">
                <div data-stage-bar class="flex h-2 overflow-hidden rounded-sm">
                  <span class="w-[78%] bg-primary" />
                  <span class="w-[18%] bg-border" />
                  <span class="w-[4%] bg-destructive" />
                </div>
                <div class="flex gap-4 text-xs text-muted-foreground">
                  <span>正面 <span class="tabular-nums text-foreground">78%</span></span>
                  <span>中性 <span class="tabular-nums text-foreground">18%</span></span>
                  <span>负面 <span class="tabular-nums text-foreground">4%</span></span>
                </div>
              </div>
              <ul class="space-y-2">
                <li
                  v-for="item in citationDomains"
                  :key="item.domain"
                  data-stage-item
                  class="flex items-center justify-between gap-3 rounded-lg border border-border px-3.5 py-2.5 text-xs"
                >
                  <span class="flex min-w-0 items-center gap-2">
                    <ExternalLink
                      aria-hidden="true"
                      class="size-3.5 shrink-0 text-muted-foreground"
                    />
                    <span class="truncate font-medium text-foreground">{{ item.domain }}</span>
                  </span>
                  <span class="shrink-0 text-muted-foreground">
                    <span class="tabular-nums">{{ item.count }}</span> 次引用
                  </span>
                </li>
              </ul>
            </div>

            <!-- 阶段 3：知识库与创作 -->
            <div v-else class="space-y-4">
              <div
                data-stage-item
                class="flex items-center gap-2 border-b border-border pb-3 text-sm font-semibold text-foreground"
              >
                <FilePen aria-hidden="true" class="size-4 text-primary" />
                品牌知识库 → 文章
              </div>
              <ul class="space-y-2">
                <li
                  v-for="dim in knowledgeDims"
                  :key="dim.label"
                  data-stage-item
                  class="flex items-center justify-between gap-3 rounded-lg border border-border px-3.5 py-2.5 text-xs"
                >
                  <span class="flex items-center gap-2 font-medium text-foreground">
                    <CheckCircle2 aria-hidden="true" class="size-4 text-primary" />
                    {{ dim.label }}
                  </span>
                  <span class="text-muted-foreground">{{ dim.status }}</span>
                </li>
              </ul>
              <div data-stage-item class="rounded-lg bg-muted p-3.5 text-xs">
                <p class="font-medium text-foreground">《企业协同工具选型参数与部署指南》</p>
                <div class="mt-2.5 flex items-center gap-3 text-muted-foreground">
                  <span class="shrink-0">引用追踪</span>
                  <span class="h-1.5 flex-1 rounded-sm bg-border">
                    <span data-stage-bar class="block h-full w-3/5 rounded-sm bg-primary" />
                  </span>
                  <span class="shrink-0 tabular-nums">3 / 5 提问</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  </section>
</template>
