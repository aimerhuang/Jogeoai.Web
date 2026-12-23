<script setup lang="ts">
import { Loader2 } from 'lucide-vue-next'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import type { PlanCode } from '@/api/planCodes'
import { formatDate } from '@/utils/format'
import { canRevoke, derivedStatus, statusLabel } from '../logic'

defineProps<{
  items: PlanCode[]
  loading: boolean
  error: string
  hasMore: boolean
  planName: (code: string) => string
}>()
const emit = defineEmits<{ revoke: [code: PlanCode]; loadMore: []; reload: [] }>()
const COLUMNS = 9
const badgeClass: Record<string, string> = {
  unused: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  redeemed: 'bg-primary-soft text-primary border-primary/20',
  revoked: 'bg-rose-50 text-rose-700 border-rose-200',
  expired: 'bg-muted text-muted-foreground border-border',
}
</script>

<template>
  <div class="overflow-x-auto rounded-xl border bg-card">
    <table class="w-full min-w-[1040px] text-sm">
      <thead class="bg-muted/40 text-xs font-medium text-muted-foreground">
        <tr>
          <th scope="col" class="px-4 py-3 text-left font-medium">卡密（末 4 位）</th>
          <th scope="col" class="px-3 py-3 text-left font-medium">套餐</th>
          <th scope="col" class="px-3 py-3 text-right font-medium">月数</th>
          <th scope="col" class="px-3 py-3 text-left font-medium">状态</th>
          <th scope="col" class="px-3 py-3 text-left font-medium">有效期</th>
          <th scope="col" class="px-3 py-3 text-left font-medium">兑换租户</th>
          <th scope="col" class="px-3 py-3 text-left font-medium">兑换时间</th>
          <th scope="col" class="px-3 py-3 text-left font-medium">作废时间</th>
          <th scope="col" class="px-4 py-3 text-right font-medium">操作</th>
        </tr>
      </thead>
      <tbody v-if="loading && !items.length">
        <tr v-for="n in 5" :key="n">
          <td :colspan="COLUMNS" class="px-4 py-2.5"><Skeleton class="h-7 w-full" /></td>
        </tr>
      </tbody>
      <tbody v-else-if="!items.length">
        <tr>
          <td :colspan="COLUMNS" class="px-4 py-14 text-center text-sm text-muted-foreground">
            <template v-if="error">
              加载失败：{{ error }}
              <button
                type="button"
                class="ml-2 text-primary hover:underline"
                @click="emit('reload')"
              >
                重试
              </button>
            </template>
            <template v-else>没有符合条件的卡密。</template>
          </td>
        </tr>
      </tbody>
      <tbody v-else class="divide-y">
        <tr v-for="code in items" :key="code.codeId">
          <td class="px-4 py-2.5 font-mono tabular-nums">
            <span class="text-muted-foreground">JG-····-····-····-</span>{{ code.codeHint }}
          </td>
          <td class="px-3 py-2.5">{{ planName(code.planCode) }}</td>
          <td class="px-3 py-2.5 text-right tabular-nums">{{ Number(code.months) }}</td>
          <td class="px-3 py-2.5">
            <Badge variant="outline" :class="badgeClass[derivedStatus(code)]">
              {{ statusLabel(derivedStatus(code)) }}
            </Badge>
          </td>
          <td class="px-3 py-2.5 tabular-nums">
            {{ code.expiresAt ? formatDate(code.expiresAt) : '不限' }}
          </td>
          <td class="px-3 py-2.5 font-mono text-xs" :title="code.redeemedTenantId ?? ''">
            {{ code.redeemedTenantId ? code.redeemedTenantId.slice(0, 8) : '—' }}
          </td>
          <td class="px-3 py-2.5 tabular-nums">{{ formatDate(code.redeemedAt) }}</td>
          <td class="px-3 py-2.5 tabular-nums">{{ formatDate(code.revokedAt) }}</td>
          <td class="px-4 py-2.5 text-right">
            <Button
              v-if="canRevoke(code)"
              variant="ghost"
              size="sm"
              class="text-rose-700 hover:text-rose-700"
              @click="emit('revoke', code)"
            >
              作废
            </Button>
            <span v-else class="text-xs text-muted-foreground">—</span>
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
