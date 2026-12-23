<script setup lang="ts">
import { computed, ref } from 'vue'
import { use } from 'echarts/core'
import { LineChart } from 'echarts/charts'
import { GridComponent, LegendComponent, TooltipComponent } from 'echarts/components'
import { CanvasRenderer } from 'echarts/renderers'
import VChart from 'vue-echarts'
import { CHART_AXIS_TEXT, CHART_GRID, CHART_LEGEND_TEXT } from '@/components/charts/theme'
import { formatMonthDay } from '@/utils/format'
import type { ChartSeries } from '../logic'

use([LineChart, GridComponent, LegendComponent, TooltipComponent, CanvasRenderer])

/**
 * 情感趋势曲线（与概览趋势图同为平滑曲线）：横轴为后端返回的完整日期序列，无样本日期为 null 并断线（connectNulls: false），
 * 纵轴固定 0–100，containLabel 预留刻度宽度避免「100%」被裁切；tooltip 限制在图内、移出即隐藏。
 */
const props = withDefaults(
  defineProps<{
    dates: string[]
    series: ChartSeries[]
    percent: boolean
    /** 外层高度类（固定高度，VChart 内联 100%）。 */
    heightClass?: string
    legend?: boolean
    chartLabel: string
    /** 为 false 时点击不下钻、不显示手形光标（洞察分析只读展示）。 */
    interactive?: boolean
  }>(),
  { heightClass: 'h-72', legend: false, interactive: true },
)
const emit = defineEmits<{ point: [index: number] }>()

const formatValue = (value: number | null) =>
  value === null ? '无样本' : props.percent ? `${value.toFixed(1)}%` : `${value.toFixed(1)} 分`

const option = computed(() => ({
  animation: false,
  tooltip: {
    trigger: 'axis',
    confine: true,
    hideDelay: 0,
    transitionDuration: 0,
    enterable: false,
    formatter: (params: unknown) => {
      const list = (Array.isArray(params) ? params : [params]) as {
        dataIndex: number
        seriesIndex: number
        color: string
      }[]
      const index = list[0]?.dataIndex ?? 0
      const lines = [`<div style="font-weight:600">${props.dates[index] ?? ''}</div>`]
      for (const item of list) {
        const series = props.series[item.seriesIndex]
        if (!series) continue
        const value = series.values[index] ?? null
        const detail = series.details[index] ?? ''
        lines.push(
          `<div><span style="display:inline-block;width:8px;height:8px;border-radius:9999px;background:${series.color};margin-right:6px"></span>${series.name}：${formatValue(value)}${value === null ? '' : `<span style="color:${CHART_AXIS_TEXT}">（${detail}）</span>`}</div>`,
        )
      }
      return lines.join('')
    },
  },
  legend: props.legend
    ? {
        top: 0,
        left: 0,
        icon: 'roundRect',
        itemWidth: 10,
        itemHeight: 10,
        textStyle: { color: CHART_LEGEND_TEXT },
      }
    : { show: false },
  grid: { left: 4, right: 12, top: props.legend ? 32 : 10, bottom: 4, containLabel: true },
  xAxis: {
    type: 'category',
    boundaryGap: false,
    data: props.dates,
    axisLine: { lineStyle: { color: CHART_GRID } },
    axisTick: { show: false },
    axisLabel: { color: CHART_AXIS_TEXT, formatter: formatMonthDay, hideOverlap: true },
  },
  yAxis: {
    type: 'value',
    min: 0,
    max: 100,
    interval: 25,
    axisLabel: { color: CHART_AXIS_TEXT, formatter: props.percent ? '{value}%' : '{value}' },
    splitLine: { lineStyle: { color: CHART_GRID, type: 'dashed' } },
  },
  series: props.series.map((item) => ({
    name: item.name,
    type: 'line',
    // 平滑曲线；按 x 单调插值，贴着 0% / 100% 的线不会被平滑带出坐标范围。
    smooth: true,
    smoothMonotone: 'x' as const,
    // 只读时数据点悬停也不显示手形光标（ECharts 折线默认 pointer）。
    cursor: props.interactive ? 'pointer' : 'default',
    // 无样本日期断线，不连线跨过；孤立有样本日期仍以数据点显示。
    connectNulls: false,
    showSymbol: true,
    symbolSize: props.dates.length > 31 ? 3 : 5,
    itemStyle: { color: item.color },
    lineStyle: {
      width: item.dashed ? 1.75 : 2.5,
      color: item.color,
      type: item.dashed ? ('dashed' as const) : ('solid' as const),
    },
    areaStyle: item.area ? { color: item.color, opacity: 0.08 } : undefined,
    data: item.values,
  })),
}))

const chart = ref<InstanceType<typeof VChart>>()
// 点击图内任意位置取最近的日期；无样本日期不下钻。
function onClick(event: { offsetX: number; offsetY: number }) {
  const instance = chart.value
  if (!instance || !props.interactive) return
  const point = instance.convertFromPixel({ gridIndex: 0 }, [event.offsetX, event.offsetY]) as
    number[] | undefined
  const index = Math.round(point?.[0] ?? -1)
  if (index < 0 || index >= props.dates.length) return
  if (props.series.every((item) => item.values[index] === null)) return
  emit('point', index)
}
</script>

<template>
  <div :class="['w-full', heightClass]">
    <VChart
      ref="chart"
      :option="option"
      autoresize
      :style="{ height: '100%', width: '100%', cursor: interactive ? 'pointer' : 'default' }"
      :aria-label="chartLabel"
      @zr:click="onClick"
    />
  </div>
</template>
