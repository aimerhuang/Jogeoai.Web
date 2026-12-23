<script setup lang="ts">
import { computed, ref } from 'vue'
import { use } from 'echarts/core'
import { PieChart } from 'echarts/charts'
import { TooltipComponent } from 'echarts/components'
import { CanvasRenderer } from 'echarts/renderers'
import VChart from 'vue-echarts'
import { CHART_GRID, CHART_INK, CHART_SURFACE } from '@/components/charts/theme'
import { formatNumber } from '@/utils/format'

use([PieChart, TooltipComponent, CanvasRenderer])

interface Slice {
  value: string
  label: string
  color: string
  count: number
}
const props = defineProps<{ slices: Slice[]; total: number; selected: string; disabled: boolean }>()
const emit = defineEmits<{ select: [category: string] }>()
const chart = ref<InstanceType<typeof VChart>>()

const option = computed(() => ({
  animation: false,
  tooltip: {
    trigger: 'item',
    confine: true,
    backgroundColor: CHART_SURFACE,
    borderColor: CHART_GRID,
    textStyle: { color: CHART_INK, fontSize: 12 },
    formatter: (params: { name: string; value: number; percent: number }) =>
      `${params.name}<br/><b>${formatNumber(params.value)}</b> 次 · ${params.percent.toFixed(1)}%`,
  },
  series: [
    {
      type: 'pie',
      radius: ['70%', '92%'],
      center: ['50%', '50%'],
      avoidLabelOverlap: true,
      label: { show: false },
      // 2px 白色间隙分隔相邻扇区，避免仅靠颜色区分。
      itemStyle: { borderColor: CHART_SURFACE, borderWidth: 2, borderRadius: 2 },
      emphasis: { scale: true, scaleSize: 3, itemStyle: { opacity: 1 } },
      blur: { itemStyle: { opacity: 0.35 } },
      data: props.slices
        .filter((item) => item.count > 0)
        .map((item) => ({
          name: item.label,
          value: item.count,
          itemStyle: {
            color: item.color,
            opacity: props.selected && props.selected !== item.value ? 0.3 : 1,
          },
        })),
    },
  ],
}))
function highlight(label?: string) {
  chart.value?.dispatchAction({ type: 'downplay', seriesIndex: 0 })
  if (label) chart.value?.dispatchAction({ type: 'highlight', seriesIndex: 0, name: label })
}
function onClick(event: { name?: string }) {
  if (props.disabled) return
  const slice = props.slices.find((item) => item.label === event.name)
  if (slice) emit('select', props.selected === slice.value ? '' : slice.value)
}
defineExpose({ highlight })
</script>

<template>
  <div class="relative mx-auto size-48">
    <VChart
      v-if="total > 0"
      ref="chart"
      :option="option"
      autoresize
      class="size-full"
      aria-hidden="true"
      @click="onClick"
    />
    <div
      v-else
      class="absolute inset-3 rounded-full border-[22px] border-muted"
      aria-hidden="true"
    />
    <div class="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
      <strong class="text-xl font-semibold tabular-nums tracking-tight">{{
        formatNumber(total)
      }}</strong>
      <span class="text-xs text-muted-foreground">引用次数</span>
    </div>
  </div>
</template>
