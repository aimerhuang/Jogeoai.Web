<script setup lang="ts">
import { ChevronRight } from 'lucide-vue-next'
import { formatUsage, type BreakdownRow } from '../logic'

/**
 * 用量明细：每个类型一行、按积分降序，含积分与占比、「n 篇 · 约 x 积分/篇」、占比条；
 * 「AI 回答采集」可展开各平台的积分与次数；标题右侧「共 N 积分」。
 */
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
        <details v-if="row.platforms.length" class="group mt-1.5 text-xs">
          <summary
            class="flex w-fit cursor-pointer list-none items-center gap-1 rounded-sm text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50 [&::-webkit-details-marker]:hidden"
          >
            <ChevronRight
              class="size-3.5 transition-transform group-open:rotate-90"
              aria-hidden="true"
            />
            按平台查看
          </summary>
          <ul class="mt-1.5 space-y-1 tabular-nums" :aria-label="`${row.label}按平台`">
            <li
              v-for="platform in row.platforms"
              :key="platform.platformKey"
              class="flex justify-between gap-2"
            >
              <span class="min-w-0 truncate" :title="platform.label">{{ platform.label }}</span>
              <span class="shrink-0 text-muted-foreground">
                {{ formatUsage(platform.credits) }} 积分 · {{ platform.detail }}
              </span>
            </li>
          </ul>
        </details>
      </li>
    </ul>
  </section>
</template>
