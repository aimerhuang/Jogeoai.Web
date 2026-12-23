<script setup lang="ts">
/**
 * Hero 下方的 AI 回答演示。E5：提问逐字出现 → 骨架闪烁约 0.8s → 回答淡入；停 4s 后自动切到下一个平台与行业，
 * 悬停时暂停。预渲染与「减少动态效果」下直接显示完整回答，不自动轮播。
 */
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { ArrowUp, ExternalLink } from 'lucide-vue-next'
import ModelMark from '@/components/common/ModelMark.vue'
import { DEMO_ENGINES, DEMO_SCENARIOS } from '../homeData'
import { prefersReducedMotion, watchActive } from '../motion/env'

const TYPE_MS = 40
const THINK_MS = 800
const HOLD_MS = 4000

const engineIndex = ref(0)
const scenarioIndex = ref(0)
const phase = ref<'typing' | 'thinking' | 'answer'>('answer')
const typed = ref(Number.POSITIVE_INFINITY)
const root = ref<HTMLElement>()

const engine = computed(() => DEMO_ENGINES[engineIndex.value] ?? DEMO_ENGINES[0])
const scenario = computed(() => DEMO_SCENARIOS[scenarioIndex.value] ?? DEMO_SCENARIOS[0]!)
const question = computed(() => scenario.value.question.slice(0, typed.value))

let timer: ReturnType<typeof setTimeout> | undefined
let reduced = true
let active = false
let hovered = false
let holdDone = false
let started = false
let stopWatch: (() => void) | undefined

function clear() {
  clearTimeout(timer)
  timer = undefined
}

function play() {
  clear()
  started = true
  holdDone = false
  if (reduced) {
    typed.value = Number.POSITIVE_INFINITY
    phase.value = 'answer'
    return
  }
  typed.value = 0
  phase.value = 'typing'
  const total = Array.from(scenario.value.question).length
  const type = () => {
    typed.value += 1
    if (typed.value < total) {
      timer = setTimeout(type, TYPE_MS)
      return
    }
    phase.value = 'thinking'
    timer = setTimeout(() => {
      phase.value = 'answer'
      timer = setTimeout(() => {
        holdDone = true
        maybeAdvance()
      }, HOLD_MS)
    }, THINK_MS)
  }
  timer = setTimeout(type, TYPE_MS)
}

function maybeAdvance() {
  if (!holdDone || hovered || !active || reduced) return
  engineIndex.value = (engineIndex.value + 1) % DEMO_ENGINES.length
  scenarioIndex.value = (scenarioIndex.value + 1) % DEMO_SCENARIOS.length
  play()
}

function selectEngine(index: number) {
  engineIndex.value = index
  play()
}

function onTabKeydown(event: KeyboardEvent, index: number) {
  const step = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0
  if (!step) return
  event.preventDefault()
  const next = (index + step + DEMO_ENGINES.length) % DEMO_ENGINES.length
  selectEngine(next)
  document.getElementById(`demo-tab-${DEMO_ENGINES[next]!.engine}`)?.focus()
}

function onEnter() {
  hovered = true
}

function onLeave() {
  hovered = false
  maybeAdvance()
}

onMounted(() => {
  reduced = prefersReducedMotion()
  if (reduced || !root.value) return
  stopWatch = watchActive(root.value, (value) => {
    active = value
    if (active && !started) play()
    else maybeAdvance()
  })
})

onBeforeUnmount(() => {
  clear()
  stopWatch?.()
})
</script>

<template>
  <section
    ref="root"
    aria-label="AI 回答演示"
    class="mx-auto mt-12 w-full max-w-3xl text-left sm:mt-16"
    @pointerenter="onEnter"
    @pointerleave="onLeave"
  >
    <div role="tablist" aria-label="演示平台" class="flex items-end gap-1.5 overflow-x-auto">
      <button
        v-for="(item, index) in DEMO_ENGINES"
        :id="`demo-tab-${item.engine}`"
        :key="item.engine"
        type="button"
        role="tab"
        :aria-selected="engineIndex === index"
        :tabindex="engineIndex === index ? 0 : -1"
        class="inline-flex h-10 shrink-0 items-center gap-2 rounded-t-xl border border-b-0 px-4 text-xs font-medium transition-colors sm:min-w-28 sm:justify-center sm:text-sm"
        :class="
          engineIndex === index
            ? 'border-border bg-card text-foreground'
            : 'border-transparent bg-muted text-muted-foreground hover:text-foreground'
        "
        @click="selectEngine(index)"
        @keydown="onTabKeydown($event, index)"
      >
        <ModelMark :engine="item.engine" size="sm" />
        <span>{{ item.name }}</span>
      </button>
    </div>

    <div
      role="tabpanel"
      :aria-labelledby="`demo-tab-${engine.engine}`"
      class="overflow-hidden rounded-xl rounded-tl-none border border-border bg-card"
    >
      <div class="flex items-center justify-between gap-3 border-b border-border px-4 py-3">
        <div class="flex items-center gap-1.5" aria-hidden="true">
          <span class="size-2.5 rounded-full bg-border" />
          <span class="size-2.5 rounded-full bg-border" />
          <span class="size-2.5 rounded-full bg-border" />
        </div>
        <span class="text-xs text-muted-foreground">{{ scenario.industry }}</span>
      </div>

      <div class="space-y-5 p-5 sm:p-8">
        <div class="flex min-h-11 justify-end">
          <p
            class="max-w-md rounded-xl rounded-tr-sm bg-primary-soft px-4 py-2.5 text-sm font-medium text-foreground"
          >
            {{ question
            }}<span
              v-if="phase === 'typing'"
              aria-hidden="true"
              class="ml-0.5 inline-block h-4 w-px translate-y-0.5 animate-pulse bg-foreground"
            />
          </p>
        </div>

        <div class="flex min-h-64 items-start gap-3">
          <ModelMark :engine="engine.engine" size="md" class="mt-0.5" />

          <div v-if="phase === 'thinking'" class="flex-1 space-y-2.5 pt-1" aria-hidden="true">
            <div class="h-3 w-11/12 animate-pulse rounded-sm bg-muted" />
            <div class="h-3 w-3/4 animate-pulse rounded-sm bg-muted" />
            <div class="h-3 w-1/2 animate-pulse rounded-sm bg-muted" />
          </div>

          <Transition
            enter-active-class="transition duration-500 ease-out motion-reduce:transition-none"
            enter-from-class="translate-y-2 opacity-0"
          >
            <div v-if="phase === 'answer'" class="min-w-0 flex-1 space-y-3">
              <p class="text-sm leading-relaxed text-muted-foreground">{{ scenario.intro }}</p>

              <div class="rounded-xl border border-primary/25 bg-primary-soft p-4">
                <div class="flex flex-wrap items-center justify-between gap-2">
                  <div class="flex items-center gap-2">
                    <strong class="text-sm font-semibold text-foreground">
                      {{ scenario.brandTitle }}
                    </strong>
                    <span
                      class="rounded-sm bg-primary px-2 py-0.5 text-xs font-medium text-primary-foreground"
                    >
                      {{ scenario.brandBadge }}
                    </span>
                  </div>
                  <span class="inline-flex items-center gap-1 text-xs font-medium text-primary">
                    <ExternalLink aria-hidden="true" class="size-3.5" />
                    {{ scenario.brandDomain }}
                  </span>
                </div>
                <p class="mt-2 text-sm leading-relaxed text-foreground">
                  {{ scenario.brandSummary }}
                </p>
              </div>

              <div class="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <div
                  v-for="peer in scenario.peers"
                  :key="peer.name"
                  class="rounded-xl border border-border px-3.5 py-2.5 text-xs"
                >
                  <p class="font-medium text-foreground">{{ peer.name }}</p>
                  <p class="mt-0.5 text-muted-foreground">{{ peer.note }}</p>
                </div>
              </div>
            </div>
          </Transition>
        </div>

        <div
          aria-hidden="true"
          class="flex items-center justify-between gap-3 rounded-full border border-border bg-background py-1.5 pr-1.5 pl-4 text-xs text-muted-foreground"
        >
          <span>向 {{ engine.name }} 提问</span>
          <span
            class="grid size-7 place-items-center rounded-full bg-primary text-primary-foreground"
          >
            <ArrowUp class="size-3.5" />
          </span>
        </div>
      </div>
    </div>
  </section>
</template>
