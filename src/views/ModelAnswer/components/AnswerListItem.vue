<script setup lang="ts">
import { computed } from 'vue'
import ModelMark from '@/components/common/ModelMark.vue'
import {
  answerModeTag,
  capturedDay,
  listScoreLabel,
  mentionBadge,
  mentionBadgeClass,
  type RecordView,
} from '../logic'
import AppChannelBadge from '@/components/common/AppChannelBadge.vue'
import WebChannelBadge from '@/components/common/WebChannelBadge.vue'
import { isAppRecord, isWebRecord } from '../recordSources'

/** 列表项：模型标识、提问（最多两行）、采集日期（品牌时区）、App / 网页渠道标记、回答模式、提及徽标、曝光分数（无值不显示）。 */
const props = defineProps<{ item: RecordView; selected: boolean; timeZone?: string }>()
const emit = defineEmits<{ select: [checkId: string] }>()

const badge = computed(() => mentionBadge(props.item.mentionState, props.item.checkStatus))
const score = computed(() => listScoreLabel(props.item.brandMetrics))
const day = computed(() => capturedDay(props.item.capturedAt, props.timeZone))
const mode = computed(() => answerModeTag(props.item.answerMode))
const app = computed(() => isAppRecord(props.item))
const web = computed(() => isWebRecord(props.item))
</script>

<template>
  <button
    type="button"
    class="flex w-full items-start gap-2.5 px-3 py-3 text-left transition-colors hover:bg-muted/60"
    :class="selected ? 'bg-muted font-semibold' : ''"
    :aria-current="selected ? 'true' : undefined"
    @click="emit('select', item.checkId)"
  >
    <ModelMark :engine="item.engine" size="sm" class="mt-0.5" />
    <span class="min-w-0 flex-1">
      <span class="line-clamp-2 text-sm leading-5 text-foreground">{{ item.promptSnapshot }}</span>
      <span class="mt-1.5 flex items-center gap-2 text-xs font-normal text-muted-foreground">
        <span class="tabular-nums">{{ day }}</span>
        <AppChannelBadge v-if="app" />
        <WebChannelBadge v-else-if="web" />
        <span :class="mode.className" :title="mode.title">{{ mode.label }}</span>
        <span :class="mentionBadgeClass(badge.tone)">{{ badge.label }}</span>
        <span v-if="score" class="ml-auto font-medium text-foreground tabular-nums">
          {{ score }}
        </span>
      </span>
    </span>
  </button>
</template>
