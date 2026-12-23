<script setup lang="ts">
import { ListChecks, Layers, Link2, Loader2, Plus } from 'lucide-vue-next'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { formatNumber } from '@/utils/format'
import type { ExtractEntryChip } from '../extractLogic'
import { quotaHint } from '../logic'

/**
 * 品牌知识库头部：标题带「已用/上限」、「从网址识别」与「添加知识」。
 * viewer 不显示写入口；达到上限时两个按钮禁用并以 Tooltip 说明。
 * 网址识别进行中或结果待确认时显示入口（「网址识别进行中」/「识别结果待确认」），点击回到识别弹窗。
 */
const props = defineProps<{
  /** 列表未加载时为 null，标题不显示计数。 */
  total: number | null
  limit: number | null
  canWrite: boolean
  /** 已达上限。 */
  full: boolean
  /** 列表尚未加载成功时禁用写入口。 */
  disabled: boolean
  /** 识别任务入口；没有进行中或待确认的任务时为 null。 */
  extractChip: ExtractEntryChip | null
}>()
const emit = defineEmits<{ add: []; extract: []; resumeExtract: [] }>()

function blocked() {
  return props.disabled || props.full
}
</script>

<template>
  <div class="flex flex-wrap items-start justify-between gap-3 px-5 pt-5 pb-4">
    <div class="min-w-60 flex-1">
      <h2 class="flex items-center gap-2 text-base font-semibold whitespace-nowrap">
        <Layers class="size-4.5 text-primary" aria-hidden="true" />
        品牌知识库
        <span
          v-if="total !== null && limit !== null"
          class="font-normal text-muted-foreground tabular-nums"
          :aria-label="`已用 ${total} 条，上限 ${limit} 条`"
          >({{ formatNumber(total) }}/{{ formatNumber(limit) }})</span
        >
      </h2>
    </div>

    <div v-if="canWrite" class="flex shrink-0 flex-wrap items-center justify-end gap-2">
      <button
        v-if="extractChip"
        type="button"
        :class="[
          'inline-flex h-8 items-center gap-1.5 rounded-lg px-3 text-xs font-medium ring-1 transition-colors',
          extractChip.tone === 'running'
            ? 'bg-primary-soft/60 text-primary ring-primary/30 hover:bg-primary-soft'
            : 'bg-amber-50 text-amber-800 ring-amber-200 hover:bg-amber-100',
        ]"
        @click="emit('resumeExtract')"
      >
        <Loader2
          v-if="extractChip.tone === 'running'"
          class="size-3.5 animate-spin"
          aria-hidden="true"
        />
        <ListChecks v-else class="size-3.5" aria-hidden="true" />
        {{ extractChip.label }}
      </button>
      <Tooltip :disabled="!full">
        <TooltipTrigger as-child>
          <span :tabindex="full ? 0 : -1" class="inline-flex rounded-lg">
            <Button variant="outline" :disabled="blocked()" @click="emit('extract')">
              <Link2 />
              从网址识别
            </Button>
          </span>
        </TooltipTrigger>
        <TooltipContent v-if="limit !== null" class="max-w-72">{{
          quotaHint(limit)
        }}</TooltipContent>
      </Tooltip>
      <Tooltip :disabled="!full">
        <TooltipTrigger as-child>
          <span :tabindex="full ? 0 : -1" class="inline-flex rounded-lg">
            <Button :disabled="blocked()" @click="emit('add')">
              <Plus />
              添加知识
            </Button>
          </span>
        </TooltipTrigger>
        <TooltipContent v-if="limit !== null" class="max-w-72">{{
          quotaHint(limit)
        }}</TooltipContent>
      </Tooltip>
    </div>
  </div>
</template>
