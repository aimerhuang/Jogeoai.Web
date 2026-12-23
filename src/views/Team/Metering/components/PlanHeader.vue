<script setup lang="ts">
import { computed } from 'vue'
import { Badge } from '@/components/ui/badge'
import { formatDateTime, type PlanStatus } from '../logic'

/** 页头：套餐名 + 状态胶囊；右侧到期时刻（团队时区）与状态词。免费体验无到期时间显示「不限」。 */
const props = defineProps<{
  planName: string
  status: PlanStatus
  expiresAt: string | null
  timeZone: string
}>()

const toneClass = computed(() => {
  switch (props.status.tone) {
    case 'expired':
      return 'border-rose-200 bg-rose-50 text-rose-700'
    case 'trial':
      return 'border-amber-200 bg-amber-50 text-amber-700'
    default:
      return 'border-emerald-200 bg-emerald-50 text-emerald-700'
  }
})
const expiresText = computed(() =>
  props.expiresAt ? formatDateTime(props.expiresAt, props.timeZone) : '不限',
)
const stateWord = computed(() => (props.status.tone === 'expired' ? '已到期' : props.status.label))
</script>

<template>
  <div class="flex flex-wrap items-center gap-3">
    <h2 class="text-xl font-semibold tracking-tight">{{ planName }}</h2>
    <Badge variant="outline" :class="toneClass">{{ status.label }}</Badge>
    <p class="ml-auto flex items-center gap-3 text-sm text-muted-foreground">
      <span>
        到期：<span class="tabular-nums text-foreground">{{ expiresText }}</span>
      </span>
      <span :class="status.tone === 'expired' ? 'text-rose-700' : ''">{{ stateWord }}</span>
    </p>
  </div>
</template>
