<script setup lang="ts">
import ModelFilter from '@/components/common/ModelFilter.vue'
import PromptScopeFilter from '@/components/common/PromptScopeFilter.vue'
import type { OptionSource } from '@/composables/analyticsOptions'
import type { InsightsFilters, RangeSelection } from '../logic'
import DateRangePicker from './DateRangePicker.vue'

/** 筛选条：日期、模型、提问范围（分组 + 标签 + 具体提问）。 */
const props = defineProps<{
  filters: InsightsFilters
  prompts: OptionSource
  groups: OptionSource
  engines: OptionSource
  tags: OptionSource
  timeZone?: string
}>()
const emit = defineEmits<{ 'update:filters': [value: InsightsFilters] }>()

type ListKey = 'promptIds' | 'groupIds' | 'engines' | 'tags'
function update(key: ListKey, value: string[]) {
  emit('update:filters', { ...props.filters, [key]: value })
}
function setRange(range: RangeSelection) {
  emit('update:filters', { ...props.filters, range })
}
</script>

<template>
  <div class="flex flex-wrap items-center gap-2">
    <DateRangePicker :model-value="filters.range" :time-zone="timeZone" @update:model-value="setRange" />
    <ModelFilter
      :source="engines"
      :selected="filters.engines"
      @update:selected="update('engines', $event)"
    />
    <PromptScopeFilter
      :group-options="groups"
      :tag-options="tags"
      :prompt-options="prompts"
      :group-ids="filters.groupIds"
      :tags="filters.tags"
      :prompt-ids="filters.promptIds"
      @update:group-ids="update('groupIds', $event)"
      @update:tags="update('tags', $event)"
      @update:prompt-ids="update('promptIds', $event)"
    />
    <slot name="actions" />
  </div>
</template>
