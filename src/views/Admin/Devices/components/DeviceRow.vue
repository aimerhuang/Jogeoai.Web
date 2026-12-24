<script setup lang="ts">
import { computed } from 'vue'
import { ChevronRight, Globe, Smartphone } from 'lucide-vue-next'
import type { Device, Terminal } from '@/api/collectorDevices'
import { tagClass } from '@/components/common/tag'
import {
  deviceDuration,
  deviceReportStale,
  deviceStatus,
  displayDate,
  terminalTerms,
  type TerminalKind,
} from '../logic'
import StateTag from './StateTag.vue'
const props = defineProps<{
  device: Device
  terminal: Terminal | null
  /** 按绑定推断的类型；未知时为 null。 */
  kind: TerminalKind | null
  now: number
  /** 当前设置的心跳间隔（秒）；读不到时不传，按 60 秒推算。 */
  heartbeatSeconds?: number | string | null
}>()
const status = computed(() => deviceStatus(props.device, props.terminal, props.now))
defineEmits<{ open: [] }>()
</script>
<template>
  <tr class="border-t text-sm hover:bg-muted/30">
    <td class="py-3 pl-5 pr-3">
      <button
        class="flex items-center gap-2 break-all text-left font-medium hover:text-primary hover:underline"
        @click="$emit('open')"
      >
        <component
          :is="kind === 'web' ? Globe : Smartphone"
          class="size-4 shrink-0 text-muted-foreground"
          aria-hidden="true"
        />{{ device.deviceId }}
      </button>
      <p v-if="!terminal" class="ml-6 mt-1 text-xs text-muted-foreground">
        {{ device.nodeName || device.nodeId }}
      </p>
      <p v-if="device.androidVersion" class="ml-6 text-xs text-muted-foreground">
        {{ kind === 'web' ? device.androidVersion : `Android ${device.androidVersion}` }}
      </p>
    </td>
    <td class="px-3 py-3">
      <StateTag :value="status" />
      <p v-if="status.note" class="mt-1 text-xs text-muted-foreground">{{ status.note }}</p>
    </td>
    <td class="px-3 py-3 tabular-nums">
      <span v-if="device.state === 'unknown'" class="block text-xs text-muted-foreground"
        >最后上报</span
      >
      {{ deviceDuration(device, now) }}
    </td>
    <td class="px-3 py-3 tabular-nums">
      {{ device.activeBindings }} / {{ device.bindings }}
      <p v-if="Number(device.stoppedBindings) > 0" class="mt-1">
        <span :class="tagClass('warn')">{{ device.stoppedBindings }} 条需处理</span>
      </p>
    </td>
    <td class="px-3 py-3 tabular-nums">
      {{ displayDate(device.lastReportedAt, '尚未收到上报') }}
      <p
        v-if="deviceReportStale(terminal?.lastSeenAt, device.lastReportedAt, heartbeatSeconds)"
        class="text-xs text-muted-foreground"
      >
        近期未上报此{{ terminalTerms(kind).device }}
      </p>
    </td>
    <td class="px-3 py-3 tabular-nums">
      {{ displayDate(device.lastSuccessAt, '还没有成功采集过') }}
    </td>
    <td class="pr-3">
      <button
        class="rounded-lg p-2 text-muted-foreground hover:bg-muted"
        :aria-label="`查看 ${device.deviceId} 的绑定`"
        @click="$emit('open')"
      >
        <ChevronRight class="size-4" />
      </button>
    </td>
  </tr>
</template>
