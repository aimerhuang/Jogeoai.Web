<script setup lang="ts">
import { Minus, TrendingDown, TrendingUp } from 'lucide-vue-next'
import { formatDeltaPoints, type Delta } from '../logic'

defineProps<{ delta: Delta | null; pending?: boolean }>()
</script>

<template>
  <span v-if="pending" class="text-muted-foreground">…</span>
  <span
    v-else-if="delta"
    class="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-xs font-medium tabular-nums"
    :class="
      delta.flat
        ? 'bg-muted text-muted-foreground'
        : delta.improved
          ? 'bg-emerald-50 text-emerald-700'
          : 'bg-rose-50 text-rose-700'
    "
    title="较上一周期提及率变化（百分点）"
  >
    <component
      :is="delta.flat ? Minus : delta.improved ? TrendingUp : TrendingDown"
      class="size-3"
    />
    {{ formatDeltaPoints(delta) }}
  </span>
  <span v-else class="text-xs text-muted-foreground" title="本期或上期没有合格回答">—</span>
</template>
