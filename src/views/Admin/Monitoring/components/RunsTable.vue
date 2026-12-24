<script setup lang="ts">
import { Loader2 } from 'lucide-vue-next'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { tagClass } from '@/components/common/tag'
import type { AdminMonitoringRunItem } from '@/api/adminMonitoring'
import ChannelBadge from '@/views/Admin/components/ChannelBadge.vue'
import {
  count,
  formatDuration,
  formatRate,
  formatTime,
  providerLabel,
  reasonLabel,
  runStatus,
} from '../logic'

defineProps<{
  items: AdminMonitoringRunItem[]
  loading: boolean
  loaded: boolean
  error: string
  hasMore: boolean
  filtered: boolean
}>()
const emit = defineEmits<{
  tenant: [tenantId: string]
  site: [siteId: string]
  loadMore: []
  reload: []
  clear: []
}>()
const COLUMNS = 9
const shortId = (id: string) => (id.length > 8 ? `${id.slice(0, 8)}…` : id)
</script>

<template>
  <div class="overflow-x-auto rounded-xl border bg-card">
    <table class="w-full min-w-[1400px] text-sm">
      <thead class="bg-muted/40 text-xs font-medium text-muted-foreground">
        <tr>
          <th scope="col" class="px-4 py-3 text-left font-medium">租户 / 品牌</th>
          <th scope="col" class="px-3 py-3 text-left font-medium">渠道 / Provider</th>
          <th scope="col" class="px-3 py-3 text-left font-medium">状态</th>
          <th scope="col" class="px-3 py-3 text-right font-medium">
            检测（总 / 成功 / 失败 / 未采集 / 未结束）
          </th>
          <th scope="col" class="px-3 py-3 text-right font-medium">失败率</th>
          <th scope="col" class="px-3 py-3 text-left font-medium">最多的错误码</th>
          <th scope="col" class="px-3 py-3 text-left font-medium">创建（北京时间）</th>
          <th scope="col" class="px-3 py-3 text-right font-medium">耗时</th>
          <th scope="col" class="px-4 py-3 text-left font-medium">轮次</th>
        </tr>
      </thead>
      <tbody v-if="loading && !items.length">
        <tr v-for="n in 6" :key="n">
          <td :colspan="COLUMNS" class="px-4 py-2.5"><Skeleton class="h-10 w-full" /></td>
        </tr>
      </tbody>
      <tbody v-else-if="!items.length">
        <tr>
          <td :colspan="COLUMNS" class="px-4 py-14 text-center text-sm text-muted-foreground">
            <template v-if="error">
              <p role="alert">加载失败：{{ error }}</p>
              <Button class="mt-3" variant="outline" size="sm" @click="emit('reload')">
                重试
              </Button>
            </template>
            <template v-else-if="!loaded">尚未加载轮次。</template>
            <template v-else-if="filtered">
              <p>没有符合条件的轮次。</p>
              <Button class="mt-3" variant="outline" size="sm" @click="emit('clear')">
                清空筛选
              </Button>
            </template>
            <template v-else>此刻没有进行中的轮次。</template>
          </td>
        </tr>
      </tbody>
      <tbody v-else class="divide-y">
        <tr v-for="row in items" :key="row.runId" class="align-top">
          <td class="max-w-[280px] px-4 py-2.5">
            <div class="flex items-center gap-1.5">
              <button
                type="button"
                class="min-w-0 truncate rounded-sm hover:underline focus-visible:underline focus-visible:outline-none"
                :title="`只看该租户：${row.tenant.name}`"
                @click="emit('tenant', row.tenant.tenantId)"
              >
                {{ row.tenant.name }}
              </button>
              <span v-if="row.tenant.isSystemTenant" :class="tagClass()">系统</span>
              <span v-if="row.tenant.status === 'frozen'" :class="tagClass('warn')">已冻结</span>
            </div>
            <button
              type="button"
              class="block max-w-full truncate rounded-sm text-xs text-muted-foreground hover:text-foreground hover:underline focus-visible:underline focus-visible:outline-none"
              :title="`只看该品牌：${row.site.name}`"
              @click="emit('site', row.site.siteId)"
            >
              {{ row.site.name }}
            </button>
          </td>
          <td class="px-3 py-2.5">
            <div class="flex flex-wrap items-center gap-1">
              <ChannelBadge v-for="channel in row.channels" :key="channel" :channel="channel" />
              <span
                v-if="count(row.backupTasks) > 0"
                :class="tagClass()"
                title="主渠道没有采到，由备用渠道补采的任务数"
                >备用补采 {{ count(row.backupTasks) }}</span
              >
              <span v-for="provider in row.providers" :key="provider" class="text-xs">
                {{ providerLabel(provider) }}
              </span>
              <span
                v-if="!row.providers.length && !row.channels.length"
                class="text-xs text-muted-foreground"
                >—</span
              >
            </div>
            <div class="mt-0.5 text-xs text-muted-foreground">
              {{ row.fromSchedule ? '计划时隙创建' : '手动或其他入口' }}
            </div>
          </td>
          <td class="px-3 py-2.5">
            <span :class="tagClass(runStatus(row.status).tone)">{{
              runStatus(row.status).label
            }}</span>
          </td>
          <td class="px-3 py-2.5 text-right whitespace-nowrap tabular-nums">
            {{ count(row.checks.total) }} /
            <span class="text-emerald-700">{{ count(row.checks.succeeded) }}</span> /
            <span :class="count(row.checks.failed) > 0 && 'text-rose-700'">{{
              count(row.checks.failed)
            }}</span>
            /
            <span :class="count(row.checks.notCollected) > 0 && 'text-amber-700'">{{
              count(row.checks.notCollected)
            }}</span>
            / {{ count(row.checks.open) }}
          </td>
          <td class="px-3 py-2.5 text-right tabular-nums">{{ formatRate(row.failureRate) }}</td>
          <td class="max-w-[220px] px-3 py-2.5">
            <template v-if="row.topErrorCode">
              <code class="block truncate font-mono text-xs" :title="row.topErrorCode">{{
                row.topErrorCode
              }}</code>
              <span v-if="reasonLabel(row.topErrorCode)" class="text-xs text-muted-foreground">
                {{ reasonLabel(row.topErrorCode) }}
              </span>
            </template>
            <span v-else class="text-muted-foreground">—</span>
          </td>
          <td class="px-3 py-2.5 whitespace-nowrap tabular-nums">
            {{ formatTime(row.createdAt) }}
            <div v-if="row.completedAt" class="text-xs text-muted-foreground">
              结束 {{ formatTime(row.completedAt) }}
            </div>
            <div v-else-if="row.startedAt" class="text-xs text-muted-foreground">
              开始 {{ formatTime(row.startedAt) }}
            </div>
          </td>
          <td class="px-3 py-2.5 text-right whitespace-nowrap tabular-nums">
            {{ formatDuration(row.durationSeconds) }}
          </td>
          <td class="px-4 py-2.5">
            <code class="font-mono text-xs text-muted-foreground" :title="row.runId">{{
              shortId(row.runId)
            }}</code>
          </td>
        </tr>
      </tbody>
    </table>
    <div v-if="items.length" class="flex items-center justify-between border-t px-4 py-2.5 text-xs">
      <span class="text-muted-foreground tabular-nums">已加载 {{ items.length }} 个轮次</span>
      <p v-if="error" class="text-rose-700" role="alert">{{ error }}</p>
      <Button
        v-if="hasMore"
        variant="outline"
        size="sm"
        :disabled="loading"
        @click="emit('loadMore')"
      >
        <Loader2 v-if="loading" class="animate-spin" />
        加载更多
      </Button>
      <span v-else class="text-muted-foreground">没有更多了</span>
    </div>
  </div>
</template>
