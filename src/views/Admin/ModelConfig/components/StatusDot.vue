<script setup lang="ts">
import type { TagTone } from '@/components/common/tag'

/** 列表里的状态点：颜色与 tagClass 同一色系，文字只给读屏。 */
defineProps<{ tone: TagTone; label: string }>()
const colors: Record<TagTone, string> = {
  good: 'bg-emerald-600',
  warn: 'bg-amber-500',
  bad: 'bg-rose-600',
  primary: 'bg-primary',
  neutral: 'bg-muted-foreground/35',
}
</script>

<template>
  <span class="inline-flex size-2 shrink-0 rounded-full" :class="colors[tone]" :title="label"
    ><span class="sr-only">{{ label }}</span></span
  >
</template>
