<script setup lang="ts">
import { Loader2 } from 'lucide-vue-next'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import type { AuditLog } from '@/api/auditLogs'
import {
  actionLabel,
  actorDisplay,
  formatAuditTime,
  shortId,
  targetTypeLabel,
  tenantDisplay,
} from '../logic'

defineProps<{
  items: AuditLog[]
  loading: boolean
  loaded: boolean
  error: string
  hasMore: boolean
  filtered: boolean
}>()
const emit = defineEmits<{
  open: [row: AuditLog]
  actor: [row: AuditLog]
  tenant: [row: AuditLog]
  loadMore: []
  reload: []
  clear: []
}>()
const COLUMNS = 6
</script>

<template>
  <div class="overflow-x-auto rounded-xl border bg-card">
    <table class="w-full min-w-[1040px] text-sm">
      <thead class="bg-muted/40 text-xs font-medium text-muted-foreground">
        <tr>
          <th scope="col" class="px-4 py-3 text-left font-medium">时间（北京时间）</th>
          <th scope="col" class="px-3 py-3 text-left font-medium">操作人</th>
          <th scope="col" class="px-3 py-3 text-left font-medium">动作</th>
          <th scope="col" class="px-3 py-3 text-left font-medium">目标</th>
          <th scope="col" class="px-3 py-3 text-left font-medium">原因</th>
          <th scope="col" class="px-4 py-3 text-left font-medium">客户端 IP</th>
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
              <Button class="mt-3" variant="outline" size="sm" @click="emit('reload')">
                重试
              </Button>
            </template>
            <template v-else-if="!loaded">尚未加载审计记录。</template>
            <template v-else-if="filtered">
              <p>没有符合条件的记录。</p>
              <Button class="mt-3" variant="outline" size="sm" @click="emit('clear')">
                清空筛选
              </Button>
            </template>
            <template v-else>暂无审计记录。</template>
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
          <td class="px-4 py-2.5 tabular-nums whitespace-nowrap">
            <button
              type="button"
              class="text-left hover:underline focus-visible:underline focus-visible:outline-none"
              :aria-label="`查看详情：${formatAuditTime(row.occurredAt)}`"
              @click.stop="emit('open', row)"
            >
              {{ formatAuditTime(row.occurredAt) }}
            </button>
          </td>
          <td class="px-3 py-2.5">
            <span v-if="actorDisplay(row.actor).deleted" class="text-muted-foreground">
              已删除用户
              <span class="font-mono text-xs" :title="row.actor.userId">
                {{ shortId(row.actor.userId) }}
              </span>
            </span>
            <button
              v-else
              type="button"
              class="text-left hover:text-primary hover:underline"
              title="只看此人的操作"
              @click.stop="emit('actor', row)"
            >
              {{ actorDisplay(row.actor).label }}
            </button>
          </td>
          <td class="px-3 py-2.5">
            <div>{{ actionLabel(row.action) }}</div>
            <div class="font-mono text-xs text-muted-foreground">{{ row.action }}</div>
          </td>
          <td class="px-3 py-2.5">
            <div>
              {{ targetTypeLabel(row.targetType) }}
              <span class="font-mono text-xs text-muted-foreground" :title="row.targetId">
                {{ row.targetId }}
              </span>
            </div>
            <button
              v-if="row.tenantId"
              type="button"
              class="text-xs text-muted-foreground hover:text-primary hover:underline"
              title="只看此团队的记录"
              @click.stop="emit('tenant', row)"
            >
              团队：{{ tenantDisplay(row) }}
            </button>
          </td>
          <td class="max-w-[260px] px-3 py-2.5">
            <span v-if="row.reason" class="line-clamp-2 break-words" :title="row.reason">
              {{ row.reason }}
            </span>
            <span v-else class="text-muted-foreground">—</span>
          </td>
          <td class="px-4 py-2.5 font-mono text-xs tabular-nums">{{ row.clientIp || '—' }}</td>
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
