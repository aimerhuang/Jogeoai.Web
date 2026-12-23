<script setup lang="ts">
import { computed, type Component } from 'vue'
import { Frown, Gauge, Info, Meh, Smile, TrendingDown, TrendingUp } from 'lucide-vue-next'
import { tagClass } from '@/components/common/tag'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import {
  comparisonLine,
  coverageSummary,
  healthPrecise,
  healthValue,
  levelMeta,
  percentText,
  sharePercents,
  toCount,
  unavailableText,
  type ComparisonLine,
  type DrillSource,
  type ReputationSummary,
} from '../logic'

/**
 * 顶部 4 格 KPI，版式与概览 KPI 一致（一张卡片内分格）：健康度（等级 + 环比）与正 / 中 / 负占比（百分比 + 条数）。
 * 数值全部取自 API。readonly（洞察分析）：占比格不可点。
 */
const props = withDefaults(defineProps<{ summary: ReputationSummary; readonly?: boolean }>(), {
  readonly: false,
})
const emit = defineEmits<{ drill: [source: DrillSource] }>()

const score = computed(() => props.summary.metrics.score)
const health = computed(() => healthValue(score.value))
const level = computed(() => levelMeta(score.value.level))
const shares = computed(() => sharePercents(score.value))
const unavailable = computed(() =>
  unavailableText(props.summary.metrics.unavailableReason ?? score.value.unavailableReason),
)

const methodNote = computed(() => {
  const meta = props.summary.meta
  return [
    '健康度 = 正面占比 × 100 + 中性占比 × 50 + 负面占比 × 0，按回答数合并计算（0–100）。',
    '占比分母为已提及本品牌且判定为正 / 中 / 负的回答；未知、判定中、判定失败不计入，也不归入中性。',
    coverageSummary(props.summary.quality) + '。',
    `未关联（未提及本品牌）${toCount(props.summary.metrics.notMentioned)} 条，不进入分母。`,
    `低于 ${toCount(meta.minSampleSize)} 条标记样本不足；覆盖率低于 ${Math.round((Number(meta.partialCoverageThreshold) || 0) * 100)}% 标记部分覆盖。`,
    `口径版本：${meta.healthVersion} / ${meta.classifierVersion}`,
  ]
})

const undetermined = computed(
  () => toCount(score.value.unknown) + toCount(score.value.pending) + toCount(score.value.failed),
)

type Sentiment = 'positive' | 'neutral' | 'negative'
const LABELS = { positive: '正面', neutral: '中性', negative: '负面' } as const
const SHARE_META: { key: Sentiment; icon: Component; accent: string }[] = [
  { key: 'positive', icon: Smile, accent: 'text-emerald-700' },
  { key: 'neutral', icon: Meh, accent: '' },
  { key: 'negative', icon: Frown, accent: 'text-rose-700' },
]

interface Cell {
  key: 'health' | Sentiment
  label: string
  icon: Component
  /** 无样本时为「—」，原因写在 sub。 */
  main: string
  mainClass: string
  mainTitle?: string
  sub: string
  /** 有环比的指标；为 null 时底行显示 note。 */
  compare: ComparisonLine | null
  note: string
  /** 可下钻的情感；健康度格不下钻。 */
  sentiment?: Sentiment
  disabled: boolean
}
const cells = computed<Cell[]>(() => [
  {
    key: 'health',
    label: '口碑健康度',
    icon: Gauge,
    main: health.value === null ? '—' : String(health.value),
    mainClass: health.value === null ? 'text-muted-foreground' : (level.value?.text ?? ''),
    mainTitle: health.value === null ? undefined : `健康度 ${healthPrecise(score.value)}`,
    sub:
      health.value === null
        ? unavailable.value
        : `${level.value ? `${level.value.label.replace(/^口碑/, '')} · ` : ''}满分 100`,
    compare: comparisonLine(props.summary.comparison, 'health'),
    note: '',
    disabled: true,
  },
  ...SHARE_META.map<Cell>((item) => {
    const count = toCount(score.value[item.key])
    return {
      key: item.key,
      label: `${LABELS[item.key]}占比`,
      icon: item.icon,
      main: shares.value ? percentText(shares.value[item.key]) : '—',
      mainClass: shares.value ? item.accent : 'text-muted-foreground',
      sub: shares.value ? `${count} 条` : '暂无样本',
      compare: item.key === 'neutral' ? null : comparisonLine(props.summary.comparison, item.key),
      note: undetermined.value
        ? `另有 ${undetermined.value} 条未判定，不计入占比`
        : '全部已提及回答均已判定',
      sentiment: item.key,
      disabled: !shares.value || count === 0,
    }
  }),
])

/** 环比小标只留差值：方向由图标表达，去掉「较上期」和正负号。 */
function deltaText(line: ComparisonLine) {
  return line.text.replace(/^较上期\s*[+-]?/, '')
}
function drill(cell: Cell) {
  if (props.readonly || !cell.sentiment || cell.disabled) return
  emit('drill', { origin: `${LABELS[cell.sentiment]}回答`, sentiment: cell.sentiment })
}
</script>

<template>
  <section class="overflow-hidden rounded-xl border bg-card" aria-label="口碑数据概览">
    <div class="grid grid-cols-2 lg:grid-cols-4">
      <component
        :is="cell.sentiment && !readonly ? 'button' : 'div'"
        v-for="cell in cells"
        :key="cell.key"
        :type="cell.sentiment && !readonly ? 'button' : undefined"
        class="-mt-px -ml-px flex min-w-0 flex-col gap-1.5 border-t border-l px-4 py-4 text-left"
        :class="
          cell.sentiment && !readonly
            ? 'transition-colors hover:bg-muted/40 disabled:cursor-default disabled:hover:bg-transparent'
            : ''
        "
        :disabled="cell.sentiment && !readonly ? cell.disabled : undefined"
        :aria-label="
          cell.sentiment && !readonly
            ? `${cell.label}，查看${LABELS[cell.sentiment]}回答`
            : undefined
        "
        @click="drill(cell)"
      >
        <span class="flex items-center gap-1 text-sm text-muted-foreground">
          <component :is="cell.icon" class="size-4 shrink-0" aria-hidden="true" />
          <span class="truncate">{{ cell.label }}</span>
          <template v-if="cell.key === 'health'">
            <Tooltip>
              <TooltipTrigger as-child>
                <button type="button" class="inline-flex shrink-0" aria-label="健康度口径说明">
                  <Info class="size-3.5 opacity-70" aria-hidden="true" />
                </button>
              </TooltipTrigger>
              <TooltipContent class="max-w-80">
                <p v-for="line in methodNote" :key="line" class="leading-5">{{ line }}</p>
              </TooltipContent>
            </Tooltip>
            <span v-if="score.partialCoverage" :class="tagClass('warn', 'ml-auto')">部分覆盖</span>
            <span
              v-if="score.lowSample"
              :class="tagClass('neutral', score.partialCoverage ? '' : 'ml-auto')"
            >
              样本不足
            </span>
          </template>
        </span>
        <span
          class="text-figure font-semibold tracking-tight tabular-nums"
          :class="cell.mainClass"
          :title="cell.mainTitle"
        >
          {{ cell.main }}
        </span>
        <span class="truncate text-xs text-muted-foreground tabular-nums" :title="cell.sub">
          {{ cell.sub }}
        </span>
        <span class="mt-auto flex items-center gap-2 pt-1 text-xs text-muted-foreground">
          <template v-if="cell.compare?.available">
            环比
            <span
              v-if="cell.compare.direction"
              class="inline-flex items-center gap-0.5 rounded-sm px-1.5 py-0.5 font-medium tabular-nums"
              :class="
                cell.compare.improved
                  ? 'bg-emerald-50 text-emerald-700'
                  : 'bg-rose-50 text-rose-700'
              "
            >
              <component
                :is="cell.compare.direction === 'up' ? TrendingUp : TrendingDown"
                class="size-3"
                aria-hidden="true"
              />
              <span class="sr-only">{{ cell.compare.direction === 'up' ? '上升' : '下降' }}</span>
              {{ deltaText(cell.compare) }}
            </span>
            <span v-else>持平</span>
          </template>
          <template v-else>{{ cell.compare ? cell.compare.text : cell.note }}</template>
        </span>
      </component>
    </div>
  </section>
</template>
