<script setup lang="ts">
import type { Binding, Device } from '@/api/collectorDevices'
import { Button } from '@/components/ui/button'
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet'
import { formatDate } from '@/utils/format'
import ChannelBadge from '@/views/Admin/components/ChannelBadge.vue'
import { durationSince, isWebBinding, stopReasonText } from '../logic'
defineProps<{
  device: Device | null
  bindings: Binding[]
  loading: boolean
  loaded: boolean
  error: string
  pending: string
  now: number
}>()
defineEmits<{ close: []; retry: []; toggle: [binding: Binding, enabled: boolean] }>()
</script>
<template>
  <Sheet :open="!!device" @update:open="(value) => !value && $emit('close')"
    ><SheetContent class="overflow-y-auto data-[side=right]:w-full data-[side=right]:sm:max-w-xl"
      ><SheetHeader
        ><SheetTitle class="break-all pr-6">{{ device?.deviceId }} 的绑定</SheetTitle
        ><SheetDescription>{{ device?.nodeName || device?.nodeId }}</SheetDescription></SheetHeader
      >
      <div class="space-y-3 px-4 pb-5">
        <p v-if="error" role="alert" class="rounded-lg border p-3 text-sm">
          {{ error }} <Button variant="link" size="sm" @click="$emit('retry')">重试</Button>
        </p>
        <p v-if="loading && !loaded" class="text-muted-foreground">正在加载绑定…</p>
        <p v-else-if="loaded && !bindings.length" class="text-muted-foreground">
          这台设备没有绑定。
        </p>
        <article v-for="b in bindings" :key="b.id" class="space-y-3 rounded-xl border p-4">
          <div class="flex items-start gap-3">
            <div class="min-w-0">
              <h3 class="flex flex-wrap items-center gap-2 break-all font-semibold">
                {{ b.platformCode }} · {{ b.accountLabel }}
                <ChannelBadge :channel="isWebBinding(b) ? 'web' : 'app'" />
              </h3>
              <span class="text-xs text-muted-foreground">{{
                b.approvalPending ? '待批准' : b.status === 'active' ? '可用' : '已停止'
              }}</span>
            </div>
            <Button
              class="ml-auto shrink-0"
              :disabled="!!pending"
              size="sm"
              variant="outline"
              @click="$emit('toggle', b, b.status !== 'active' || !!b.approvalPending)"
              >{{
                b.approvalPending ? '批准并恢复' : b.status === 'active' ? '停用' : '恢复'
              }}</Button
            >
          </div>
          <p v-if="b.stopReason" class="text-sm">
            {{ b.approvalPending ? '等待管理员批准' : stopReasonText(b)
            }}<span class="text-muted-foreground">
              · 已停止 {{ durationSince(b.stoppedAt, now) }}</span
            >
          </p>
          <dl class="grid grid-cols-1 gap-2 text-xs sm:grid-cols-2">
            <div>
              <dt class="text-muted-foreground">最近领取</dt>
              <dd>{{ formatDate(b.lastLeasedAt) }}</dd>
            </div>
            <div>
              <dt class="text-muted-foreground">最近成功</dt>
              <dd>{{ formatDate(b.lastSuccessAt) }}</dd>
            </div>
          </dl>
        </article>
      </div>
    </SheetContent></Sheet
  >
</template>
