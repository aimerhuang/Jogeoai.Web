<script setup lang="ts">
import { computed } from 'vue'
import { CalendarRange, RefreshCw, X } from 'lucide-vue-next'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { filterChipClass } from '@/components/common/filterChip'
import { tagClass } from '@/components/common/tag'
import DateRangePicker from '@/views/Insights/components/DateRangePicker.vue'
import AuditDetailSheet from './components/AuditDetailSheet.vue'
import AuditLogsTable from './components/AuditLogsTable.vue'
import {
  ACTION_OPTIONS,
  AUDIT_TIME_ZONE,
  TARGET_TYPE_OPTIONS,
  actionLabel,
  targetTypeLabel,
} from './logic'
import { useAuditLogsPage } from './useAuditLogsPage'

const ALL = '__all__'
const page = useAuditLogsPage()
const { filters, list, selected } = page

const actionModel = computed({
  get: () => filters.value.action ?? ALL,
  set: (value: string) => page.update({ ...filters.value, action: value === ALL ? null : value }),
})
const targetModel = computed({
  get: () => filters.value.targetType ?? ALL,
  set: (value: string) =>
    page.update({ ...filters.value, targetType: value === ALL ? null : value }),
})
// URL 带来的未知动作 / 目标类型也要能在下拉里显示原文。
const actionOptions = computed(() =>
  filters.value.action && !ACTION_OPTIONS.some((item) => item.value === filters.value.action)
    ? [...ACTION_OPTIONS, { value: filters.value.action, label: actionLabel(filters.value.action) }]
    : ACTION_OPTIONS,
)
const targetOptions = computed(() =>
  filters.value.targetType &&
  !TARGET_TYPE_OPTIONS.some((item) => item.value === filters.value.targetType)
    ? [
        ...TARGET_TYPE_OPTIONS,
        { value: filters.value.targetType, label: targetTypeLabel(filters.value.targetType) },
      ]
    : TARGET_TYPE_OPTIONS,
)
const targetIdModel = computed({
  get: () => filters.value.targetId,
  set: (value: string) => page.update({ ...filters.value, targetId: value }),
})
const mineModel = computed({
  get: () => filters.value.mine,
  set: (value: boolean) => page.update({ ...filters.value, mine: value }),
})
const rangeModel = computed({
  get: () => filters.value.range ?? page.defaultRange(),
  set: (value) => page.update({ ...filters.value, range: value }),
})
</script>

<template>
  <div class="mx-auto max-w-[1400px] space-y-5">
    <div class="flex flex-wrap items-start gap-4">
      <div class="min-w-0">
        <h2 class="text-xl font-semibold tracking-tight">审计日志</h2>
        <p class="mt-1 text-sm text-muted-foreground">
          后台写操作的留痕，按时间倒序；时间一律为北京时间。点击行查看变更前后的字段对比。
        </p>
      </div>
      <Button
        class="ml-auto"
        variant="ghost"
        size="icon"
        aria-label="刷新"
        :disabled="list.loading.value"
        @click="list.reload"
      >
        <RefreshCw :class="{ 'animate-spin': list.loading.value }" />
      </Button>
    </div>

    <section class="space-y-3 rounded-xl border bg-card px-4 py-3">
      <div class="flex flex-wrap items-center gap-2">
        <Select v-model="actionModel">
          <SelectTrigger class="w-44" aria-label="动作"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem :value="ALL">全部动作</SelectItem>
            <SelectItem v-for="item in actionOptions" :key="item.value" :value="item.value">
              {{ item.label }}
            </SelectItem>
          </SelectContent>
        </Select>
        <Select v-model="targetModel">
          <SelectTrigger class="w-36" aria-label="目标类型"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem :value="ALL">全部目标类型</SelectItem>
            <SelectItem v-for="item in targetOptions" :key="item.value" :value="item.value">
              {{ item.label }}
            </SelectItem>
          </SelectContent>
        </Select>
        <Input
          v-model="targetIdModel"
          class="w-64 font-mono text-xs"
          :disabled="!filters.targetType"
          :placeholder="filters.targetType ? '目标 ID' : '先选择目标类型再填目标 ID'"
          aria-label="目标 ID"
          maxlength="200"
        />
        <template v-if="filters.range">
          <DateRangePicker v-model="rangeModel" :time-zone="AUDIT_TIME_ZONE" />
          <Button
            variant="ghost"
            size="icon"
            class="size-8"
            aria-label="清除时间筛选"
            @click="page.update({ ...filters, range: null })"
          >
            <X />
          </Button>
        </template>
        <button
          v-if="!filters.range"
          type="button"
          :class="filterChipClass(false)"
          @click="page.update({ ...filters, range: page.defaultRange() })"
        >
          <CalendarRange class="size-3.5" aria-hidden="true" />
          时间：全部
        </button>
        <label class="ml-auto flex items-center gap-2 text-sm">
          <Switch v-model="mineModel" aria-label="只看我的操作" />
          只看我的操作
        </label>
      </div>
      <div v-if="page.tags.value.length" class="flex flex-wrap items-center gap-2">
        <span class="text-xs text-muted-foreground">已生效：</span>
        <span
          v-for="tag in page.tags.value"
          :key="tag.key"
          :class="tagClass('primary', 'h-6 gap-1')"
        >
          {{ tag.label }}
          <button
            type="button"
            class="rounded-sm hover:bg-primary/10"
            :aria-label="`移除筛选：${tag.label}`"
            @click="page.removeTag(tag.key)"
          >
            <X class="size-3" />
          </button>
        </span>
        <Button variant="ghost" size="sm" @click="page.clear">清空筛选</Button>
      </div>
    </section>

    <AuditLogsTable
      :items="list.items.value"
      :loading="list.loading.value"
      :loaded="page.loaded.value"
      :error="page.errorText.value"
      :has-more="!!list.nextCursor.value"
      :filtered="page.active.value"
      @open="selected = $event"
      @actor="page.filterByActor"
      @tenant="page.filterByTenant"
      @load-more="list.loadMore"
      @reload="list.reload"
      @clear="page.clear"
    />
    <AuditDetailSheet :row="selected" @close="selected = null" />
  </div>
</template>
