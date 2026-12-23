<script setup lang="ts">
import { computed } from 'vue'
import { use } from 'echarts/core'
import { BarChart } from 'echarts/charts'
import { GridComponent, LegendComponent, TooltipComponent } from 'echarts/components'
import { CanvasRenderer } from 'echarts/renderers'
import VChart from 'vue-echarts'
import {
  CHART_AXIS_TEXT,
  CHART_GRID,
  CHART_LEGEND_TEXT,
  CHART_NEUTRAL,
} from '@/components/charts/theme'
import { formatMonthDay } from '@/utils/format'
import { formatUsage, type UsageSeriesItem } from '../logic'

use([BarChart, GridComponent, LegendComponent, TooltipComponent, CanvasRenderer])

/** 积分用量堆叠柱：X 轴当地自然日，Y 轴积分，按操作类型堆叠；tooltip 列出各类型与当日总用量。 */
const props = defineProps<{ dates: string[]; series: UsageSeriesItem[] }>()

interface TooltipParam {
  axisValue?: string
  seriesName?: string
  color?: string
  value?: unknown
}

const hasData = computed(() => props.series.some((item) => item.values.some((value) => value > 0)))

function escape(text: string): string {
  return text.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`)
}

function formatTooltip(raw: unknown): string {
  const params = (Array.isArray(raw) ? raw : [raw]) as TooltipParam[]
  if (!params.length) return ''
  const date = escape(String(params[0]?.axisValue ?? ''))
  let total = 0
  const lines = params
    .map((item) => {
      const value = typeof item.value === 'number' ? item.value : Number(item.value ?? 0)
      total += Number.isFinite(value) ? value : 0
      return `<div style="display:flex;justify-content:space-between;gap:16px;align-items:center">
        <span><span style="display:inline-block;width:8px;height:8px;border-radius:9999px;background:${escape(String(item.color ?? CHART_NEUTRAL))};margin-right:6px"></span>${escape(String(item.seriesName ?? ''))}：</span>
        <strong style="font-variant-numeric:tabular-nums">${escape(formatUsage(value))} 积分</strong>
      </div>`
    })
    .join('')
  return `<div style="min-width:160px"><div style="font-weight:600;margin-bottom:6px">${date}</div>${lines}
    <div style="display:flex;justify-content:space-between;gap:16px;margin-top:6px;padding-top:6px;border-top:1px solid ${CHART_GRID}">
      <span>当日总用量：</span><strong style="font-variant-numeric:tabular-nums">${escape(formatUsage(total))} 积分</strong>
    </div></div>`
}

const option = computed(() => ({
  tooltip: {
    trigger: 'axis',
    axisPointer: { type: 'shadow' },
    formatter: formatTooltip,
  },
  legend: {
    top: 0,
    left: 0,
    icon: 'roundRect',
    itemWidth: 10,
    itemHeight: 10,
    textStyle: { color: CHART_LEGEND_TEXT },
  },
  grid: { left: 48, right: 16, top: 40, bottom: 32 },
  xAxis: {
    type: 'category',
    data: props.dates,
    axisLine: { lineStyle: { color: CHART_GRID } },
    axisTick: { show: false },
    axisLabel: { color: CHART_AXIS_TEXT, formatter: formatMonthDay },
  },
  yAxis: {
    type: 'value',
    name: '积分',
    nameTextStyle: { color: CHART_AXIS_TEXT, align: 'right' },
    min: 0,
    axisLabel: { color: CHART_AXIS_TEXT },
    splitLine: { lineStyle: { color: CHART_GRID, type: 'dashed' } },
  },
  series: props.series.map((item) => ({
    name: item.label,
    type: 'bar',
    stack: 'usage',
    barMaxWidth: 28,
    itemStyle: { color: item.color, borderRadius: 0 },
    emphasis: { focus: 'series' },
    data: item.values,
  })),
}))
</script>

<template>
  <!-- vue-echarts 根元素的 height:100% 会覆盖工具类，固定外层高度并内联 100%，避免窄屏塌陷。 -->
  <div class="h-72 w-full">
    <div
      v-if="!hasData"
      class="flex h-full items-center justify-center rounded-lg border border-dashed text-sm text-muted-foreground"
    >
      所选区间没有积分消耗
    </div>
    <VChart
      v-else
      :option="option"
      autoresize
      style="height: 100%; width: 100%"
      aria-label="积分用量堆叠图"
    />
  </div>
</template>
