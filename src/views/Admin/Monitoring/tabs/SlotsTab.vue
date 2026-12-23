<script setup lang="ts">
import { computed } from 'vue'
import { ListFilter, RefreshCw } from 'lucide-vue-next'
import MultiSelectChip from '@/components/common/MultiSelectChip.vue'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Skeleton } from '@/components/ui/skeleton'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import type { MonitoringScheduleKind, MonitoringSlotOutcome } from '@/api/adminMonitoring'
import { errorMessage } from '@/utils/request'
import IdFilterInput from '../components/IdFilterInput.vue'
import OverdueSheet from '../components/OverdueSheet.vue'
import SlotSummary from '../components/SlotSummary.vue'
import SlotsTable from '../components/SlotsTable.vue'
import {
  beijingDate,
  dateOptions,
  EMPTY_SLOT_FILTERS,
  KINDS,
  kindLabel,
  OUTCOME_COLUMNS,
  type SlotFilters,
} from '../logic'
import { useSlotsPage } from '../useSlotsPage'

const ALL = '__all__'
const page = useSlotsPage()
const { filters, list, summary } = page

function set<K extends keyof SlotFilters>(key: K, value: SlotFilters[K]) {
  page.update({ ...filters.value, [key]: value })
}
// 日期选项按进入页面时的北京时间生成（今天往前 30 天）；第一项「今天」对应空值（后端默认今天）。
const now = Date.now()
const today = beijingDate(now)
const dates = dateOptions(now)
const dateModel = computed({
  get: () => filters.value.date || today,
  set: (value: string) => set('date', value === today ? '' : value),
})
const kindModel = computed({
  get: () => filters.value.kind ?? ALL,
  set: (value: string) => set('kind', value === ALL ? null : (value as MonitoringScheduleKind)),
})
const reasonModel = computed({
  get: () => filters.value.skipCode ?? ALL,
  set: (value: string) => set('skipCode', value === ALL ? null : value),
})
const outcomeSource = {
  data: OUTCOME_COLUMNS.map((column) => ({ value: column.value, label: column.label })),
  loading: false,
  error: '',
}

/** 点汇总矩阵：类型与结果整体替换（保留日期、租户和品牌）。 */
function pickCell(kind: MonitoringScheduleKind | null, outcome: MonitoringSlotOutcome | null) {
  page.update({
    ...filters.value,
    kind,
    outcome: outcome ? [outcome] : [],
    skipCode: null,
    problemOnly: false,
  })
}
function pickProblem(kind: MonitoringScheduleKind | null) {
  page.update({ ...filters.value, kind, outcome: [], skipCode: null, problemOnly: true })
}
function pickReason(code: string) {
  page.update({ ...filters.value, skipCode: code, outcome: [] })
}
function pickTenant(tenantId: string) {
  page.update({ ...EMPTY_SLOT_FILTERS, date: filters.value.date, tenantId, problemOnly: true })
}
const overdueError = computed(() =>
  page.overdue.failure.value ? errorMessage(page.overdue.failure.value) : '',
)
</script>

<template>
  <div class="space-y-4">
    <div class="flex flex-wrap items-center gap-2">
      <Select v-model="dateModel">
        <SelectTrigger class="w-44" aria-label="日期（北京时间）"><SelectValue /></SelectTrigger>
        <SelectContent class="max-h-80">
          <SelectItem v-for="(value, index) in dates" :key="value" :value="value">
            {{ index === 0 ? `今天 ${value}` : value }}
          </SelectItem>
        </SelectContent>
      </Select>
      <span class="text-xs text-muted-foreground"
        >最早可看 30 天前；不自动刷新，汇总最多滞后 30 秒。</span
      >
      <Button
        class="ml-auto"
        variant="outline"
        size="sm"
        :disabled="list.loading.value"
        @click="list.reload"
      >
        <RefreshCw :class="{ 'animate-spin': list.loading.value }" />刷新
      </Button>
    </div>

    <SlotSummary
      v-if="summary"
      :summary="summary"
      :date="page.date.value || filters.date || today"
      @cell="pickCell"
      @problem="pickProblem"
      @reason="pickReason"
      @tenant="pickTenant"
      @overdue="page.overdueOpen.value = true"
    />
    <Skeleton v-else-if="list.loading.value" class="h-48 w-full" />

    <section class="flex flex-wrap items-start gap-2 rounded-xl border bg-card px-4 py-3">
      <Select v-model="kindModel">
        <SelectTrigger class="w-36" aria-label="计划类型"><SelectValue /></SelectTrigger>
        <SelectContent>
          <SelectItem :value="ALL">全部计划类型</SelectItem>
          <SelectItem v-for="kind in KINDS" :key="kind" :value="kind">
            {{ kindLabel(kind) }}
          </SelectItem>
        </SelectContent>
      </Select>
      <MultiSelectChip
        :icon="ListFilter"
        all-label="全部执行结果"
        :source="outcomeSource"
        :selected="filters.outcome"
        @update:selected="(value) => set('outcome', value as MonitoringSlotOutcome[])"
      />
      <Select v-model="reasonModel">
        <SelectTrigger class="w-64" aria-label="跳过原因"><SelectValue /></SelectTrigger>
        <SelectContent class="max-h-80">
          <SelectItem :value="ALL">全部跳过原因</SelectItem>
          <SelectItem
            v-for="option in page.reasons.value"
            :key="option.value"
            :value="option.value"
          >
            <span class="truncate">{{ option.label }}</span>
            <span class="ml-auto pl-2 text-xs text-muted-foreground tabular-nums">
              {{ option.normal ? '正常' : '异常' }} · {{ option.count }}
            </span>
          </SelectItem>
        </SelectContent>
      </Select>
      <label class="flex h-8 items-center gap-2 text-sm">
        <Checkbox
          :model-value="filters.problemOnly"
          @update:model-value="(checked) => set('problemOnly', checked === true)"
        />
        仅看异常
      </label>
      <IdFilterInput
        :model-value="filters.tenantId"
        label="租户 ID"
        @update:model-value="(value) => set('tenantId', value)"
      />
      <IdFilterInput
        :model-value="filters.siteId"
        label="品牌 ID"
        @update:model-value="(value) => set('siteId', value)"
      />
      <Button v-if="page.active.value" variant="ghost" size="sm" @click="page.clear">
        清空筛选
      </Button>
    </section>

    <SlotsTable
      :items="list.items.value"
      :loading="list.loading.value"
      :loaded="page.loaded.value"
      :error="page.errorText.value"
      :has-more="!!list.nextCursor.value"
      :filtered="page.active.value"
      @tenant="(id) => set('tenantId', id)"
      @site="(id) => set('siteId', id)"
      @load-more="list.loadMore"
      @reload="list.reload"
      @clear="page.clear"
    />

    <OverdueSheet
      :open="page.overdueOpen.value"
      :items="page.overdue.items.value"
      :loading="page.overdue.loading.value"
      :error="overdueError"
      :has-more="!!page.overdue.nextCursor.value"
      @close="page.overdueOpen.value = false"
      @load-more="page.overdue.loadMore"
      @reload="page.overdue.reload"
    />
  </div>
</template>
