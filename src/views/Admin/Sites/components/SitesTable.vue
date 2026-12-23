<script setup lang="ts">
import { Eye, Filter, Loader2 } from 'lucide-vue-next'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { tagClass } from '@/components/common/tag'
import type { AdminSite } from '@/api/adminSites'
import { monitoringState, statusLabel as tenantStatusLabel } from '@/views/Admin/Tenants/logic'
import { count, formatTime } from '@/views/Admin/Users/logic'
import { tenantLink, TODAY_COLUMNS } from '../logic'

defineProps<{
  items: AdminSite[]
  loading: boolean
  loaded: boolean
  error: string
  hasMore: boolean
  filtered: boolean
  /** 当前的租户条件；已经只看这个租户时，行内不再显示「只看该租户的品牌」。 */
  tenantId: string | null
}>()
const emit = defineEmits<{
  tenant: [row: AdminSite]
  /** 「只读查看」：由页面打开原因对话框。 */
  view: [row: AdminSite]
  loadMore: []
  reload: []
  clear: []
}>()
const COLUMNS = 8 + TODAY_COLUMNS.length
</script>

<template>
  <div class="overflow-x-auto rounded-xl border bg-card">
    <table class="w-full min-w-[1560px] text-sm">
      <thead class="bg-muted/40 text-xs font-medium text-muted-foreground">
        <tr>
          <th scope="col" rowspan="2" class="px-4 py-3 text-left align-bottom font-medium">品牌</th>
          <th scope="col" rowspan="2" class="px-3 py-3 text-left align-bottom font-medium">
            所属租户
          </th>
          <th scope="col" rowspan="2" class="px-3 py-3 text-right align-bottom font-medium">
            活跃提问
          </th>
          <th scope="col" rowspan="2" class="px-3 py-3 text-right align-bottom font-medium">
            启用目标
          </th>
          <th scope="col" rowspan="2" class="px-3 py-3 text-left align-bottom font-medium">
            每日监控
          </th>
          <th scope="col" rowspan="2" class="px-3 py-3 text-left align-bottom font-medium">
            最近采集（北京时间）
          </th>
          <th
            scope="colgroup"
            :colspan="TODAY_COLUMNS.length"
            class="border-b px-3 pt-3 pb-1.5 text-center font-medium"
          >
            今日检测（北京时间自然日）
          </th>
          <th scope="col" rowspan="2" class="px-3 py-3 text-left align-bottom font-medium">
            近 24 小时
          </th>
          <th scope="col" rowspan="2" class="px-4 py-3 text-left align-bottom font-medium">
            创建时间（北京时间）
          </th>
        </tr>
        <tr>
          <th
            v-for="column in TODAY_COLUMNS"
            :key="column.key"
            scope="col"
            class="px-3 pt-1.5 pb-3 text-right font-medium"
          >
            {{ column.label }}
          </th>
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
            <template v-else-if="!loaded">尚未加载品牌。</template>
            <template v-else-if="filtered">
              <p>没有符合条件的品牌。</p>
              <Button class="mt-3" variant="outline" size="sm" @click="emit('clear')">
                清空筛选
              </Button>
            </template>
            <template v-else>暂无品牌。</template>
          </td>
        </tr>
      </tbody>
      <tbody v-else class="divide-y">
        <tr v-for="row in items" :key="row.siteId" class="align-top">
          <td class="max-w-[260px] px-4 py-2.5">
            <div class="flex items-center gap-1.5">
              <span class="min-w-0 truncate" :title="row.name">{{ row.name }}</span>
              <span v-if="row.status === 'archived'" :class="tagClass()">已归档</span>
              <span v-else-if="row.status !== 'active'" :class="tagClass()">{{ row.status }}</span>
            </div>
            <div class="truncate text-xs text-muted-foreground" :title="row.host ?? ''">
              {{ row.host || '—' }}
            </div>
          </td>
          <td class="max-w-[260px] px-3 py-2.5">
            <div class="flex items-center gap-1.5">
              <RouterLink
                v-if="tenantLink(row.tenantId)"
                :to="tenantLink(row.tenantId)!"
                class="min-w-0 truncate hover:underline focus-visible:underline focus-visible:outline-none"
                :title="`在租户管理中查看：${row.tenantName}`"
              >
                {{ row.tenantName }}
              </RouterLink>
              <span v-else class="min-w-0 truncate" :title="row.tenantName">
                {{ row.tenantName }}
              </span>
              <span v-if="row.tenantStatus === 'frozen'" :class="tagClass('warn')">已冻结</span>
              <span v-else-if="row.tenantStatus !== 'active'" :class="tagClass()">
                {{ tenantStatusLabel(row.tenantStatus) }}
              </span>
            </div>
            <div class="mt-0.5 flex flex-wrap items-center gap-x-3">
              <button
                v-if="row.tenantId !== tenantId"
                type="button"
                class="inline-flex items-center gap-1 rounded-sm text-xs text-muted-foreground hover:text-foreground hover:underline focus-visible:underline focus-visible:outline-none"
                :aria-label="`只看该租户的品牌：${row.tenantName}`"
                @click="emit('tenant', row)"
              >
                <Filter class="size-3" aria-hidden="true" />
                只看该租户的品牌
              </button>
              <!-- 跨租户只读视角：有效品牌带入口品牌，已归档的品牌只带租户（切换器只列有效品牌）。 -->
              <button
                type="button"
                class="inline-flex items-center gap-1 rounded-sm text-xs text-muted-foreground hover:text-foreground hover:underline focus-visible:underline focus-visible:outline-none"
                :aria-label="`只读查看：${row.tenantName}`"
                @click="emit('view', row)"
              >
                <Eye class="size-3" aria-hidden="true" />
                只读查看
              </button>
            </div>
          </td>
          <td class="px-3 py-2.5 text-right tabular-nums">{{ count(row.activePrompts) }}</td>
          <td class="px-3 py-2.5 text-right tabular-nums">{{ count(row.enabledTargets) }}</td>
          <td class="px-3 py-2.5">
            <span :class="tagClass(monitoringState(row.monitoringState).tone)">
              {{ monitoringState(row.monitoringState).label }}
            </span>
          </td>
          <td class="px-3 py-2.5 whitespace-nowrap tabular-nums">
            <span v-if="row.lastCollectedAt">{{ formatTime(row.lastCollectedAt) }}</span>
            <span v-else class="text-muted-foreground">—</span>
          </td>
          <td
            v-for="column in TODAY_COLUMNS"
            :key="column.key"
            class="px-3 py-2.5 text-right tabular-nums"
            :class="column.warn && count(row.today[column.key]) > 0 && 'font-medium text-amber-700'"
          >
            {{ count(row.today[column.key]) }}
          </td>
          <td class="px-3 py-2.5">
            <span v-if="row.hasFailure24h" :class="tagClass('bad')">有失败</span>
            <span v-else class="text-muted-foreground">—</span>
          </td>
          <td class="px-4 py-2.5 whitespace-nowrap tabular-nums">
            {{ formatTime(row.createdAt) }}
          </td>
        </tr>
      </tbody>
    </table>
    <div v-if="items.length" class="flex items-center justify-between border-t px-4 py-2.5 text-xs">
      <span class="text-muted-foreground tabular-nums">已加载 {{ items.length }} 个品牌</span>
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
