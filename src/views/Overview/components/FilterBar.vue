<script setup lang="ts">
import { computed } from 'vue'
import { Calendar, Check, ChevronDown, Swords } from 'lucide-vue-next'
import ModelFilter from '@/components/common/ModelFilter.vue'
import MultiSelectChip from '@/components/common/MultiSelectChip.vue'
import PromptScopeFilter from '@/components/common/PromptScopeFilter.vue'
import { filterChipClass } from '@/components/common/filterChip'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import type { OptionSource } from '@/composables/analyticsOptions'
import { PRESETS, type Filters, type Preset } from '../logic'

/**
 * 筛选条：时间、模型、提问范围（分组 + 标签）、竞品。
 * 未传入分组与标签选项时不渲染提问范围，未传入竞品选项时不渲染竞品（引用来源页只用时间与模型）。
 */
const props = defineProps<{
  filters: Filters
  engines: OptionSource
  groups?: OptionSource
  competitors?: OptionSource
  tags?: OptionSource
}>()
const emit = defineEmits<{ 'update:filters': [value: Filters] }>()

const presetLabel = computed(
  () => PRESETS.find((item) => item.value === props.filters.preset)?.label,
)
function setPreset(preset: Preset) {
  emit('update:filters', { ...props.filters, preset })
}
type ListKey = 'engines' | 'groupIds' | 'competitorIds' | 'tags'
function update(key: ListKey, value: string[]) {
  emit('update:filters', { ...props.filters, [key]: value })
}
</script>

<template>
  <div class="flex flex-wrap items-center gap-2">
    <DropdownMenu>
      <DropdownMenuTrigger as-child>
        <button type="button" :class="filterChipClass(true)">
          <Calendar class="size-3.5" aria-hidden="true" />
          <span>{{ presetLabel }}</span>
          <ChevronDown class="size-3.5 opacity-60" aria-hidden="true" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" class="w-40">
        <DropdownMenuItem v-for="item in PRESETS" :key="item.value" @select="setPreset(item.value)">
          <span class="flex-1">{{ item.label }}</span>
          <Check
            v-if="item.value === filters.preset"
            class="size-4 text-primary"
            aria-hidden="true"
          />
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>

    <ModelFilter
      :source="engines"
      :selected="filters.engines"
      @update:selected="update('engines', $event)"
    />
    <PromptScopeFilter
      v-if="groups && tags"
      :group-options="groups"
      :tag-options="tags"
      :group-ids="filters.groupIds"
      :tags="filters.tags"
      @update:group-ids="update('groupIds', $event)"
      @update:tags="update('tags', $event)"
    />
    <MultiSelectChip
      v-if="competitors"
      :icon="Swords"
      all-label="全部竞品"
      :source="competitors"
      :selected="filters.competitorIds"
      @update:selected="update('competitorIds', $event)"
    />
  </div>
</template>
