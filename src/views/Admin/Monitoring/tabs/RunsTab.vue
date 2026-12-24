<script setup lang="ts">
import { computed } from 'vue'
import { ListFilter, RefreshCw } from 'lucide-vue-next'
import MultiSelectChip from '@/components/common/MultiSelectChip.vue'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import type { MonitoringRunState, MonitoringRunStatus } from '@/api/adminMonitoring'
import IdFilterInput from '../components/IdFilterInput.vue'
import NumberFilterInput from '../components/NumberFilterInput.vue'
import RunsTable from '../components/RunsTable.vue'
import {
  CHANNEL_OPTIONS,
  platformOptions,
  PROVIDER_OPTIONS,
  RANGE_OPTIONS,
  RUN_STATES,
  RUN_STATUSES,
  runStatus,
  STUCK_MAX,
  type RunFilters,
  type RunRange,
} from '../logic'
import { useRunsPage } from '../useRunsPage'

const ALL = '__all__'
const page = useRunsPage()
const { filters, list } = page

function set<K extends keyof RunFilters>(key: K, value: RunFilters[K]) {
  page.update({ ...filters.value, [key]: value })
}
const stateModel = computed({
  get: () => filters.value.state,
  set: (value: string) => set('state', value as MonitoringRunState),
})
const platformModel = computed({
  get: () => filters.value.platform ?? ALL,
  set: (value: string) => set('platform', value === ALL ? null : value),
})
const platforms = computed(() => platformOptions(filters.value.platform))
const channelModel = computed({
  get: () => filters.value.channel ?? ALL,
  set: (value: string) => set('channel', value === ALL ? null : (value as RunFilters['channel'])),
})
const providerModel = computed({
  get: () => filters.value.provider ?? ALL,
  set: (value: string) => set('provider', value === ALL ? null : value),
})
const rangeModel = computed({
  get: () => filters.value.range || ALL,
  set: (value: string) => set('range', value === ALL ? '' : (value as RunRange)),
})
const statusSource = {
  data: RUN_STATUSES.map((value) => ({ value, label: runStatus(value).label })),
  loading: false,
  error: '',
}
const defaultRange = computed(() =>
  filters.value.state === 'active' ? '不限创建时间' : '最近 24 小时（默认）',
)
</script>

<template>
  <div class="space-y-4">
    <section class="space-y-2 rounded-xl border bg-card px-4 py-3">
      <div class="flex flex-wrap items-center gap-2">
        <Select v-model="stateModel">
          <SelectTrigger class="w-32" aria-label="状态范围"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem v-for="item in RUN_STATES" :key="item.value" :value="item.value">
              {{ item.label }}
            </SelectItem>
          </SelectContent>
        </Select>
        <MultiSelectChip
          :icon="ListFilter"
          all-label="全部轮次状态"
          :source="statusSource"
          :selected="filters.status"
          @update:selected="(value) => set('status', value as MonitoringRunStatus[])"
        />
        <Select v-model="platformModel">
          <SelectTrigger class="w-40" aria-label="平台"><SelectValue /></SelectTrigger>
          <SelectContent class="max-h-80">
            <SelectItem :value="ALL">全部平台</SelectItem>
            <SelectGroup v-for="section in platforms" :key="section.group">
              <SelectLabel>{{ section.label }}</SelectLabel>
              <SelectItem v-for="item in section.options" :key="item.value" :value="item.value">
                {{ item.label }}
              </SelectItem>
            </SelectGroup>
          </SelectContent>
        </Select>
        <Select v-model="channelModel">
          <SelectTrigger class="w-32" aria-label="渠道"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem :value="ALL">全部渠道</SelectItem>
            <SelectItem v-for="item in CHANNEL_OPTIONS" :key="item.value" :value="item.value">
              {{ item.label }}
            </SelectItem>
          </SelectContent>
        </Select>
        <Select v-model="providerModel">
          <SelectTrigger
            class="w-44"
            aria-label="Provider"
            title="按接入方筛选，用于国外平台与历史轮次"
            ><SelectValue
          /></SelectTrigger>
          <SelectContent>
            <SelectItem :value="ALL">全部 Provider</SelectItem>
            <SelectItem v-for="item in PROVIDER_OPTIONS" :key="item.value" :value="item.value">
              {{ item.label }}
            </SelectItem>
          </SelectContent>
        </Select>
        <Select v-model="rangeModel">
          <SelectTrigger class="w-44" aria-label="创建时间范围"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem :value="ALL">{{ defaultRange }}</SelectItem>
            <SelectItem v-for="item in RANGE_OPTIONS" :key="item.value" :value="item.value">
              {{ item.label }}
            </SelectItem>
          </SelectContent>
        </Select>
        <NumberFilterInput
          :model-value="filters.minFailurePercent"
          label="失败率不低于"
          suffix="%"
          :min="0"
          :max="100"
          :disabled="filters.state === 'active'"
          hint="只对已结束的轮次；失败率 =（检测总数 − 成功）÷ 检测总数，未采集也算失败"
          @update:model-value="(value) => set('minFailurePercent', value)"
        />
        <NumberFilterInput
          :model-value="filters.stuckMinutes"
          label="卡住超过"
          suffix="分钟"
          :min="1"
          :max="STUCK_MAX"
          integer
          :disabled="filters.state === 'finished' || filters.minFailurePercent !== null"
          hint="只对进行中的轮次，按创建时间算；国内平台的低频轮次会进行较久，建议配合平台使用"
          @update:model-value="(value) => set('stuckMinutes', value)"
        />
        <label class="flex h-8 items-center gap-2 text-sm">
          <Checkbox
            :model-value="filters.backupOnly"
            @update:model-value="(checked) => set('backupOnly', checked === true)"
          />
          只看备用补采
        </label>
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
      <div class="flex flex-wrap items-start gap-2">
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
      </div>
      <p class="text-xs text-muted-foreground">
        按创建时间倒序，不自动刷新。失败率只对已结束的轮次，卡住时长只对进行中的轮次；跨度最长 7
        天。
        检测数取轮次行上的汇总：历史的桌面网页轮次失败按采集任务计、包含仍会重试的任务，进行中时失败偏大、未结束偏小。
      </p>
    </section>

    <RunsTable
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
  </div>
</template>
