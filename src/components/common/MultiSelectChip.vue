<script setup lang="ts">
import { computed, type Component } from 'vue'
import { ChevronDown } from 'lucide-vue-next'
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import type { OptionSource } from '@/composables/analyticsOptions'
import { filterChipClass } from './filterChip'

/** 筛选条的多选下拉：未选显示「全部」文案，选项加载中/失败时禁用。 */
const props = defineProps<{
  icon: Component
  /** 未选择时的触发文案，也是菜单标题。 */
  allLabel: string
  source: OptionSource
  selected: string[]
  /** 覆盖已选时的触发文案。 */
  selectedLabel?: string
  contentClass?: string
}>()
const emit = defineEmits<{ 'update:selected': [value: string[]] }>()

function toggle(value: string, checked: boolean) {
  emit(
    'update:selected',
    checked ? [...new Set([...props.selected, value])] : props.selected.filter((v) => v !== value),
  )
}
const summary = computed(() => {
  if (!props.selected.length) return props.allLabel
  if (props.selectedLabel) return props.selectedLabel
  const labels = props.selected.map(
    (value) => props.source.data?.find((o) => o.value === value)?.label ?? value,
  )
  return labels.length === 1 ? labels[0] : `${labels[0]} 等 ${labels.length} 项`
})
</script>

<template>
  <DropdownMenu>
    <DropdownMenuTrigger as-child>
      <button
        type="button"
        :class="filterChipClass(selected.length > 0)"
        :disabled="source.loading || !!source.error"
        :title="source.error ? `选项加载失败：${source.error}` : undefined"
      >
        <component :is="icon" class="size-3.5" aria-hidden="true" />
        <span class="max-w-40 truncate">{{ summary }}</span>
        <ChevronDown class="size-3.5 opacity-60" aria-hidden="true" />
      </button>
    </DropdownMenuTrigger>
    <DropdownMenuContent align="start" :class="contentClass ?? 'max-h-80 w-56 overflow-y-auto'">
      <DropdownMenuLabel class="flex items-center justify-between text-xs text-muted-foreground">
        <span>{{ allLabel }}</span>
        <button
          v-if="selected.length"
          type="button"
          class="text-primary hover:underline"
          @click="emit('update:selected', [])"
        >
          清除
        </button>
      </DropdownMenuLabel>
      <DropdownMenuSeparator />
      <DropdownMenuItem v-if="!source.data?.length" disabled>暂无可选项</DropdownMenuItem>
      <DropdownMenuCheckboxItem
        v-for="option in source.data"
        :key="option.value"
        :model-value="selected.includes(option.value)"
        :title="option.label"
        @update:model-value="(checked: boolean) => toggle(option.value, checked)"
        @select.prevent
      >
        <span class="truncate">{{ option.label }}</span>
      </DropdownMenuCheckboxItem>
    </DropdownMenuContent>
  </DropdownMenu>
</template>
