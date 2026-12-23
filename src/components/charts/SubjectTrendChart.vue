<script setup lang="ts">
import { computed } from 'vue'
import { use } from 'echarts/core'
import { LineChart } from 'echarts/charts'
import { GridComponent, LegendComponent, TooltipComponent } from 'echarts/components'
import { CanvasRenderer } from 'echarts/renderers'
import VChart from 'vue-echarts'
import { formatMonthDay } from '@/utils/format'
import { formatMetric, METRICS, type Metric } from '@/views/Overview/logic'
import {
  CHART_AXIS_TEXT,
  CHART_BRAND,
  CHART_GRID,
  CHART_LEGEND_TEXT,
  chartSeriesColor,
} from './theme'

use([LineChart, GridComponent, LegendComponent, TooltipComponent, CanvasRenderer])

/** 多主体折线：本品牌橄榄绿实线，竞品按传入顺序取固定分类色的虚线；超出色板的竞品用中性灰。 */
const props = defineProps<{
  dates: string[]
  series: { name: string; isBrand: boolean; values: (number | null)[] }[]
  metric: Metric
}>()

const label = computed(() => METRICS.find((item) => item.key === props.metric)?.label ?? '')
const option = computed(() => {
  const yAxis =
    props.metric === 'ranking'
      ? { type: 'value', inverse: true, min: 1, axisLabel: { formatter: '{value}' } }
      : {
          type: 'value',
          min: 0,
          max: 100,
          axisLabel: { formatter: props.metric === 'mentionRate' ? '{value}%' : '{value}' },
        }
  let competitorIndex = 0
  const series = props.series.map((item) => {
    const color = item.isBrand ? CHART_BRAND : chartSeriesColor(competitorIndex++)
    return {
      name: item.name,
      type: 'line',
      smooth: true,
      // 空值是无样本日而非 0：跨过空日连线，数据点标出实际有样本的日期。
      connectNulls: true,
      showSymbol: props.dates.length <= 31,
      symbolSize: 5,
      z: item.isBrand ? 3 : 2,
      itemStyle: { color },
      lineStyle: item.isBrand
        ? { width: 2.5, color }
        : { width: 1.75, color, type: 'dashed' as const },
      data: item.values,
    }
  })
  return {
    tooltip: {
      trigger: 'axis',
      valueFormatter: (value: unknown) =>
        formatMetric(typeof value === 'number' ? value : null, props.metric),
    },
    legend: {
      top: 0,
      left: 0,
      icon: 'roundRect',
      itemWidth: 10,
      itemHeight: 10,
      textStyle: { color: CHART_LEGEND_TEXT },
    },
    grid: { left: 48, right: 24, top: 40, bottom: 32 },
    xAxis: {
      type: 'category',
      boundaryGap: false,
      data: props.dates,
      axisLine: { lineStyle: { color: CHART_GRID } },
      axisTick: { show: false },
      axisLabel: { color: CHART_AXIS_TEXT, formatter: formatMonthDay },
    },
    yAxis: {
      ...yAxis,
      axisLabel: { ...yAxis.axisLabel, color: CHART_AXIS_TEXT },
      splitLine: { lineStyle: { color: CHART_GRID, type: 'dashed' } },
    },
    series,
  }
})
</script>

<template>
  <!-- vue-echarts 根元素的 height:100% 会覆盖工具类，固定外层高度并内联 100%，避免窄屏塌陷。 -->
  <div class="h-72 w-full">
    <VChart
      :option="option"
      autoresize
      style="height: 100%; width: 100%"
      :aria-label="`${label}趋势`"
    />
  </div>
</template>
