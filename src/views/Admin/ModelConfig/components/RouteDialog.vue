<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { Loader2 } from 'lucide-vue-next'
import type { PlatformRoute, RouteChannel } from '@/api/platformRoutes'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import {
  routeDraft,
  routeOptions,
  routeSelectionLabel,
  withPrimary,
  type RouteDraft,
} from '../routes'
import type { RouteSaveOutcome } from '../useModelConfigPage'

/** 修改一个平台的主备渠道与试运行标记。保存冲突时弹窗不关，表单换成最新设置后由管理员确认。 */
const props = defineProps<{
  route: PlatformRoute
  name: string
  busy: boolean
  feedback: string
  save: (draft: RouteDraft) => Promise<RouteSaveOutcome>
}>()
const emit = defineEmits<{ close: [] }>()

const NONE = '__none__'
const form = ref<RouteDraft>(routeDraft(props.route))
// 冲突后读回的新设置：表单换成最新值。
watch(
  () => props.route,
  (route) => (form.value = routeDraft(route)),
)
const primaryOptions = computed(() => routeOptions(props.route, form.value, 'primary'))
const backupOptions = computed(() => routeOptions(props.route, form.value, 'backup'))
const primary = computed({
  get: () => form.value.primaryChannel,
  set: (value: RouteChannel) => (form.value = withPrimary(props.route, form.value, value)),
})
const backup = computed({
  get: () => form.value.backupChannel ?? NONE,
  set: (value: string) =>
    (form.value = {
      ...form.value,
      backupChannel: value === NONE ? null : (value as RouteChannel),
    }),
})

function close() {
  if (!props.busy) emit('close')
}
async function submit() {
  if (props.busy) return
  const outcome = await props.save({ ...form.value })
  if (outcome === 'saved' || outcome === 'closed') emit('close')
}
</script>

<template>
  <Dialog open @update:open="(open) => !open && close()">
    <DialogContent class="sm:max-w-md">
      <DialogHeader>
        <DialogTitle>修改采集方式：{{ name }}</DialogTitle>
        <DialogDescription>
          下一轮开始生效；此前的即时采集和补采、已排队的任务仍按原设置执行。
        </DialogDescription>
      </DialogHeader>
      <form id="route-form" class="space-y-4" @submit.prevent="submit">
        <div class="space-y-1.5">
          <Label for="route-primary">主渠道</Label>
          <Select v-model="primary" :disabled="busy">
            <SelectTrigger id="route-primary" class="w-full"
              ><SelectValue>{{
                routeSelectionLabel(form.primaryChannel)
              }}</SelectValue></SelectTrigger
            >
            <SelectContent>
              <SelectItem
                v-for="option in primaryOptions"
                :key="option.channel"
                :value="option.channel"
                :disabled="option.disabled"
                >{{ option.label
                }}<template v-if="option.note">（{{ option.note }}）</template></SelectItem
              >
            </SelectContent>
          </Select>
        </div>
        <div class="space-y-1.5">
          <Label for="route-backup">备用渠道</Label>
          <Select v-model="backup" :disabled="busy">
            <SelectTrigger id="route-backup" class="w-full"
              ><SelectValue>{{
                routeSelectionLabel(form.backupChannel)
              }}</SelectValue></SelectTrigger
            >
            <SelectContent>
              <SelectItem
                v-for="option in backupOptions"
                :key="option.channel"
                :value="option.channel"
                :disabled="option.disabled"
                >{{ option.label
                }}<template v-if="option.note">（{{ option.note }}）</template></SelectItem
              >
              <SelectItem :value="NONE">不设置</SelectItem>
            </SelectContent>
          </Select>
          <p v-if="!form.backupChannel" class="text-xs text-muted-foreground">
            没有备用时，主渠道采不到即记为未采集，不扣积分。
          </p>
        </div>
        <div class="flex items-center gap-2">
          <Checkbox
            id="route-trial"
            :model-value="form.trial"
            :disabled="busy"
            @update:model-value="(checked) => (form.trial = checked === true)"
          />
          <Label for="route-trial" class="font-normal">试运行中</Label>
        </div>
        <p v-if="feedback" role="alert" class="text-sm text-destructive">{{ feedback }}</p>
      </form>
      <DialogFooter>
        <Button variant="outline" :disabled="busy" @click="close">取消</Button>
        <Button type="submit" form="route-form" :disabled="busy"
          ><Loader2 v-if="busy" class="animate-spin" />保存</Button
        >
      </DialogFooter>
    </DialogContent>
  </Dialog>
</template>
