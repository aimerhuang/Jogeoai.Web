<script setup lang="ts">
import { computed } from 'vue'
import { RouterLink } from 'vue-router'
import { Info } from 'lucide-vue-next'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { formatUsage, type CreditProgress, type LatestText } from '../logic'

/**
 * 套餐积分卡：CTA「前往升级」→ /subscription；可用积分、重置日期、最新消耗（最近一笔 capture）、
 * 进度条「周期发放 X · 已用 Y%」（免费体验为「一次性赠送 X」）。
 */
const props = defineProps<{
  progress: CreditProgress
  /** 团队时区的重置日期 yyyy-MM-dd；无周期为 null。 */
  resetDay: string | null
  latest: LatestText | null
  latestLoading: boolean
  low: boolean
}>()
const percent = computed(() => Math.round(props.progress.ratio * 100))
const barClass = computed(() =>
  props.progress.ratio >= 1
    ? 'bg-rose-500'
    : props.progress.ratio >= 0.8
      ? 'bg-amber-500'
      : 'bg-primary',
)
</script>

<template>
  <section
    class="relative flex flex-col rounded-xl border bg-card px-5 pb-4 pt-5"
    aria-label="套餐积分"
  >
    <RouterLink
      to="/subscription"
      class="absolute left-1/2 top-3 -translate-x-1/2 rounded-sm border border-amber-200 bg-amber-50 px-3 py-0.5 text-xs font-medium text-amber-700 transition-colors hover:bg-amber-100"
    >
      前往升级
    </RouterLink>

    <div class="mt-5 flex items-start justify-between gap-3">
      <h3 class="flex items-center gap-1 text-base font-semibold">
        套餐积分
        <Tooltip>
          <TooltipTrigger as-child>
            <Info class="size-3.5 text-muted-foreground" aria-hidden="true" />
          </TooltipTrigger>
          <TooltipContent class="max-w-64">
            可用积分来自订阅信息；最新消耗为最近一笔结算，不受下方筛选区间限制。
          </TooltipContent>
        </Tooltip>
      </h3>
      <p v-if="resetDay" class="text-xs tabular-nums text-muted-foreground">{{ resetDay }} 重置</p>
    </div>

    <div class="mt-3 flex items-end justify-between gap-4">
      <div>
        <p class="text-xs text-muted-foreground">可用积分</p>
        <p class="mt-1 text-figure font-semibold tabular-nums tracking-tight">
          {{ formatUsage(progress.available) }}
        </p>
        <p v-if="low" class="mt-1 text-xs text-rose-700">余额偏低</p>
      </div>
      <div class="text-right">
        <p class="text-xs text-muted-foreground">最新消耗</p>
        <template v-if="latest">
          <p class="mt-1 text-xl font-semibold tabular-nums text-rose-700">{{ latest.amount }}</p>
          <p class="text-xs text-muted-foreground">{{ latest.caption }}</p>
        </template>
        <p v-else-if="latestLoading" class="mt-1 text-sm text-muted-foreground">加载中…</p>
        <p v-else class="mt-1 text-sm text-muted-foreground">暂无消耗</p>
      </div>
    </div>

    <div
      class="mt-4 h-1.5 w-full overflow-hidden rounded-full bg-muted"
      role="progressbar"
      :aria-valuenow="percent"
      aria-valuemin="0"
      aria-valuemax="100"
    >
      <div
        class="h-full rounded-full transition-[width] duration-500"
        :class="barClass"
        :style="{ width: `${percent}%` }"
      />
    </div>
    <p class="mt-2 text-xs tabular-nums text-muted-foreground">{{ progress.caption }}</p>
  </section>
</template>
