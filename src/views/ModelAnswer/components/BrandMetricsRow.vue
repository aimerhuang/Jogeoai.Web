<script setup lang="ts">
import { computed, ref } from 'vue'
import { ChevronDown } from 'lucide-vue-next'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import type { Schema } from '@/types'
import { splitHighlights } from '@/utils/answerMarkdown'
import {
  analysisStatusText,
  exposureBreakdown,
  exposureLabel,
  exposureReason,
  mentionBadge,
  mentionBadgeClass,
  mentionCountLabel,
  rankingLabel,
  rankingReason,
  type DetailView,
} from '../logic'

type Mention = Schema<'MentionEvidenceView'>

/** 品牌指标行：品牌名、提及徽标、提及次数（可展开证据）、曝光分数、排名；不可用显示「—」并悬浮说明原因，与 0 区分。 */
const props = defineProps<{ brandName: string; detail: DetailView; mentions: Mention[] | null }>()

const badge = computed(() => mentionBadge(props.detail.mentionState, props.detail.status))
const metrics = computed(() => [
  {
    key: 'exposure',
    label: '曝光分数',
    value: exposureLabel(props.detail.brandMetrics),
    reason: exposureReason(props.detail.brandMetrics),
    // 有分数时悬浮显示分项（提及 40 / 名次 30 / 按次数的声量 20 / 自有引用 10）。
    hint: exposureBreakdown(props.detail.brandMetrics),
  },
  {
    key: 'ranking',
    label: '排名',
    value: rankingLabel(props.detail.brandMetrics),
    reason: rankingReason(props.detail.brandMetrics),
    hint: null,
  },
])
// 提及次数为 null（分析未完成 / 缺少配置）时沿用分析状态文案作为原因。
const countReason = computed(() =>
  props.mentions === null ? analysisStatusText(props.detail) : null,
)
const canExpand = computed(() => !!props.mentions?.length)
const expanded = ref(false)
function toggle() {
  if (canExpand.value) expanded.value = !expanded.value
}
</script>

<template>
  <section class="rounded-lg border bg-muted/30 px-4 py-3 text-sm" aria-label="品牌指标">
    <div class="flex flex-wrap items-center gap-x-5 gap-y-2">
      <span class="font-medium">{{ brandName }}</span>
      <span :class="mentionBadgeClass(badge.tone)">{{ badge.label }}</span>

      <component
        :is="canExpand ? 'button' : 'span'"
        :type="canExpand ? 'button' : undefined"
        class="inline-flex items-center gap-1 text-muted-foreground"
        :class="canExpand ? 'hover:text-foreground' : ''"
        :aria-expanded="canExpand ? expanded : undefined"
        @click="toggle"
      >
        提及次数
        <Tooltip v-if="countReason">
          <TooltipTrigger as-child>
            <span tabindex="0" class="cursor-help font-semibold text-foreground">—</span>
          </TooltipTrigger>
          <TooltipContent>{{ countReason }}</TooltipContent>
        </Tooltip>
        <span v-else class="font-semibold text-foreground tabular-nums">
          {{ mentionCountLabel(mentions) }}
        </span>
        <ChevronDown
          v-if="canExpand"
          class="size-3.5 transition-transform"
          :class="{ 'rotate-180': expanded }"
          aria-hidden="true"
        />
      </component>

      <span
        v-for="metric in metrics"
        :key="metric.key"
        class="inline-flex items-center gap-1 text-muted-foreground"
      >
        {{ metric.label }}
        <Tooltip v-if="metric.reason || metric.hint">
          <TooltipTrigger as-child>
            <span tabindex="0" class="cursor-help font-semibold text-foreground tabular-nums">
              {{ metric.value }}
            </span>
          </TooltipTrigger>
          <TooltipContent>{{ metric.reason ?? metric.hint }}</TooltipContent>
        </Tooltip>
        <span v-else class="font-semibold text-foreground tabular-nums">{{ metric.value }}</span>
      </span>
    </div>

    <ul v-if="expanded && mentions?.length" class="mt-3 space-y-1.5" aria-label="提及证据">
      <li
        v-for="(mention, index) in mentions"
        :key="index"
        class="rounded-md border bg-card px-3 py-2 text-xs leading-5 text-foreground/80"
      >
        <template
          v-for="(segment, i) in splitHighlights(mention.snippet || mention.matchedText, [
            mention.matchedText,
          ])"
          :key="i"
        >
          <mark v-if="segment.hit" class="rounded bg-primary-soft px-1 text-primary">
            {{ segment.text }}
          </mark>
          <template v-else>{{ segment.text }}</template>
        </template>
      </li>
    </ul>
  </section>
</template>
