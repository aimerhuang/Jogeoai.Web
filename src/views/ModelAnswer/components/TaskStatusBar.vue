<script setup lang="ts">
import { computed, type Component } from 'vue'
import {
  AlertCircle,
  CheckCircle2,
  CircleOff,
  CirclePause,
  Clock,
  Loader2,
  RefreshCw,
  Sparkles,
  TriangleAlert,
} from 'lucide-vue-next'
import { tagClass, type TagTone } from '@/components/common/tag'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import type { TaskStatusCounts } from '../useTaskStatus'
import {
  missingHint,
  type CoverageConclusion,
  type CoverageConclusionKind,
} from '../useTodayCollection'

/**
 * 页面右上角的采集状态：排队中、执行中、解析中是此刻的实时数量（随模型与采集范围变化，不随日期）。
 * 数字未加载时显示「–」；请求失败时保留上一份数字并显示警示图标。三项都为 0（当前没有活跃任务）且已取得
 * 采集完成度结论（collection-coverage）时收起三项，只显示一枚结论标签：监控已暂停（灰）、积分不足（红）、监控未开启（灰）、
 * 暂无可采集的平台（灰）、今日有 N 项未采到（琥珀）、等待下一轮采集（中性）、今日任务采集已完成（绿）。
 * 完成度未返回或请求失败时保留三项（显示 0），不默认判定为完成。
 * 右侧按钮按当前筛选重新加载列表（并复查采集完成度），有新回答时显示条数。
 */
const props = defineProps<{
  status: TaskStatusCounts | null
  error: boolean
  /** 今日采集结论（collection-coverage）；未返回或请求失败时为 null。 */
  conclusion: CoverageConclusion | null
  /** 已完成数比列表加载时多出的回答数；大于 0 时刷新按钮显示条数。 */
  newAnswers: number
  /** 列表正在加载（刷新图标旋转）。 */
  refreshing: boolean
}>()
const emit = defineEmits<{ refresh: [] }>()

/** 已加载的实时三项全为 0。 */
const idle = computed(() => props.status !== null && !props.status.active)

interface Verdict {
  kind: CoverageConclusionKind
  label: string
  tone: TagTone
  icon: Component
  hint: string
  role?: 'alert'
}

/** 空闲且已有结论时显示的结论标签；否则为 null，显示实时三项。 */
const verdict = computed<Verdict | null>(() => {
  const c = props.conclusion
  if (!idle.value || !c) return null
  switch (c.kind) {
    case 'paused':
      return {
        kind: c.kind,
        label: '监控已暂停',
        tone: 'neutral',
        icon: CirclePause,
        hint: '每日监控已暂停，恢复后会按计划继续采集。',
      }
    case 'credit':
      return {
        kind: c.kind,
        label: '积分不足，影响数据采集',
        tone: 'bad',
        icon: TriangleAlert,
        hint: '今日有对话任务因积分不足未启动。补充积分后，请点击右侧刷新按钮重新检查状态。',
        role: 'alert',
      }
    case 'not_started':
      return {
        kind: c.kind,
        label: '监控未开启',
        tone: 'neutral',
        icon: CirclePause,
        hint: '还没有开启每日监控，可到「提问」页开启。',
      }
    case 'no_platforms':
      return {
        kind: c.kind,
        label: '暂无可采集的平台',
        tone: 'neutral',
        icon: CircleOff,
        hint: '当前没有可采集的平台，请联系管理员。',
      }
    case 'missing':
      return {
        kind: c.kind,
        label: `今日有 ${c.count} 项未采到`,
        tone: 'warn',
        icon: AlertCircle,
        hint: missingHint(c.reasons),
      }
    case 'waiting':
      return {
        kind: c.kind,
        label: '等待下一轮采集',
        tone: 'neutral',
        icon: Clock,
        hint: '下一轮采集会按计划自动开始。',
      }
    case 'done':
      return {
        kind: c.kind,
        label: '今日任务采集已完成',
        tone: 'good',
        icon: CheckCircle2,
        hint: '当前没有排队、执行或解析中的任务。下一轮采集会按计划自动开始，届时这里会刷新。',
      }
  }
  return null
})

interface Pill {
  key: string
  label: string
  tone: TagTone
  icon: Component
  value: number | null
  spin?: boolean
  hint: string
}

const pills = computed<Pill[]>(() => {
  const s = props.status
  const tone = (value: number | undefined): TagTone => (value ? 'primary' : 'neutral')
  return [
    {
      key: 'queued',
      label: '排队中',
      tone: 'neutral',
      icon: Clock,
      value: s?.queued ?? null,
      hint: '已进入采集队列、尚未开始采集的回答',
    },
    {
      key: 'running',
      label: '执行中',
      tone: tone(s?.running),
      icon: Loader2,
      value: s?.running ?? null,
      spin: (s?.running ?? 0) > 0,
      hint: '正在采集的回答',
    },
    {
      key: 'analyzing',
      label: '解析中',
      tone: tone(s?.analyzing),
      icon: Sparkles,
      value: s?.analyzing ?? null,
      hint: `提及与排名解析 ${s ? s.analyzingMentions : '–'} / 口碑判定 ${s ? s.analyzingReputation : '–'}`,
    },
  ]
})
</script>

<template>
  <div
    class="inline-flex h-8 max-w-full shrink-0 items-center gap-1 rounded-lg border bg-card pr-1 pl-1.5"
    role="group"
    aria-label="采集状态"
  >
    <Tooltip v-if="error">
      <TooltipTrigger as-child>
        <span class="inline-flex text-amber-700" tabindex="0" role="img" aria-label="状态暂不可用">
          <AlertCircle class="size-3.5" aria-hidden="true" />
        </span>
      </TooltipTrigger>
      <TooltipContent>状态暂不可用</TooltipContent>
    </Tooltip>
    <Tooltip v-if="verdict">
      <TooltipTrigger as-child>
        <span
          :class="tagClass(verdict.tone, 'cursor-default')"
          tabindex="0"
          :role="verdict.role"
          :data-pill="verdict.kind"
        >
          <component :is="verdict.icon" class="size-3" aria-hidden="true" />
          <span :class="verdict.kind === 'missing' && 'tabular-nums'">{{ verdict.label }}</span>
        </span>
      </TooltipTrigger>
      <TooltipContent class="max-w-64">{{ verdict.hint }}</TooltipContent>
    </Tooltip>
    <template v-else>
      <Tooltip v-for="pill in pills" :key="pill.key">
        <TooltipTrigger as-child>
          <span :class="tagClass(pill.tone, 'cursor-default')" tabindex="0" :data-pill="pill.key">
            <component
              :is="pill.icon"
              class="size-3"
              :class="pill.spin && 'animate-spin'"
              aria-hidden="true"
            />
            <span>{{ pill.label }}</span>
            <span class="tabular-nums">{{ pill.value ?? '–' }}</span>
          </span>
        </TooltipTrigger>
        <TooltipContent>{{ pill.hint }}</TooltipContent>
      </Tooltip>
    </template>
    <span class="mx-0.5 h-4 w-px shrink-0 bg-border" aria-hidden="true" />
    <Button
      v-if="newAnswers > 0"
      variant="ghost"
      size="xs"
      class="text-primary hover:text-primary"
      :disabled="refreshing"
      @click="emit('refresh')"
    >
      <RefreshCw :class="refreshing && 'animate-spin'" aria-hidden="true" />
      <span class="tabular-nums">{{ newAnswers }} 条新回答</span>
    </Button>
    <Button
      v-else
      variant="ghost"
      size="icon-xs"
      aria-label="刷新"
      :disabled="refreshing"
      @click="emit('refresh')"
    >
      <RefreshCw :class="refreshing && 'animate-spin'" aria-hidden="true" />
    </Button>
  </div>
</template>
