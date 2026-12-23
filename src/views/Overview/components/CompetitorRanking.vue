<script setup lang="ts">
import { computed } from 'vue'
import { ArrowDownWideNarrow, ArrowUpNarrowWide, TrendingDown, TrendingUp } from 'lucide-vue-next'
import {
  brandPosition,
  competitorUnavailableText,
  formatDelta,
  formatMetric,
  METRICS,
  metricValue,
  sortCompetitors,
  type Competitor,
  type Delta,
  type Metric,
} from '../logic'

const props = withDefaults(
  defineProps<{
    /** 应已包含本品牌项（见 withBrandEntry）。 */
    competitors: Competitor[]
    metric: Metric
    direction: 'desc' | 'asc'
    brandValue: number | null
    brandDelta: Delta | null
    unavailableReason: string | null
    valueLabel?: string
    deltaLabel?: string
  }>(),
  { valueLabel: '周期值', deltaLabel: '环比' },
)
const emit = defineEmits<{ 'update:direction': [value: 'desc' | 'asc'] }>()

const label = computed(() => METRICS.find((item) => item.key === props.metric)?.label ?? '')
const sorted = computed(() => sortCompetitors(props.competitors, props.metric, props.direction))
const hasCompetitors = computed(() => props.competitors.some((item) => !item.isBrand))
const position = computed(() => brandPosition(props.competitors, props.metric))
const max = computed(() =>
  Math.max(0, ...sorted.value.map((item) => metricValue(item, props.metric) ?? 0)),
)
function width(item: Competitor) {
  const value = metricValue(item, props.metric)
  if (value === null || max.value <= 0) return 0
  return Math.max(4, Math.round((value / max.value) * 100))
}
</script>

<template>
  <div class="flex h-full flex-col rounded-xl border bg-card">
    <slot name="header" />
    <div class="grid grid-cols-3 divide-x border-b bg-muted/40 text-xs">
      <div class="flex flex-wrap items-center justify-center gap-x-1 px-2 py-2.5 text-center">
        <span class="whitespace-nowrap text-muted-foreground">我的品牌：</span>
        <span class="font-semibold text-primary tabular-nums">{{
          position ? `第 ${position} 名` : '—'
        }}</span>
      </div>
      <div class="flex flex-wrap items-center justify-center gap-x-1 px-2 py-2.5 text-center">
        <span class="whitespace-nowrap text-muted-foreground">{{ valueLabel }}：</span>
        <span class="font-semibold tabular-nums">{{ formatMetric(brandValue, metric) }}</span>
      </div>
      <div class="flex flex-wrap items-center justify-center gap-x-1 px-2 py-2.5 text-center">
        <span class="whitespace-nowrap text-muted-foreground">{{ deltaLabel }}</span>
        <span
          v-if="brandDelta && !brandDelta.flat"
          class="inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 font-medium tabular-nums"
          :class="
            brandDelta.improved ? 'bg-emerald-50 text-emerald-700' : 'bg-rose-50 text-rose-700'
          "
        >
          <component
            :is="brandDelta.value > 0 ? TrendingUp : TrendingDown"
            class="size-3"
            aria-hidden="true"
          />
          <span class="sr-only">{{ brandDelta.value > 0 ? '上升' : '下降' }}</span>
          {{ formatDelta(brandDelta, metric) }}
        </span>
        <span v-else class="font-semibold tabular-nums">{{ brandDelta?.flat ? '持平' : '-' }}</span>
      </div>
    </div>
    <div class="flex items-center justify-between px-4 pt-3 pb-1">
      <span class="text-sm font-semibold">{{ label }}</span>
      <button
        type="button"
        class="rounded p-1 text-muted-foreground hover:bg-muted"
        :aria-label="direction === 'desc' ? '切换为升序' : '切换为降序'"
        @click="emit('update:direction', direction === 'desc' ? 'asc' : 'desc')"
      >
        <component
          :is="direction === 'desc' ? ArrowDownWideNarrow : ArrowUpNarrowWide"
          class="size-4"
          aria-hidden="true"
        />
      </button>
    </div>
    <ol v-if="sorted.length" class="flex-1 space-y-0.5 px-2 pb-3">
      <li
        v-for="(item, index) in sorted"
        :key="item.subjectId"
        class="grid grid-cols-[1.5rem_minmax(5rem,7rem)_1fr_4rem] items-center gap-2 rounded-md px-2 py-1.5 text-sm"
        :class="item.isBrand ? 'bg-primary-soft/60 font-medium text-primary' : 'text-foreground/80'"
      >
        <span class="tabular-nums" :class="item.isBrand ? '' : 'text-muted-foreground'">{{
          index + 1
        }}</span>
        <span class="truncate" :title="item.name">{{ item.name }}</span>
        <span class="h-1.5 overflow-hidden rounded-full bg-muted">
          <span
            class="block h-full rounded-full"
            :class="item.isBrand ? 'bg-primary' : 'bg-foreground/15'"
            :style="{ width: `${width(item)}%` }"
          />
        </span>
        <span class="text-right tabular-nums">{{
          formatMetric(metricValue(item, metric), metric)
        }}</span>
      </li>
    </ol>
    <p
      v-if="!hasCompetitors"
      class="px-4 pb-4 text-center text-xs text-muted-foreground"
      :class="{ 'flex-1 py-8 text-sm': !sorted.length }"
    >
      {{ competitorUnavailableText(unavailableReason) }}
    </p>
  </div>
</template>
