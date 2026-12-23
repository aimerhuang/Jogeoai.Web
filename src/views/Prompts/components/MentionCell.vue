<script setup lang="ts">
import { formatRate } from '../logic'

defineProps<{
  rate: number | null
  /** 指标尚未就绪（分组未加载完或分析请求中）时显示占位。 */
  pending?: boolean
  emphasis?: boolean
  /** 分母为零时的说明。 */
  hint?: string
}>()
</script>

<template>
  <span v-if="pending" class="text-muted-foreground">…</span>
  <span
    v-else
    class="tabular-nums"
    :class="[emphasis ? 'font-semibold' : 'font-medium', rate === null && 'text-muted-foreground']"
    :title="rate === null ? hint : undefined"
  >
    {{ formatRate(rate) }}
  </span>
</template>
