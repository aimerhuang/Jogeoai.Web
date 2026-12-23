<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from 'vue'
import { CircleHelp, Loader2 } from 'lucide-vue-next'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import type { Schema } from '@/types'
import { formatNumber } from '@/utils/format'
import { useMonitoringRoundTimes } from '@/composables/useMonitoringRoundTimes'
import {
  appShortPlatforms,
  creditPeriod,
  estimateBlockers,
  estimateCredits,
  formatRuns,
  perPeriod,
  webShortPlatforms,
  type MatrixSummary,
  type MonitoringFrequency,
} from '../../monitoringMatrix'
import { estimateBreakdown } from '../../monitoringCards'
import { TEAM_MONITORING_TEXT } from '../logic'

type BrandEstimate = Schema<'MonitoringTargetsEstimateView'>

/**
 * 「③ 预计消耗」吸底条：按所选频率的周期（保留 1 位小数，抵消每周积分的 2 位舍入）显示「预计消耗 约 X 积分/天（/3天、/周）」和一个问号；
 * 悬停、聚焦或点击问号打开消耗列表（官方接口与国外大模型、国内手机 App、国内网页端各自的积分，同一周期）；手机 App 与网页端
 * 按全部需求预估，设备或网页账号产能不足的平台在列表下方提示「未采到的不扣积分」。
 * 余额缺口与阻断项仍直接显示在条上。只接收与当前草稿一致的预估（过期结果由调用方置空）；
 * 失败显示「预估暂不可用」与重试，不阻止保存；只读时不请求预估。
 */
const props = defineProps<{
  readonly: boolean
  /** 当前草稿的本地汇总（已选项、App 项、每条提问每周执行次数）。 */
  summary: MatrixSummary
  /** 监测设置区所选频率，决定显示周期。 */
  frequency: MonitoringFrequency
  estimate: BrandEstimate | null
  loading: boolean
  failed: boolean
}>()
const emit = defineEmits<{ retry: [] }>()

/** 余额 / 缺口 / 积分。 */
const roundTimes = useMonitoringRoundTimes()
const money = computed(() =>
  props.estimate ? estimateCredits(props.estimate, roundTimes.value) : null,
)
const brandBlockers = computed(() => estimateBlockers(props.estimate?.blockers))
const unit = computed(() => creditPeriod(props.frequency).unit)
const period = (weekly: number) => perPeriod(weekly, props.frequency)

/** 消耗列表：有国内手机 App 或网页端时依次拆成「官方接口与国外大模型」「国内手机 App」「国内网页端」，否则只有第一行。 */
const rows = computed(() => (money.value ? estimateBreakdown(props.estimate, props.summary) : []))
/** 手机 App 设备产能不足的平台：App 积分按全部需求预估，这些平台排不到的检测不扣积分。 */
const shortPlatforms = computed(() =>
  props.summary.enabledAppCount > 0 ? appShortPlatforms(props.estimate) : [],
)
/** 网页端账号产能不足的平台：同样按全部需求预估，未采到的不扣积分。 */
const webShort = computed(() =>
  props.summary.enabledWebCount > 0 ? webShortPlatforms(props.estimate) : [],
)

const showFigures = computed(
  () => props.summary.enabledCount > 0 && !props.readonly && money.value !== null,
)
/** 余额不足或有阻断项时在条上直接提示（影响保存或执行，不能只放在悬浮卡片里）。 */
const shortfall = computed(() =>
  showFigures.value && money.value && money.value.shortfall > 0 ? money.value.shortfall : 0,
)

// ---------- 问号悬浮卡片：悬停、聚焦或点击打开，移入卡片时保持打开 ----------
const detailsOpen = ref(false)
let closeTimer: ReturnType<typeof setTimeout> | undefined
function openDetails() {
  clearTimeout(closeTimer)
  detailsOpen.value = true
}
function closeDetailsSoon() {
  clearTimeout(closeTimer)
  closeTimer = setTimeout(() => (detailsOpen.value = false), 150)
}
onBeforeUnmount(() => clearTimeout(closeTimer))
</script>

<template>
  <section
    class="sticky bottom-0 z-10 space-y-1.5 rounded-xl border bg-card/95 px-5 py-3 text-sm backdrop-blur"
    aria-label="预计消耗"
  >
    <div class="flex flex-wrap items-center gap-x-2 gap-y-1">
      <h2 class="font-semibold">③ 预计消耗</h2>

      <!-- 未选任何项 -->
      <span v-if="summary.enabledCount === 0" class="text-rose-700">
        {{ TEAM_MONITORING_TEXT.minSelection }}
      </span>
      <!-- 只读：只显示本地汇总 -->
      <span v-else-if="readonly" class="text-muted-foreground tabular-nums">
        每条提问每{{ unit }}约 {{ formatRuns(period(summary.weeklyRunsPerPrompt)) }} 次检测
      </span>
      <span v-else-if="money" class="tabular-nums">
        约
        <strong class="font-semibold text-primary">{{
          formatNumber(period(money.weeklyCredits), 1)
        }}</strong>
        积分/{{ unit }}
      </span>
      <span v-else-if="failed" class="flex items-center gap-2 text-muted-foreground">
        预估暂不可用
        <Button variant="outline" size="xs" @click="emit('retry')">重试</Button>
      </span>
      <span v-else-if="loading" class="text-muted-foreground">正在计算积分…</span>

      <Popover v-if="showFigures" v-model:open="detailsOpen">
        <PopoverTrigger as-child>
          <button
            type="button"
            class="inline-flex size-5 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
            aria-label="积分消耗明细"
            @mouseenter="openDetails"
            @mouseleave="closeDetailsSoon"
            @focus="openDetails"
          >
            <CircleHelp class="size-4" aria-hidden="true" />
          </button>
        </PopoverTrigger>
        <PopoverContent
          side="top"
          align="start"
          class="w-64 p-3 text-sm"
          @mouseenter="openDetails"
          @mouseleave="closeDetailsSoon"
          @open-auto-focus.prevent
        >
          <ul aria-label="积分消耗列表" class="space-y-1.5 tabular-nums">
            <li v-for="row in rows" :key="row.label" class="flex justify-between gap-4">
              <span class="text-muted-foreground">{{ row.label }}</span>
              <span>{{ formatNumber(period(row.weekly), 1) }} 积分/{{ unit }}</span>
            </li>
          </ul>
          <p
            v-if="shortPlatforms.length"
            class="mt-2 border-t pt-2 text-xs leading-relaxed text-amber-700"
          >
            {{ shortPlatforms.join('、') }}
            当前设备产能不足，部分检测可能采不到；未采到的不扣积分，实际消耗可能低于预计。
          </p>
          <p
            v-if="webShort.length"
            class="mt-2 border-t pt-2 text-xs leading-relaxed text-amber-700"
          >
            {{ webShort.join('、') }}
            网页账号产能不足，部分检测可能采不到；未采到的不扣积分，实际消耗可能低于预计。
          </p>
        </PopoverContent>
      </Popover>

      <Loader2
        v-if="loading && money"
        class="size-3.5 animate-spin text-muted-foreground"
        aria-label="正在更新"
      />
    </div>

    <template v-if="showFigures">
      <!-- 余额缺口（只提示，不阻止保存） -->
      <p v-if="shortfall > 0" class="text-xs text-amber-700 tabular-nums">
        下一轮积分缺口 {{ formatNumber(shortfall, 2) }}，请及时充值
      </p>
      <!-- 阻断项 -->
      <ul v-if="brandBlockers.length" class="space-y-1 text-xs" role="alert">
        <li
          v-for="item in brandBlockers"
          :key="item.code"
          :class="item.blocking ? 'text-rose-700' : 'text-amber-700'"
        >
          {{ item.message }}
        </li>
      </ul>
    </template>
  </section>
</template>
