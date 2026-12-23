<script setup lang="ts">
import { computed, ref } from 'vue'
import { CircleAlert, History, Link2, Loader2, Pause, Play, RotateCcw } from 'lucide-vue-next'
import type { ArticleDetail, ArticleMonitorStatus, ArticleStage } from '@/api/content'
import { Button } from '@/components/ui/button'
import { formatDay } from '@/utils/format'
import {
  LINK_TRACKING_BILLING_NOTE,
  activeLinkCount,
  citationResult,
  trendSlots,
  type LinkForm,
  type MonitoringSummary,
  type TrackingState,
} from '../logic'
import HintTooltip from './HintTooltip.vue'
import PublicationLinkForm from './PublicationLinkForm.vue'

/**
 * 「发布与追踪」：未发布时只给「关联发布链接」；已登记链接后显示追踪状态与启停、近 30 天引用结果。
 * 计费说明只在登记表单展开时出现。推荐渠道见 RecommendedChannels.vue。
 */
const props = defineProps<{
  detail: ArticleDetail
  stage: ArticleStage | null
  tracking: TrackingState
  canEdit: boolean
  canManageLinks: boolean
  busyAction: string
  monitorEnableFailed: boolean
  monitoringPlanActive: boolean | null
  citation: MonitoringSummary | undefined
  citationLoading: boolean
  citationError: string
  addLink: (form: LinkForm) => Promise<string | null>
}>()
const emit = defineEmits<{
  'open-history': []
  'open-evidence': []
  'set-monitor': [status: ArticleMonitorStatus]
  'retry-citation': []
}>()

const archived = computed(() => props.detail.article.status === 'archived')
const linkCount = computed(() => activeLinkCount(props.detail.publicationLinks))
const totalLinks = computed(() => props.detail.publicationLinks.length)
/** 已登记过发布链接（含已停用）：显示追踪状态与引用结果。 */
const published = computed(() => totalLinks.value > 0)
const linkBlockedReason = computed(() => {
  if (archived.value) return '文章已归档，恢复后才能登记链接'
  if (props.stage === 'generating') return '文章生成完成后才能登记发布链接'
  if (props.stage === 'generation_failed') return '生成失败的文章没有可发布的正文'
  return ''
})

// ---- 关联表单（PublicationLinkForm 每次打开重新挂载，即为空表单）----
const formOpen = ref(false)
const submitting = computed(() => props.busyAction === 'link')

const toneClass = computed(
  () =>
    ({
      success: 'bg-emerald-500',
      warning: 'bg-amber-500',
      muted: 'bg-foreground/15',
    })[props.tracking.tone],
)
const monitorBusy = computed(() => props.busyAction === 'monitor')

// ---- 引用结果 ----
const result = computed(() => (props.citation ? citationResult(props.citation) : null))
const slots = computed(() =>
  props.citation && result.value?.kind === 'cited'
    ? trendSlots(props.citation.trend, props.citation.from, props.citation.to)
    : [],
)
const lastObservedAt = computed(() => props.detail.article.citationSummary.lastObservedAt)
</script>

<template>
  <section class="space-y-3 rounded-xl border bg-card p-4">
    <header class="flex items-center justify-between gap-2">
      <h3 class="text-sm font-semibold whitespace-nowrap">发布与追踪</h3>
      <Button
        v-if="published"
        variant="ghost"
        size="xs"
        class="text-muted-foreground"
        @click="emit('open-history')"
      >
        <History />发布记录
        <span class="tabular-nums">{{ linkCount }}/{{ totalLinks }}</span>
      </Button>
    </header>

    <!-- 追踪状态（已登记链接后） -->
    <div v-if="published" class="flex items-center justify-between gap-2">
      <span class="inline-flex min-w-0 items-center gap-2 text-sm">
        <span class="size-2 shrink-0 rounded-full" :class="toneClass" aria-hidden="true" />
        <span class="truncate">{{ tracking.label }}</span>
      </span>
      <Button
        v-if="tracking.action && canEdit && !archived"
        variant="outline"
        size="xs"
        :disabled="!!busyAction"
        @click="emit('set-monitor', tracking.action.status)"
      >
        <Loader2 v-if="monitorBusy" class="animate-spin" />
        <Pause v-else-if="tracking.action.status === 'paused'" />
        <RotateCcw v-else-if="tracking.kind === 'paused'" />
        <Play v-else />
        {{ tracking.action.label }}
      </Button>
    </div>
    <p
      v-if="monitorEnableFailed && tracking.kind === 'not_started'"
      class="text-xs text-amber-700"
      role="status"
    >
      链接已登记，但开启追踪失败，请点击「开启追踪」重试。
    </p>
    <p
      v-if="published && monitoringPlanActive === false"
      class="flex items-start gap-1.5 rounded-md bg-amber-50 px-2.5 py-2 text-xs text-amber-800"
      role="status"
    >
      <CircleAlert class="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
      当前没有运行中的提问监控，暂无新的引用数据
    </p>

    <!-- 引用结果（已登记链接后） -->
    <div v-if="published" class="rounded-lg bg-muted/50 px-3 py-3">
      <div class="flex items-center justify-between gap-2">
        <span class="text-xs text-muted-foreground">近 30 天引用</span>
        <Button
          v-if="result && (result.count ?? 0) > 0"
          variant="link"
          size="xs"
          class="h-auto px-0"
          @click="emit('open-evidence')"
        >
          查看证据
        </Button>
      </div>
      <div
        v-if="citationLoading && !citation"
        class="mt-2 h-7 w-24 animate-pulse rounded bg-muted"
        aria-busy="true"
      />
      <div v-else-if="citationError && !citation" class="mt-1 text-xs text-rose-700">
        {{ citationError }}
        <button
          type="button"
          class="ml-1 text-primary hover:underline"
          @click="emit('retry-citation')"
        >
          重试
        </button>
      </div>
      <template v-else-if="result">
        <p
          class="mt-1 text-xl font-semibold tabular-nums"
          :class="result.kind === 'cited' ? 'text-foreground' : 'text-muted-foreground'"
        >
          {{ result.label }}
        </p>
        <div
          v-if="slots.length"
          class="mt-2 flex h-10 items-end gap-px"
          role="img"
          :aria-label="`按观测日的引用次数，共 ${result.count} 次`"
        >
          <span
            v-for="slot in slots"
            :key="slot.date"
            class="flex-1 rounded-t-sm"
            :class="slot.count == null ? 'h-px bg-border' : 'bg-primary/80'"
            :style="slot.count == null ? undefined : { height: `${slot.heightPct}%` }"
            :title="
              slot.count == null ? `${slot.date}：无引用记录` : `${slot.date}：${slot.count} 次`
            "
          />
        </div>
        <p
          v-if="lastObservedAt && result.kind === 'cited'"
          class="mt-1 text-xs text-muted-foreground tabular-nums"
        >
          最近被引 {{ formatDay(lastObservedAt) }}
        </p>
      </template>
    </div>

    <!-- 关联发布链接 -->
    <template v-if="canEdit">
      <template v-if="formOpen">
        <PublicationLinkForm
          :add-link="addLink"
          :submitting="submitting"
          @cancel="formOpen = false"
          @done="formOpen = false"
        />
        <p class="text-xs text-muted-foreground">{{ LINK_TRACKING_BILLING_NOTE }}</p>
      </template>
      <HintTooltip v-else :text="linkBlockedReason" block>
        <Button
          :variant="published ? 'outline' : 'default'"
          class="w-full rounded-full"
          :disabled="!canManageLinks"
          @click="formOpen = true"
        >
          <Link2 />{{ published ? '添加发布链接' : '关联发布链接' }}
        </Button>
      </HintTooltip>
    </template>
    <p v-else-if="!published" class="text-sm text-muted-foreground">尚未发布</p>
  </section>
</template>
