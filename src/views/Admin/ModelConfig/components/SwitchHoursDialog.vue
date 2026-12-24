<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { Loader2 } from 'lucide-vue-next'
import type {
  PlatformRoute,
  PlatformRouteMetricsView,
  PlatformRouteSettings,
} from '@/api/platformRoutes'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { formatNumber } from '@/utils/format'
import { capacityGapsAfter, parseSwitchHours, SWITCH_HOURS_ERROR } from '../routes'
import type { RouteSaveOutcome } from '../useModelConfigPage'

/** 调整全部平台共用的切换时刻。调小时按比例估算产能不足的平台，只提示，不阻止保存。 */
const props = defineProps<{
  settings: PlatformRouteSettings
  routes: readonly PlatformRoute[]
  metrics: PlatformRouteMetricsView | null
  busy: boolean
  feedback: string
  save: (hours: number) => Promise<RouteSaveOutcome>
}>()
const emit = defineEmits<{ close: [] }>()

const current = computed(() => Number(props.settings.switchAfterHours))
const text = ref<string | number>(current.value)
const validation = ref('')
// 冲突后读回的新设置：表单换成最新值。
watch(
  () => props.settings,
  () => {
    text.value = current.value
    validation.value = ''
  },
)
const hours = computed(() => parseSwitchHours(text.value))
const smaller = computed(() => hours.value !== null && hours.value < current.value)
const gaps = computed(() =>
  smaller.value ? capacityGapsAfter(props.routes, props.metrics, current.value, hours.value!) : [],
)

function close() {
  if (!props.busy) emit('close')
}
async function submit() {
  if (props.busy) return
  validation.value = hours.value === null ? SWITCH_HOURS_ERROR : ''
  if (hours.value === null) return
  const outcome = await props.save(hours.value)
  if (outcome === 'saved' || outcome === 'closed') emit('close')
}
</script>

<template>
  <Dialog open @update:open="(open) => !open && close()">
    <DialogContent class="max-h-[90dvh] overflow-y-auto sm:max-w-md">
      <DialogHeader>
        <DialogTitle>调整切换时刻</DialogTitle>
        <DialogDescription>
          主渠道任务生成后超过这个时间仍未采到，就转到备用渠道。全部国内平台共用，下一轮开始生效；已排队的任务仍按原设置执行。
        </DialogDescription>
      </DialogHeader>
      <form id="switch-hours-form" class="space-y-4" novalidate @submit.prevent="submit">
        <div class="space-y-1.5">
          <Label for="switch-hours">切换时刻（小时）</Label>
          <Input
            id="switch-hours"
            v-model="text"
            type="number"
            inputmode="numeric"
            min="1"
            max="12"
            step="1"
            class="w-28 tabular-nums"
            :disabled="busy"
            :aria-invalid="!!validation"
            aria-describedby="switch-hours-hint"
            @update:model-value="validation = ''"
          />
          <p id="switch-hours-hint" class="text-xs text-muted-foreground">
            1–12 的整数，当前为 {{ current }} 小时。
          </p>
        </div>
        <div
          v-if="smaller"
          role="status"
          class="space-y-1.5 rounded-lg bg-amber-50 px-3 py-2.5 text-sm text-amber-800"
        >
          <p>切换时间变短，更多任务会转到备用渠道，请先核对产能。</p>
          <p v-if="!metrics">产能数据没有读到，无法估算。</p>
          <template v-else-if="gaps.length">
            <p>以下平台预计产能不足（按小时数等比估算）：</p>
            <ul class="list-disc space-y-0.5 pl-5 tabular-nums">
              <li v-for="gap in gaps" :key="gap.name">
                {{ gap.name }}：约可完成 {{ formatNumber(gap.capacity) }} 条，单轮最多
                {{ formatNumber(gap.tasks) }} 条
              </li>
            </ul>
          </template>
        </div>
        <p v-if="validation || feedback" role="alert" class="text-sm text-destructive">
          {{ validation || feedback }}
        </p>
      </form>
      <DialogFooter>
        <Button variant="outline" :disabled="busy" @click="close">取消</Button>
        <Button type="submit" form="switch-hours-form" :disabled="busy"
          ><Loader2 v-if="busy" class="animate-spin" />保存</Button
        >
      </DialogFooter>
    </DialogContent>
  </Dialog>
</template>
