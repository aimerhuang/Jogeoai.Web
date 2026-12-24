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
import { PRESETS, type Preset } from '@/views/Overview/logic'
import {
  customRangeError,
  formatRangeLabel,
  isCustomRange,
  MAX_RANGE_DAYS,
  rangeDates,
  rangeDays,
  type RangeSelection,
} from '../logic'

/** 日期范围：快捷项立即生效；日历选择起止日期后点「应用」。日期均为品牌时区的当地日期。 */
const props = withDefaults(
  defineProps<{
    modelValue: RangeSelection
    timeZone?: string
    /** 可选的最大跨度；超过它的快捷项不显示。 */
    maxDays?: number
  }>(),
  { timeZone: undefined, maxDays: MAX_RANGE_DAYS },
)
const emit = defineEmits<{ 'update:modelValue': [value: RangeSelection] }>()

const open = ref(false)
// shallowRef：日期类含私有字段，深层响应式解包会破坏其类型。
const draft = shallowRef<DateRange>({ start: undefined, end: undefined })
const zone = computed(() => props.timeZone || getLocalTimeZone())
const todayDate = computed(() => today(zone.value))
const dates = computed(() => rangeDates(props.modelValue, props.timeZone))
const label = computed(() =>
  formatRangeLabel(dates.value.from, dates.value.to, todayDate.value.year),
)
const presets = computed(() => PRESETS.filter((item) => item.days <= props.maxDays))
const activePreset = computed(() =>
  isCustomRange(props.modelValue) ? null : props.modelValue.preset,
)
const ariaLabel = computed(() => {
  const preset = PRESETS.find((item) => item.value === activePreset.value)?.label
  return `日期范围：${preset ? `${preset}，` : ''}${dates.value.from} 至 ${dates.value.to}`
})

// 每次打开都以当前生效范围为初值；日历右侧显示结束日期所在月份。
const placeholder = shallowRef<DateValue>()
watch(open, (value) => {
  if (!value) return
  const start = parseDate(dates.value.from),
    end = parseDate(dates.value.to)
  draft.value = { start, end }
  placeholder.value = end.subtract({ months: 1 })
})

const day = (value: DateValue | undefined) => (value ? toCalendarDate(value).toString() : '')
const draftFrom = computed(() => day(draft.value.start))
const draftTo = computed(() => day(draft.value.end))
const error = computed(() =>
  draftFrom.value && draftTo.value
    ? customRangeError(draftFrom.value, draftTo.value, props.maxDays)
    : null,
)
const summary = computed(() => {
  if (!draftFrom.value) return '请选择开始日期'
  if (!draftTo.value) return `${draftFrom.value.replaceAll('-', '/')} – 请选择结束日期`
  const days = rangeDays(draftFrom.value, draftTo.value)
  return `${draftFrom.value.replaceAll('-', '/')} – ${draftTo.value.replaceAll('-', '/')} · 共 ${days} 天`
})
const canApply = computed(() => !!draftFrom.value && !!draftTo.value && !error.value)

function applyPreset(preset: Preset) {
  emit('update:modelValue', { preset })
  open.value = false
}
function applyCustom() {
  if (!canApply.value) return
  emit('update:modelValue', { from: draftFrom.value, to: draftTo.value })
  open.value = false
}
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
    <PopoverContent align="start" class="w-auto gap-0 p-0">
      <div class="flex flex-col sm:flex-row">
        <ul
          class="flex shrink-0 flex-wrap gap-1 border-b p-2 sm:w-32 sm:flex-col sm:border-r sm:border-b-0"
          aria-label="快捷范围"
        >
          <li v-for="item in presets" :key="item.value">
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
            :maximum-days="maxDays"
          />
          <div class="flex flex-wrap items-center gap-2 border-t px-3 py-2 text-xs">
            <span class="text-muted-foreground tabular-nums">{{ summary }}</span>
            <span v-if="error" class="text-rose-700" role="alert">{{ error }}</span>
            <div class="ml-auto flex gap-2">
              <Button variant="ghost" size="sm" @click="open = false">取消</Button>
              <Button size="sm" :disabled="!canApply" @click="applyCustom">应用</Button>
            </div>
          </div>
        </div>
      </div>
    </PopoverContent>
  </Popover>
</template>
