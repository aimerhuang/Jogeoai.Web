<script setup lang="ts">
import { formatUsage, type BreakdownRow } from '../logic'

/** 用量明细：按类型降序，积分与占比、「n 篇 · 约 x 积分/篇」、占比条；标题右侧「共 N 积分」。 */
defineProps<{ rows: BreakdownRow[]; total: number }>()
</script>

<template>
  <section class="flex h-full flex-col rounded-xl border bg-card px-4 py-4" aria-label="用量明细">
    <div class="flex items-center justify-between gap-2">
      <h3 class="text-sm font-semibold">用量明细</h3>
      <span class="text-xs tabular-nums text-muted-foreground"
        >共 {{ formatUsage(total) }} 积分</span
      >
    </div>
    <p v-if="!rows.length" class="mt-6 text-center text-sm text-muted-foreground">
      所选区间没有积分消耗
    </p>
    <ul v-else class="mt-3 space-y-4">
      <li v-for="row in rows" :key="row.type">
        <div class="flex items-baseline justify-between gap-2 text-sm">
          <span class="font-medium">{{ row.label }}</span>
          <span class="tabular-nums text-muted-foreground">
            {{ formatUsage(row.credits) }} ({{ Math.round(row.share) }}%)
          </span>
        </div>
        <p class="mt-0.5 text-xs tabular-nums text-muted-foreground">{{ row.detail }}</p>
        <div class="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-muted" aria-hidden="true">
          <div
            class="h-full rounded-full"
            :style="{ width: `${Math.min(100, Math.max(0, row.share))}%`, background: row.color }"
          />
        </div>
      </li>
    </ul>
  </section>
</template>
