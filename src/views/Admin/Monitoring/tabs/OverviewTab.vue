<script setup lang="ts">
import { computed } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { RefreshCw } from 'lucide-vue-next'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { cn } from '@/lib/utils'
import type { MonitoringWindow } from '@/api/adminMonitoring'
import FailureReasons from '../components/FailureReasons.vue'
import PlatformGroupTable from '../components/PlatformGroupTable.vue'
import {
  count,
  EMPTY_RUN_FILTERS,
  formatAge,
  formatRate,
  formatTime,
  mergePlatforms,
  runFiltersToQuery,
  systemFromQuery,
  WINDOW_OPTIONS,
  windowFromQuery,
  type RunFilters,
} from '../logic'
import { useOverview } from '../useOverview'

const route = useRoute()
const router = useRouter()
const windowValue = computed(() => windowFromQuery(route.query))
const includeSystem = computed(() => systemFromQuery(route.query))
const overview = useOverview({
  window: () => windowValue.value,
  includeSystemTenants: () => includeSystem.value,
})
const { live, window: summary } = overview

function setWindow(value: MonitoringWindow) {
  const query = { ...route.query }
  if (value === 'today') delete query.window
  else query.window = value
  void router.replace({ query })
}

const rows = computed(() => mergePlatforms(live.value?.platforms, summary.value?.platforms))
/** 「最早排队」按实时数据的计算时间算，不另起时钟。 */
const now = computed(() => {
  const time = live.value ? Date.parse(live.value.asOf) : NaN
  return Number.isFinite(time) ? time : Date.now()
})
const liveCards = computed(() => {
  const value = live.value
  return [
    { label: '排队中', value: value ? count(value.queued) : null },
    { label: '执行中', value: value ? count(value.running) : null },
    { label: '规则解析中', value: value ? count(value.analyzingMentions) : null },
    { label: '口碑判定中', value: value ? count(value.analyzingReputation) : null },
    { label: '进行中的轮次', value: value ? count(value.activeRuns) : null },
    { label: '涉及的租户', value: value ? count(value.activeTenants) : null },
  ]
})
const windowCards = computed(() => {
  const value = summary.value
  return [
    { label: '已完成', text: value ? count(value.completed).toLocaleString('zh-CN') : '—' },
    { label: '失败', text: value ? count(value.failed).toLocaleString('zh-CN') : '—' },
    { label: '未采集', text: value ? count(value.notCollected).toLocaleString('zh-CN') : '—' },
    {
      label: '成功率',
      text: value ? formatRate(value.successRate) : '—',
      hint: '已完成 ÷（已完成 + 失败 + 未采集）',
    },
  ]
})
const forbidden = computed(
  () => overview.stopped.value && (overview.failure.value as { status?: number })?.status === 403,
)

/** 跳到轮次页：不限进行中 / 已结束，带上点选的条件。 */
function openRuns(filters: Partial<RunFilters>) {
  void router.push({
    name: 'AdminMonitoringRuns',
    query: {
      ...runFiltersToQuery({ ...EMPTY_RUN_FILTERS, state: 'all', ...filters }),
      ...(includeSystem.value ? { system: '1' } : {}),
    },
  })
}
</script>

<template>
  <div class="space-y-5">
    <div
      v-if="forbidden"
      role="alert"
      class="flex flex-wrap items-center justify-between gap-2 rounded-xl border bg-card p-5 text-sm"
    >
      当前账号没有系统管理员权限。<Button variant="outline" @click="overview.refresh">重试</Button>
    </div>

    <!-- 实时 -->
    <section aria-labelledby="live-heading" class="space-y-3">
      <header class="flex flex-wrap items-baseline justify-between gap-2">
        <h3 id="live-heading" class="text-base font-semibold">此刻</h3>
        <p class="text-xs text-muted-foreground tabular-nums" role="status">
          <template v-if="overview.stopped.value">已停止自动刷新，请手动刷新</template>
          <template v-else-if="overview.liveError.value">
            刷新失败（{{ overview.liveError.value }}），稍后重试
          </template>
          <template v-else-if="live">更新于 {{ formatTime(live.asOf) }}</template>
        </p>
      </header>
      <div
        class="grid grid-cols-2 gap-y-4 rounded-xl border bg-card py-4 sm:grid-cols-4 xl:grid-cols-7 xl:divide-x"
      >
        <div v-for="card in liveCards" :key="card.label" class="px-5">
          <p class="text-xs text-muted-foreground">{{ card.label }}</p>
          <div class="mt-1 text-xl font-semibold tabular-nums">
            <Skeleton v-if="card.value === null && overview.loadingWindow.value" class="h-7 w-14" />
            <template v-else>{{
              card.value === null ? '—' : card.value.toLocaleString('zh-CN')
            }}</template>
          </div>
        </div>
        <div
          class="px-5"
          :title="live?.oldestQueuedAt ? formatTime(live.oldestQueuedAt) : undefined"
        >
          <p class="text-xs text-muted-foreground">最早排队</p>
          <p class="mt-1 text-xl font-semibold whitespace-nowrap tabular-nums">
            {{ live ? formatAge(live.oldestQueuedAt, now) : '—' }}
          </p>
        </div>
      </div>
    </section>

    <!-- 窗口 -->
    <section aria-labelledby="window-heading" class="space-y-3">
      <header class="flex flex-wrap items-center gap-3">
        <h3 id="window-heading" class="text-base font-semibold">时间窗口</h3>
        <div role="radiogroup" aria-label="统计窗口" class="inline-flex rounded-lg border p-0.5">
          <button
            v-for="option in WINDOW_OPTIONS"
            :key="option.value"
            type="button"
            role="radio"
            :aria-checked="windowValue === option.value"
            :class="
              cn(
                'rounded-md px-3 py-1 text-sm text-muted-foreground transition-colors hover:text-foreground',
                windowValue === option.value && 'bg-primary-soft font-medium text-primary',
              )
            "
            @click="setWindow(option.value)"
          >
            {{ option.label }}
          </button>
        </div>
        <span
          v-if="summary"
          class="text-xs text-muted-foreground tabular-nums"
          :title="`更新于 ${formatTime(summary.asOf)}`"
        >
          {{ formatTime(summary.from) }} – {{ formatTime(summary.to) }}
        </span>
        <Button
          class="ml-auto"
          variant="outline"
          size="sm"
          :disabled="overview.loadingWindow.value"
          @click="overview.refresh"
        >
          <RefreshCw :class="{ 'animate-spin': overview.loadingWindow.value }" />刷新
        </Button>
      </header>
      <div
        v-if="overview.windowError.value && !forbidden"
        role="alert"
        class="flex flex-wrap items-center justify-between gap-2 rounded-xl border bg-card px-4 py-3 text-sm"
      >
        <span>加载失败：{{ overview.windowError.value }}</span>
        <Button variant="outline" size="sm" @click="overview.refresh">重试</Button>
      </div>
      <div
        class="grid grid-cols-2 gap-y-4 rounded-xl border bg-card py-4 md:grid-cols-4 md:divide-x"
      >
        <div v-for="card in windowCards" :key="card.label" class="px-5" :title="card.hint">
          <p class="text-xs text-muted-foreground">{{ card.label }}</p>
          <div class="mt-1 text-xl font-semibold tabular-nums">
            <Skeleton v-if="!summary && overview.loadingWindow.value" class="h-7 w-16" />
            <template v-else>{{ card.text }}</template>
          </div>
        </div>
      </div>
      <PlatformGroupTable
        :rows="rows"
        :now="now"
        :live-loaded="!!live"
        :window-loaded="!!summary"
        :loading="overview.loadingWindow.value"
        @runs="openRuns"
      />
    </section>

    <section aria-labelledby="reasons-heading" class="space-y-3">
      <h3 id="reasons-heading" class="text-base font-semibold">失败原因前 10</h3>
      <Skeleton v-if="!summary && overview.loadingWindow.value" class="h-24 w-full" />
      <FailureReasons
        v-else-if="summary"
        :reasons="summary.failureReasons"
        @provider="(provider) => openRuns({ provider })"
      />
      <p v-else class="text-sm text-muted-foreground">尚未加载。</p>
    </section>
  </div>
</template>
