<script setup lang="ts">
import type { BrandKnowledgeDimension } from '@/api/knowledgeItems'
import { formatNumber } from '@/utils/format'
import { DIMENSIONS } from '../dimensions'
import type { DimensionCounts } from '../logic'

/** 维度筛选胶囊：「全部知识 N」+ 6 个维度（0 也显示）。选中值由页面同步到 `?dimension=`。 */
defineProps<{
  modelValue: BrandKnowledgeDimension | ''
  counts: DimensionCounts | null
  total: number | null
}>()
const emit = defineEmits<{ 'update:modelValue': [value: BrandKnowledgeDimension | ''] }>()

function pillClass(active: boolean) {
  return [
    'inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg border px-3 text-sm whitespace-nowrap transition-colors focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none',
    active
      ? 'border-primary bg-primary font-medium text-primary-foreground'
      : 'border-border bg-card text-foreground hover:bg-muted',
  ]
}
function countClass(active: boolean) {
  return ['tabular-nums', active ? 'text-primary-foreground/85' : 'text-muted-foreground']
}
</script>

<template>
  <div class="flex flex-wrap items-center gap-2" role="group" aria-label="按维度筛选">
    <button
      type="button"
      :class="pillClass(modelValue === '')"
      :aria-pressed="modelValue === ''"
      @click="emit('update:modelValue', '')"
    >
      全部知识
      <span v-if="total !== null" :class="countClass(modelValue === '')">{{
        formatNumber(total)
      }}</span>
    </button>
    <button
      v-for="item in DIMENSIONS"
      :key="item.key"
      type="button"
      :class="pillClass(modelValue === item.key)"
      :aria-pressed="modelValue === item.key"
      @click="emit('update:modelValue', item.key)"
    >
      {{ item.label }}
      <span v-if="counts" :class="countClass(modelValue === item.key)">{{
        formatNumber(counts[item.key])
      }}</span>
    </button>
  </div>
</template>
