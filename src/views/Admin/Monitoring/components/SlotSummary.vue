<script setup lang="ts">
import { computed } from 'vue'
import { AlertTriangle } from 'lucide-vue-next'
import { tagClass } from '@/components/common/tag'
import type {
  AdminMonitoringSlotSummary,
  MonitoringScheduleKind,
  MonitoringSlotOutcome,
} from '@/api/adminMonitoring'
import { count, kindLabel, OUTCOME_COLUMNS, reasonLabel, topReasonText } from '../logic'

/** 当天汇总：计划类型 × 执行结果矩阵、跳过原因分布、异常租户、逾期计划数。点击各处即填上对应筛选。 */
const props = defineProps<{ summary: AdminMonitoringSlotSummary; date: string }>()
const emit = defineEmits<{
  cell: [kind: MonitoringScheduleKind | null, outcome: MonitoringSlotOutcome | null]
  problem: [kind: MonitoringScheduleKind | null]
  reason: [code: string]
  tenant: [tenantId: string]
  overdue: []
}>()

const totals = computed(() => {
  const sum = (pick: (row: AdminMonitoringSlotSummary['byKind'][number]) => unknown) =>
    props.summary.byKind.reduce((total, row) => total + count(pick(row) as number), 0)
  return {
    total: sum((row) => row.total),
    problem: sum((row) => row.problem),
    outcomes: OUTCOME_COLUMNS.map((column) => sum((row) => row.outcomes[column.key])),
  }
})
const overdue = computed(() => count(props.summary.overdueSchedules))
const tenantCount = computed(() => count(props.summary.problemTenantCount))
const cellClass =
  'rounded-sm px-1 tabular-nums hover:bg-primary-soft hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:text-muted-foreground'
const asKind = (kind: string) => kind as MonitoringScheduleKind
</script>

<template>
  <div class="space-y-3">
    <button
      v-if="overdue > 0"
      type="button"
      class="flex w-full items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-left text-sm text-rose-800 hover:bg-rose-100"
      @click="emit('overdue')"
    >
      <AlertTriangle class="size-4 shrink-0" aria-hidden="true" />
      此刻有 {{ overdue }} 个计划逾期未生成时隙（与所选日期无关），点击查看。
    </button>
    <p v-else class="text-xs text-muted-foreground">此刻没有逾期未生成时隙的计划。</p>

    <div class="overflow-x-auto rounded-xl border bg-card">
      <table class="w-full min-w-[1100px] text-sm">
        <caption class="px-4 pt-3 text-left text-xs text-muted-foreground">
          {{
            date
          }}（北京时间，按时隙物化时间归日）各计划类型的执行结果；汇总只受日期与系统租户开关影响。
        </caption>
        <thead class="text-xs font-medium text-muted-foreground">
          <tr>
            <th scope="col" class="px-4 py-2 text-left font-medium">计划类型</th>
            <th scope="col" class="px-2 py-2 text-right font-medium">合计</th>
            <th scope="col" class="px-2 py-2 text-right font-medium">异常</th>
            <th
              v-for="column in OUTCOME_COLUMNS"
              :key="column.value"
              scope="col"
              class="px-2 py-2 text-right font-medium"
            >
              {{ column.label }}
            </th>
          </tr>
        </thead>
        <tbody class="divide-y">
          <tr v-for="row in summary.byKind" :key="row.kind">
            <th scope="row" class="px-4 py-2 text-left font-medium">{{ kindLabel(row.kind) }}</th>
            <td class="px-2 py-2 text-right">
              <button
                type="button"
                :class="cellClass"
                :disabled="!count(row.total)"
                @click="emit('cell', asKind(row.kind), null)"
              >
                {{ count(row.total) }}
              </button>
            </td>
            <td class="px-2 py-2 text-right">
              <button
                type="button"
                :class="[cellClass, count(row.problem) > 0 && 'font-medium text-rose-700']"
                :disabled="!count(row.problem)"
                @click="emit('problem', asKind(row.kind))"
              >
                {{ count(row.problem) }}
              </button>
            </td>
            <td v-for="column in OUTCOME_COLUMNS" :key="column.value" class="px-2 py-2 text-right">
              <button
                type="button"
                :class="[
                  cellClass,
                  column.problem && count(row.outcomes[column.key]) > 0 && 'text-rose-700',
                ]"
                :disabled="!count(row.outcomes[column.key])"
                @click="emit('cell', asKind(row.kind), column.value)"
              >
                {{ count(row.outcomes[column.key]) }}
              </button>
            </td>
          </tr>
          <tr class="bg-muted/20 font-medium">
            <th scope="row" class="px-4 py-2 text-left">全部</th>
            <td class="px-2 py-2 text-right tabular-nums">{{ totals.total }}</td>
            <td class="px-2 py-2 text-right">
              <button
                type="button"
                :class="[cellClass, totals.problem > 0 && 'text-rose-700']"
                :disabled="!totals.problem"
                @click="emit('problem', null)"
              >
                {{ totals.problem }}
              </button>
            </td>
            <td
              v-for="(value, index) in totals.outcomes"
              :key="OUTCOME_COLUMNS[index]!.value"
              class="px-2 py-2 text-right"
            >
              <button
                type="button"
                :class="cellClass"
                :disabled="!value"
                @click="emit('cell', null, OUTCOME_COLUMNS[index]!.value)"
              >
                {{ value }}
              </button>
            </td>
          </tr>
        </tbody>
      </table>
    </div>

    <div class="grid grid-cols-1 gap-3 lg:grid-cols-2">
      <section class="rounded-xl border bg-card px-4 py-3">
        <h4 class="text-sm font-semibold">跳过原因</h4>
        <p v-if="!summary.skipReasons.length" class="mt-2 text-sm text-muted-foreground">
          当天没有被跳过的时隙。
        </p>
        <ul v-else class="mt-2 divide-y text-sm">
          <li
            v-for="reason in summary.skipReasons"
            :key="reason.code"
            class="flex items-center gap-2 py-1.5"
          >
            <button
              type="button"
              class="min-w-0 flex-1 truncate rounded-sm text-left hover:underline focus-visible:underline focus-visible:outline-none"
              :title="`按原因筛选：${reason.code}`"
              @click="emit('reason', reason.code)"
            >
              <code class="font-mono text-xs">{{ reason.code }}</code>
              <span v-if="reasonLabel(reason.code)" class="ml-1.5 text-xs text-muted-foreground">
                {{ reasonLabel(reason.code) }}
              </span>
            </button>
            <span :class="tagClass(reason.normal ? 'neutral' : 'bad')">
              {{ reason.normal ? '正常跳过' : '异常' }}
            </span>
            <span class="w-24 shrink-0 text-right text-xs text-muted-foreground tabular-nums">
              {{ count(reason.count) }} 个 · {{ count(reason.tenants) }} 租户
            </span>
          </li>
        </ul>
      </section>
      <section class="rounded-xl border bg-card px-4 py-3">
        <h4 class="text-sm font-semibold">
          异常租户
          <span class="ml-1 text-xs font-normal text-muted-foreground tabular-nums">
            共 {{ tenantCount }} 个<template v-if="tenantCount > summary.problemTenants.length"
              >，只列出异常时隙最多的 {{ summary.problemTenants.length }} 个</template
            >
          </span>
        </h4>
        <p v-if="!summary.problemTenants.length" class="mt-2 text-sm text-muted-foreground">
          当天没有异常时隙。
        </p>
        <ul v-else class="mt-2 max-h-72 divide-y overflow-y-auto text-sm">
          <li
            v-for="item in summary.problemTenants"
            :key="item.tenant.tenantId"
            class="flex items-center gap-2 py-1.5"
          >
            <button
              type="button"
              class="min-w-0 flex-1 truncate rounded-sm text-left hover:underline focus-visible:underline focus-visible:outline-none"
              :title="`只看该租户的异常时隙：${item.tenant.name}`"
              @click="emit('tenant', item.tenant.tenantId)"
            >
              {{ item.tenant.name }}
            </button>
            <span v-if="item.tenant.isSystemTenant" :class="tagClass()">系统</span>
            <span class="max-w-56 truncate text-xs text-muted-foreground" :title="item.topReason">
              {{ topReasonText(item.topReason) }}
            </span>
            <span class="w-14 shrink-0 text-right text-xs font-medium text-rose-700 tabular-nums">
              {{ count(item.problemSlots) }} 个
            </span>
          </li>
        </ul>
      </section>
    </div>
  </div>
</template>
