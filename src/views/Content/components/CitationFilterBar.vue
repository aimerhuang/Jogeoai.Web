<script setup lang="ts">
import { computed } from 'vue'
import { Calendar, Globe, Search, X } from 'lucide-vue-next'
import ModelSelect from '@/components/common/ModelSelect.vue'
import type { OptionSource } from '@/composables/analyticsOptions'
import { cn } from '@/lib/utils'
import { formatNumber } from '@/utils/format'
import {
  CITED_SEGMENTS,
  DAYS_OPTIONS,
  DEFAULT_CITATION_DAYS,
  OWNERSHIP_OPTIONS,
  SEARCH_MAX_LENGTH,
  type ArticleFilters,
  type CitationDays,
  type CitedCounts,
} from '../logic'
import ListFilterChip from '@/components/common/ListFilterChip.vue'

/**
 * 引用表格筛选行：是否被引用分段（带计数）/ 模型（单选，按国内 / 国外分组）/ 统计区间 / 域名归属 / 紧凑搜索。
 * 纯展示：筛选变化经 update:filters 上抛；搜索草稿由页面防抖后写回 filters.q。
 */
const props = defineProps<{
  filters: ArticleFilters
  /** 第一页返回的被引计数；未加载或旧 API 为 null（不显示数字）。 */
  counts: CitedCounts | null
  /** 模型选项（不含「全部模型」）。 */
  engines: OptionSource
  search: string
}>()
const emit = defineEmits<{
  'update:filters': [value: ArticleFilters]
  'update:search': [value: string]
  'clear-search': []
}>()

function patch(value: Partial<ArticleFilters>) {
  emit('update:filters', { ...props.filters, ...value })
}

type DaysValue = (typeof DAYS_OPTIONS)[number]['value']
const daysValue = computed(() => String(props.filters.days) as DaysValue)
const daysDefault = String(DEFAULT_CITATION_DAYS) as DaysValue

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
      title="统计区间"
      :options="DAYS_OPTIONS"
      :model-value="daysValue"
      :default-value="daysDefault"
      @update:model-value="patch({ days: Number($event) as CitationDays })"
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
    <label
      class="flex h-8 w-44 items-center gap-1.5 rounded-lg border bg-card px-2.5 text-xs focus-within:border-primary/40"
    >
      <Search class="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
      <input
        :value="search"
        type="search"
        :maxlength="SEARCH_MAX_LENGTH"
        placeholder="搜索标题"
        class="w-full min-w-0 bg-transparent outline-none placeholder:text-muted-foreground [&::-webkit-search-cancel-button]:hidden"
        aria-label="搜索文章标题"
        @input="emit('update:search', ($event.target as HTMLInputElement).value)"
      />
      <button
        v-if="search"
        type="button"
        class="text-muted-foreground hover:text-foreground"
        aria-label="清除搜索"
        @click="emit('clear-search')"
      >
        <X class="size-3" />
      </button>
    </label>
  </div>
</template>
