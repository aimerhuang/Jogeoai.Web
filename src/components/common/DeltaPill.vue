<script setup lang="ts">
import { computed } from 'vue'
import { TrendingDown, TrendingUp } from 'lucide-vue-next'
import { formatDelta, type Delta } from '@/views/Overview/logic'

/**
 * 环比小标：与概览 KPI 卡一致——改善绿、变差红，null 显示「-」，持平显示「持平」。
 * kind 决定数值格式：percent = 百分点（两位小数 + %）、decimal = 两位小数、integer = 整数（计数类指标）。
 */
const props = withDefaults(
  defineProps<{ delta: Delta | null; kind?: 'percent' | 'decimal' | 'integer' }>(),
  { kind: 'decimal' },
)
const text = computed(() => {
  if (!props.delta) return '-'
  if (props.kind === 'integer') return Math.abs(Math.round(props.delta.value)).toString()
  return formatDelta(props.delta, props.kind === 'percent' ? 'mentionRate' : 'ranking')
})
</script>

<template>
  <span
    v-if="delta && !delta.flat"
    class="inline-flex items-center gap-0.5 rounded-sm px-1.5 py-0.5 text-xs font-medium tabular-nums"
    :class="delta.improved ? 'bg-emerald-50 text-emerald-700' : 'bg-rose-50 text-rose-700'"
  >
    <component :is="delta.value > 0 ? TrendingUp : TrendingDown" class="size-3" />
    {{ text }}
  </span>
  <span v-else class="text-xs tabular-nums text-muted-foreground">{{
    delta?.flat ? '持平' : '-'
  }}</span>
</template>
