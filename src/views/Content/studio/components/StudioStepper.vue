<script setup lang="ts">
import { cn } from '@/lib/utils'

/**
 * 两步步骤条：1 创作准备 → 2 写作与编辑，样式与内容列表的分段筛选一致。
 * 可点击的步骤由父组件决定（第 2 步需要已有任务）。
 */
const props = defineProps<{ step: 1 | 2; canOpenStep2: boolean }>()
const emit = defineEmits<{ select: [step: 1 | 2] }>()

const STEPS = [
  { value: 1 as const, label: '创作准备' },
  { value: 2 as const, label: '写作与编辑' },
]

function clickable(value: 1 | 2) {
  return value !== props.step && (value === 1 || props.canOpenStep2)
}
</script>

<template>
  <ol class="inline-flex items-center gap-0.5 rounded-lg bg-muted p-0.5" aria-label="创作步骤">
    <li v-for="item in STEPS" :key="item.value">
      <button
        type="button"
        :disabled="!clickable(item.value)"
        :aria-current="item.value === step ? 'step' : undefined"
        :class="
          cn(
            'inline-flex h-7 items-center gap-1.5 rounded-md px-2.5 text-xs whitespace-nowrap transition-colors focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none',
            item.value === step
              ? 'bg-card font-medium text-primary ring-1 ring-border'
              : 'text-muted-foreground',
            clickable(item.value) ? 'hover:text-foreground' : 'cursor-default',
            item.value !== step && !clickable(item.value) && 'opacity-60',
          )
        "
        @click="clickable(item.value) && emit('select', item.value)"
      >
        <span class="tabular-nums">{{ item.value }}</span>
        {{ item.label }}
      </button>
    </li>
  </ol>
</template>
