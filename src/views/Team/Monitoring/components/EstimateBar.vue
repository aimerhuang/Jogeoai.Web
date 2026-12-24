<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from 'vue'
import { CircleHelp, Loader2 } from 'lucide-vue-next'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import type { TargetsEstimate } from '@/api/collection'
import { formatNumber } from '@/utils/format'
import {
  capacityNote,
  creditPeriod,
  estimateBlockers,
  estimateBreakdown,
  estimateCredits,
  formatRuns,
  perPeriod,
  promptNotes,
  type MatrixSummary,
  type MonitoringFrequency,
} from '../../monitoringMatrix'
import { TEAM_MONITORING_TEXT } from '../logic'

/**
 * 「③ 预计消耗」吸底条：按所选频率的周期（保留 1 位小数，抵消每周积分的 2 位舍入）显示「预计消耗 约 X 积分/天（/3天、/周）」和一个问号；
 * 鼠标悬停、键盘聚焦或点击问号打开消耗列表（按国内 / 国外大模型合计，同一周期），列表下方说明未计入的提问与采集能力不足的平台。
 * 余额缺口与阻断项仍直接显示在条上。只接收与当前草稿一致的预估（过期结果由调用方置空）；
 * 失败显示「预估暂不可用」与重试，不阻止保存；只读时不请求预估。
 */
const props = defineProps<{
  readonly: boolean
  /** 当前草稿的本地汇总（已选平台数、每条提问每周检测次数）。 */
  summary: MatrixSummary
  /** 监测设置区所选频率，决定显示周期。 */
  frequency: MonitoringFrequency
  estimate: TargetsEstimate | null
  loading: boolean
  failed: boolean
}>()
const emit = defineEmits<{ retry: [] }>()

const money = computed(() => (props.estimate ? estimateCredits(props.estimate) : null))
const brandBlockers = computed(() => estimateBlockers(props.estimate?.blockers))
const unit = computed(() => creditPeriod(props.frequency).unit)
const period = (weekly: number) => perPeriod(weekly, props.frequency)

const rows = computed(() => estimateBreakdown(props.estimate))
const notes = computed(() => promptNotes(props.estimate))
const capacity = computed(() => capacityNote(props.estimate))

const showFigures = computed(
  () => props.summary.enabledCount > 0 && !props.readonly && money.value !== null,
)
/** 余额不足或有阻断项时在条上直接提示（影响保存或执行，不能只放在悬浮卡片里）。 */
const shortfall = computed(() =>
  showFigures.value && money.value && money.value.shortfall > 0 ? money.value.shortfall : 0,
)

// ---------- 问号悬浮卡片：鼠标悬停、键盘聚焦或点击打开，移入卡片时保持打开 ----------
// 触屏轻点也会产生进入与聚焦事件；若在那时就打开，随后的点击会立即把它关掉，所以只认鼠标悬停与键盘聚焦。
const detailsOpen = ref(false)
let closeTimer: ReturnType<typeof setTimeout> | undefined
function openDetails() {
  clearTimeout(closeTimer)
  detailsOpen.value = true
}
function onPointerEnter(event: PointerEvent) {
  if (event.pointerType === 'mouse') openDetails()
}
function onPointerLeave(event: PointerEvent) {
  if (event.pointerType === 'mouse') closeDetailsSoon()
}
function onFocus(event: FocusEvent) {
  if ((event.currentTarget as HTMLElement).matches(':focus-visible')) openDetails()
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
            @pointerenter="onPointerEnter"
            @pointerleave="onPointerLeave"
            @focus="onFocus"
          >
            <CircleHelp class="size-4" aria-hidden="true" />
          </button>
        </PopoverTrigger>
        <PopoverContent
          side="top"
          align="start"
          class="w-72 p-3 text-sm"
          @pointerenter="onPointerEnter"
          @pointerleave="onPointerLeave"
          @open-auto-focus.prevent
        >
          <ul aria-label="积分消耗列表" class="space-y-1.5 tabular-nums">
            <li v-for="row in rows" :key="row.group" class="flex justify-between gap-4">
              <span class="text-muted-foreground">{{ row.label }}</span>
              <span>{{ formatNumber(period(row.weekly), 1) }} 积分/{{ unit }}</span>
            </li>
          </ul>
          <div
            v-if="notes.length || capacity"
            class="mt-2 space-y-1 border-t pt-2 text-xs leading-relaxed tabular-nums"
          >
            <p v-for="note in notes" :key="note" class="text-muted-foreground">{{ note }}</p>
            <p v-if="capacity" class="text-amber-700">{{ capacity }}</p>
          </div>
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
