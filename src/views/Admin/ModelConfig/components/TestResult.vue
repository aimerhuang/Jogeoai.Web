<script setup lang="ts">
import { CircleCheck, CircleX } from 'lucide-vue-next'
import { formatDate } from '@/utils/format'
import type { TestResult } from '../useModelConfigPage'

defineProps<{ result: TestResult; subject?: string }>()
</script>

<template>
  <p
    role="status"
    class="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-lg border bg-muted/30 px-3 py-2 text-sm"
  >
    <component
      :is="result.ok ? CircleCheck : CircleX"
      class="size-4 shrink-0"
      :class="result.ok ? 'text-emerald-600' : 'text-rose-600'"
    />
    <strong class="font-medium">{{ result.ok ? '测试成功' : '测试失败' }}</strong>
    <span v-if="subject" class="text-muted-foreground">{{ subject }}</span>
    <span class="min-w-0 flex-1 text-muted-foreground">{{ result.summary }}</span>
    <span class="text-xs text-muted-foreground tabular-nums">{{ formatDate(result.at) }}</span>
  </p>
</template>
