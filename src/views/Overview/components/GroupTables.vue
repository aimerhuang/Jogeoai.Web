<script setup lang="ts">
import { computed } from 'vue'
import { Info, Loader2, TrendingDown, TrendingUp } from 'lucide-vue-next'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { formatDelta, formatMetric, groupDelta, METRICS, metricValue, type Metric } from '../logic'
import type { Group } from '../useDashboard'

const props = defineProps<{
  groups: Group[]
  canLoadMore: boolean
  loading: boolean
  error: string
  unavailableReason: string | null
}>()
const emit = defineEmits<{ loadMore: [] }>()
// 后端原因代码不直接展示给用户。
const emptyText = computed(() =>
  props.unavailableReason === 'NO_PROMPT_GROUP_DATA' || !props.unavailableReason
    ? '所选时间内没有可统计的提问分组数据'
    : `暂无分组数据（${props.unavailableReason}）`,
)
const HINT =
  '按「用户提问」中的提问分组统计（按提问当前所属分组，未归入分组的提问计入「未分组」）。环比 = 当前周期 − 上一等长周期（提及率为百分点）；颜色表示变好或变差，平均排名数值下降为变好。前期没有该分组或数据不可用时显示「-」。'

// 每张指标卡的行：当前值与后端给出的环比（不在前端推算）。
const tables = computed(() =>
  METRICS.map((metric) => ({
    ...metric,
    rows: props.groups.map((group) => ({
      // 「未分组」groupId 为 null；用户分组可能同名「未分组」，所以按 id 区分。
      key: group.groupId ?? '__ungrouped__',
      name: group.name,
      value: formatMetric(metricValue(group, metric.key), metric.key),
      delta: groupDelta(group, metric.key),
    })),
  })),
)
function deltaTitle(delta: { value: number; improved: boolean }, metric: Metric) {
  const sign = delta.value > 0 ? '+' : '−'
  return `较上期${delta.improved ? '变好' : '变差'}：${sign}${formatDelta({ ...delta, flat: false }, metric)}`
}
</script>

<template>
  <section aria-labelledby="group-tables-title">
    <div class="mb-3 flex items-center gap-1.5">
      <h2 id="group-tables-title" class="text-sm font-semibold">分组数据总览</h2>
      <Tooltip>
        <TooltipTrigger as-child>
          <Info class="size-3.5 cursor-help text-muted-foreground" aria-hidden="true" />
        </TooltipTrigger>
        <span class="sr-only">{{ HINT }}</span>
        <TooltipContent class="max-w-72">{{ HINT }}</TooltipContent>
      </Tooltip>
    </div>
    <p
      v-if="!groups.length"
      class="rounded-xl border border-dashed bg-card px-4 py-8 text-center text-sm text-muted-foreground"
    >
      {{ emptyText }}
    </p>
    <div v-else class="grid grid-cols-1 gap-4 lg:grid-cols-3">
      <div v-for="table in tables" :key="table.key" class="min-w-0">
        <!-- 指标名在卡片外上方，卡片内只有表格。 -->
        <h3 :id="`group-metric-${table.key}`" class="mb-2 text-sm font-medium">
          {{ table.label }}
        </h3>
        <div class="overflow-hidden rounded-xl border bg-card">
          <table class="w-full text-sm" :aria-labelledby="`group-metric-${table.key}`">
            <thead class="bg-muted/40 text-xs text-muted-foreground">
              <tr>
                <th scope="col" class="px-4 py-2.5 text-left font-medium">分组</th>
                <th scope="col" class="w-24 px-4 py-2.5 text-right font-medium">当前值</th>
                <th scope="col" class="w-24 px-4 py-2.5 text-right font-medium">环比</th>
              </tr>
            </thead>
            <tbody class="divide-y">
              <tr v-for="row in table.rows" :key="row.key">
                <td class="max-w-0 truncate px-4 py-3" :title="row.name">{{ row.name }}</td>
                <td class="px-4 py-3 text-right tabular-nums">{{ row.value }}</td>
                <td class="px-4 py-3 text-right">
                  <span
                    v-if="row.delta?.flat"
                    class="inline-flex items-center rounded bg-muted px-1.5 py-0.5 text-xs text-muted-foreground"
                  >
                    持平
                  </span>
                  <span
                    v-else-if="row.delta"
                    class="inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-xs font-medium tabular-nums"
                    :class="
                      row.delta.improved
                        ? 'bg-emerald-50 text-emerald-700'
                        : 'bg-rose-50 text-rose-700'
                    "
                    :title="deltaTitle(row.delta, table.key)"
                  >
                    <component
                      :is="row.delta.improved ? TrendingUp : TrendingDown"
                      class="size-3"
                      aria-hidden="true"
                    />
                    <span class="sr-only">{{ row.delta.improved ? '变好' : '变差' }}</span>
                    {{ formatDelta(row.delta, table.key) }}
                  </span>
                  <span v-else class="text-muted-foreground">-</span>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </div>
    <div v-if="canLoadMore || error" class="mt-3 flex items-center gap-3">
      <Button variant="outline" size="sm" :disabled="loading" @click="emit('loadMore')">
        <Loader2 v-if="loading" class="animate-spin" />
        加载更多分组
      </Button>
      <span v-if="error" class="text-xs text-rose-700">{{ error }}</span>
    </div>
  </section>
</template>
