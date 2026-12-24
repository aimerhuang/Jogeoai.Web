<script setup lang="ts">
import { Loader2 } from 'lucide-vue-next'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { tagClass } from '@/components/common/tag'
import type { SystemAlert } from '@/api/systemAlerts'
import { formatNumber } from '@/utils/format'
import { formatAuditTime } from '@/views/Admin/AuditLogs/logic'
import {
  alertLocation,
  alertTitle,
  severityLabel,
  severityTone,
  siteText,
  statusLabel,
  statusTone,
  tenantText,
} from '../logic'

defineProps<{
  items: SystemAlert[]
  loading: boolean
  loaded: boolean
  error: string
  hasMore: boolean
  emptyText: string
}>()
const emit = defineEmits<{ open: [row: SystemAlert]; loadMore: []; reload: [] }>()
const COLUMNS = 7
</script>

<template>
  <div class="overflow-x-auto rounded-xl border bg-card">
    <table class="w-full min-w-[940px] text-sm">
      <thead class="bg-muted/40 text-xs font-medium text-muted-foreground">
        <tr>
          <th scope="col" class="px-4 py-3 text-left font-medium">级别</th>
          <th scope="col" class="px-3 py-3 text-left font-medium">内容</th>
          <th scope="col" class="px-3 py-3 text-left font-medium">位置</th>
          <th scope="col" class="px-3 py-3 text-right font-medium">次数</th>
          <th scope="col" class="px-3 py-3 text-left font-medium">最近发生（北京时间）</th>
          <th scope="col" class="px-3 py-3 text-left font-medium">最近受影响</th>
          <th scope="col" class="px-4 py-3 text-left font-medium">状态</th>
        </tr>
      </thead>
      <tbody v-if="loading && !items.length">
        <tr v-for="n in 6" :key="n">
          <td :colspan="COLUMNS" class="px-4 py-2.5"><Skeleton class="h-9 w-full" /></td>
        </tr>
      </tbody>
      <tbody v-else-if="!items.length">
        <tr>
          <td :colspan="COLUMNS" class="px-4 py-14 text-center text-sm text-muted-foreground">
            <template v-if="error">
              <p role="alert">加载失败：{{ error }}</p>
              <Button class="mt-3" variant="outline" size="sm" @click="emit('reload')">重试</Button>
            </template>
            <template v-else-if="!loaded">尚未加载告警。</template>
            <template v-else>{{ emptyText }}</template>
          </td>
        </tr>
      </tbody>
      <tbody v-else class="divide-y">
        <tr
          v-for="row in items"
          :key="row.id"
          class="cursor-pointer align-top transition-colors hover:bg-muted/40 focus-within:bg-muted/40"
          @click="emit('open', row)"
        >
          <td class="px-4 py-2.5">
            <span :class="tagClass(severityTone(row.severity))">
              {{ severityLabel(row.severity) }}
            </span>
          </td>
          <td class="max-w-[260px] px-3 py-2.5">
            <button
              type="button"
              class="text-left font-medium hover:underline focus-visible:underline focus-visible:outline-none"
              :aria-label="`查看详情：${alertTitle(row)}，${row.code}`"
              @click.stop="emit('open', row)"
            >
              {{ alertTitle(row) }}
            </button>
            <div v-if="row.message" class="line-clamp-2 text-xs break-words text-muted-foreground">
              {{ row.message }}
            </div>
            <div class="font-mono text-xs break-all text-muted-foreground">{{ row.code }}</div>
          </td>
          <td class="max-w-[240px] px-3 py-2.5">
            <span :class="row.source === 'api' && 'font-mono text-xs break-all'">
              {{ alertLocation(row) }}
            </span>
          </td>
          <td class="px-3 py-2.5 text-right tabular-nums">{{ formatNumber(row.occurrences) }}</td>
          <td class="px-3 py-2.5 tabular-nums whitespace-nowrap">
            {{ formatAuditTime(row.lastSeenAt) }}
          </td>
          <td class="max-w-[160px] px-3 py-2.5">
            <div class="break-words">{{ tenantText(row) ?? '—' }}</div>
            <div v-if="siteText(row)" class="text-xs break-words text-muted-foreground">
              {{ siteText(row) }}
            </div>
          </td>
          <td class="px-4 py-2.5 whitespace-nowrap">
            <span :class="tagClass(statusTone(row.status))">{{ statusLabel(row.status) }}</span>
          </td>
        </tr>
      </tbody>
    </table>
    <div v-if="items.length" class="flex items-center justify-between border-t px-4 py-2.5 text-xs">
      <span class="text-muted-foreground tabular-nums">已加载 {{ items.length }} 条</span>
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
