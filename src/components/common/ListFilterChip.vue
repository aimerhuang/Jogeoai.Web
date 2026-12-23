<script setup lang="ts" generic="T extends string">
import { computed, type Component } from 'vue'
import { Check, ChevronDown } from 'lucide-vue-next'
import { filterChipClass } from '@/components/common/filterChip'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'

/** 筛选条的单选下拉；第一个选项为默认值（未激活态）。 */
const props = defineProps<{
  icon: Component
  /** 菜单标题，同时作为无障碍名称前缀。 */
  title: string
  options: { value: T; label: string }[]
  modelValue: T
  /** 默认值；与 modelValue 不同时显示激活态。 */
  defaultValue: T
  disabled?: boolean
  /** 禁用原因（如选项加载失败）。 */
  hint?: string
  /** 菜单相对按钮的对齐方式，默认右对齐。 */
  align?: 'start' | 'end'
}>()
const emit = defineEmits<{ 'update:modelValue': [value: T] }>()

const current = computed(
  () => props.options.find((option) => option.value === props.modelValue)?.label ?? props.title,
)
</script>

<template>
  <DropdownMenu>
    <DropdownMenuTrigger as-child>
      <button
        type="button"
        :class="filterChipClass(modelValue !== defaultValue)"
        :disabled="disabled"
        :title="hint"
        :aria-label="`${title}：${current}`"
      >
        <component :is="icon" class="size-3.5" aria-hidden="true" />
        <span class="max-w-36 truncate">{{ current }}</span>
        <ChevronDown class="size-3.5 opacity-60" aria-hidden="true" />
      </button>
    </DropdownMenuTrigger>
    <DropdownMenuContent :align="align ?? 'end'" class="max-h-80 w-48 overflow-y-auto">
      <DropdownMenuLabel class="text-xs text-muted-foreground">{{ title }}</DropdownMenuLabel>
      <DropdownMenuSeparator />
      <DropdownMenuItem
        v-for="option in options"
        :key="option.value"
        @select="emit('update:modelValue', option.value)"
      >
        <span class="flex-1 truncate">{{ option.label }}</span>
        <Check v-if="option.value === modelValue" class="size-4 text-primary" aria-hidden="true" />
      </DropdownMenuItem>
    </DropdownMenuContent>
  </DropdownMenu>
</template>
