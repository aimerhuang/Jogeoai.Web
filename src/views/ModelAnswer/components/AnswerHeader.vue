<script setup lang="ts">
import { computed } from 'vue'
import { Info, MoreHorizontal, Share2, Sparkles } from 'lucide-vue-next'
import { toast } from 'vue-sonner'
import ModelMark from '@/components/common/ModelMark.vue'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { copyText } from '@/utils/answer'
import { resolveModelName } from '@/utils/modelName'
import { errorMessage } from '@/utils/request'
import {
  analysisStatusText,
  answerModeTag,
  capturedDay,
  durationLabel,
  type DetailView,
} from '../logic'
import AppChannelBadge from '@/components/common/AppChannelBadge.vue'
import WebChannelBadge from '@/components/common/WebChannelBadge.vue'
import { collectionMethod, isAppRecord, isWebRecord, modelCategory } from '../recordSources'

/** 详情标题区：提问全文、「分组 · 模型（回答模式） · 采集日期」、分享 / 采集详情 / 禁用占位（AI 优化、更多）。 */
const props = defineProps<{ detail: DetailView; groupName: string | null; timeZone?: string }>()

const modelName = computed(() => resolveModelName(props.detail.engine))
const day = computed(() => capturedDay(props.detail.capturedAt, props.timeZone))
const mode = computed(() => answerModeTag(props.detail.answerMode))
const app = computed(() => isAppRecord(props.detail))
const web = computed(() => isWebRecord(props.detail))
const method = computed(() => collectionMethod(props.detail))
// 只说明模型类别与国内回答的采集方式（App / 网页端 / 官方接口），不显示接入方代码与设备等采集手段。
const facts = computed<[string, string][]>(() => [
  ['模型类别', modelCategory(props.detail)],
  ...(method.value ? [['采集方式', method.value] as [string, string]] : []),
  ['实际模型版本', props.detail.modelVersion ?? '未提供'],
  ['国家/地区', props.detail.country ?? '未提供'],
  ['语言', props.detail.locale ?? '未提供'],
  ['采集耗时', durationLabel(props.detail.durationMs)],
  ['分析状态', analysisStatusText(props.detail)],
])
const PLACEHOLDERS = [
  { label: 'AI 优化', icon: Sparkles },
  { label: '更多', icon: MoreHorizontal },
]

// 分享 = 复制当前页面链接（含模型、日期、筛选和 checkId），打开后恢复同一条记录。
async function share() {
  try {
    await copyText(window.location.href)
    toast('链接已复制')
  } catch (failure) {
    toast.error(errorMessage(failure))
  }
}
</script>

<template>
  <header class="flex items-start gap-3">
    <div class="min-w-0 flex-1">
      <h2 class="text-xl leading-snug font-semibold break-words">{{ detail.promptSnapshot }}</h2>
      <p class="mt-1.5 flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
        <template v-if="groupName">
          <span class="truncate">{{ groupName }}</span>
          <span aria-hidden="true">·</span>
        </template>
        <span class="inline-flex items-center gap-1">
          <ModelMark :engine="detail.engine" size="sm" />
          {{ modelName }}
        </span>
        <AppChannelBadge v-if="app" />
        <WebChannelBadge v-else-if="web" />
        <span :class="mode.className" :title="mode.title">{{ mode.label }}</span>
        <span aria-hidden="true">·</span>
        <span class="tabular-nums">{{ day }}</span>
      </p>
    </div>
    <div class="flex shrink-0 items-center gap-0.5">
      <Button variant="ghost" size="icon-sm" aria-label="复制链接" @click="share">
        <Share2 />
      </Button>
      <Popover>
        <PopoverTrigger as-child>
          <Button variant="ghost" size="icon-sm" aria-label="采集详情"><Info /></Button>
        </PopoverTrigger>
        <PopoverContent align="end" class="w-64 p-3">
          <dl class="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1.5 text-xs">
            <template v-for="[label, value] in facts" :key="label">
              <dt class="whitespace-nowrap text-muted-foreground">{{ label }}</dt>
              <dd class="break-all tabular-nums">{{ value }}</dd>
            </template>
          </dl>
        </PopoverContent>
      </Popover>
      <!-- 没有后端支撑：禁用并提示即将上线。 -->
      <Tooltip v-for="item in PLACEHOLDERS" :key="item.label">
        <TooltipTrigger as-child>
          <span tabindex="0" class="inline-flex rounded-lg">
            <Button
              variant="ghost"
              size="icon-sm"
              disabled
              :aria-label="`${item.label}（即将上线）`"
            >
              <component :is="item.icon" />
            </Button>
          </span>
        </TooltipTrigger>
        <TooltipContent>即将上线</TooltipContent>
      </Tooltip>
    </div>
  </header>
</template>
