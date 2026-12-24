<script setup lang="ts">
import { computed } from 'vue'
import { Loader2 } from 'lucide-vue-next'
import type { CitationVerdict, RouteChannel } from '@/api/platformRoutes'
import { tagClass } from '@/components/common/tag'
import { Button } from '@/components/ui/button'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet'
import { Skeleton } from '@/components/ui/skeleton'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { formatNumber } from '@/utils/format'
import { AUDIT_TIME_ZONE, formatAuditTime } from '@/views/Admin/AuditLogs/logic'
import ChannelBadge from '@/views/Admin/components/ChannelBadge.vue'
import DateRangePicker from '@/views/Insights/components/DateRangePicker.vue'
import {
  checkVerdictTag,
  CITATION_CHECKS_MAX_DAYS,
  displayedText,
  emptyChecksText,
  ROUTE_CHANNELS,
  routeChannelLabel,
  totalsMissing,
  VERDICT_OPTIONS,
} from '../routes'
import { useCitationChecks } from '../useCitationChecks'

/** 引用判定明细：默认列近 7 天不合格的回答，可改渠道、结果与日期。 */
const props = defineProps<{ platformKey: string; name: string; channel: RouteChannel | null }>()
const emit = defineEmits<{ close: [] }>()

const ALL = '__all__'
const { filters, list, loaded, error, update, retry } = useCitationChecks(
  props.platformKey,
  props.channel,
)
const { items, loading, nextCursor } = list
const channelModel = computed({
  get: () => filters.value.channel ?? ALL,
  set: (value: string) => update({ channel: value === ALL ? null : (value as RouteChannel) }),
})
const verdictModel = computed({
  get: () => filters.value.verdict ?? ALL,
  set: (value: string) => update({ verdict: value === ALL ? null : (value as CitationVerdict) }),
})
</script>

<template>
  <Sheet open @update:open="(open) => !open && emit('close')">
    <SheetContent class="gap-0 data-[side=right]:w-full data-[side=right]:sm:max-w-5xl">
      <SheetHeader class="border-b pr-12">
        <SheetTitle>{{ name }}引用判定明细</SheetTitle>
        <SheetDescription>
          没有引用来源，或可用来源不足展示条数的 80%，都算不合格，不计入报表、不扣积分。
        </SheetDescription>
      </SheetHeader>
      <div class="flex flex-wrap items-center gap-2 border-b px-4 py-3">
        <Select v-model="verdictModel">
          <SelectTrigger class="w-32" aria-label="结果"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem :value="ALL">全部不合格</SelectItem>
            <SelectItem v-for="item in VERDICT_OPTIONS" :key="item.value" :value="item.value">{{
              item.label
            }}</SelectItem>
          </SelectContent>
        </Select>
        <Select v-model="channelModel">
          <SelectTrigger class="w-32" aria-label="渠道"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem :value="ALL">全部渠道</SelectItem>
            <SelectItem v-for="item in ROUTE_CHANNELS" :key="item" :value="item">{{
              routeChannelLabel(item)
            }}</SelectItem>
          </SelectContent>
        </Select>
        <DateRangePicker
          :model-value="filters.range"
          :time-zone="AUDIT_TIME_ZONE"
          :max-days="CITATION_CHECKS_MAX_DAYS"
          @update:model-value="(range) => update({ range })"
        />
      </div>
      <div class="min-h-0 flex-1 overflow-y-auto p-4">
        <div v-if="loading && !items.length" class="space-y-3" aria-busy="true">
          <Skeleton v-for="n in 5" :key="n" class="h-12 w-full rounded-lg" />
        </div>
        <p v-else-if="error && !items.length" role="alert" class="py-6 text-center text-sm">
          明细读取失败：{{ error }}
          <Button variant="link" size="sm" @click="retry">重试</Button>
        </p>
        <p
          v-else-if="loaded && !items.length"
          role="status"
          class="py-10 text-center text-sm text-muted-foreground"
        >
          {{ emptyChecksText(filters) }}
        </p>
        <Table v-else>
          <TableHeader>
            <TableRow>
              <TableHead>时间</TableHead>
              <TableHead>团队 / 品牌</TableHead>
              <TableHead>提问</TableHead>
              <TableHead>渠道</TableHead>
              <TableHead class="text-right">展示条数</TableHead>
              <TableHead class="text-right">可用条数</TableHead>
              <TableHead>结果</TableHead>
              <TableHead>已转备用</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            <TableRow v-for="(item, index) in items" :key="`${item.taskId}:${index}`">
              <TableCell class="whitespace-nowrap tabular-nums">{{
                formatAuditTime(item.leasedAt)
              }}</TableCell>
              <TableCell class="max-w-44">
                <span class="block truncate" :title="item.site.name ?? undefined">{{
                  item.site.name || '—'
                }}</span>
                <span
                  class="block truncate text-xs text-muted-foreground"
                  :title="item.tenant.name ?? undefined"
                  >{{ item.tenant.name || '—' }}</span
                >
              </TableCell>
              <TableCell class="min-w-52 whitespace-normal">
                <span class="line-clamp-2" :title="item.promptText ?? undefined">{{
                  item.promptText || '（提问正文缺失）'
                }}</span>
              </TableCell>
              <TableCell><ChannelBadge :channel="item.channel" /></TableCell>
              <TableCell class="text-right tabular-nums">
                {{ displayedText(item) }}
                <span v-if="totalsMissing(item)" class="block text-xs text-muted-foreground"
                  >未上报展示总数</span
                >
              </TableCell>
              <TableCell class="text-right tabular-nums">{{
                formatNumber(item.citationsUsable)
              }}</TableCell>
              <TableCell
                ><span :class="tagClass(checkVerdictTag(item).tone)">{{
                  checkVerdictTag(item).label
                }}</span></TableCell
              >
              <TableCell>{{ item.transferredToBackup ? '已转备用' : '—' }}</TableCell>
            </TableRow>
          </TableBody>
        </Table>
        <p v-if="error && items.length" role="alert" class="mt-3 text-center text-sm">
          加载更多失败：{{ error }}
        </p>
        <div v-if="nextCursor" class="mt-4 flex justify-center">
          <Button variant="outline" size="sm" :disabled="loading" @click="retry">
            <Loader2 v-if="loading" class="animate-spin" />加载更多
          </Button>
        </div>
      </div>
    </SheetContent>
  </Sheet>
</template>
