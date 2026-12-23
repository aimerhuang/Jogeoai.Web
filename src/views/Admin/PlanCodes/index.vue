<script setup lang="ts">
import { computed } from 'vue'
import { Plus, RefreshCw, X } from 'lucide-vue-next'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { useSubscriptionStore } from '@/stores/subscription'
import BatchDialog from './components/BatchDialog.vue'
import CodesTable from './components/CodesTable.vue'
import RevealCodesDialog from './components/RevealCodesDialog.vue'
import RevokeDialog from './components/RevokeDialog.vue'
import { STATUS_OPTIONS } from './logic'
import { usePlanCodesPage } from './usePlanCodesPage'

const ALL = '__all__'
const subscription = useSubscriptionStore()
const page = usePlanCodesPage()
const { filters, list, batchOpen, reveal, revokeTarget } = page
const planName = (code: string) =>
  subscription.plans.find((plan) => plan.code === code)?.name ?? code
const statusModel = computed({
  get: () => filters.value.status || ALL,
  set: (value: string) => {
    filters.value = {
      ...filters.value,
      status: value === ALL ? '' : (value as (typeof filters.value)['status']),
    }
  },
})
const planModel = computed({
  get: () => filters.value.planCode || ALL,
  set: (value: string) => {
    filters.value = { ...filters.value, planCode: value === ALL ? '' : value }
  },
})
const hasFilters = computed(
  () => !!(filters.value.batchId || filters.value.status || filters.value.planCode),
)
</script>

<template>
  <div class="mx-auto max-w-[1400px] space-y-5">
    <div class="flex flex-wrap items-start gap-4">
      <div class="min-w-0">
        <h2 class="text-xl font-semibold tracking-tight">兑换码管理</h2>
        <p class="mt-1 text-sm text-muted-foreground">
          生成套餐卡密批次、按批次 / 状态 / 套餐查询，并作废未使用的卡密；列表只显示末 4 位。
        </p>
      </div>
      <div class="ml-auto flex items-center gap-2">
        <Button
          variant="ghost"
          size="icon"
          aria-label="刷新"
          :disabled="list.loading.value"
          @click="list.reload"
        >
          <RefreshCw :class="{ 'animate-spin': list.loading.value }" />
        </Button>
        <Button @click="batchOpen = true">
          <Plus />
          生成卡密
        </Button>
      </div>
    </div>

    <section class="flex flex-wrap items-center gap-2 rounded-xl border bg-card px-4 py-3">
      <Input
        :model-value="filters.batchId"
        class="w-72 font-mono text-xs"
        placeholder="批次 ID"
        aria-label="批次 ID"
        @update:model-value="(value) => (filters = { ...filters, batchId: String(value) })"
      />
      <Select v-model="statusModel">
        <SelectTrigger class="w-32" aria-label="状态"><SelectValue /></SelectTrigger>
        <SelectContent>
          <SelectItem :value="ALL">全部状态</SelectItem>
          <SelectItem v-for="item in STATUS_OPTIONS" :key="item.value" :value="item.value">
            {{ item.label }}
          </SelectItem>
        </SelectContent>
      </Select>
      <Select v-model="planModel">
        <SelectTrigger class="w-36" aria-label="套餐"><SelectValue /></SelectTrigger>
        <SelectContent>
          <SelectItem :value="ALL">全部套餐</SelectItem>
          <SelectItem v-for="plan in page.planOptions.value" :key="plan.code" :value="plan.code">
            {{ plan.name }}
          </SelectItem>
        </SelectContent>
      </Select>
      <Button v-if="hasFilters" variant="ghost" size="sm" @click="page.resetFilters">
        <X />
        清除筛选
      </Button>
    </section>

    <CodesTable
      :items="list.items.value"
      :loading="list.loading.value"
      :error="list.error.value"
      :has-more="!!list.nextCursor.value"
      :plan-name="planName"
      @revoke="revokeTarget = $event"
      @load-more="list.loadMore"
      @reload="list.reload"
    />

    <BatchDialog
      v-model:open="batchOpen"
      :plans="page.planOptions.value"
      :busy="page.creating.value"
      :errors="page.batchErrors.value"
      @submit="page.createBatch"
    />
    <RevealCodesDialog
      :result="reveal"
      :plan-name="reveal ? planName(reveal.batch.planCode) : ''"
      @close="page.closeReveal"
    />
    <RevokeDialog
      :target="revokeTarget"
      :busy="page.revoking.value"
      :error="page.revokeReasonError.value"
      @update:open="(value) => !value && (revokeTarget = null)"
      @confirm="page.confirmRevoke"
    />
  </div>
</template>
