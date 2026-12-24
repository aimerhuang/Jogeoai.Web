<script setup lang="ts">
import { computed, ref } from 'vue'
import { ChevronDown, ChevronRight } from 'lucide-vue-next'
import { Skeleton } from '@/components/ui/skeleton'
import ChannelBadge from '@/views/Admin/components/ChannelBadge.vue'
import {
  formatAge,
  formatRate,
  type MonitoringCounts,
  type PlatformRow,
  type RunFilters,
} from '../logic'

/** 按平台列出实时与窗口计数，展开后是各采集渠道；点击平台、渠道或备用补采数查看对应轮次。 */
const props = defineProps<{
  rows: PlatformRow[]
  now: number
  /** 窗口部分是否已加载（未加载时窗口列显示「—」而不是 0）。 */
  windowLoaded: boolean
  /** 实时部分是否已加载。 */
  liveLoaded: boolean
  loading: boolean
}>()
const emit = defineEmits<{ runs: [filters: Partial<RunFilters>] }>()

const expanded = ref(new Set<string>())
function toggle(platformKey: string) {
  const next = new Set(expanded.value)
  if (!next.delete(platformKey)) next.add(platformKey)
  expanded.value = next
}
/** 只有历史的桌面网页采集会产生，没有时不占一列。 */
const hasCollectorFailures = computed(() =>
  props.rows.some((row) => (row.collectorFailedTasks ?? 0) > 0),
)
const columns = computed(() => (hasCollectorFailures.value ? 10 : 9))
/** 平台行后面紧跟展开的渠道行。 */
const lines = computed(() =>
  props.rows.flatMap((platform) => [
    { key: platform.platformKey, platform, channel: null, counts: platform as MonitoringCounts },
    ...(expanded.value.has(platform.platformKey)
      ? platform.channels.map((row) => ({
          key: `${platform.platformKey}:${row.channel}`,
          platform,
          channel: row.channel,
          counts: row as MonitoringCounts,
        }))
      : []),
  ]),
)
const num = (value: number, loaded: boolean) => (loaded ? value.toLocaleString('zh-CN') : '—')
const filtersOf = (platformKey: string, channel: string | null): Partial<RunFilters> => ({
  platform: platformKey,
  ...(channel ? { channel: channel as RunFilters['channel'] } : {}),
})
const linkClass =
  'rounded-sm hover:underline focus-visible:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring'
</script>

<template>
  <div class="overflow-x-auto rounded-xl border bg-card">
    <table class="w-full min-w-[1000px] text-sm">
      <thead class="bg-muted/40 text-xs font-medium text-muted-foreground">
        <tr>
          <th scope="col" class="px-4 py-3 text-left font-medium">平台 / 渠道</th>
          <th scope="col" class="px-3 py-3 text-right font-medium">排队中</th>
          <th scope="col" class="px-3 py-3 text-right font-medium">执行中</th>
          <th scope="col" class="px-3 py-3 text-right font-medium">最早排队</th>
          <th scope="col" class="px-3 py-3 text-right font-medium">已完成</th>
          <th scope="col" class="px-3 py-3 text-right font-medium">失败</th>
          <th scope="col" class="px-3 py-3 text-right font-medium">未采集</th>
          <th scope="col" class="px-3 py-3 text-right font-medium">成功率</th>
          <th
            scope="col"
            class="px-4 py-3 text-right font-medium"
            title="主渠道没有采到，由备用渠道补采的任务数"
          >
            备用补采
          </th>
          <th v-if="hasCollectorFailures" scope="col" class="px-4 py-3 text-right font-medium">
            失败的采集任务
          </th>
        </tr>
      </thead>
      <tbody v-if="!rows.length">
        <tr>
          <td :colspan="columns" class="px-4 py-10 text-center text-sm text-muted-foreground">
            <Skeleton v-if="loading" class="h-8 w-full" />
            <template v-else-if="liveLoaded && windowLoaded"
              >此刻没有进行中的检测，这段时间也没有已结束的检测。</template
            >
            <template v-else>尚未加载。</template>
          </td>
        </tr>
      </tbody>
      <tbody v-else class="divide-y">
        <tr
          v-for="line in lines"
          :key="line.key"
          :class="line.channel === null && 'bg-muted/20 font-medium'"
        >
          <td class="py-2.5 pr-3" :class="line.channel === null ? 'pl-4' : 'pl-11'">
            <div v-if="line.channel === null" class="flex items-center gap-1.5">
              <button
                type="button"
                class="rounded-sm text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                :aria-expanded="expanded.has(line.platform.platformKey)"
                :aria-label="`${line.platform.name}的采集渠道`"
                @click="toggle(line.platform.platformKey)"
              >
                <component
                  :is="expanded.has(line.platform.platformKey) ? ChevronDown : ChevronRight"
                  class="size-4"
                  aria-hidden="true"
                />
              </button>
              <button
                type="button"
                :class="linkClass"
                :title="`查看${line.platform.name}的轮次`"
                @click="emit('runs', filtersOf(line.platform.platformKey, null))"
              >
                {{ line.platform.name }}
              </button>
            </div>
            <button
              v-else
              type="button"
              class="inline-flex"
              :class="linkClass"
              title="查看该渠道的轮次"
              @click="emit('runs', filtersOf(line.platform.platformKey, line.channel))"
            >
              <ChannelBadge :channel="line.channel" />
            </button>
          </td>
          <td class="px-3 py-2.5 text-right tabular-nums">
            {{ num(line.counts.queued, liveLoaded) }}
          </td>
          <td class="px-3 py-2.5 text-right tabular-nums">
            {{ num(line.counts.running, liveLoaded) }}
          </td>
          <td class="px-3 py-2.5 text-right whitespace-nowrap tabular-nums">
            {{ liveLoaded ? formatAge(line.counts.oldestQueuedAt, now) : '—' }}
          </td>
          <td class="px-3 py-2.5 text-right tabular-nums">
            {{ num(line.counts.completed, windowLoaded) }}
          </td>
          <td class="px-3 py-2.5 text-right tabular-nums">
            {{ num(line.counts.failed, windowLoaded) }}
          </td>
          <td class="px-3 py-2.5 text-right tabular-nums">
            {{ num(line.counts.notCollected, windowLoaded) }}
          </td>
          <td class="px-3 py-2.5 text-right tabular-nums">
            {{ windowLoaded ? formatRate(line.counts.successRate) : '—' }}
          </td>
          <td class="px-4 py-2.5 text-right tabular-nums">
            <button
              v-if="windowLoaded && line.counts.backupTasks > 0"
              type="button"
              :class="linkClass"
              title="查看含备用补采的轮次"
              @click="
                emit('runs', {
                  ...filtersOf(line.platform.platformKey, line.channel),
                  backupOnly: true,
                })
              "
            >
              {{ num(line.counts.backupTasks, true) }}
            </button>
            <template v-else>{{ num(line.counts.backupTasks, windowLoaded) }}</template>
          </td>
          <td v-if="hasCollectorFailures" class="px-4 py-2.5 text-right tabular-nums">
            {{
              line.counts.collectorFailedTasks === null
                ? ''
                : num(line.counts.collectorFailedTasks, windowLoaded)
            }}
          </td>
        </tr>
      </tbody>
    </table>
    <p v-if="hasCollectorFailures" class="border-t px-4 py-2.5 text-xs text-muted-foreground">
      「失败的采集任务」来自已下线的桌面网页采集，不计入失败和成功率。
    </p>
  </div>
</template>
