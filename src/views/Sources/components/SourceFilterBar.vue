<script setup lang="ts">
import { computed } from 'vue'
import { Calendar, Globe } from 'lucide-vue-next'
import ListFilterChip from '@/components/common/ListFilterChip.vue'
import ModelSelect from '@/components/common/ModelSelect.vue'
import type { SourceCounts } from '@/api/sources'
import type { OptionSource } from '@/composables/analyticsOptions'
import { cn } from '@/lib/utils'
import { formatNumber } from '@/utils/format'
import {
  CITED_SEGMENTS,
  LAST_CITED_OPTIONS,
  OWNERSHIP_OPTIONS,
  type LastCitedDays,
  type SourceFilters,
} from '../logic'

/**
 * 信源清单筛选行：是否被引用分段（带计数）/ 引用平台（单选）/ 最近被引 / 域名归属。
 * 纯展示：变化经 update:filters 上抛，URL 同步与请求由页面负责。
 */
const props = defineProps<{
  filters: SourceFilters
  /** 第一页返回的计数；未加载为 null（不显示数字）。 */
  counts: SourceCounts | null
  engines: OptionSource
}>()
const emit = defineEmits<{ 'update:filters': [value: SourceFilters] }>()

function patch(value: Partial<SourceFilters>) {
  emit('update:filters', { ...props.filters, ...value })
}

type DaysValue = (typeof LAST_CITED_OPTIONS)[number]['value']
const daysValue = computed(() => String(props.filters.lastCitedDays) as DaysValue)

function segmentClass(active: boolean) {
  return cn(
    'inline-flex h-7 items-center gap-1 rounded-md px-2.5 text-xs whitespace-nowrap transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50',
    active
      ? 'bg-card font-medium text-primary ring-1 ring-border'
      : 'text-muted-foreground hover:text-foreground',
  )
}
</script>

<template>
  <div class="flex flex-wrap items-center gap-2">
    <div
      class="inline-flex items-center gap-0.5 rounded-lg bg-muted p-0.5"
      role="radiogroup"
      aria-label="是否被引用"
    >
      <button
        v-for="item in CITED_SEGMENTS"
        :key="item.value"
        type="button"
        role="radio"
        :aria-checked="filters.cited === item.value"
        :class="segmentClass(filters.cited === item.value)"
        @click="patch({ cited: item.value })"
      >
        {{ item.label }}
        <span v-if="counts" class="tabular-nums">{{ formatNumber(counts[item.countKey]) }}</span>
      </button>
    </div>
    <ModelSelect
      :source="engines"
      :model-value="filters.engine"
      @update:model-value="patch({ engine: $event })"
    />
    <ListFilterChip
      align="start"
      :icon="Calendar"
      title="最近被引"
      :options="LAST_CITED_OPTIONS"
      :model-value="daysValue"
      default-value="0"
      @update:model-value="patch({ lastCitedDays: Number($event) as LastCitedDays })"
    />
    <ListFilterChip
      align="start"
      :icon="Globe"
      title="域名归属"
      :options="OWNERSHIP_OPTIONS"
      :model-value="filters.ownership"
      default-value=""
      @update:model-value="patch({ ownership: $event })"
    />
  </div>
</template>
