<script setup lang="ts">
import { computed } from 'vue'
import SubjectTrendChart from '@/components/charts/SubjectTrendChart.vue'
import type { Schema } from '@/types'
import { trendChartData, type Metric } from '../logic'

/** 概览品牌趋势：本品牌实线 + 竞品虚线；曝光效果分数只画本品牌。 */
const props = defineProps<{
  view: Pick<Schema<'BrandDashboardView'>, 'trend' | 'subjectTrends'>
  metric: Metric
  brandName: string
}>()
const data = computed(() => trendChartData(props.view, props.metric, props.brandName))
</script>

<template>
  <SubjectTrendChart :dates="data.dates" :series="data.series" :metric="metric" />
</template>
