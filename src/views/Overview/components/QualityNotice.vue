<script setup lang="ts">
import { computed } from 'vue'
import { AlertTriangle } from 'lucide-vue-next'
import type { Schema } from '@/types'
import { competitorUnavailableText } from '../logic'

const props = defineProps<{
  meta: Schema<'AnalyticsMeta'>
  quality: Schema<'DashboardQuality'>
  previousError: string
  groupsSkipped: boolean
  /** 是否提示竞品不可用（洞察页的对比依赖竞品）。 */
  competitorNotice?: boolean
}>()
const messages = computed(() => {
  const list: string[] = []
  const pending = Number(props.quality?.pendingAnalysisChecks ?? 0)
  const failed = Number(props.quality?.failedAnalysisChecks ?? 0)
  const unknown = Number(props.meta.answerCountsByChannel?.unknown ?? 0)
  if (unknown > 0) list.push(`有 ${unknown} 条有效回答未记录采集方式，已计入统计。`)
  if (props.meta.configurationOutdated)
    list.push('品牌配置已更新，当前分析仍基于旧配置，重算完成后数据会变化。')
  if (pending > 0) list.push(`有 ${pending} 条回答待分析，指标可能偏低。`)
  if (failed > 0) list.push(`有 ${failed} 条回答分析失败，未计入指标。`)
  if (props.previousError) list.push(`上一周期数据加载失败，环比暂不可用：${props.previousError}`)
  if (props.groupsSkipped) list.push('所选分组没有可用提问，本次未按分组筛选。')
  if (props.competitorNotice && props.quality?.competitorUnavailableReason)
    list.push(
      `${competitorUnavailableText(props.quality.competitorUnavailableReason)}，对比只显示本品牌。`,
    )
  return list
})
</script>

<template>
  <ul
    v-if="messages.length"
    class="space-y-1 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800"
    role="status"
  >
    <li v-for="message in messages" :key="message" class="flex items-start gap-1.5">
      <AlertTriangle class="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
      <span>{{ message }}</span>
    </li>
  </ul>
</template>
