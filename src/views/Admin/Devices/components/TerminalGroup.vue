<script setup lang="ts">
import { computed } from 'vue'
import { Monitor, TriangleAlert } from 'lucide-vue-next'
import type { Device, RuntimeSettings, Terminal } from '@/api/collectorDevices'
import { tagClass } from '@/components/common/tag'
import {
  type BindingKinds,
  type TerminalGroup,
  deviceFields,
  displayDate,
  legacyCollector,
  remaining,
  serverTime,
  skewText,
  terminalDescription,
  terminalIntervals,
  terminalStateTag,
  terminalTerms,
} from '../logic'
import DeviceRow from './DeviceRow.vue'
import StateTag from './StateTag.vue'
import TerminalActions from './TerminalActions.vue'
const props = defineProps<{
  group: TerminalGroup
  now: number
  receivedAt: string
  /** 当前的采集参数；读不到时为 null。 */
  settings: RuntimeSettings | null
  kinds: BindingKinds
}>()
const kind = computed(() =>
  props.group.terminal ? props.kinds.node(props.group.terminal.nodeId) : null,
)
const terms = computed(() => terminalTerms(kind.value))
const serverNow = computed(() => serverTime(props.group.terminal, props.receivedAt, props.now))
const intervals = computed(() =>
  props.group.terminal ? terminalIntervals(props.group.terminal, props.settings) : null,
)
defineEmits<{ changed: []; reauthorize: [node: Terminal]; select: [device: Device] }>()
</script>
<template>
  <section class="min-w-0 overflow-hidden rounded-xl border bg-card">
    <header class="space-y-3 px-5 py-4">
      <div class="flex flex-wrap items-center gap-2">
        <Monitor class="size-5 shrink-0 text-muted-foreground" />
        <h3 class="break-all font-semibold">
          {{ group.terminal?.name || group.terminal?.nodeId || '未归属' }}
        </h3>
        <template v-if="group.terminal"
          ><StateTag :value="terminalStateTag(group.terminal.state)" />
          <span
            v-if="group.terminal.clockSkewWarning"
            tabindex="0"
            :class="tagClass('warn')"
            :title="skewText(group.terminal.clockSkewSeconds)"
            ><TriangleAlert class="size-3.5" />{{ skewText(group.terminal.clockSkewSeconds) }}</span
          >
          <div class="ml-auto">
            <TerminalActions
              :terminal="group.terminal"
              :kind="kind"
              @changed="$emit('changed')"
              @reauthorize="group.terminal && $emit('reauthorize', group.terminal)"
            /></div
        ></template>
      </div>
      <p v-if="group.terminal" class="text-sm">
        {{ terminalDescription(group.terminal, serverNow) }}
      </p>
      <p
        v-if="
          kind !== 'web' &&
          group.terminal &&
          legacyCollector(group.terminal) &&
          (group.terminal.lastSeenAt || group.devices.length)
        "
        class="text-xs text-muted-foreground"
      >
        采集端版本较旧，升级后可查看{{ terms.device }}的详细状态。
      </p>
      <div
        v-if="group.terminal"
        class="flex flex-wrap gap-x-5 gap-y-1 text-xs text-muted-foreground"
      >
        <span :title="`这台终端已登记的${terms.device}数，和允许登记的上限`"
          >{{ terms.device }}数 / 上限
          <b class="ml-1 font-medium text-foreground"
            >{{ group.terminal.devices ?? '未记录' }} /
            {{ group.terminal.maxDevices ?? '未提供' }}</b
          >
        </span>
        <span
          >在线{{ terms.device }}
          {{ group.terminal.onlineDevices == null ? '未记录' : group.terminal.onlineDevices }}</span
        >
        <span :title="deviceFields.version.hint"
          >{{ deviceFields.version.label }}
          {{ group.terminal.collectorBuildRevision || '未上报' }}</span
        >
        <template v-if="intervals">
          <span
            v-if="intervals.legacy && kind !== 'web'"
            title="这台终端没有上报正在使用的间隔。旧版采集端固定每 60 秒上报，不随采集参数变化；升级采集端后生效。"
            >旧版采集端，按 60 秒上报</span
          >
          <span
            v-for="item in intervals.items"
            :key="item.label"
            class="inline-flex items-center gap-1.5"
            :title="
              item.pending
                ? `当前设置为 ${item.expected} 秒，终端读到新值后从下一个周期起生效`
                : '终端自报的、正在使用的间隔'
            "
            >{{ item.label }} {{ item.seconds }} 秒<span
              v-if="item.pending"
              :class="tagClass('warn')"
              >尚未生效</span
            ></span
          >
        </template>
        <span :title="deviceFields.contact.hint"
          >{{ deviceFields.contact.label }}
          {{ displayDate(group.terminal.lastActivityAt, '尚未联系') }}</span
        >
        <span :title="deviceFields.ip.hint"
          >{{ deviceFields.ip.label }} {{ group.terminal.lastSeenIp || '未记录' }}</span
        >
        <span v-if="group.terminal.pendingCode"
          >授权码有效期 {{ remaining(group.terminal.pendingCode.expiresAt, now) }}</span
        >
        <span v-else-if="group.terminal.state === 'pending_activation'" :class="tagClass('warn')"
          >授权码已失效，请在操作菜单里重新生成</span
        >
      </div>
    </header>
    <div v-if="group.devices.length" class="relative overflow-x-auto">
      <table class="w-full min-w-[850px] text-left">
        <thead class="border-t bg-muted/45 text-xs text-muted-foreground">
          <tr>
            <th class="px-5 py-2 font-medium">{{ terms.device }}</th>
            <th class="px-3 font-medium">状态</th>
            <th class="px-3 font-medium">当前状态持续</th>
            <th class="px-3 font-medium" :title="terms.accountsHint">可用账号 / 账号数</th>
            <th class="px-3 font-medium">最近上报</th>
            <th class="px-3 font-medium">最近成功采集</th>
            <th><span class="sr-only">绑定详情</span></th>
          </tr>
        </thead>
        <tbody>
          <DeviceRow
            v-for="device in group.devices"
            :key="`${device.nodeId}/${device.deviceId}`"
            :device="device"
            :terminal="group.terminal"
            :kind="kinds.device(device.nodeId, device.deviceId)"
            :now="serverNow"
            :heartbeat-seconds="settings?.heartbeatIntervalSeconds"
            @open="$emit('select', device)"
          />
        </tbody>
      </table>
    </div>
    <p v-else class="border-t px-5 py-4 text-sm text-muted-foreground">
      {{
        group.terminal?.state === 'pending_activation'
          ? `等待采集终端激活并上报${terms.device}。`
          : `终端暂未登记${terms.device}。`
      }}
    </p>
  </section>
</template>
