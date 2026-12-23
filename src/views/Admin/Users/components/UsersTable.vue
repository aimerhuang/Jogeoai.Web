<script setup lang="ts">
import { Loader2 } from 'lucide-vue-next'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { tagClass } from '@/components/common/tag'
import type { AdminUser } from '@/api/adminUsers'
import { count, formatTime, isSelf, loginMethodLabels, statusLabel, statusTone } from '../logic'

defineProps<{
  items: AdminUser[]
  loading: boolean
  loaded: boolean
  error: string
  hasMore: boolean
  filtered: boolean
  selectedId: string | null
  myUserId: string | null
}>()
const emit = defineEmits<{
  open: [row: AdminUser]
  loadMore: []
  reload: []
  clear: []
}>()
const COLUMNS = 9
</script>

<template>
  <div class="overflow-x-auto rounded-xl border bg-card">
    <table class="w-full min-w-[1220px] text-sm">
      <thead class="bg-muted/40 text-xs font-medium text-muted-foreground">
        <tr>
          <th scope="col" class="px-4 py-3 text-left font-medium">邮箱</th>
          <th scope="col" class="px-3 py-3 text-left font-medium">显示名</th>
          <th scope="col" class="px-3 py-3 text-left font-medium">状态</th>
          <th scope="col" class="px-3 py-3 text-left font-medium">系统管理员</th>
          <th scope="col" class="px-3 py-3 text-left font-medium">登录方式</th>
          <th scope="col" class="px-3 py-3 text-right font-medium">团队数</th>
          <th scope="col" class="px-3 py-3 text-left font-medium">注册时间（北京时间）</th>
          <th scope="col" class="px-3 py-3 text-left font-medium">最近活跃（北京时间）</th>
          <th scope="col" class="px-4 py-3 text-left font-medium">登录锁定</th>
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
            <template v-else-if="!loaded">尚未加载用户。</template>
            <template v-else-if="filtered">
              <p>没有符合条件的用户。</p>
              <Button class="mt-3" variant="outline" size="sm" @click="emit('clear')">
                清空筛选
              </Button>
            </template>
            <template v-else>暂无用户。</template>
          </td>
        </tr>
      </tbody>
      <tbody v-else class="divide-y">
        <tr
          v-for="row in items"
          :key="row.userId"
          class="cursor-pointer transition-colors hover:bg-muted/40 focus-within:bg-muted/40"
          :class="row.userId === selectedId && 'bg-primary-soft hover:bg-primary-soft'"
          @click="emit('open', row)"
        >
          <td class="max-w-[280px] px-4 py-2.5">
            <button
              type="button"
              class="max-w-full truncate text-left hover:underline focus-visible:underline focus-visible:outline-none"
              :title="row.email"
              :aria-label="`查看用户详情：${row.email}`"
              @click.stop="emit('open', row)"
            >
              {{ row.email }}
            </button>
            <span v-if="isSelf(row.userId, myUserId)" :class="tagClass('primary', 'ml-1.5')">
              我
            </span>
          </td>
          <td class="max-w-[200px] truncate px-3 py-2.5" :title="row.displayName ?? ''">
            <span v-if="row.displayName">{{ row.displayName }}</span>
            <span v-else class="text-muted-foreground">—</span>
          </td>
          <td class="px-3 py-2.5">
            <span :class="tagClass(statusTone(row.status))">{{ statusLabel(row.status) }}</span>
          </td>
          <td class="px-3 py-2.5">
            <span v-if="row.isSystemAdmin" :class="tagClass('primary')">系统管理员</span>
            <span v-else class="text-muted-foreground">—</span>
          </td>
          <td class="px-3 py-2.5">
            <span v-if="loginMethodLabels(row.loginMethods)?.length" class="flex flex-wrap gap-1">
              <span
                v-for="label in loginMethodLabels(row.loginMethods)"
                :key="label"
                :class="tagClass()"
              >
                {{ label }}
              </span>
            </span>
            <span v-else-if="row.loginMethods" class="text-muted-foreground">无</span>
            <span v-else class="text-muted-foreground">—</span>
          </td>
          <td class="px-3 py-2.5 text-right tabular-nums">{{ count(row.tenantCount) }}</td>
          <td class="px-3 py-2.5 tabular-nums whitespace-nowrap">
            {{ formatTime(row.createdAt) }}
          </td>
          <td class="px-3 py-2.5 tabular-nums whitespace-nowrap">
            <span v-if="row.lastActiveAt">{{ formatTime(row.lastActiveAt) }}</span>
            <span v-else class="text-muted-foreground">从未登录</span>
          </td>
          <td class="px-4 py-2.5">
            <span v-if="row.isLoginLocked" :class="tagClass('bad')">已锁定</span>
            <span v-else class="text-muted-foreground">—</span>
          </td>
        </tr>
      </tbody>
    </table>
    <div v-if="items.length" class="flex items-center justify-between border-t px-4 py-2.5 text-xs">
      <span class="text-muted-foreground tabular-nums">已加载 {{ items.length }} 个用户</span>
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
