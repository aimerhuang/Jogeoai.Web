<script setup lang="ts">
import { computed, ref, shallowRef, watch } from 'vue'
import { Calendar, ChevronDown } from 'lucide-vue-next'
import {
  getLocalTimeZone,
  parseDate,
  toCalendarDate,
  today,
  type DateValue,
} from '@internationalized/date'
import type { DateRange } from 'reka-ui'
import { filterChipClass } from '@/components/common/filterChip'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { RangeCalendar } from '@/components/ui/range-calendar'
import {
  customRangeError,
  formatRangeLabel,
  MAX_RANGE_DAYS,
  rangeDays,
} from '@/views/Insights/logic'
import {
  isCustomChoice,
  REPUTATION_PRESETS,
  resolveDates,
  type RangeChoice,
  type ReputationPreset,
  type ReputationViewMode,
} from '../logic'

/**
 * 日期选择：范围数据 = 快捷项（近 7 / 14 / 30 天，当地整天）或日历自定义；当日数据 = 选一个当地日期。
 * 日期均为品牌时区。
 */
const props = defineProps<{
  view: ReputationViewMode
  range: RangeChoice
  day: string
  timeZone?: string
}>()
const emit = defineEmits<{ 'update:range': [value: RangeChoice]; 'update:day': [value: string] }>()

const open = ref(false)
const zone = computed(() => props.timeZone || getLocalTimeZone())
const todayDate = computed(() => today(zone.value))
const dates = computed(() =>
  resolveDates({ view: props.view, range: props.range, day: props.day }, props.timeZone),
)
const activePreset = computed(() =>
  props.view === 'range' && !isCustomChoice(props.range) ? props.range.preset : null,
)
const label = computed(() => {
  if (props.view === 'day') {
    const todayText = todayDate.value.toString()
    if (dates.value.from === todayText) return '今天'
    if (dates.value.from === todayDate.value.subtract({ days: 1 }).toString()) return '昨天'
    return dates.value.from.replaceAll('-', '/')
  }
  const preset = REPUTATION_PRESETS.find((item) => item.value === activePreset.value)
  return preset
    ? preset.label
    : formatRangeLabel(dates.value.from, dates.value.to, todayDate.value.year)
})
const ariaLabel = computed(() =>
  props.view === 'day'
    ? `日期：${dates.value.from}`
    : `日期范围：${dates.value.from} 至 ${dates.value.to}`,
)

// ---------- 范围：日历草稿 ----------
const draft = shallowRef<DateRange>({ start: undefined, end: undefined })
const placeholder = shallowRef<DateValue>()
watch(open, (value) => {
  if (!value || props.view !== 'range') return
  const start = parseDate(dates.value.from),
    end = parseDate(dates.value.to)
  draft.value = { start, end }
  placeholder.value = end.subtract({ months: 1 })
})
const day = (value: DateValue | undefined) => (value ? toCalendarDate(value).toString() : '')
const draftFrom = computed(() => day(draft.value.start))
const draftTo = computed(() => day(draft.value.end))
const rangeError = computed(() =>
  draftFrom.value && draftTo.value ? customRangeError(draftFrom.value, draftTo.value) : null,
)
const summary = computed(() => {
  if (!draftFrom.value) return '请选择开始日期'
  if (!draftTo.value) return `${draftFrom.value.replaceAll('-', '/')} – 请选择结束日期`
  return `${draftFrom.value.replaceAll('-', '/')} – ${draftTo.value.replaceAll('-', '/')} · 共 ${rangeDays(draftFrom.value, draftTo.value)} 天`
})
const canApply = computed(() => !!draftFrom.value && !!draftTo.value && !rangeError.value)
function applyPreset(preset: ReputationPreset) {
  emit('update:range', { preset })
  open.value = false
}
function applyCustom() {
  if (!canApply.value) return
  emit('update:range', { from: draftFrom.value, to: draftTo.value })
  open.value = false
}

// ---------- 当日：单个日期 ----------
const dayDraft = ref('')
watch(open, (value) => {
  if (value && props.view === 'day') dayDraft.value = dates.value.from
})
const dayShortcuts = computed(() => [
  { label: '今天', value: '' },
  { label: '昨天', value: todayDate.value.subtract({ days: 1 }).toString() },
])
function applyDay(value: string) {
  // 今天写空串，让 URL 不固定日期、次日打开仍是当天。
  emit('update:day', value === todayDate.value.toString() ? '' : value)
  open.value = false
}
const dayValid = computed(
  () => /^\d{4}-\d{2}-\d{2}$/.test(dayDraft.value) && dayDraft.value <= todayDate.value.toString(),
)
</script>

<template>
  <Popover v-model:open="open">
    <PopoverTrigger as-child>
      <button type="button" :class="filterChipClass(true)" :aria-label="ariaLabel">
        <Calendar class="size-3.5" aria-hidden="true" />
        <span class="tabular-nums">{{ label }}</span>
        <ChevronDown class="size-3.5 opacity-60" aria-hidden="true" />
      </button>
    </PopoverTrigger>
    <PopoverContent v-if="view === 'range'" align="start" class="w-auto gap-0 p-0">
      <div class="flex flex-col sm:flex-row">
        <ul
          class="flex shrink-0 flex-wrap gap-1 border-b p-2 sm:w-32 sm:flex-col sm:border-r sm:border-b-0"
          aria-label="快捷范围"
        >
          <li v-for="item in REPUTATION_PRESETS" :key="item.value">
            <button
              type="button"
              class="w-full rounded-md px-2.5 py-1.5 text-left text-xs transition-colors"
              :class="
                activePreset === item.value
                  ? 'bg-primary-soft font-medium text-primary'
                  : 'text-foreground/80 hover:bg-muted'
              "
              :aria-pressed="activePreset === item.value"
              @click="applyPreset(item.value)"
            >
              {{ item.label }}
            </button>
          </li>
        </ul>
        <div>
          <RangeCalendar
            v-model="draft"
            v-model:placeholder="placeholder"
            locale="zh-CN"
            calendar-label="选择日期范围"
            :week-starts-on="1"
            :number-of-months="2"
            :max-value="todayDate"
            :maximum-days="MAX_RANGE_DAYS"
          />
          <div class="flex flex-wrap items-center gap-2 border-t px-3 py-2 text-xs">
            <span class="text-muted-foreground tabular-nums">{{ summary }}</span>
            <span v-if="rangeError" class="text-rose-700" role="alert">{{ rangeError }}</span>
            <div class="ml-auto flex gap-2">
              <Button variant="ghost" size="sm" @click="open = false">取消</Button>
              <Button size="sm" :disabled="!canApply" @click="applyCustom">应用</Button>
            </div>
          </div>
        </div>
      </div>
    </PopoverContent>
    <PopoverContent v-else align="start" class="w-64 gap-3 p-3">
      <div class="flex gap-1.5">
        <Button
          v-for="item in dayShortcuts"
          :key="item.label"
          variant="outline"
          size="sm"
          class="flex-1"
          @click="applyDay(item.value || todayDate.toString())"
        >
          {{ item.label }}
        </Button>
      </div>
      <label class="flex flex-col gap-1.5 text-xs text-muted-foreground">
        选择日期
        <input
          v-model="dayDraft"
          type="date"
          class="h-8 rounded-md border bg-card px-2 text-sm text-foreground tabular-nums"
          :max="todayDate.toString()"
        />
      </label>
      <div class="flex justify-end gap-2">
        <Button variant="ghost" size="sm" @click="open = false">取消</Button>
        <Button size="sm" :disabled="!dayValid" @click="applyDay(dayDraft)">应用</Button>
      </div>
    </PopoverContent>
  </Popover>
</template>
