<script setup lang="ts">
import { computed } from 'vue'
import ModelMark from '@/components/common/ModelMark.vue'
import type { SubscriptionPlan } from '@/api/subscription'
import { planEngines, planModelScope } from '../logic'
const props = defineProps<{
  plan: Pick<SubscriptionPlan, 'code'>
  dailyLimit: number | string
  /** 采集目标目录中的引擎代码（已剔除全系统停用的模型）；null / 省略时用完整名单。 */
  engines?: readonly string[] | null
}>()
/** 体验版只列国内大模型，付费套餐列全部大模型；列出的都是套餐包含的模型。 */
const items = computed(() => planEngines(props.plan, props.engines))
const scope = computed(() => planModelScope(props.plan))
</script>

<template>
  <div class="space-y-2">
    <p class="text-xs text-muted-foreground">
      AI 引擎检测（{{ scope.label }}） ·
      <span class="font-medium text-foreground tabular-nums"
        >最高 {{ Number(dailyLimit) }} 次/天</span
      >
    </p>
    <ul
      class="flex flex-wrap items-center gap-1.5"
      :aria-label="`支持 ${items.length} 个 AI 大模型（${scope.label}）`"
    >
      <li v-for="engine in items" :key="engine.key" class="inline-flex">
        <ModelMark :engine="engine.key" size="lg" :title="engine.label" />
      </li>
    </ul>
  </div>
</template>
