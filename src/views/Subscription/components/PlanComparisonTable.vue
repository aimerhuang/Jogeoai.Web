<script setup lang="ts">
import { computed } from 'vue'
import { Check, Minus } from 'lucide-vue-next'
import type { SubscriptionPlan } from '@/api/subscription'
import { FEATURE_ROWS, formatCredits, formatLimit, planModelScope, priceView } from '../logic'

const props = defineProps<{ plans: SubscriptionPlan[]; currentCode: string | null }>()

type Cell = { kind: 'text'; value: string } | { kind: 'flag'; value: boolean }
const rows = computed<{ label: string; cells: Cell[] }[]>(() => {
  const text = (label: string, pick: (plan: SubscriptionPlan) => string) => ({
    label,
    cells: props.plans.map((plan) => ({ kind: 'text', value: pick(plan) }) as Cell),
  })
  const flag = (label: string, pick: (plan: SubscriptionPlan) => boolean) => ({
    label,
    cells: props.plans.map((plan) => ({ kind: 'flag', value: pick(plan) }) as Cell),
  })
  return [
    text('定位', (plan) => plan.tagline),
    text('月付价格', (plan) => {
      const price = priceView(plan)
      return `${price.amount}${price.unit}`
    }),
    text('品牌数上限', (plan) => formatLimit(plan.limits.maxBrands)),
    text('成员数上限（含所有者）', (plan) => formatLimit(plan.limits.maxMembers)),
    text('监控提问上限', (plan) => formatLimit(plan.limits.maxPrompts)),
    text('竞品对比上限（每品牌）', (plan) => formatLimit(plan.limits.maxCompetitorsPerBrand)),
    text('一次性赠送积分', (plan) => formatCredits(plan.signupCredits)),
    text('每月积分额度', (plan) =>
      Number(plan.monthlyCredits) > 0 ? formatCredits(plan.monthlyCredits) : '—',
    ),
    text('大模型日级监控频次', (plan) => `${Number(plan.dailyMonitoringLimit)} 次/天`),
    text('支持的 AI 大模型', (plan) => planModelScope(plan).label),
    ...FEATURE_ROWS.map((row) => flag(row.label, (plan) => plan.features[row.key])),
  ]
})
</script>

<template>
  <div class="overflow-x-auto rounded-xl border bg-card">
    <table class="w-full min-w-[720px] text-sm">
      <thead class="bg-muted/40 text-xs text-muted-foreground">
        <tr>
          <th scope="col" class="w-48 px-4 py-3 text-left font-medium">套餐</th>
          <th
            v-for="plan in plans"
            :key="plan.code"
            scope="col"
            class="px-4 py-3 text-center font-medium"
            :class="plan.code === currentCode && 'text-primary'"
          >
            <span class="text-sm font-semibold text-foreground">{{ plan.name }}</span>
            <span v-if="plan.code === currentCode" class="ml-1 text-xs text-primary">当前</span>
            <span v-else-if="plan.recommended" class="ml-1 text-xs text-primary">推荐</span>
          </th>
        </tr>
      </thead>
      <tbody class="divide-y">
        <tr v-for="row in rows" :key="row.label">
          <th scope="row" class="px-4 py-2.5 text-left font-normal text-muted-foreground">
            {{ row.label }}
          </th>
          <td
            v-for="(cell, index) in row.cells"
            :key="index"
            class="px-4 py-2.5 text-center tabular-nums"
            :class="plans[index]?.code === currentCode && 'bg-primary/[0.03]'"
          >
            <template v-if="cell.kind === 'text'">{{ cell.value }}</template>
            <Check v-else-if="cell.value" class="mx-auto size-4 text-primary" aria-label="支持" />
            <Minus v-else class="mx-auto size-4 text-muted-foreground/50" aria-label="不支持" />
          </td>
        </tr>
      </tbody>
    </table>
  </div>
</template>
