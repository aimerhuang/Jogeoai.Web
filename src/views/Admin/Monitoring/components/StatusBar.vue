<script setup lang="ts">
import { computed } from 'vue'
import { RefreshCw } from 'lucide-vue-next'
import { Button } from '@/components/ui/button'
import { tagClass } from '@/components/common/tag'
import type { CloroPool, CollectionCapacity } from '@/api/adminMonitoring'
import { formatNumber } from '@/utils/format'
import { resolveModelName } from '@/utils/modelName'
import ChannelBadge from '@/views/Admin/components/ChannelBadge.vue'
import { capacityRows, formatTime, poolCounts, poolStatus } from '../logic'
import type { StatusSource } from '../useMonitoringStatus'

const props = defineProps<{
  pool: StatusSource<CloroPool>
  capacity: StatusSource<CollectionCapacity[]>
}>()
const emit = defineEmits<{ refresh: [] }>()

const counts = computed(() => (props.pool.data ? poolCounts(props.pool.data) : null))
const poolItems = computed(() => {
  const value = counts.value
  if (!value) return []
  return [
    { label: '可用', value: value.available },
    { label: '冷却', value: value.cooling },
    { label: '耗尽', value: value.exhausted },
    { label: '失效', value: value.invalid },
  ]
})
const status = computed(() => (props.pool.data ? poolStatus(props.pool.data.status) : null))
const rows = computed(() => (props.capacity.data ? capacityRows(props.capacity.data) : []))
const loading = computed(() => props.pool.loading || props.capacity.loading)
const stale = '刷新失败，显示上一份数据'
</script>

<template>
  <section
    aria-label="采集资源状态"
    class="grid grid-cols-1 gap-x-8 gap-y-4 rounded-xl border bg-card p-4 text-sm lg:grid-cols-[18rem_minmax(0,1fr)]"
  >
    <!-- Cloro key 池 -->
    <div class="min-w-0">
      <div class="flex h-7 items-center gap-2">
        <h3 class="text-xs font-medium text-muted-foreground">Cloro key 池</h3>
        <span v-if="status" :class="tagClass(status.tone)">{{ status.label }}</span>
      </div>
      <p v-if="pool.error && !pool.data" class="mt-2 text-muted-foreground" role="status">
        暂时无法获取
      </p>
      <p v-else-if="!pool.data" class="mt-2 text-muted-foreground">加载中…</p>
      <template v-else-if="counts">
        <dl class="mt-2 grid grid-cols-4 gap-2">
          <div v-for="item in poolItems" :key="item.label">
            <dt class="text-xs text-muted-foreground">{{ item.label }}</dt>
            <dd class="mt-0.5 text-base font-semibold tabular-nums">{{ item.value }}</dd>
          </div>
        </dl>
        <p class="mt-2 text-xs text-muted-foreground tabular-nums">
          共 {{ counts.total }} 个 · 剩余额度 {{ formatNumber(pool.data.knownCreditsRemaining, 2) }}
          <template v-if="pool.data.nextAvailableAt">
            · 下次可用 {{ formatTime(pool.data.nextAvailableAt) }}
          </template>
        </p>
        <p v-if="pool.data.unavailableReason" class="mt-1 text-xs text-rose-700">
          {{ pool.data.unavailableReason.message || pool.data.unavailableReason.code }}
        </p>
        <p v-if="pool.error" class="mt-1 text-xs text-muted-foreground" role="status">
          {{ stale }}
        </p>
      </template>
    </div>

    <!-- 采集容量：每个「平台 + 渠道」一行 -->
    <div class="min-w-0">
      <div class="flex h-7 items-center justify-between gap-2">
        <h3 class="text-xs font-medium text-muted-foreground">采集容量</h3>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="刷新采集资源状态"
          :disabled="loading"
          @click="emit('refresh')"
        >
          <RefreshCw :class="{ 'animate-spin': loading }" />
        </Button>
      </div>
      <p v-if="capacity.error && !capacity.data" class="mt-2 text-muted-foreground" role="status">
        暂时无法获取
      </p>
      <p v-else-if="!capacity.data" class="mt-2 text-muted-foreground">加载中…</p>
      <p v-else-if="!rows.length" class="mt-2 text-muted-foreground">没有可显示的采集容量</p>
      <!-- 每个平台最多两行，限高滚动，避免把页签内容推得太远。 -->
      <div v-else class="mt-1 max-h-60 overflow-auto">
        <table class="w-full tabular-nums">
          <thead class="sticky top-0 bg-card text-xs text-muted-foreground">
            <tr class="border-b">
              <th scope="col" class="py-1.5 pr-3 text-left font-medium">平台</th>
              <th
                scope="col"
                class="px-2 py-1.5 whitespace-nowrap sm:w-20 sm:px-3 text-right font-medium"
              >
                待领取
              </th>
              <th
                scope="col"
                class="px-2 py-1.5 whitespace-nowrap sm:w-20 sm:px-3 text-right font-medium"
              >
                进行中
              </th>
              <th
                scope="col"
                class="px-2 py-1.5 whitespace-nowrap sm:w-20 sm:px-3 text-right font-medium"
              >
                周容量
              </th>
              <th
                scope="col"
                class="py-1.5 pl-2 whitespace-nowrap sm:w-20 sm:pl-3 text-right font-medium"
              >
                周需求
              </th>
            </tr>
          </thead>
          <tbody>
            <tr
              v-for="row in rows"
              :key="`${row.platformKey}:${row.channel}`"
              :title="`预计排不到 ${row.expectedUncollected}`"
            >
              <td class="py-1 pr-3">
                <span class="flex flex-wrap items-center gap-1.5">
                  {{ resolveModelName(row.platformKey) }}
                  <ChannelBadge :channel="row.channel" />
                  <span v-if="!row.available" :class="tagClass('warn')">入口停用</span>
                  <span
                    v-if="row.paused"
                    :class="tagClass('warn')"
                    :title="row.pauseReason ? `暂停原因：${row.pauseReason}` : undefined"
                    >已暂停</span
                  >
                </span>
              </td>
              <td class="px-2 py-1 text-right sm:px-3">{{ row.waiting }}</td>
              <td class="px-2 py-1 text-right sm:px-3">{{ row.inProgress }}</td>
              <td class="px-2 py-1 text-right sm:px-3">
                {{ row.weeklyCapacity.toLocaleString('zh-CN') }}
              </td>
              <td class="py-1 pl-2 text-right sm:pl-3">
                {{ row.weeklyDemand.toLocaleString('zh-CN') }}
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <p v-if="capacity.error && capacity.data" class="mt-1 text-xs text-muted-foreground">
        {{ stale }}
      </p>
    </div>
  </section>
</template>
