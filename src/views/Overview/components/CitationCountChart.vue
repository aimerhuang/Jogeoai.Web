<script setup lang="ts">
import { computed } from 'vue'
import { use } from 'echarts/core'
import { LineChart } from 'echarts/charts'
import { GridComponent, LegendComponent, TooltipComponent } from 'echarts/components'
import { CanvasRenderer } from 'echarts/renderers'
import VChart from 'vue-echarts'
import {
  CHART_AXIS_TEXT,
  CHART_BRAND,
  CHART_GRID,
  CHART_LEGEND_TEXT,
  CHART_NEUTRAL,
} from '@/components/charts/theme'
import { formatMonthDay, formatNumber } from '@/utils/format'

use([LineChart, GridComponent, LegendComponent, TooltipComponent, CanvasRenderer])

/**
 * 引用次数逐日折线（域名详情抽屉）：「全部引用次数」灰色带面积，「我的引用次数」橄榄绿实线。
 * 日期为快照时区的当地日期，后端已补零，0 是真实数值而不是缺数。
 */
const props = defineProps<{ dates: string[]; all: number[]; mine: number[] }>()

const ALL_COLOR = CHART_NEUTRAL
const MINE_COLOR = CHART_BRAND

const option = computed(() => ({
  tooltip: {
    trigger: 'axis',
    valueFormatter: (value: unknown) => formatNumber(value),
  },
  legend: {
    top: 0,
    left: 0,
    icon: 'roundRect',
    itemWidth: 10,
    itemHeight: 10,
    textStyle: { color: CHART_LEGEND_TEXT },
  },
  grid: { left: 40, right: 16, top: 36, bottom: 28 },
  xAxis: {
    type: 'category',
    boundaryGap: false,
    data: props.dates,
    axisLine: { lineStyle: { color: CHART_GRID } },
    axisTick: { show: false },
    axisLabel: { color: CHART_AXIS_TEXT, formatter: formatMonthDay },
  },
  yAxis: {
    type: 'value',
    min: 0,
    minInterval: 1,
    axisLabel: { color: CHART_AXIS_TEXT },
    splitLine: { lineStyle: { color: CHART_GRID, type: 'dashed' } },
  },
  series: [
    {
      name: '全部引用次数',
      type: 'line',
      smooth: true,
      smoothMonotone: 'x',
      showSymbol: props.dates.length <= 31,
      symbolSize: 5,
      z: 2,
      itemStyle: { color: ALL_COLOR },
      lineStyle: { width: 1.75, color: ALL_COLOR },
      areaStyle: { color: ALL_COLOR, opacity: 0.15 },
      data: props.all,
    },
    {
      name: '我的引用次数',
      type: 'line',
      smooth: true,
      smoothMonotone: 'x',
      showSymbol: props.dates.length <= 31,
      symbolSize: 5,
      z: 3,
      itemStyle: { color: MINE_COLOR },
      lineStyle: { width: 2.5, color: MINE_COLOR },
      data: props.mine,
    },
  ],
}))
</script>

<template>
  <!-- vue-echarts 根元素的 height:100% 会覆盖工具类，固定外层高度并内联 100%。 -->
  <div class="h-60 w-full">
    <VChart :option="option" autoresize style="height: 100%; width: 100%" aria-label="引用趋势" />
  </div>
</template>
