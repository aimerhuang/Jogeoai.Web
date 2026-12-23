<script setup lang="ts">
import type { Ref } from 'vue'
import { Info } from 'lucide-vue-next'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { barWidth, useCountUp } from '@/composables/useCountUp'
import type { SummaryCard, SummaryKey } from '../matrix'

/**
 * 可见度汇总四卡：数字滚动、依次进场、比例条；点击卡片联动下方矩阵（见 selectSummary）。
 * 卡片数据为空（分母为 0）时显示「—」且不画比例条，与数字 0 区分。
 */
const props = defineProps<{ cards: SummaryCard[]; selected: SummaryKey }>()
const emit = defineEmits<{ select: [key: SummaryKey] }>()

const KEYS: SummaryKey[] = ['mention', 'first', 'exposure', 'ranking']
const find = (key: SummaryKey) => props.cards.find((card) => card.key === key)
const animated = Object.fromEntries(
  KEYS.map((key) => [
    key,
    useCountUp(() => find(key)?.number ?? null, {
      from: find(key)?.countFromZero === false ? 'self' : 'zero',
    }),
  ]),
) as Record<SummaryKey, Readonly<Ref<number | null>>>

const ACTION: Record<SummaryKey, string> = {
  mention: '在矩阵中突出显示提及本品牌的格子',
  first: '矩阵切到排名，并突出显示平均名次为第 1 位的格子',
  exposure: '矩阵显示曝光分',
  ranking: '矩阵显示排名',
}

function display(card: SummaryCard) {
  const value = animated[card.key].value
  return value === null ? '—' : card.format(value)
}
</script>

<template>
  <section class="grid grid-cols-2 gap-4 lg:grid-cols-4" aria-label="可见度汇总">
    <div
      v-for="(card, index) in cards"
      :key="card.key"
      class="relative overflow-hidden rounded-xl border bg-card px-4 py-4 transition-colors motion-safe:animate-in motion-safe:animation-duration-500 motion-safe:fill-mode-both motion-safe:fade-in motion-safe:slide-in-from-bottom-2"
      :class="selected === card.key ? 'border-primary/40 bg-primary-soft/40' : 'hover:bg-muted/40'"
      :style="{ '--tw-animation-delay': `${index * 60}ms` }"
    >
      <!-- 整卡是按钮；内容叠在上面但不拦截点击（说明按钮除外，避免按钮嵌套）。 -->
      <button
        type="button"
        class="absolute inset-0 cursor-pointer rounded-xl outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
        :aria-pressed="selected === card.key"
        :aria-label="`${card.label} ${card.value ?? '暂无数据'}：${ACTION[card.key]}`"
        :title="ACTION[card.key]"
        @click="emit('select', card.key)"
      />
      <div class="pointer-events-none relative flex items-center gap-1.5 text-sm text-muted-foreground">
        {{ card.label }}
        <Tooltip>
          <TooltipTrigger as-child>
            <button
              type="button"
              class="pointer-events-auto text-muted-foreground/70"
              :aria-label="`${card.label}说明`"
            >
              <Info class="size-3.5" />
            </button>
          </TooltipTrigger>
          <TooltipContent class="max-w-64">{{ card.hint }}</TooltipContent>
        </Tooltip>
      </div>
      <p
        class="pointer-events-none relative mt-2 text-figure font-semibold tabular-nums"
        :class="card.number === null ? 'text-muted-foreground' : 'text-primary'"
      >
        {{ display(card) }}
      </p>
      <span
        v-if="card.bar && card.number !== null"
        class="pointer-events-none relative mt-2 block h-1 overflow-hidden rounded-full bg-muted"
        aria-hidden="true"
      >
        <span
          class="block h-full rounded-full bg-primary"
          :style="{ width: `${barWidth(animated[card.key].value)}%` }"
        />
      </span>
      <span
        class="pointer-events-none absolute inset-x-0 bottom-0 h-0.5 origin-left bg-primary transition-transform duration-300 ease-out"
        :class="selected === card.key ? 'scale-x-100' : 'scale-x-0'"
        aria-hidden="true"
      />
    </div>
  </section>
</template>
