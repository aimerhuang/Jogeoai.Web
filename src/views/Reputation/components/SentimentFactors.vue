<script setup lang="ts">
import { computed } from 'vue'
import { Equal, Minus, Plus } from 'lucide-vue-next'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import {
  FACTOR_CARDS,
  factorTags,
  POLARITY_META,
  termTooltip,
  type DrillSource,
  type ReputationTerm,
  type ReputationTermGroups,
  type TermPolarity,
} from '../logic'

/**
 * 情感因子答案列表：正向 / 中性 / 负向三栏，每栏为该主要极性的前 10 个印象词（后端已分组排序）。
 * 点击因子下钻到该词以所在栏极性出现的回答（term + termPolarity）；悬停显示回答数、正 / 中 / 负分布与点击后的条数。
 */
const props = defineProps<{ groups: ReputationTermGroups }>()
const emit = defineEmits<{ drill: [source: DrillSource] }>()

const ICONS = { positive: Plus, neutral: Equal, negative: Minus }
const cards = computed(() =>
  FACTOR_CARDS.map((card) => ({
    ...card,
    icon: ICONS[card.polarity],
    tags: factorTags(props.groups[card.polarity] ?? [], card.polarity),
  })),
)
const empty = computed(() => cards.value.every((card) => !card.tags.length))

function drill(term: ReputationTerm, polarity: TermPolarity) {
  emit('drill', {
    origin: `情感因子（${POLARITY_META[polarity].label}）「${term.term}」`,
    term: term.termKey,
    termPolarity: polarity,
  })
}
</script>

<template>
  <section aria-labelledby="reputation-factors-title" class="space-y-3">
    <header>
      <h2 id="reputation-factors-title" class="text-sm font-semibold">情感因子答案列表</h2>
      <p class="mt-0.5 text-xs text-muted-foreground">可点击单个因子显示对应的原始答案</p>
    </header>

    <p
      v-if="empty"
      class="rounded-xl border bg-card py-10 text-center text-sm text-muted-foreground"
    >
      已判定回答中暂无可展示的情感因子
    </p>
    <div v-else class="grid grid-cols-1 gap-4 lg:grid-cols-3">
      <article
        v-for="card in cards"
        :key="card.polarity"
        class="min-w-0 overflow-hidden rounded-xl border bg-card"
        :aria-labelledby="`reputation-factors-${card.polarity}`"
      >
        <div class="flex items-center gap-2 border-b px-4 py-2.5" :class="card.header">
          <span
            class="inline-flex size-5 shrink-0 items-center justify-center rounded-full text-white"
            :class="card.badge"
            aria-hidden="true"
          >
            <component :is="card.icon" class="size-3.5" />
          </span>
          <h3
            :id="`reputation-factors-${card.polarity}`"
            class="min-w-0 truncate text-sm font-medium"
          >
            {{ card.title }}
          </h3>
          <span v-if="card.tags.length" class="ml-auto shrink-0 text-xs opacity-70">
            Top {{ card.tags.length }}
          </span>
        </div>
        <div class="flex flex-wrap gap-2 p-4">
          <p v-if="!card.tags.length" class="py-2 text-sm text-muted-foreground">暂无</p>
          <Tooltip v-for="tag in card.tags" :key="tag.term.termKey">
            <TooltipTrigger as-child>
              <button
                type="button"
                class="max-w-full truncate rounded-md px-2 py-1 leading-tight whitespace-nowrap transition-opacity hover:opacity-80"
                :class="[
                  tag.lead ? card.lead : tag.strong ? card.strong : card.soft,
                  tag.lead || tag.strong ? 'text-sm font-semibold' : 'text-xs',
                ]"
                @click="drill(tag.term, card.polarity)"
              >
                {{ tag.term.term }}
              </button>
            </TooltipTrigger>
            <TooltipContent>{{ termTooltip(tag.term, card.polarity) }}</TooltipContent>
          </Tooltip>
        </div>
      </article>
    </div>
  </section>
</template>
