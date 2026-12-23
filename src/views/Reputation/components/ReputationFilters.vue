<script setup lang="ts">
import ModelFilter from '@/components/common/ModelFilter.vue'
import type { OptionSource } from '@/composables/analyticsOptions'
import { type RangeChoice, type ReputationFilters, type ReputationViewMode } from '../logic'
import QuestionSelect from './QuestionSelect.vue'
import ReputationDatePicker from './ReputationDatePicker.vue'

/** 筛选条（与概览一致，直接排在页面上、不套卡片）：范围 / 当日切换、日期、模型（多选，按国内 / 国外分组）、监测问题多选。 */
const props = defineProps<{
  filters: ReputationFilters
  prompts: OptionSource
  engines: OptionSource
  timeZone?: string
}>()
const emit = defineEmits<{ 'update:filters': [value: ReputationFilters] }>()

function patch(value: Partial<ReputationFilters>) {
  emit('update:filters', { ...props.filters, ...value })
}
const VIEWS: { value: ReputationViewMode; label: string }[] = [
  { value: 'range', label: '范围数据' },
  { value: 'day', label: '当日数据' },
]
function setRange(range: RangeChoice) {
  patch({ range })
}
</script>

<template>
  <section aria-label="口碑筛选">
    <div class="flex flex-wrap items-center gap-2">
      <div
        class="inline-flex h-8 items-center gap-0.5 rounded-lg bg-muted p-0.5"
        role="radiogroup"
        aria-label="数据视图"
      >
        <button
          v-for="item in VIEWS"
          :key="item.value"
          type="button"
          role="radio"
          class="inline-flex h-7 items-center rounded-md px-3 text-xs whitespace-nowrap transition-colors"
          :class="
            filters.view === item.value
              ? 'bg-card font-medium text-foreground shadow-sm'
              : 'text-muted-foreground hover:text-foreground'
          "
          :aria-checked="filters.view === item.value"
          @click="patch({ view: item.value })"
        >
          {{ item.label }}
        </button>
      </div>
      <ReputationDatePicker
        :view="filters.view"
        :range="filters.range"
        :day="filters.day"
        :time-zone="timeZone"
        @update:range="setRange"
        @update:day="patch({ day: $event })"
      />
      <ModelFilter
        :source="engines"
        :selected="filters.engines"
        @update:selected="patch({ engines: $event })"
      />
      <QuestionSelect
        :source="prompts"
        :selected="filters.promptIds"
        @update:selected="patch({ promptIds: $event })"
      />
      <div class="ml-auto flex items-center gap-2">
        <slot name="actions" />
      </div>
    </div>
  </section>
</template>
