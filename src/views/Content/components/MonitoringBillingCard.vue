<script setup lang="ts">
import { computed } from 'vue'
import { CircleAlert, Coins, RefreshCw } from 'lucide-vue-next'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { formatNumber } from '@/utils/format'
import { billingStatusMeta } from '../logic'
import type { useMonitoringBilling } from '../useMonitoringBilling'

/** 右栏「追踪计费」：单价、可计费链接数、下一轮预计、可用积分、今日轮次状态；金额全部来自接口。 */
const props = defineProps<{ billing: ReturnType<typeof useMonitoringBilling> }>()

const data = computed(() => props.billing.data.value)
const state = computed(() => props.billing.state.value)
const today = computed(() => props.billing.today.value)
const statusMeta = computed(() => billingStatusMeta(props.billing.todayStatus.value))
const skipped = computed(() => today.value?.status === 'skipped')
const credits = (value: unknown) => formatNumber(value, 2)
</script>

<template>
  <section
    v-if="billing.visible.value"
    class="rounded-xl border bg-card p-4"
    aria-labelledby="monitoring-billing-title"
  >
    <header class="mb-2 flex items-start gap-2">
      <div class="min-w-0 flex-1">
        <h2
          id="monitoring-billing-title"
          class="flex items-center gap-1.5 text-sm font-semibold whitespace-nowrap"
        >
          <Coins class="size-4 text-primary" aria-hidden="true" />
          追踪计费
        </h2>
        <p class="mt-1 text-xs text-muted-foreground">
          追踪中的链接按品牌本地自然日计费，开轮预占、次日结算
        </p>
      </div>
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label="刷新追踪计费"
        :disabled="state === 'loading'"
        @click="billing.reload"
      >
        <RefreshCw :class="{ 'animate-spin': state === 'loading' }" />
      </Button>
    </header>

    <div v-if="state === 'loading'" class="space-y-2" aria-busy="true">
      <Skeleton v-for="n in 3" :key="n" class="h-8 w-full rounded-lg" />
    </div>
    <p
      v-else-if="state === 'legacy'"
      class="rounded-lg border border-dashed px-3 py-4 text-center text-xs text-muted-foreground"
      role="status"
    >
      API 未更新，暂无计费信息
    </p>
    <div
      v-else-if="state === 'error'"
      class="rounded-lg border border-rose-200 bg-rose-50 px-3 py-4 text-center text-xs text-rose-700"
      role="alert"
    >
      <p>{{ billing.error.value }}</p>
      <Button variant="outline" size="xs" class="mt-2" @click="billing.reload">重试</Button>
    </div>
    <template v-else-if="data">
      <dl class="grid grid-cols-2 gap-x-3 gap-y-2 text-xs">
        <div class="rounded-lg bg-muted/50 px-3 py-2">
          <dt class="text-muted-foreground">单价</dt>
          <dd class="mt-0.5 text-sm font-semibold tabular-nums">
            {{ credits(data.unitPrice) }} <span class="text-xs font-normal">积分 / 链接 / 日</span>
          </dd>
        </div>
        <div class="rounded-lg bg-muted/50 px-3 py-2">
          <dt class="text-muted-foreground">可计费链接</dt>
          <dd class="mt-0.5 text-sm font-semibold tabular-nums">
            {{ formatNumber(data.billableLinkCount) }} <span class="text-xs font-normal">条</span>
          </dd>
        </div>
        <div class="rounded-lg bg-muted/50 px-3 py-2">
          <dt class="text-muted-foreground">下一轮预计</dt>
          <dd class="mt-0.5 text-sm font-semibold tabular-nums">
            {{ credits(data.nextEstimate) }} <span class="text-xs font-normal">积分</span>
          </dd>
        </div>
        <div class="rounded-lg bg-muted/50 px-3 py-2">
          <dt class="text-muted-foreground">可用积分</dt>
          <dd class="mt-0.5 text-sm font-semibold tabular-nums">{{ credits(data.availableCredits) }}</dd>
        </div>
      </dl>

      <div class="mt-3 flex flex-wrap items-center gap-2 text-xs">
        <Tooltip>
          <TooltipTrigger as-child>
            <span
              class="inline-flex h-5 cursor-default items-center rounded-sm px-2 text-xs font-medium"
              :class="statusMeta.className"
              data-testid="billing-today-status"
            >
              {{ statusMeta.label }}
            </span>
          </TooltipTrigger>
          <TooltipContent v-if="statusMeta.hint" class="max-w-64">{{ statusMeta.hint }}</TooltipContent>
        </Tooltip>
        <span v-if="today" class="text-muted-foreground tabular-nums">
          {{ today.localDate }} · {{ formatNumber(today.linkCount) }} 条 ·
          {{ credits(today.status === 'captured' ? today.capturedCredits : today.estimatedCredits) }} 积分
        </span>
      </div>
      <p
        v-if="skipped"
        class="mt-2 flex items-start gap-1.5 rounded-md bg-amber-50 px-2.5 py-2 text-xs text-amber-800"
        role="status"
      >
        <CircleAlert class="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
        <span>{{ today?.skipMessage || '今日因积分不足未计费，次日余额充足时自动恢复' }}</span>
      </p>
    </template>
  </section>
</template>
