<script setup lang="ts">
import { computed, ref } from 'vue'
import { RefreshCw } from 'lucide-vue-next'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { useBrandStore } from '@/stores/brand'
import InsightsFilterBar from './components/InsightsFilterBar.vue'
import SummaryCards from './components/SummaryCards.vue'
import VisibilityMatrix from './components/VisibilityMatrix.vue'
import {
  MATRIX_MODES,
  selectedSummary,
  selectSummary,
  summaryCards,
  withoutEmptyColumns,
  type MatrixFocus,
  type MatrixMode,
  type SummaryKey,
} from './matrix'
import { useInsights } from './useInsights'
import type { OptionResource } from '@/views/Overview/useDashboard'

const brand = useBrandStore()
const insights = useInsights()
const { filters, main, prompts, groups, engines, tags } = insights

// 曝光分 / 排名切换与格子突出显示是本地状态，不发请求；汇总卡点击联动两者。
const mode = ref<MatrixMode>('score')
const focus = ref<MatrixFocus | null>(null)
const selected = computed(() => selectedSummary({ mode: mode.value, focus: focus.value }))
function selectCard(key: SummaryKey) {
  const next = selectSummary(key, { mode: mode.value, focus: focus.value })
  mode.value = next.mode
  focus.value = next.focus
}

const matrix = computed(() => main.data.value?.matrix ?? null)
// 整列没有回答的平台不显示（例如网页采集下线后仍启用的目标）。
const grid = computed(() => (matrix.value ? withoutEmptyColumns(matrix.value) : null))
const cards = computed(() => (matrix.value ? summaryCards(matrix.value.summary) : []))
const noCompetitors = computed(
  () => matrix.value?.summary.exposure.eligibilityReason === 'NO_COMPETITOR_BASELINE',
)

const source = (resource: OptionResource) => ({
  data: resource.data.value,
  loading: resource.loading.value,
  error: resource.error.value,
})
</script>

<template>
  <div class="mx-auto max-w-[1400px] space-y-5">
    <InsightsFilterBar
      v-model:filters="filters"
      :prompts="source(prompts)"
      :groups="source(groups)"
      :engines="source(engines)"
      :tags="source(tags)"
      :time-zone="brand.currentBrand?.timeZone"
    >
      <template #actions>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="刷新"
          :disabled="main.loading.value"
          @click="insights.reload"
        >
          <RefreshCw :class="{ 'animate-spin': main.loading.value }" />
        </Button>
      </template>
    </InsightsFilterBar>

    <div
      v-if="main.error.value"
      class="rounded-xl border border-rose-200 bg-rose-50 px-4 py-6 text-center text-sm text-rose-700"
    >
      <p>{{ main.error.value }}</p>
      <Button variant="outline" size="sm" class="mt-3" @click="insights.reload">重试</Button>
    </div>

    <template v-else-if="main.loading.value && !main.data.value">
      <div class="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Skeleton v-for="n in 4" :key="n" class="h-24 rounded-xl" />
      </div>
      <Skeleton class="h-96 w-full rounded-xl" />
    </template>

    <p
      v-else-if="main.data.value?.groupsSkipped"
      class="rounded-xl border border-dashed bg-card px-4 py-10 text-center text-sm text-muted-foreground"
    >
      所选分组下还没有监测问题，请调整「提问范围」。
    </p>

    <template v-else-if="matrix">
      <SummaryCards :cards="cards" :selected="selected" @select="selectCard" />

      <section class="rounded-xl border bg-card" aria-labelledby="visibility-matrix-title">
        <header class="flex flex-wrap items-start gap-3 px-5 pt-4 pb-3">
          <div class="min-w-60 flex-1">
            <h2 id="visibility-matrix-title" class="text-base font-semibold">
              监测问题 × AI 平台矩阵
            </h2>
          </div>
          <div
            class="inline-flex h-8 items-center gap-0.5 rounded-lg border bg-muted/40 p-0.5"
            role="group"
            aria-label="切换显示分数或排名"
          >
            <button
              v-for="item in MATRIX_MODES"
              :key="item.key"
              type="button"
              class="h-7 rounded-md px-3 text-xs font-medium transition-colors"
              :class="
                mode === item.key
                  ? 'bg-primary-soft text-primary'
                  : 'text-muted-foreground hover:bg-card hover:text-foreground'
              "
              :aria-pressed="mode === item.key"
              @click="mode = item.key"
            >
              {{ item.label }}
            </button>
          </div>
        </header>
        <p
          v-if="mode === 'score' && noCompetitors"
          class="mx-5 mb-3 rounded-lg bg-muted px-3 py-2 text-xs text-muted-foreground"
        >
          尚未配置竞品，曝光分无法计算；已提及的格子显示「已提及」，可切换到「排名」查看名次。
        </p>
        <p
          v-if="!matrix.rows.length"
          class="flex h-48 items-center justify-center border-t text-sm text-muted-foreground"
        >
          所选时间内没有回答
        </p>
        <VisibilityMatrix
          v-else-if="grid"
          :platforms="grid.platforms"
          :rows="grid.rows"
          :mode="mode"
          :focus="focus"
        />
      </section>
    </template>

    <p
      v-else-if="!brand.currentBrandId"
      class="rounded-xl border border-dashed bg-card px-4 py-10 text-center text-sm text-muted-foreground"
    >
      请先在左侧选择一个品牌。
    </p>
  </div>
</template>
