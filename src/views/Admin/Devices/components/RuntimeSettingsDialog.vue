<script setup lang="ts">
import { Loader2 } from 'lucide-vue-next'
import type { RuntimeSettings } from '@/api/collectorDevices'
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
import { intervalRangeText, runtimeSettingsUpdatedText } from '../logic'
import { useRuntimeSettingsDialog } from '../useRuntimeSettingsDialog'

const props = defineProps<{ open: boolean }>()
const emit = defineEmits<{ 'update:open': [value: boolean]; saved: [settings: RuntimeSettings] }>()
const {
  settings,
  form,
  errors,
  loading,
  loadError,
  notMigrated,
  notice,
  saving,
  load,
  close,
  save,
} = useRuntimeSettingsDialog({
  open: () => props.open,
  close: () => emit('update:open', false),
  saved: (value) => emit('saved', value),
})
</script>

<template>
  <Dialog :open="open" @update:open="(value) => !value && close()">
    <DialogContent class="max-h-[90dvh] overflow-y-auto sm:max-w-lg" :show-close-button="!saving">
      <DialogHeader>
        <DialogTitle>采集参数</DialogTitle>
        <DialogDescription
          >对全部采集终端生效。保存后不需要重启，终端读到新值后从下一个周期起按它运行。</DialogDescription
        >
      </DialogHeader>
      <p v-if="notMigrated" role="alert" class="rounded-lg border bg-card px-4 py-3 text-sm">
        后端尚未完成升级，暂时不能查看或修改采集参数；终端按默认间隔运行。<Button
          variant="link"
          size="sm"
          :disabled="loading"
          @click="load"
          >重试</Button
        >
      </p>
      <p v-else-if="loadError" role="alert" class="rounded-lg border bg-card px-4 py-3 text-sm">
        {{ loadError }}
        <Button variant="link" size="sm" :disabled="loading" @click="load">重试</Button>
      </p>
      <p v-else-if="!settings" role="status" class="py-6 text-center text-sm text-muted-foreground">
        正在读取采集参数…
      </p>
      <form v-else class="space-y-4" novalidate @submit.prevent="save">
        <p v-if="notice" role="alert" class="rounded-lg border bg-card px-4 py-2 text-sm">
          {{ notice }}
        </p>
        <div class="space-y-1.5">
          <Label for="runtime-heartbeat">心跳间隔（秒）</Label>
          <Input
            id="runtime-heartbeat"
            v-model="form.heartbeat"
            type="number"
            inputmode="numeric"
            step="1"
            :min="Number(settings.heartbeatIntervalRange.min)"
            :max="Number(settings.heartbeatIntervalRange.max)"
            required
            class="tabular-nums"
            :aria-invalid="!!errors.heartbeat"
          />
          <p class="text-xs text-muted-foreground">
            终端报告在线和设备状态的间隔。{{ intervalRangeText(settings.heartbeatIntervalRange) }}
          </p>
          <p v-if="errors.heartbeat" role="alert" class="text-xs text-destructive">
            {{ errors.heartbeat }}
          </p>
        </div>
        <p class="text-xs text-muted-foreground">{{ runtimeSettingsUpdatedText(settings) }}</p>
        <DialogFooter
          ><Button type="button" variant="outline" :disabled="saving" @click="close">取消</Button
          ><Button type="submit" :disabled="saving || loading"
            ><Loader2 v-if="saving || loading" class="animate-spin" />保存</Button
          ></DialogFooter
        >
      </form>
    </DialogContent>
  </Dialog>
</template>
