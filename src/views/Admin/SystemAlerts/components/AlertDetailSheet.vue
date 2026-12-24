<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { Loader2 } from 'lucide-vue-next'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet'
import { Textarea } from '@/components/ui/textarea'
import { tagClass } from '@/components/common/tag'
import type { SystemAlert, SystemAlertStatus } from '@/api/systemAlerts'
import { formatNumber } from '@/utils/format'
import { actorDisplay, formatAuditTime } from '@/views/Admin/AuditLogs/logic'
import {
  alertLocation,
  alertTitle,
  NOTE_MAX,
  severityLabel,
  severityTone,
  siteTarget,
  siteText,
  sourceLabel,
  statusLabel,
  statusTone,
  tenantTarget,
  tenantText,
} from '../logic'

const props = defineProps<{ row: SystemAlert | null; saving: boolean; error: string }>()
const emit = defineEmits<{
  close: []
  setStatus: [row: SystemAlert, status: SystemAlertStatus, note?: string]
}>()

const note = ref('')
watch(
  () => `${props.row?.id}:${props.row?.status}`,
  () => (note.value = ''),
)
const affected = computed(() => {
  const row = props.row
  if (!row) return []
  return [
    { label: '最近受影响团队', text: tenantText(row), to: tenantTarget(row) },
    { label: '最近受影响品牌', text: siteText(row), to: siteTarget(row) },
  ]
})
</script>

<template>
  <Sheet :open="!!row" @update:open="(value) => !value && emit('close')">
    <SheetContent class="w-full gap-0 overflow-y-auto data-[side=right]:sm:max-w-xl">
      <template v-if="row">
        <SheetHeader>
          <SheetTitle>{{ alertTitle(row) }}</SheetTitle>
          <SheetDescription class="font-mono text-xs break-all">{{ row.code }}</SheetDescription>
        </SheetHeader>
        <div class="space-y-5 px-4 pb-6">
          <div class="flex flex-wrap gap-2">
            <span :class="tagClass(severityTone(row.severity))">
              {{ severityLabel(row.severity) }}
            </span>
            <span :class="tagClass(statusTone(row.status))">{{ statusLabel(row.status) }}</span>
          </div>
          <dl class="grid grid-cols-[7rem_1fr] gap-x-3 gap-y-2 text-sm">
            <dt class="text-muted-foreground">说明</dt>
            <dd class="break-words whitespace-pre-wrap">{{ row.message || '—' }}</dd>
            <dt class="text-muted-foreground">来源</dt>
            <dd>{{ sourceLabel(row.source) }}</dd>
            <template v-if="row.source === 'api'">
              <dt class="text-muted-foreground">位置</dt>
              <dd class="font-mono text-xs leading-5 break-all">{{ alertLocation(row) }}</dd>
              <dt class="text-muted-foreground">状态码</dt>
              <dd class="tabular-nums">{{ row.httpStatus ?? '—' }}</dd>
            </template>
            <template v-if="row.exceptionType">
              <dt class="text-muted-foreground">异常类型</dt>
              <dd class="font-mono text-xs leading-5 break-all">{{ row.exceptionType }}</dd>
            </template>
            <dt class="text-muted-foreground">累计次数</dt>
            <dd class="tabular-nums">{{ formatNumber(row.occurrences) }}</dd>
            <dt class="text-muted-foreground">首次发生</dt>
            <dd class="tabular-nums">{{ formatAuditTime(row.firstSeenAt) }}（北京时间）</dd>
            <dt class="text-muted-foreground">最近发生</dt>
            <dd class="tabular-nums">{{ formatAuditTime(row.lastSeenAt) }}（北京时间）</dd>
            <template v-for="item in affected" :key="item.label">
              <dt class="text-muted-foreground">{{ item.label }}</dt>
              <dd class="break-words">
                <RouterLink
                  v-if="item.to"
                  :to="item.to"
                  class="text-primary underline-offset-4 hover:underline"
                >
                  {{ item.text }}
                </RouterLink>
                <template v-else>{{ item.text ?? '—' }}</template>
              </dd>
            </template>
          </dl>

          <section v-if="row.resolvedAt" class="space-y-2 border-t pt-4" aria-label="上次处理">
            <h3 class="text-sm font-medium">上次处理</h3>
            <dl class="grid grid-cols-[7rem_1fr] gap-x-3 gap-y-2 text-sm">
              <dt class="text-muted-foreground">处理人</dt>
              <dd>{{ row.resolvedBy ? actorDisplay(row.resolvedBy).label : '—' }}</dd>
              <dt class="text-muted-foreground">处理时间</dt>
              <dd class="tabular-nums">{{ formatAuditTime(row.resolvedAt) }}（北京时间）</dd>
              <dt class="text-muted-foreground">处理说明</dt>
              <dd class="break-words whitespace-pre-wrap">{{ row.resolutionNote || '—' }}</dd>
            </dl>
          </section>

          <section class="space-y-3 border-t pt-4" aria-label="处理">
            <template v-if="row.status !== 'resolved'">
              <div class="space-y-1.5">
                <Label for="system-alert-note">处理说明（可选，最多 {{ NOTE_MAX }} 字）</Label>
                <Textarea
                  id="system-alert-note"
                  v-model="note"
                  rows="3"
                  :maxlength="NOTE_MAX"
                  :disabled="saving"
                />
              </div>
              <Button :disabled="saving" @click="emit('setStatus', row, 'resolved', note)">
                <Loader2 v-if="saving" class="animate-spin" />
                标记已处理
              </Button>
            </template>
            <Button
              v-else
              variant="outline"
              :disabled="saving"
              @click="emit('setStatus', row, 'open')"
            >
              <Loader2 v-if="saving" class="animate-spin" />
              重新打开
            </Button>
            <p
              v-if="error"
              class="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700"
              role="alert"
            >
              {{ error }}
            </p>
          </section>
        </div>
      </template>
    </SheetContent>
  </Sheet>
</template>
