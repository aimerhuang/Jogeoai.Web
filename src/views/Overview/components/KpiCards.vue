<script setup lang="ts">
import { computed, type Component, type Ref } from 'vue'
import {
  ChartColumn,
  Crown,
  Eye,
  Gauge,
  Heart,
  Info,
  Medal,
  MessagesSquare,
  TrendingDown,
  TrendingUp,
} from 'lucide-vue-next'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { barWidth, useCountUp } from '@/composables/useCountUp'
import type { ReputationSummary } from '@/api/reputation'
import type { Schema } from '@/types'
import { levelMeta, unavailableText } from '@/views/Reputation/logic'
import {
  exposureUnavailableText,
  formatKpi,
  formatKpiDelta,
  healthLevel,
  KPI_BAR_KEYS,
  KPI_CARDS,
  KPI_TREND_METRIC,
  kpiDeltas,
  METRICS,
  kpiSnapshot,
  previousReputationHealth,
  reputationHealth,
  toNumber,
  type HealthLevel,
  type KpiKey,
  type KpiKind,
  type Metric,
} from '../logic'

/** 顶部七格品牌数据：数值全部取自 brand-dashboard 与口碑接口，健康度在前端按固定权重合成。 */
const props = defineProps<{
  metrics: Schema<'BrandDashboardMetrics'>
  previousMetrics: Schema<'BrandDashboardMetrics'> | null
  reputation: ReputationSummary | null
  reputationLoading: boolean
  reputationError: string
  /** 下方趋势与竞品排行当前的指标；可联动的卡片点击后切换它。 */
  activeMetric: Metric
}>()
const emit = defineEmits<{ 'update:activeMetric': [metric: Metric] }>()

/** 图标只帮助识别指标，不带颜色：颜色留给数值的状态（见 mainClass）。 */
const ICONS: Record<KpiKey, Component> = {
  health: Gauge,
  conversations: MessagesSquare,
  mentionRate: Eye,
  firstRate: Crown,
  topThreeRate: Medal,
  positionScore: ChartColumn,
  sentiment: Heart,
}

const score = computed(() => props.reputation?.metrics.score ?? null)
const current = computed(() => kpiSnapshot(props.metrics, reputationHealth(score.value)))
const previous = computed(() =>
  props.previousMetrics
    ? kpiSnapshot(props.previousMetrics, previousReputationHealth(props.reputation?.comparison))
    : null,
)
const deltas = computed(() => kpiDeltas(current.value, previous.value))
// 每格一个滚动值：数据到达时从 0 滚到目标，之后（如口碑返回后健康度变化）从当前值滚到新值。
const animated = Object.fromEntries(
  KPI_CARDS.map(({ key }) => [key, useCountUp(() => current.value.values[key])]),
) as Record<KpiKey, Readonly<Ref<number | null>>>

const metricLabel = (metric: Metric) => METRICS.find((item) => item.key === metric)?.label ?? ''

const reputationReason = computed(() => {
  if (props.reputationLoading) return '口碑数据加载中…'
  if (props.reputationError) return `口碑数据暂不可用：${props.reputationError}`
  return unavailableText(props.reputation?.metrics.unavailableReason)
})

/** 等级短文案：「口碑良好」→「良好」。 */
function shortLevel(level: HealthLevel | null | undefined) {
  return levelMeta(level)?.label.replace(/^口碑/, '') ?? ''
}

interface Card {
  key: KpiKey
  label: string
  hint: string
  kind: KpiKind
  main: string
  mainClass: string
  sub: string
  reason: string
  /** 主数值是否按滚动值显示（情感状态显示等级文字时为 false）。 */
  numeric: boolean
  /** 数字下方的比例条（0–100），无值时不画，避免与 0 混淆。 */
  bar: boolean
  /** 可联动的趋势指标。 */
  metric: Metric | null
}
const cards = computed<Card[]>(() =>
  KPI_CARDS.map((item) => {
    const value = current.value.values[item.key]
    const card: Card = {
      ...item,
      main: formatKpi(value, item.kind, item.key),
      mainClass: '',
      sub: '',
      reason: '',
      numeric: value !== null,
      bar: value !== null && KPI_BAR_KEYS.has(item.key),
      metric: KPI_TREND_METRIC[item.key] ?? null,
    }
    switch (item.key) {
      case 'health': {
        const level = healthLevel(value)
        card.mainClass = levelMeta(level)?.text ?? ''
        // 口碑加载中不标「未含口碑」，避免返回后数值跳变前误导。
        const note = current.value.healthWithReputation
          ? ''
          : props.reputationLoading
            ? ' · 口碑加载中'
            : ' · 未含口碑'
        card.sub = level ? `${shortLevel(level)} · 满分 100${note}` : '满分 100'
        if (value === null)
          card.reason = exposureUnavailableText(props.metrics.exposure?.eligibilityReason)
        break
      }
      // 对话次数与三个提及率不设副行：它们的口径写在提示图标里（KPI_CARDS.hint），不常驻。
      case 'positionScore': {
        const rank = toNumber(props.metrics.averageRanking?.value)
        card.sub = rank === null ? '满分 100' : `平均第 ${rank.toFixed(2)} 名`
        if (value === null) card.reason = '没有可确定名次的有效对话'
        break
      }
      case 'sentiment': {
        const level = score.value?.level
        if (value !== null && level) {
          card.main = shortLevel(level)
          card.numeric = false
          card.mainClass = levelMeta(level)?.text ?? ''
          card.sub = `健康度 ${formatKpi(value, 'score')} 分${score.value?.lowSample ? ' · 样本较少' : ''}`
        } else {
          card.main = '—'
          card.numeric = false
          card.bar = false
          card.reason = reputationReason.value
        }
        break
      }
    }
    return card
  }),
)
</script>

<template>
  <section class="overflow-hidden rounded-xl border bg-card" aria-label="品牌数据概览">
    <div class="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-7">
      <!-- 进场：各格依次上移淡入；环比在数字滚完后再淡入。「减少动态效果」下不播放。 -->
      <div
        v-for="(card, index) in cards"
        :key="card.key"
        class="relative -mt-px -ml-px flex min-w-0 flex-col gap-1.5 border-t border-l px-4 py-4 transition-colors motion-safe:animate-in motion-safe:animation-duration-500 motion-safe:fill-mode-both motion-safe:fade-in motion-safe:slide-in-from-bottom-2 xl:px-3.5"
        :class="
          card.metric === activeMetric ? 'bg-primary-soft/40' : card.metric ? 'hover:bg-muted/40' : ''
        "
        :style="{ '--tw-animation-delay': `${index * 50}ms` }"
      >
        <!-- 可联动的卡片整格是一个按钮；内容叠在上面但不拦截点击（说明图标除外）。 -->
        <button
          v-if="card.metric"
          type="button"
          class="absolute inset-0 cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
          :aria-pressed="card.metric === activeMetric"
          :aria-label="`${card.label}：在下方查看「${metricLabel(card.metric)}」趋势与竞品排行`"
          :title="`在下方查看「${metricLabel(card.metric)}」趋势与竞品排行`"
          @click="emit('update:activeMetric', card.metric)"
        />
        <span class="pointer-events-none relative flex items-center gap-1 text-sm text-muted-foreground">
          <component :is="ICONS[card.key]" class="size-4 shrink-0" aria-hidden="true" />
          <span class="truncate">{{ card.label }}</span>
          <Tooltip>
            <TooltipTrigger as-child>
              <Info class="pointer-events-auto size-3.5 shrink-0 opacity-70" aria-hidden="true" />
            </TooltipTrigger>
            <span class="sr-only">{{ card.hint }}</span>
            <TooltipContent class="max-w-64">{{ card.hint }}</TooltipContent>
          </Tooltip>
        </span>
        <span
          class="pointer-events-none relative text-figure font-semibold tabular-nums tracking-tight"
          :class="card.mainClass"
          >{{ card.numeric ? formatKpi(animated[card.key].value, card.kind, card.key) : card.main }}</span
        >
        <span
          v-if="card.bar"
          class="pointer-events-none relative block h-1 overflow-hidden rounded-full bg-muted"
          aria-hidden="true"
        >
          <span
            class="block h-full rounded-full bg-primary"
            :style="{ width: `${barWidth(animated[card.key].value)}%` }"
          />
        </span>
        <span
          v-if="card.sub"
          class="pointer-events-none relative truncate text-xs text-muted-foreground"
          :title="card.sub"
        >
          {{ card.sub }}
        </span>
        <span v-if="card.reason" class="pointer-events-none relative text-xs text-muted-foreground">{{
          card.reason
        }}</span>
        <span
          class="pointer-events-none relative mt-auto flex items-center gap-2 pt-1 text-xs text-muted-foreground motion-safe:animate-in motion-safe:animation-duration-300 motion-safe:fill-mode-both motion-safe:fade-in"
          :style="{ '--tw-animation-delay': `${index * 50 + 550}ms` }"
        >
          环比
          <span
            v-if="deltas[card.key] && !deltas[card.key]!.flat"
            class="inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 font-medium tabular-nums"
            :class="
              deltas[card.key]!.improved
                ? 'bg-emerald-50 text-emerald-700'
                : 'bg-rose-50 text-rose-700'
            "
          >
            <component
              :is="deltas[card.key]!.value > 0 ? TrendingUp : TrendingDown"
              class="size-3"
            />
            {{ formatKpiDelta(deltas[card.key], card.kind) }}
          </span>
          <span v-else class="tabular-nums">{{ deltas[card.key]?.flat ? '持平' : '-' }}</span>
        </span>
        <!-- 选中指示：底部主色线从左展开。 -->
        <span
          v-if="card.metric"
          class="pointer-events-none absolute inset-x-0 bottom-0 h-0.5 origin-left bg-primary transition-transform duration-300 ease-out"
          :class="card.metric === activeMetric ? 'scale-x-100' : 'scale-x-0'"
          aria-hidden="true"
        />
      </div>
    </div>
  </section>
</template>
