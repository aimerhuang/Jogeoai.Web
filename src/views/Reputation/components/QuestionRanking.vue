<script setup lang="ts">
import { computed, ref } from 'vue'
import { tagClass } from '@/components/common/tag'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import {
  healthPrecise,
  healthText,
  healthValue,
  levelMeta,
  QUESTION_REASON,
  QUESTION_SORTS,
  sortQuestions,
  toCount,
  type DrillSource,
  type QuestionSort,
  type ReputationSummary,
} from '../logic'

/** 监测问题情感排名：默认风险优先（健康度升序），样本不足置后；高度由外层决定（口碑页与趋势卡等高），列表在卡内滚动，分值不被滚动条遮挡。 */
const props = defineProps<{ summary: ReputationSummary }>()
const emit = defineEmits<{ drill: [source: DrillSource] }>()

const sort = ref<QuestionSort>('health')
const rows = computed(() =>
  sortQuestions(props.summary.questions, sort.value).map((question) => ({
    question,
    health: healthValue(question.score),
    level: levelMeta(question.score.level),
  })),
)
const without = computed(() => props.summary.questionsWithoutData)
const showWithout = ref(false)
</script>

<template>
  <section
    class="flex min-h-0 min-w-0 flex-col rounded-xl border bg-card"
    aria-labelledby="reputation-question-title"
  >
    <header class="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 pt-4 pb-3">
      <h2 id="reputation-question-title" class="text-sm font-semibold whitespace-nowrap">
        监测问题情感排名
      </h2>
      <div
        class="ml-auto flex gap-0.5 rounded-lg bg-muted p-0.5"
        role="radiogroup"
        aria-label="排序方式"
      >
        <button
          v-for="item in QUESTION_SORTS"
          :key="item.value"
          type="button"
          role="radio"
          class="rounded-md px-2.5 py-1 text-xs whitespace-nowrap transition-colors"
          :class="
            sort === item.value
              ? 'bg-card font-medium text-foreground shadow-sm'
              : 'text-muted-foreground hover:text-foreground'
          "
          :aria-checked="sort === item.value"
          @click="sort = item.value"
        >
          {{ item.label }}
        </button>
      </div>
    </header>
    <div
      class="max-h-[420px] min-h-0 flex-1 overflow-y-auto pb-3 pl-4 pr-2 [scrollbar-gutter:stable] lg:max-h-none"
    >
      <p v-if="!rows.length" class="py-10 text-center text-sm text-muted-foreground">
        当前筛选下没有监测问题有已判定回答
      </p>
      <ol v-else class="divide-y">
        <li v-for="(row, index) in rows" :key="row.question.promptId">
          <button
            type="button"
            class="grid w-full grid-cols-[1.5rem_minmax(0,1fr)_2.5rem] items-center gap-x-3 gap-y-1.5 py-2.5 pr-1 text-left hover:bg-muted/50"
            :class="row.question.score.lowSample ? 'opacity-75' : ''"
            @click="
              emit('drill', {
                origin: `监测问题 · ${row.question.promptText.slice(0, 24)}`,
                promptId: row.question.promptId,
              })
            "
          >
            <span
              class="row-span-2 inline-flex size-6 items-center justify-center rounded-full bg-muted text-xs font-medium tabular-nums"
            >
              {{ index + 1 }}
            </span>
            <Tooltip>
              <TooltipTrigger as-child>
                <span class="truncate text-sm">{{ row.question.promptText }}</span>
              </TooltipTrigger>
              <TooltipContent class="max-w-96">{{ row.question.promptText }}</TooltipContent>
            </Tooltip>
            <span
              class="row-span-2 text-right text-base font-semibold tabular-nums"
              :class="row.question.score.lowSample ? 'text-muted-foreground/70' : row.level?.text"
              :title="`健康度 ${healthPrecise(row.question.score)}`"
            >
              {{ healthText(row.question.score) }}
            </span>
            <span class="flex min-w-0 items-center gap-2">
              <span class="flex h-1.5 min-w-12 flex-1 overflow-hidden rounded-full bg-muted">
                <span
                  class="rounded-full"
                  :class="row.question.score.lowSample ? 'bg-foreground/15' : row.level?.swatch"
                  :style="{ width: `${row.health ?? 0}%` }"
                />
              </span>
              <span class="shrink-0 text-xs whitespace-nowrap text-muted-foreground tabular-nums">
                <span class="text-emerald-700">正 {{ toCount(row.question.score.positive) }}</span>
                · 中 {{ toCount(row.question.score.neutral) }} ·
                <span class="text-rose-700">负 {{ toCount(row.question.score.negative) }}</span>
              </span>
              <span v-if="row.question.score.lowSample" :class="tagClass()"> 样本不足 </span>
            </span>
          </button>
        </li>
      </ol>
      <div v-if="without.length" class="mt-2 text-xs text-muted-foreground">
        <button type="button" class="hover:text-foreground" @click="showWithout = !showWithout">
          另有 {{ without.length }} 个问题暂无判定样本{{ showWithout ? '（收起）' : '（展开）' }}
        </button>
        <ul v-if="showWithout" class="mt-1.5 space-y-1">
          <li v-for="item in without" :key="item.promptId" class="flex gap-2">
            <span class="min-w-0 flex-1 truncate" :title="item.promptText">{{
              item.promptText
            }}</span>
            <span class="shrink-0">{{ QUESTION_REASON[item.reason] ?? item.reason }}</span>
          </li>
        </ul>
      </div>
    </div>
  </section>
</template>
