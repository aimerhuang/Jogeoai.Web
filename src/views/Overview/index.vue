<script setup lang="ts">
import { computed, defineAsyncComponent, ref } from 'vue'
import { RefreshCw } from 'lucide-vue-next'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { prefersReducedMotion } from '@/composables/useCountUp'
import { useBrandStore } from '@/stores/brand'
import FilterBar from './components/FilterBar.vue'
import KpiCards from './components/KpiCards.vue'
import CompetitorRanking from './components/CompetitorRanking.vue'
import GroupTables from './components/GroupTables.vue'
import QualityNotice from './components/QualityNotice.vue'
import CitationRankings from './components/CitationRankings.vue'
import { kpiDelta, METRICS, metricValue, withBrandEntry, type Delta, type Metric } from './logic'
import { useDashboard, type OptionResource } from './useDashboard'

const TrendChart = defineAsyncComponent(() => import('./components/TrendChart.vue'))
const brand = useBrandStore()
const dashboard = useDashboard()
const { filters, activeMetric, sortDirection, main, engines, groups, competitors, tags } = dashboard

const current = computed(() => main.data.value?.current ?? null)
const previous = computed(() => main.data.value?.previous ?? null)
const values = computed(
  () =>
    Object.fromEntries(
      METRICS.map((m) => [m.key, metricValue(current.value?.metrics, m.key)]),
    ) as Record<Metric, number | null>,
)
const deltas = computed(
  () =>
    Object.fromEntries(
      METRICS.map((m) => [
        m.key,
        kpiDelta(
          metricValue(current.value?.metrics, m.key),
          metricValue(previous.value?.metrics, m.key),
          m.lowerIsBetter,
        ),
      ]),
    ) as Record<Metric, Delta | null>,
)
// 后端 competitors[] 不含本品牌，排行与「我的品牌：第 n 名」统一用 metrics 合成的本品牌项。
const ranking = computed(() =>
  current.value ? withBrandEntry(current.value, brand.currentBrand?.name ?? '') : [],
)
const brandEntry = computed(() => ranking.value.find((item) => item.isBrand) ?? null)
const brandValue = computed(() =>
  brandEntry.value
    ? metricValue(brandEntry.value, activeMetric.value)
    : values.value[activeMetric.value],
)
// 顶部刷新同时重新统计引用榜单：dashboard.reload() 同步清空 main.data，榜单随 current 卸载，
// 主数据返回后重新挂载并重新统计；不再额外调用榜单 reload（那一轮请求会随卸载立即被取消）。
function refresh() {
  dashboard.reload()
}
// 点击 KPI 卡切换趋势指标；趋势卡不在视口内（窄屏）时平滑滚到可见，已可见则不动。
const trendCard = ref<HTMLElement>()
function selectMetric(metric: Metric) {
  activeMetric.value = metric
  trendCard.value?.scrollIntoView({
    block: 'nearest',
    behavior: prefersReducedMotion() ? 'auto' : 'smooth',
  })
}
const source = (resource: OptionResource) => ({
  data: resource.data.value,
  loading: resource.loading.value,
  error: resource.error.value,
})
</script>

<template>
  <div class="mx-auto max-w-[1400px] space-y-5">
    <div class="flex flex-wrap items-center gap-2">
      <FilterBar
        v-model:filters="filters"
        :engines="source(engines)"
        :groups="source(groups)"
        :competitors="source(competitors)"
        :tags="source(tags)"
      />
      <Button
        variant="ghost"
        size="icon-sm"
        class="ml-auto"
        aria-label="刷新"
        :disabled="main.loading.value"
        @click="refresh"
      >
        <RefreshCw :class="{ 'animate-spin': main.loading.value }" />
      </Button>
    </div>

    <div
      v-if="main.error.value"
      class="rounded-xl border border-rose-200 bg-rose-50 px-4 py-6 text-center text-sm text-rose-700"
    >
      <p>{{ main.error.value }}</p>
      <Button variant="outline" size="sm" class="mt-3" @click="dashboard.reload">重试</Button>
    </div>

    <template v-else-if="main.loading.value && !current">
      <Skeleton class="h-32 w-full rounded-xl" />
      <div class="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <Skeleton class="h-80 rounded-xl lg:col-span-2" />
        <Skeleton class="h-80 rounded-xl" />
      </div>
      <Skeleton class="h-48 w-full rounded-xl" />
    </template>

    <template v-else-if="current">
      <QualityNotice
        :meta="current.meta"
        :quality="current.quality"
        :previous-error="main.data.value?.previousError ?? ''"
        :groups-skipped="main.data.value?.groupsSkipped ?? false"
      />
      <KpiCards
        :metrics="current.metrics"
        :previous-metrics="previous?.metrics ?? null"
        :reputation="dashboard.reputation.data.value ?? null"
        :reputation-loading="dashboard.reputation.loading.value"
        :reputation-error="dashboard.reputation.error.value"
        :active-metric="activeMetric"
        @update:active-metric="selectMetric"
      />

      <div class="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <div ref="trendCard" class="scroll-mt-4 rounded-xl border bg-card p-4 lg:col-span-2">
          <div class="mb-2 flex flex-wrap items-center gap-2">
            <h2 class="text-sm font-semibold whitespace-nowrap">品牌趋势</h2>
            <!-- 趋势与右侧竞品排行共用的指标切换。 -->
            <div
              class="ml-auto flex gap-0.5 rounded-lg bg-muted p-0.5"
              role="radiogroup"
              aria-label="趋势指标"
            >
              <button
                v-for="item in METRICS"
                :key="item.key"
                type="button"
                role="radio"
                class="rounded-md px-2.5 py-1 text-xs whitespace-nowrap transition-colors"
                :class="
                  activeMetric === item.key
                    ? 'bg-card font-medium text-foreground shadow-sm'
                    : 'text-muted-foreground hover:text-foreground'
                "
                :aria-checked="activeMetric === item.key"
                @click="activeMetric = item.key"
              >
                {{ item.label }}
              </button>
            </div>
          </div>
          <TrendChart
            v-if="current.trend.length"
            :view="current"
            :metric="activeMetric"
            :brand-name="brand.currentBrand?.name ?? ''"
          />
          <p v-else class="flex h-72 items-center justify-center text-sm text-muted-foreground">
            {{
              Number(current.metrics.eligibleChecks) === 0
                ? '所选时间内没有合格回答，暂无趋势'
                : '暂无趋势数据'
            }}
          </p>
        </div>
        <CompetitorRanking
          v-model:direction="sortDirection"
          :competitors="ranking"
          :metric="activeMetric"
          :brand-value="brandValue"
          :brand-delta="deltas[activeMetric]"
          :unavailable-reason="current.quality?.competitorUnavailableReason ?? null"
        />
      </div>

      <GroupTables
        :groups="dashboard.visibleGroups.value"
        :can-load-more="dashboard.canLoadMoreGroups.value"
        :loading="dashboard.groupsLoading.value"
        :error="dashboard.groupsError.value"
        :unavailable-reason="current.quality?.groupUnavailableReason ?? null"
        @load-more="dashboard.loadMoreGroups"
      />

      <!-- 引用排行榜：与 KPI 共用时间预设与模型筛选；域名与文章 Top5 共用一次 summary 快照。 -->
      <CitationRankings :preset="filters.preset" :engines="filters.engines" />
    </template>

    <p
      v-else
      class="rounded-xl border border-dashed bg-card px-4 py-10 text-center text-sm text-muted-foreground"
    >
      请先在左侧选择一个品牌。
    </p>
  </div>
</template>
