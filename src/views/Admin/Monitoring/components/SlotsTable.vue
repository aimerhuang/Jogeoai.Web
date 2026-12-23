<script setup lang="ts">
import { Loader2 } from 'lucide-vue-next'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { tagClass } from '@/components/common/tag'
import type { AdminMonitoringSlotItem } from '@/api/adminMonitoring'
import {
  count,
  formatTime,
  kindLabel,
  outcomeInfo,
  reasonLabel,
  runStatus,
  variantLabel,
} from '../logic'

defineProps<{
  items: AdminMonitoringSlotItem[]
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
const COLUMNS = 7
</script>

<template>
  <div class="overflow-x-auto rounded-xl border bg-card">
    <table class="w-full min-w-[1300px] text-sm">
      <thead class="bg-muted/40 text-xs font-medium text-muted-foreground">
        <tr>
          <th scope="col" class="px-4 py-3 text-left font-medium">物化时间（北京时间）</th>
          <th scope="col" class="px-3 py-3 text-left font-medium">租户 / 品牌</th>
          <th scope="col" class="px-3 py-3 text-left font-medium">计划</th>
          <th scope="col" class="px-3 py-3 text-left font-medium">执行结果</th>
          <th scope="col" class="px-3 py-3 text-left font-medium">原因 / 说明</th>
          <th scope="col" class="px-3 py-3 text-left font-medium">关联轮次</th>
          <th scope="col" class="px-4 py-3 text-right font-medium">错过的时隙</th>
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
            <template v-else-if="!loaded">尚未加载时隙。</template>
            <template v-else-if="filtered">
              <p>没有符合条件的时隙。</p>
              <Button class="mt-3" variant="outline" size="sm" @click="emit('clear')">
                清空筛选
              </Button>
            </template>
            <template v-else>这一天没有计划时隙。</template>
          </td>
        </tr>
      </tbody>
      <tbody v-else class="divide-y">
        <tr v-for="row in items" :key="row.slotId" class="align-top">
          <td class="px-4 py-2.5 whitespace-nowrap tabular-nums">
            {{ formatTime(row.createdAt) }}
            <div class="font-mono text-xs text-muted-foreground" :title="row.timeZone">
              {{ row.localSlotKey }}
            </div>
          </td>
          <td class="max-w-[260px] px-3 py-2.5">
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
          <td class="max-w-[240px] px-3 py-2.5">
            <div class="flex flex-wrap items-center gap-1">
              <span :class="tagClass()">{{ kindLabel(row.schedule.kind) }}</span>
              <span class="text-xs">{{
                variantLabel(row.schedule.variant, null, row.localSlotKey)
              }}</span>
              <span v-if="row.instant" :class="tagClass('primary')">即时 / 补采</span>
            </div>
            <div
              v-if="row.schedule.kind === 'custom'"
              class="truncate text-xs text-muted-foreground"
              :title="row.schedule.name"
            >
              {{ row.schedule.name }}
            </div>
          </td>
          <td class="px-3 py-2.5">
            <div class="flex items-center gap-1">
              <span :class="tagClass(outcomeInfo(row.outcome).tone)">
                {{ outcomeInfo(row.outcome).label }}
              </span>
              <span v-if="row.problem" :class="tagClass('bad')">异常</span>
            </div>
          </td>
          <td class="max-w-[320px] px-3 py-2.5">
            <template v-if="row.skipCode">
              <code class="font-mono text-xs">{{ row.skipCode }}</code>
              <span v-if="reasonLabel(row.skipCode)" class="ml-1.5 text-xs text-muted-foreground">
                {{ reasonLabel(row.skipCode) }}
              </span>
              <p
                v-if="row.skipMessage"
                class="truncate text-xs text-muted-foreground"
                :title="row.skipMessage"
              >
                {{ row.skipMessage }}
              </p>
            </template>
            <span v-else-if="row.status === 'skipped'" class="text-xs text-muted-foreground">
              未记录原因
            </span>
            <template v-if="row.noteCode">
              <div class="text-xs text-muted-foreground">
                说明：<code class="font-mono">{{ row.noteCode }}</code>
                <template v-if="reasonLabel(row.noteCode)"
                  >（{{ reasonLabel(row.noteCode) }}）</template
                >
              </div>
              <p
                v-if="row.noteMessage"
                class="truncate text-xs text-muted-foreground"
                :title="row.noteMessage"
              >
                {{ row.noteMessage }}
              </p>
            </template>
            <span
              v-if="!row.skipCode && !row.noteCode && row.status !== 'skipped'"
              class="text-muted-foreground"
              >—</span
            >
          </td>
          <td class="px-3 py-2.5">
            <template v-if="row.run">
              <span :class="tagClass(runStatus(row.run.status).tone)">
                {{ runStatus(row.run.status).label }}
              </span>
              <div class="text-xs text-muted-foreground tabular-nums">
                {{ count(row.run.checks.total) }} 检测 · 成功
                {{ count(row.run.checks.succeeded) }} · 失败 {{ count(row.run.checks.failed) }}
              </div>
            </template>
            <span v-else class="text-muted-foreground">—</span>
          </td>
          <td class="px-4 py-2.5 text-right tabular-nums">
            <span :class="count(row.missedSlots) > 0 && 'font-medium text-amber-700'">
              {{ count(row.missedSlots) }}
            </span>
          </td>
        </tr>
      </tbody>
    </table>
    <div v-if="items.length" class="flex items-center justify-between border-t px-4 py-2.5 text-xs">
      <span class="text-muted-foreground tabular-nums">已加载 {{ items.length }} 个时隙</span>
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
