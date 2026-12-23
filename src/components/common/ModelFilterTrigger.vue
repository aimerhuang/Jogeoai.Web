<script setup lang="ts">
import { computed } from 'vue'
import { ChevronDown, SlidersHorizontal } from 'lucide-vue-next'
import ModelMark from '@/components/common/ModelMark.vue'
import { MODEL_GROUP_SHORT_LABEL, groupOptions, type ModelGroup } from '@/utils/modelGroup'
import { filterChipClass } from './filterChip'
import { tagClass } from './tag'

/**
 * 模型筛选的触发器（多选 ModelFilter 与单选 ModelSelect 共用）：按组列出生效中模型的图标，后接文字。
 * applied 为生效中的模型（未筛选时传全部选项）。由 PopoverTrigger as-child 包裹，属性透传到按钮。
 */
const props = defineProps<{
  choices: readonly { value: string; label: string; group: ModelGroup }[]
  applied: readonly string[]
  label: string
  active: boolean
}>()

const appliedSections = computed(() =>
  groupOptions(props.choices)
    .map((section) => ({
      group: section.group,
      label: MODEL_GROUP_SHORT_LABEL[section.group],
      options: section.options.filter((option) => props.applied.includes(option.value)),
    }))
    .filter((section) => section.options.length > 0),
)
</script>

<template>
  <button type="button" :class="filterChipClass(active)">
    <SlidersHorizontal class="size-3.5 shrink-0 opacity-60" aria-hidden="true" />
    <!-- 窄屏只留文字，避免十几个图标把筛选条撑出屏幕。 -->
    <span
      v-for="section in appliedSections"
      :key="section.group"
      class="hidden items-center gap-1 sm:flex"
      aria-hidden="true"
      data-model-filter-group
    >
      <span :class="tagClass('neutral')">{{ section.label }}</span>
      <ModelMark
        v-for="option in section.options"
        :key="option.value"
        :engine="option.value"
        size="md"
        data-model-filter-mark
      />
    </span>
    <span class="max-w-40 truncate">{{ label }}</span>
    <ChevronDown class="size-3.5 shrink-0 opacity-60" aria-hidden="true" />
  </button>
</template>
