<script setup lang="ts">
import { computed, ref } from 'vue'
import { Maximize2 } from 'lucide-vue-next'
import { chartSeriesColor } from '@/components/charts/theme'
import ModelMark from '@/components/common/ModelMark.vue'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Switch } from '@/components/ui/switch'
import {
  healthText,
  percentText,
  platformLabel,
  rangeValueText,
  sharePercents,
  toCount,
  TREND_METRICS,
  trendPoints,
  type ChartSeries,
  type DrillSource,
  type ReputationSummary,
  type TrendMetric,
} from '../logic'
import SentimentLineChart from './SentimentLineChart.vue'

/**
 * 情感趋势卡，版式与概览「品牌趋势」一致：标题 + 指标切换（健康度 / 正面 / 中性 / 负面占比）+ 一张平滑曲线图，
 * 可放大叠加中性与平台分线；当日数据改为各平台正 / 中 / 负分布，不画单点折线。
 * readonly（洞察分析）：趋势点与平台行不可点、不显示下钻提示，放大查看保留。
 */
const props = withDefaults(
  defineProps<{ summary: ReputationSummary; labels: Map<string, string>; readonly?: boolean }>(),
  { readonly: false },
)
const emit = defineEmits<{ drill: [source: DrillSource] }>()

const activeMetric = ref<TrendMetric>('health')
const metricMeta = (key: TrendMetric) => TREND_METRICS.find((item) => item.key === key)!

const isDay = computed(() => props.summary.meta.view === 'day')
const dates = computed(() => props.summary.trend.map((point) => point.date))
const overall = computed(() => props.summary.metrics.score)

function seriesOf(
  metric: TrendMetric,
  points = props.summary.trend,
  name?: string,
  color?: string,
): ChartSeries {
  const meta = metricMeta(metric)
  const list = trendPoints(points, metric)
  return {
    name: name ?? meta.label,
    color: color ?? meta.color,
    values: list.map((point) => point.value),
    details: list.map((point) => point.detail),
    area: !name,
  }
}

// ---------- 放大 ----------
const expanded = ref<TrendMetric | null>(null)
const withNeutral = ref(false)
const withPlatforms = ref(false)
const dialogOpen = computed({
  get: () => expanded.value !== null,
  set: (value: boolean) => {
    if (!value) expanded.value = null
  },
})
function expand(metric: TrendMetric) {
  withNeutral.value = false
  withPlatforms.value = false
  expanded.value = metric
}
const bigSeries = computed<ChartSeries[]>(() => {
  const metric = expanded.value
  if (!metric) return []
  const list = [seriesOf(metric)]
  if (withNeutral.value && metric !== 'health' && metric !== 'neutral')
    list.push({ ...seriesOf('neutral'), area: false })
  if (withPlatforms.value)
    props.summary.platformTrends.forEach((trend, index) =>
      list.push({
        ...seriesOf(
          metric,
          trend.points,
          platformLabel(props.labels, trend.platformKey),
          chartSeriesColor(index),
        ),
        dashed: true,
        area: false,
      }),
    )
  return list
})

const SENTIMENT_OF: Partial<Record<TrendMetric, 'positive' | 'neutral' | 'negative'>> = {
  positive: 'positive',
  neutral: 'neutral',
  negative: 'negative',
}
function drillPoint(metric: TrendMetric, index: number) {
  if (props.readonly) return
  const date = dates.value[index]
  if (!date) return
  const sentiment = SENTIMENT_OF[metric]
  emit('drill', {
    origin: `情感趋势 · ${date}${sentiment ? ` · ${metricMeta(metric).label.replace('占比', '')}` : ''}`,
    date,
    sentiment,
  })
}

const classified = computed(() => toCount(props.summary.quality.classifiedAnswers))
const undetermined = computed(
  () =>
    toCount(props.summary.quality.unknownAnswers) +
    toCount(props.summary.quality.pendingAnswers) +
    toCount(props.summary.quality.failedAnswers),
)

// ---------- 当日分布 ----------
const dayRows = computed(() =>
  props.summary.platforms.map((platform) => ({
    platform,
    shares: sharePercents(platform.score),
  })),
)
</script>

<template>
  <section aria-labelledby="reputation-trend-title" class="min-w-0 rounded-xl border bg-card p-4">
    <header class="mb-2 flex flex-wrap items-center gap-x-3 gap-y-2">
      <h2 id="reputation-trend-title" class="text-sm font-semibold whitespace-nowrap">
        {{ isDay ? '当日各模型情感分布' : '情感趋势' }}
      </h2>
      <p class="text-xs text-muted-foreground tabular-nums">
        共 {{ classified }} 条回答（已判定）<template v-if="undetermined">
          · 另有 {{ undetermined }} 条未判定</template
        >
      </p>
      <div v-if="!isDay" class="ml-auto flex items-center gap-1">
        <div class="flex gap-0.5 rounded-lg bg-muted p-0.5" role="radiogroup" aria-label="趋势指标">
          <button
            v-for="item in TREND_METRICS"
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
        <Button
          variant="ghost"
          size="icon-sm"
          :aria-label="`放大${metricMeta(activeMetric).label}趋势`"
          @click="expand(activeMetric)"
        >
          <Maximize2 />
        </Button>
      </div>
    </header>

    <template v-if="!isDay">
      <SentimentLineChart
        :dates="dates"
        :series="[seriesOf(activeMetric)]"
        :percent="activeMetric !== 'health'"
        :chart-label="`${metricMeta(activeMetric).label}逐日趋势`"
        :interactive="!readonly"
        @point="drillPoint(activeMetric, $event)"
      />

      <Dialog v-model:open="dialogOpen">
        <DialogContent class="sm:max-w-4xl">
          <DialogHeader>
            <DialogTitle>{{ expanded ? metricMeta(expanded).label : '' }}趋势</DialogTitle>
            <DialogDescription>
              范围整体
              {{ expanded ? rangeValueText(overall, expanded) : '' }}；无样本日期断开不连线{{
                readonly ? '。' : '，点击日期查看该日回答。'
              }}
            </DialogDescription>
          </DialogHeader>
          <div class="flex flex-wrap items-center gap-4 text-xs text-muted-foreground">
            <label
              v-if="expanded !== 'health' && expanded !== 'neutral'"
              class="flex items-center gap-1.5"
            >
              <Switch v-model="withNeutral" size="sm" aria-label="叠加中性占比" />
              叠加中性占比
            </label>
            <label class="flex items-center gap-1.5">
              <Switch
                v-model="withPlatforms"
                size="sm"
                aria-label="各模型分线"
                :disabled="!summary.platformTrends.length"
              />
              各模型分线
            </label>
          </div>
          <SentimentLineChart
            v-if="expanded"
            :dates="dates"
            :series="bigSeries"
            :percent="expanded !== 'health'"
            height-class="h-80"
            legend
            :chart-label="`${metricMeta(expanded).label}逐日趋势（放大）`"
            :interactive="!readonly"
            @point="drillPoint(expanded, $event)"
          />
        </DialogContent>
      </Dialog>
    </template>

    <div v-else>
      <p v-if="!dayRows.length" class="py-8 text-center text-sm text-muted-foreground">
        当日暂无已判定回答
      </p>
      <ul v-else class="space-y-3">
        <li v-for="row in dayRows" :key="row.platform.platformKey">
          <component
            :is="readonly ? 'div' : 'button'"
            :type="readonly ? undefined : 'button'"
            class="grid w-full grid-cols-[minmax(0,9rem)_1fr] items-center gap-x-3 gap-y-1 rounded-md px-1 py-1 text-left sm:grid-cols-[minmax(0,10rem)_1fr_auto]"
            :class="readonly ? '' : 'hover:bg-muted/60'"
            @click="
              !readonly &&
              emit('drill', {
                origin: platformLabel(labels, row.platform.platformKey),
                platform: row.platform.platformKey,
              })
            "
          >
            <span class="flex min-w-0 items-center gap-1.5 text-sm">
              <ModelMark :engine="row.platform.engine" size="sm" />
              <span class="truncate">{{ platformLabel(labels, row.platform.platformKey) }}</span>
            </span>
            <span v-if="row.shares" class="flex h-2.5 overflow-hidden rounded-full bg-muted">
              <span class="bg-emerald-500" :style="{ width: `${row.shares.positive}%` }" />
              <span class="bg-foreground/15" :style="{ width: `${row.shares.neutral}%` }" />
              <span class="bg-rose-500" :style="{ width: `${row.shares.negative}%` }" />
            </span>
            <span
              class="col-span-2 text-xs text-muted-foreground tabular-nums sm:col-span-1 sm:whitespace-nowrap"
            >
              <template v-if="row.shares">
                正 {{ percentText(row.shares.positive) }} · 中
                {{ percentText(row.shares.neutral) }} · 负 {{ percentText(row.shares.negative) }} ·
                {{ toCount(row.platform.score.classified) }} 条 · 健康度
                {{ healthText(row.platform.score) }}
              </template>
            </span>
          </component>
        </li>
      </ul>
    </div>
  </section>
</template>
