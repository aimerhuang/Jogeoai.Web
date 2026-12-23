<script setup lang="ts">
import { Checkbox } from '@/components/ui/checkbox'
defineProps<{ text: string; selected: boolean; disabled?: boolean }>()
const emit = defineEmits<{ toggle: [] }>()
</script>

<template>
  <div
    class="group flex w-full items-center gap-3 rounded-xl border bg-card pr-3 text-sm transition-colors"
    :class="selected ? 'border-primary bg-primary-soft/60' : 'hover:border-foreground/20'"
  >
    <button
      type="button"
      class="flex min-w-0 flex-1 items-center gap-3 px-4 py-3.5 text-left outline-none focus-visible:rounded-xl focus-visible:ring-2 focus-visible:ring-primary/40 disabled:cursor-not-allowed disabled:opacity-60"
      :aria-pressed="selected"
      :disabled="disabled"
      @click="emit('toggle')"
    >
      <!-- 复选框只做视觉指示：渲染为 span，避免 button 内嵌 button；状态由外层按钮的 aria-pressed 表达。 -->
      <Checkbox
        as="span"
        :model-value="selected"
        tabindex="-1"
        class="pointer-events-none size-[18px] rounded-[5px]"
        aria-hidden="true"
      />
      <span class="flex-1 leading-snug">{{ text }}</span>
    </button>
    <slot name="extra" />
  </div>
</template>
