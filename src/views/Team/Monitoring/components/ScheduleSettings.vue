<script setup lang="ts">
import { Check } from 'lucide-vue-next'
import { useMonitoringRoundTimes } from '@/composables/useMonitoringRoundTimes'
import { frequencyScopeNote, scheduleNote } from '../../monitoringCards'
import {
  FREQUENCY_OPTIONS,
  formatRuns,
  weeklyRuns,
  type MonitoringFrequency,
} from '../../monitoringMatrix'

/**
 * 「② 监测设置」：三档通用频率（1天1次 / 3天1次 / 1周1次，radiogroup，方向键 / Home / End 切换），作用于全部已选单元格（官方接口、国外大模型、国内手机 App 与网页端）；
 * 下方写明执行时间与时区（每天只有一轮，各渠道同一时刻）。已保存配置频率不一致时显示提示（mixedNote），选择任一档即统一。
 */
const props = defineProps<{
  /** 设置区当前频率。 */
  frequency: MonitoringFrequency
  readonly: boolean
  /** 时区说明：品牌时区或「按各品牌自己的时区」。 */
  zone: string
  /** 当前对象有手机 App 行（频率说明注明「含国内手机 App」）。 */
  hasApp: boolean
  /** 当前对象有网页端行（频率说明注明「含国内网页端」）。 */
  hasWeb?: boolean
  /** 频率不一致提示；为空不显示。 */
  mixedNote: string
}>()
const emit = defineEmits<{ 'update:frequency': [value: MonitoringFrequency] }>()
/** 执行时刻取自后台「系统设置」（GET /monitoring/round-times）；读取失败时显示默认时刻。 */
const roundTimes = useMonitoringRoundTimes()

const options = FREQUENCY_OPTIONS.map((option) => ({
  ...option,
  hint: `每周${option.value === 'every_three_days' ? '约' : ''} ${formatRuns(weeklyRuns(option.value))} 次`,
}))

/** 选择一档：再次选择当前档也发出（混合配置据此统一）。 */
function select(value: MonitoringFrequency) {
  if (!props.readonly) emit('update:frequency', value)
}
const STEPS: Readonly<Record<string, number>> = {
  ArrowRight: 1,
  ArrowDown: 1,
  ArrowLeft: -1,
  ArrowUp: -1,
}
function onKeydown(event: KeyboardEvent) {
  if (props.readonly) return
  const current = Math.max(
    options.findIndex((option) => option.value === props.frequency),
    0,
  )
  let index: number
  if (event.key === 'Home') index = 0
  else if (event.key === 'End') index = options.length - 1
  else if (event.key in STEPS)
    index = (current + STEPS[event.key]! + options.length) % options.length
  else return
  event.preventDefault()
  const next = options[index]!.value
  select(next)
  ;(event.currentTarget as HTMLElement | null)
    ?.querySelector<HTMLElement>(`[data-frequency="${next}"]`)
    ?.focus()
}
</script>

<template>
  <section class="space-y-4 rounded-xl border bg-card px-5 py-4" aria-labelledby="schedule-title">
    <h2 id="schedule-title" class="text-base font-semibold">② 监测设置</h2>

    <div
      class="grid grid-cols-1 gap-2 sm:grid-cols-3"
      role="radiogroup"
      aria-label="监测频率"
      :aria-readonly="readonly"
      @keydown="onKeydown"
    >
      <button
        v-for="option in options"
        :key="option.value"
        type="button"
        role="radio"
        :data-frequency="option.value"
        :aria-checked="frequency === option.value"
        :aria-disabled="readonly"
        :tabindex="frequency === option.value ? 0 : -1"
        class="flex items-center gap-2 rounded-lg border px-3 py-2 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
        :class="[
          frequency === option.value
            ? 'border-primary bg-primary-soft'
            : 'border-border bg-background',
          readonly ? 'cursor-default' : frequency === option.value ? '' : 'hover:bg-muted',
        ]"
        @click="select(option.value)"
      >
        <span class="min-w-0 flex-1">
          <span
            class="block text-sm font-medium tabular-nums"
            :class="frequency === option.value ? 'text-primary' : ''"
            >{{ option.label }}</span
          >
          <span class="block text-xs text-muted-foreground tabular-nums">{{ option.hint }}</span>
        </span>
        <Check
          v-if="frequency === option.value"
          class="size-4 shrink-0 text-primary"
          aria-hidden="true"
        />
      </button>
    </div>

    <p
      v-if="mixedNote"
      class="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800"
      role="status"
    >
      {{ mixedNote }}
    </p>

    <div class="space-y-1 text-xs text-muted-foreground">
      <p>{{ scheduleNote(roundTimes, frequency, zone) }}</p>
      <p>{{ frequencyScopeNote(hasApp, hasWeb ?? false) }}</p>
    </div>
  </section>
</template>
