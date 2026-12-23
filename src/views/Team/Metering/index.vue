<script setup lang="ts">
import { computed } from 'vue'
import { Download, Info, Lock, RefreshCw } from 'lucide-vue-next'
import { Button } from '@/components/ui/button'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import PlanHeader from './components/PlanHeader.vue'
import CreditCard from './components/CreditCard.vue'
import MonitoringCard from './components/MonitoringCard.vue'
import QuotaCard from './components/QuotaCard.vue'
import UpgradeBanner from './components/UpgradeBanner.vue'
import UsageChart from './components/UsageChart.vue'
import UsageBreakdown from './components/UsageBreakdown.vue'
import { formatUsage, type PeriodPreset, type TypeFilter } from './logic'
import { useMetering } from './useMetering'

const page = useMetering()
const {
  store,
  timeZone,
  restricted,
  current,
  status,
  next,
  unlock,
  quotas,
  progress,
  low,
  resetDay,
  summary,
  enabledEngines,
  hasPeriod,
  preset,
  window: usageWindow,
  typeFilter,
  chips,
  usage,
  view,
  series,
  stats,
  rows,
  latest,
} = page

const RESTRICTED_TEXT = '当前角色无法查看积分明细'
const initialLoading = computed(() => store.loading && !current.value)
const presetModel = computed({
  get: () => (hasPeriod.value ? preset.value : 'last30'),
  set: (value: string) => page.setPreset(value as PeriodPreset),
})
const rangeText = computed(() =>
  view.value
    ? `${view.value.from} – ${view.value.to}`
    : usageWindow.value
      ? `${usageWindow.value.from} – ${usageWindow.value.to}`
      : '—',
)
function selectChip(value: TypeFilter) {
  page.setTypeFilter(value)
}
</script>

<template>
  <div class="mx-auto max-w-[1400px] space-y-5">
    <!-- 页头：套餐名 + 状态 + 到期 -->
    <div class="flex flex-wrap items-center gap-3">
      <div class="min-w-0 flex-1">
        <Skeleton v-if="initialLoading" class="h-8 w-56" />
        <PlanHeader
          v-else-if="current && status"
          :plan-name="current.plan.name"
          :status="status"
          :expires-at="current.expiresAt"
          :time-zone="timeZone"
        />
        <h2 v-else class="text-xl font-semibold tracking-tight">计量中心</h2>
      </div>
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label="刷新"
        :disabled="store.loading"
        @click="page.reload"
      >
        <RefreshCw :class="{ 'animate-spin': store.loading }" />
      </Button>
    </div>

    <div
      v-if="store.error"
      class="flex items-center justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700"
      role="alert"
    >
      <span>{{ store.error }}</span>
      <Button variant="outline" size="sm" @click="page.reload">重试</Button>
    </div>

    <!-- 顶部一行：积分卡 + 监控卡 + 2x2 配额卡 -->
    <template v-if="initialLoading">
      <div class="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_minmax(0,1.15fr)]">
        <Skeleton class="h-56 rounded-xl" />
        <Skeleton class="h-56 rounded-xl" />
        <div class="grid grid-cols-2 gap-4">
          <Skeleton v-for="n in 4" :key="n" class="h-24 rounded-xl" />
        </div>
      </div>
      <Skeleton class="h-14 rounded-xl" />
    </template>

    <template v-else-if="current && progress">
      <div class="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_minmax(0,1.15fr)]">
        <CreditCard
          v-if="!restricted"
          :progress="progress"
          :reset-day="resetDay"
          :latest="latest"
          :latest-loading="usage.loading.value"
          :low="low"
        />
        <section
          v-else
          class="flex flex-col items-center justify-center gap-2 rounded-xl border border-dashed bg-card px-5 py-8 text-center"
          aria-label="套餐积分"
        >
          <Lock class="size-5 text-muted-foreground" aria-hidden="true" />
          <p class="text-sm font-medium">{{ RESTRICTED_TEXT }}</p>
          <p class="text-xs text-muted-foreground">
            套餐状态与配额仍可查看；如需积分信息请联系团队管理员。
          </p>
        </section>

        <MonitoringCard
          :engines="enabledEngines"
          :unlock="next ? unlock : 0"
          :loading="summary.loading.value"
          :error="summary.error.value"
          @retry="summary.reload"
        />

        <div class="grid grid-cols-2 gap-4">
          <QuotaCard v-for="card in quotas" :key="card.key" :card="card" />
        </div>
      </div>

      <UpgradeBanner v-if="next" :next="next" :current-name="current.plan.name" :unlock="unlock" />

      <!-- 积分用量 -->
      <section class="space-y-4" aria-label="积分用量">
        <div class="flex flex-wrap items-start gap-3">
          <div class="min-w-60 flex-1">
            <h3 class="flex items-center gap-1.5 whitespace-nowrap text-base font-semibold">
              积分用量
              <Tooltip>
                <TooltipTrigger as-child>
                  <Info class="size-4 text-muted-foreground" aria-hidden="true" />
                </TooltipTrigger>
                <TooltipContent class="max-w-72">
                  只统计已结算（capture）的积分；预占与释放不计入。自然日按团队时区
                  {{ timeZone }} 切分。
                </TooltipContent>
              </Tooltip>
            </h3>
            <p class="mt-1 text-sm text-muted-foreground">按自然日和操作类型查看积分消耗变化</p>
          </div>
          <div v-if="!restricted" class="flex items-center gap-2">
            <Select v-model="presetModel">
              <SelectTrigger size="sm" class="h-8 w-[132px]" aria-label="统计周期">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="period" :disabled="!hasPeriod">当前周期</SelectItem>
                <SelectItem value="last30">近 30 天</SelectItem>
              </SelectContent>
            </Select>
            <Tooltip>
              <TooltipTrigger as-child>
                <span class="inline-flex shrink-0">
                  <Button variant="ghost" size="icon-sm" disabled aria-label="导出（即将上线）">
                    <Download />
                  </Button>
                </span>
              </TooltipTrigger>
              <TooltipContent>即将上线</TooltipContent>
            </Tooltip>
          </div>
        </div>

        <div
          v-if="restricted"
          class="flex flex-col items-center justify-center gap-2 rounded-xl border border-dashed bg-card px-5 py-12 text-center"
        >
          <Lock class="size-5 text-muted-foreground" aria-hidden="true" />
          <p class="text-sm font-medium">{{ RESTRICTED_TEXT }}</p>
        </div>

        <template v-else>
          <div
            v-if="usage.error.value"
            class="flex items-center justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700"
            role="alert"
          >
            <span>{{ usage.error.value }}</span>
            <Button variant="outline" size="sm" @click="usage.reload">重试</Button>
          </div>

          <template v-else>
            <div class="flex flex-wrap gap-2" role="tablist" aria-label="操作类型">
              <button
                v-for="chip in chips"
                :key="chip.value"
                type="button"
                role="tab"
                class="rounded-md border px-3 py-1 text-sm transition-colors"
                :class="
                  typeFilter === chip.value
                    ? 'border-primary bg-primary text-primary-foreground'
                    : 'border-border bg-card text-foreground hover:bg-muted'
                "
                :aria-selected="typeFilter === chip.value"
                :disabled="usage.loading.value && !view"
                @click="selectChip(chip.value)"
              >
                {{ chip.label }}
              </button>
            </div>

            <template v-if="usage.loading.value && !view">
              <div class="grid grid-cols-1 gap-4 md:grid-cols-2">
                <Skeleton class="h-20 rounded-xl" />
                <Skeleton class="h-20 rounded-xl" />
              </div>
              <div class="grid grid-cols-1 gap-4 lg:grid-cols-3">
                <Skeleton class="h-80 rounded-xl lg:col-span-2" />
                <Skeleton class="h-80 rounded-xl" />
              </div>
            </template>

            <template v-else-if="view">
              <div class="grid grid-cols-1 gap-4 md:grid-cols-2">
                <div class="rounded-xl bg-primary-soft/60 px-4 py-3">
                  <p class="text-xs text-muted-foreground">筛选区间消耗</p>
                  <p class="mt-1 text-xl font-semibold tabular-nums text-primary">
                    {{ formatUsage(stats.total) }}
                  </p>
                  <p class="text-xs tabular-nums text-muted-foreground">{{ rangeText }}</p>
                </div>
                <div class="rounded-xl bg-muted/50 px-4 py-3">
                  <p class="text-xs text-muted-foreground">日均消耗</p>
                  <p class="mt-1 text-xl font-semibold tabular-nums">
                    {{ stats.average === null ? '—' : formatUsage(stats.average) }}
                  </p>
                  <p class="text-xs tabular-nums text-muted-foreground">
                    基于 {{ stats.activeDays }} 个活跃日
                  </p>
                </div>
              </div>

              <div class="grid grid-cols-1 gap-4 lg:grid-cols-3">
                <div class="rounded-xl border bg-card p-4 lg:col-span-2">
                  <h4 class="mb-2 text-sm font-semibold">积分用量堆叠图</h4>
                  <UsageChart :dates="series.dates" :series="series.series" />
                </div>
                <UsageBreakdown :rows="rows" :total="stats.total" />
              </div>
            </template>
          </template>
        </template>
      </section>
    </template>

    <p v-else-if="!store.error" class="text-sm text-muted-foreground">订阅信息暂不可用。</p>
  </div>
</template>
