<script setup lang="ts">
import { computed } from 'vue'
import { RefreshCw } from 'lucide-vue-next'
import { Button } from '@/components/ui/button'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import AlertDetailSheet from './components/AlertDetailSheet.vue'
import AlertsTable from './components/AlertsTable.vue'
import { SEVERITY_LABELS, SOURCE_LABELS, STATUS_LABELS, type AlertFilters } from './logic'
import { useSystemAlertsPage } from './useSystemAlertsPage'

const ALL = '__all__'
const page = useSystemAlertsPage()
const { filters, list, selected, saving, saveError } = page

const SELECTS = [
  { key: 'status', label: '状态', all: '全部状态', labels: STATUS_LABELS },
  { key: 'severity', label: '级别', all: '全部级别', labels: SEVERITY_LABELS },
  { key: 'source', label: '来源', all: '全部来源', labels: SOURCE_LABELS },
] as const
function choose(key: keyof AlertFilters, value: unknown) {
  page.update({ [key]: value === ALL ? null : value } as Partial<AlertFilters>)
}
const emptyText = computed(() =>
  page.active.value ? '没有符合条件的告警。' : '没有未处理的告警。',
)
</script>

<template>
  <div class="mx-auto max-w-[1400px] space-y-5">
    <div class="flex flex-wrap items-start gap-4">
      <div class="min-w-0">
        <h2 class="text-xl font-semibold tracking-tight">系统告警</h2>
        <p class="mt-1 text-sm text-muted-foreground">
          接口与回答分析的故障，同类合并成一条；已处理的告警再次发生会变回未处理。
        </p>
      </div>
      <Button
        class="ml-auto"
        variant="ghost"
        size="icon"
        aria-label="刷新"
        :disabled="list.loading.value"
        @click="page.refresh"
      >
        <RefreshCw :class="{ 'animate-spin': list.loading.value }" />
      </Button>
    </div>

    <section
      class="flex flex-wrap items-center gap-2 rounded-xl border bg-card px-4 py-3"
      aria-label="筛选"
    >
      <Select
        v-for="item in SELECTS"
        :key="item.key"
        :model-value="filters[item.key] ?? ALL"
        @update:model-value="choose(item.key, $event)"
      >
        <SelectTrigger class="w-36" :aria-label="item.label"><SelectValue /></SelectTrigger>
        <SelectContent>
          <SelectItem :value="ALL">{{ item.all }}</SelectItem>
          <SelectItem v-for="(label, value) in item.labels" :key="value" :value="value">
            {{ label }}
          </SelectItem>
        </SelectContent>
      </Select>
      <Button v-if="page.active.value" variant="ghost" size="sm" @click="page.clear">
        恢复默认筛选
      </Button>
    </section>

    <AlertsTable
      :items="list.items.value"
      :loading="list.loading.value"
      :loaded="page.loaded.value"
      :error="page.errorText.value"
      :has-more="!!list.nextCursor.value"
      :empty-text="emptyText"
      @open="page.open"
      @load-more="list.loadMore"
      @reload="page.refresh"
    />
    <AlertDetailSheet
      :row="selected"
      :saving="saving"
      :error="saveError"
      @close="page.open(null)"
      @set-status="page.setStatus"
    />
  </div>
</template>
