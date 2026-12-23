<script setup lang="ts">
import { Loader2 } from 'lucide-vue-next'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { tagClass } from '@/components/common/tag'
import type { AdminTenant } from '@/api/adminTenants'
import { count, formatTime } from '@/views/Admin/Users/logic'
import {
  expiryTag,
  formatCredits,
  statusLabel,
  statusTone,
  usageExceeded,
  usageText,
} from '../logic'

defineProps<{
  items: AdminTenant[]
  loading: boolean
  loaded: boolean
  error: string
  hasMore: boolean
  filtered: boolean
  selectedId: string | null
}>()
const emit = defineEmits<{
  open: [row: AdminTenant]
  loadMore: []
  reload: []
  clear: []
}>()
const COLUMNS = 11
</script>

<template>
  <div class="overflow-x-auto rounded-xl border bg-card">
    <table class="w-full min-w-[1480px] text-sm">
      <thead class="bg-muted/40 text-xs font-medium text-muted-foreground">
        <tr>
          <th scope="col" class="px-4 py-3 text-left font-medium">租户</th>
          <th scope="col" class="px-3 py-3 text-left font-medium">所有者</th>
          <th scope="col" class="px-3 py-3 text-left font-medium">套餐 / 到期（北京时间）</th>
          <th scope="col" class="px-3 py-3 text-right font-medium">积分</th>
          <th scope="col" class="px-3 py-3 text-right font-medium">品牌</th>
          <th scope="col" class="px-3 py-3 text-right font-medium">提问</th>
          <th scope="col" class="px-3 py-3 text-right font-medium">成员</th>
          <th scope="col" class="px-3 py-3 text-right font-medium">近 7 天检测</th>
          <th scope="col" class="px-3 py-3 text-left font-medium">状态</th>
          <th scope="col" class="px-3 py-3 text-left font-medium">App 渠道</th>
          <th scope="col" class="px-4 py-3 text-left font-medium">创建时间（北京时间）</th>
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
            <template v-else-if="!loaded">尚未加载租户。</template>
            <template v-else-if="filtered">
              <p>没有符合条件的租户。</p>
              <Button class="mt-3" variant="outline" size="sm" @click="emit('clear')">
                清空筛选
              </Button>
            </template>
            <template v-else>暂无租户。</template>
          </td>
        </tr>
      </tbody>
      <tbody v-else class="divide-y">
        <tr
          v-for="row in items"
          :key="row.tenantId"
          class="cursor-pointer align-top transition-colors focus-within:bg-muted/40 hover:bg-muted/40"
          :class="row.tenantId === selectedId && 'bg-primary-soft hover:bg-primary-soft'"
          @click="emit('open', row)"
        >
          <td class="max-w-[240px] px-4 py-2.5">
            <div class="flex items-center gap-1.5">
              <button
                type="button"
                class="min-w-0 truncate text-left hover:underline focus-visible:underline focus-visible:outline-none"
                :title="row.name"
                :aria-label="`查看租户详情：${row.name}`"
                @click.stop="emit('open', row)"
              >
                {{ row.name }}
              </button>
              <span v-if="row.isSystem" :class="tagClass()">系统租户</span>
            </div>
          </td>
          <td class="max-w-[220px] px-3 py-2.5">
            <template v-if="row.owner">
              <div class="truncate" :title="row.owner.displayName ?? row.owner.email">
                {{ row.owner.displayName?.trim() || row.owner.email }}
              </div>
              <div
                v-if="row.owner.displayName?.trim()"
                class="truncate text-xs text-muted-foreground"
                :title="row.owner.email"
              >
                {{ row.owner.email }}
              </div>
            </template>
            <span v-else class="text-muted-foreground">—</span>
          </td>
          <td class="px-3 py-2.5 whitespace-nowrap">
            <template v-if="row.plan">
              <div class="flex items-center gap-1.5">
                {{ row.plan.name }}
                <span
                  v-if="expiryTag(row.plan.expiryState)"
                  :class="tagClass(expiryTag(row.plan.expiryState)!.tone)"
                >
                  {{ expiryTag(row.plan.expiryState)!.label }}
                </span>
              </div>
              <div v-if="row.plan.expiresAt" class="text-xs text-muted-foreground tabular-nums">
                到期 {{ formatTime(row.plan.expiresAt) }}
              </div>
            </template>
            <span v-else class="text-muted-foreground">—</span>
          </td>
          <td class="px-3 py-2.5 text-right whitespace-nowrap tabular-nums">
            <div>{{ formatCredits(row.availableCredits) }}</div>
            <div v-if="count(row.reservedCredits) > 0" class="text-xs text-muted-foreground">
              预占 {{ formatCredits(row.reservedCredits) }}
            </div>
          </td>
          <td
            v-for="usage in [
              { key: 'brands', label: '品牌', value: row.brands },
              { key: 'prompts', label: '提问', value: row.prompts },
              { key: 'members', label: '成员', value: row.members },
            ]"
            :key="usage.key"
            class="px-3 py-2.5 text-right whitespace-nowrap tabular-nums"
            :class="usageExceeded(usage.value) && 'font-medium text-amber-700'"
            :title="usageExceeded(usage.value) ? `${usage.label}用量已超过套餐上限` : undefined"
          >
            {{ usageText(usage.value) }}
          </td>
          <td class="px-3 py-2.5 text-right tabular-nums">{{ count(row.checksLast7Days) }}</td>
          <td class="px-3 py-2.5">
            <span :class="tagClass(statusTone(row.status))">{{ statusLabel(row.status) }}</span>
          </td>
          <td class="px-3 py-2.5">
            <span v-if="row.appChannelOpen" :class="tagClass('good')">已开放</span>
            <span v-else class="text-muted-foreground">未开放</span>
          </td>
          <td class="px-4 py-2.5 whitespace-nowrap tabular-nums">
            {{ formatTime(row.createdAt) }}
          </td>
        </tr>
      </tbody>
    </table>
    <div v-if="items.length" class="flex items-center justify-between border-t px-4 py-2.5 text-xs">
      <span class="text-muted-foreground tabular-nums">已加载 {{ items.length }} 个租户</span>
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
