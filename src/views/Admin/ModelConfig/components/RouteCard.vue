<script setup lang="ts">
import { computed } from 'vue'
import { TriangleAlert } from 'lucide-vue-next'
import type { PlatformRouteMetricsView, RouteChannel } from '@/api/platformRoutes'
import { tagClass } from '@/components/common/tag'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { formatNumber } from '@/utils/format'
import ChannelBadge from '@/views/Admin/components/ChannelBadge.vue'
import {
  backupText,
  capacityWarning,
  channelState,
  channelStats,
  platformMetrics,
  routeModified,
  unavailableText,
} from '../routes'
import type { RoutesData } from '../useModelConfigPage'

/** 一个国内平台的采集方式：主备渠道、观察指标与切换时刻。指标只供参考，读取失败不影响查看与修改设置。 */
const props = defineProps<{
  platformKey: string
  routes: { data: RoutesData | null; error: string; loading: boolean }
  metrics: { data: PlatformRouteMetricsView | null; error: string; loading: boolean }
}>()
const emit = defineEmits<{
  retry: []
  retryMetrics: []
  edit: []
  adjust: []
  checks: [channel: RouteChannel]
}>()

const route = computed(
  () => props.routes.data?.platforms.find((item) => item.platformKey === props.platformKey) ?? null,
)
const settings = computed(() => props.routes.data?.settings ?? null)
const row = computed(() => platformMetrics(props.metrics.data, props.platformKey))
const windowDays = computed(() => formatNumber(props.metrics.data?.windowDays ?? 7))
const slots = computed(() => {
  const current = route.value
  if (!current) return []
  return [
    { role: '主渠道', channel: current.primaryChannel },
    { role: '备用渠道', channel: current.backupChannel },
  ].map(({ role, channel }) => ({
    role,
    channel,
    state: channelState(current, channel),
    stats: channel ? channelStats(row.value, channel) : null,
  }))
})
const warning = computed(() => (route.value ? capacityWarning(route.value, row.value) : ''))
</script>

<template>
  <section aria-labelledby="route-heading" class="rounded-xl border bg-card px-4 py-4 sm:px-5">
    <header class="flex flex-wrap items-center justify-between gap-3">
      <h3 id="route-heading" class="flex flex-wrap items-center gap-2 text-base font-semibold">
        采集方式<span v-if="route?.trial" :class="tagClass('primary')">试运行</span>
      </h3>
      <Button v-if="route" variant="outline" size="sm" @click="emit('edit')">修改</Button>
    </header>

    <p v-if="routes.error" role="alert" class="mt-3 text-sm">
      采集方式读取失败：{{ routes.error }}
      <Button variant="link" size="sm" @click="emit('retry')">重试</Button>
    </p>
    <div v-else-if="!routes.data" class="mt-3 grid grid-cols-1 gap-3 md:grid-cols-2">
      <Skeleton class="h-32 rounded-lg" /><Skeleton class="h-32 rounded-lg" />
      <span role="status" class="sr-only">正在读取采集方式</span>
    </div>
    <p v-else-if="!routes.data.migrated" role="status" class="mt-3 text-sm text-muted-foreground">
      采集方式设置需要先执行迁移 093。
    </p>
    <p v-else-if="!route" role="status" class="mt-3 text-sm text-muted-foreground">
      接口没有返回该平台的采集方式。
    </p>
    <div v-else class="mt-3 space-y-3">
      <div class="grid grid-cols-1 gap-3 md:grid-cols-2">
        <article
          v-for="slot in slots"
          :key="slot.role"
          :aria-label="slot.role"
          class="space-y-1.5 rounded-lg border px-3.5 py-3 text-sm"
        >
          <h4 class="flex flex-wrap items-center gap-2 font-medium">
            {{ slot.role }}<ChannelBadge v-if="slot.channel" :channel="slot.channel" /><span
              v-if="unavailableText(slot.state)"
              :class="tagClass('warn', 'h-auto min-h-5 whitespace-normal py-0.5')"
              >{{ unavailableText(slot.state) }}</span
            >
          </h4>
          <p v-if="!slot.channel" class="text-muted-foreground">
            未设置备用，主渠道采不到即记为未采集。
          </p>
          <template v-else>
            <p class="text-muted-foreground tabular-nums">
              可用账号 {{ formatNumber(slot.state?.accounts)
              }}<template v-if="metrics.data && slot.stats">
                · 重复发题 {{ slot.stats.duplicates }}</template
              >
            </p>
            <template v-if="metrics.data && slot.stats">
              <p class="tabular-nums">近 {{ windowDays }} 天成功率 {{ slot.stats.success }}</p>
              <p class="flex flex-wrap items-center gap-2 tabular-nums">
                引用合格率 {{ slot.stats.citation
                }}<span v-if="slot.stats.lowCitation" :class="tagClass('warn')">偏低</span>
              </p>
              <p v-if="slot.stats.totalsNote" class="text-xs text-muted-foreground tabular-nums">
                {{ slot.stats.totalsNote }}
              </p>
            </template>
            <Skeleton v-else-if="!metrics.error" class="h-10 w-full" />
            <p
              class="flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground tabular-nums"
            >
              <span v-if="metrics.data && slot.stats?.citationDetail">{{
                slot.stats.citationDetail
              }}</span>
              <Button
                variant="link"
                size="sm"
                class="h-auto px-0 text-xs"
                :aria-label="`查看${slot.role}的引用判定明细`"
                @click="emit('checks', slot.channel)"
                >引用明细</Button
              >
            </p>
          </template>
        </article>
      </div>

      <p v-if="metrics.error" role="alert" class="text-sm">
        指标读取失败：{{ metrics.error }}
        <Button variant="link" size="sm" @click="emit('retryMetrics')">重试</Button>
      </p>
      <p
        v-else-if="metrics.data && route.backupChannel"
        class="text-sm text-muted-foreground tabular-nums"
      >
        备用补采占比 {{ backupText(row) }}
      </p>
      <p
        v-if="warning"
        role="status"
        class="flex items-start gap-2 text-sm text-amber-800 tabular-nums"
      >
        <TriangleAlert class="mt-0.5 size-4 shrink-0" aria-hidden="true" />{{ warning }}
      </p>
      <footer class="space-y-1 border-t pt-3 text-xs text-muted-foreground tabular-nums">
        <p v-if="settings" class="flex flex-wrap items-center gap-x-2">
          切换时刻：主渠道任务生成后 {{ settings.switchAfterHours }} 小时（全部平台共用）<Button
            variant="link"
            size="sm"
            class="h-auto px-0 text-xs"
            aria-label="调整切换时刻"
            @click="emit('adjust')"
            >调整</Button
          >
        </p>
        <p>{{ routeModified(route) }}，修改从下一轮开始生效</p>
      </footer>
    </div>
  </section>
</template>
