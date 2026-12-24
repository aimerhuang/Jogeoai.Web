<script setup lang="ts">
import { Loader2 } from 'lucide-vue-next'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet'
import { tagClass } from '@/components/common/tag'
import type { AdminMonitoringOverdueSchedule } from '@/api/adminMonitoring'
import { useMonitoringRoundTimes } from '@/composables/useMonitoringRoundTimes'
import { formatDuration, formatTime, kindLabel, variantLabel } from '../logic'

defineProps<{
  open: boolean
  items: AdminMonitoringOverdueSchedule[]
  loading: boolean
  error: string
  hasMore: boolean
}>()
const emit = defineEmits<{ close: []; loadMore: []; reload: [] }>()
/** 系统计划后附当前轮次时刻（后台「系统设置」）。 */
const roundTimes = useMonitoringRoundTimes()
</script>

<template>
  <Sheet :open="open" @update:open="(value) => !value && emit('close')">
    <SheetContent
      class="gap-0 overflow-y-auto data-[side=right]:w-full data-[side=right]:sm:max-w-2xl"
    >
      <SheetHeader class="border-b pr-12">
        <SheetTitle>逾期未生成时隙的计划</SheetTitle>
        <SheetDescription>
          已启用、下一个时隙时间早于当前 15 分钟以上的计划，逾期最久的在前。Worker
          每次只物化一个到期计划， 排在最前面的计划出问题时，后面的计划会跟着逾期——先看第一行。
        </SheetDescription>
      </SheetHeader>
      <div class="p-4">
        <div v-if="loading && !items.length" class="space-y-2">
          <Skeleton v-for="n in 4" :key="n" class="h-12 w-full" />
        </div>
        <div v-else-if="error && !items.length" class="py-10 text-center text-sm">
          <p role="alert">加载失败：{{ error }}</p>
          <Button class="mt-3" variant="outline" size="sm" @click="emit('reload')">重试</Button>
        </div>
        <p v-else-if="!items.length" class="py-10 text-center text-sm text-muted-foreground">
          此刻没有逾期的计划。
        </p>
        <ul v-else class="divide-y rounded-xl border text-sm">
          <li
            v-for="(item, index) in items"
            :key="item.scheduleId"
            class="flex flex-wrap items-start justify-between gap-2 px-4 py-2.5"
          >
            <div class="min-w-0">
              <div class="flex flex-wrap items-center gap-1.5">
                <span v-if="index === 0" :class="tagClass('bad')">最早逾期</span>
                <span :class="tagClass()">{{ kindLabel(item.kind) }}</span>
                <span class="text-xs">{{ variantLabel(item.variant, roundTimes) }}</span>
              </div>
              <p class="mt-0.5 truncate">
                {{ item.tenant.name }}
                <span class="text-muted-foreground">/ {{ item.site.name }}</span>
                <span v-if="item.tenant.isSystemTenant" :class="tagClass('neutral', 'ml-1')">
                  系统
                </span>
              </p>
              <p
                v-if="item.kind === 'custom'"
                class="truncate text-xs text-muted-foreground"
                :title="item.name"
              >
                {{ item.name }}
              </p>
            </div>
            <!-- 窄屏会换到下一行，此时左对齐。 -->
            <div class="text-xs tabular-nums sm:text-right">
              <p class="font-medium text-rose-700">
                已逾期 {{ formatDuration(item.overdueSeconds) }}
              </p>
              <p class="text-muted-foreground">应执行 {{ formatTime(item.nextSlotAt) }}</p>
            </div>
          </li>
        </ul>
        <div v-if="items.length" class="mt-3 flex items-center justify-between text-xs">
          <span class="text-muted-foreground tabular-nums">已加载 {{ items.length }} 个计划</span>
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
    </SheetContent>
  </Sheet>
</template>
