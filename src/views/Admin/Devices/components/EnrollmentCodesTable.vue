<script setup lang="ts">
import { onBeforeUnmount, ref, watch } from 'vue'
import { toast } from 'vue-sonner'
import { collectorDevicesApi, type EnrollmentCode } from '@/api/collectorDevices'
import ConfirmDialog from '@/components/common/ConfirmDialog.vue'
import { tagClass, type TagTone } from '@/components/common/tag'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { useUserStore } from '@/stores/user'
import { formatDate } from '@/utils/format'
import { ApiError, errorMessage } from '@/utils/request'

const props = defineProps<{ revision: number }>()
const emit = defineEmits<{ changed: [] }>()
const user = useUserStore()
const rows = ref<EnrollmentCode[]>([])
const loading = ref(false)
const error = ref('')
const target = ref<EnrollmentCode | null>(null)
const busy = ref(false)
const states: Record<EnrollmentCode['status'], { label: string; tone: TagTone }> = {
  unused: { label: '未使用', tone: 'good' },
  used: { label: '已使用', tone: 'neutral' },
  expired: { label: '已过期', tone: 'warn' },
  revoked: { label: '已撤销', tone: 'neutral' },
}
let controller: AbortController | null = null
async function load() {
  controller?.abort()
  const fresh = new AbortController()
  controller = fresh
  loading.value = true
  error.value = ''
  try {
    const list = await collectorDevicesApi.codes(fresh.signal)
    if (!fresh.signal.aborted) rows.value = list
  } catch (failure) {
    if (!fresh.signal.aborted)
      error.value =
        failure instanceof ApiError && failure.code === 'APP_CHANNEL_SCHEMA_NOT_MIGRATED'
          ? '后端尚未完成升级。'
          : errorMessage(failure)
  } finally {
    if (!fresh.signal.aborted) loading.value = false
  }
}
watch(
  () => [props.revision, user.contextKey] as const,
  ([, key], previous) => {
    if (previous && previous[1] !== key) {
      rows.value = []
      target.value = null
    }
    void load()
  },
  { immediate: true },
)
onBeforeUnmount(() => controller?.abort())
async function revoke() {
  if (!target.value || busy.value) return
  busy.value = true
  const key = user.contextKey
  try {
    const result = await collectorDevicesApi.revokeCode(target.value.id)
    if (key !== user.contextKey) return
    toast.success(result.changed ? '授权码已撤销' : '授权码状态已更新')
    target.value = null
    emit('changed')
  } catch (failure) {
    if (key === user.contextKey) toast.error(errorMessage(failure))
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <div class="overflow-hidden rounded-xl border bg-card">
    <div
      v-if="error"
      role="alert"
      class="flex items-center justify-between gap-2 border-b px-4 py-2 text-sm text-destructive"
    >
      {{ error }}<Button variant="outline" size="sm" @click="load">重试</Button>
    </div>
    <div class="overflow-x-auto">
      <table class="w-full min-w-[900px] text-left text-sm">
        <caption class="sr-only">
          授权码记录
        </caption>
        <thead class="border-b bg-muted/40 text-xs text-muted-foreground">
          <tr>
            <th
              v-for="heading in [
                '采集终端',
                '用途',
                '状态',
                '生成人',
                '生成时间',
                '到期时间',
                '使用时间',
                '来源地址',
                '操作',
              ]"
              :key="heading"
              scope="col"
              class="px-3 py-3 font-medium whitespace-nowrap"
            >
              {{ heading }}
            </th>
          </tr>
        </thead>
        <tbody v-if="rows.length" class="divide-y">
          <tr v-for="row in rows" :key="row.id">
            <td class="max-w-56 break-all px-3 py-3">
              {{ row.nodeName || row.nodeId }}
              <p v-if="row.note" class="mt-1 text-xs text-muted-foreground">{{ row.note }}</p>
            </td>
            <td class="px-3 py-3 whitespace-nowrap">
              {{ row.purpose === 'enroll' ? '首次激活' : '重新授权' }}
            </td>
            <td class="px-3 py-3">
              <span :class="tagClass(states[row.status].tone)">{{ states[row.status].label }}</span>
            </td>
            <td class="max-w-48 break-all px-3 py-3">{{ row.createdBy || '—' }}</td>
            <td class="px-3 py-3 tabular-nums">{{ formatDate(row.createdAt) }}</td>
            <td class="px-3 py-3 tabular-nums">{{ formatDate(row.expiresAt) }}</td>
            <td class="px-3 py-3 tabular-nums">{{ formatDate(row.usedAt) }}</td>
            <td class="px-3 py-3 font-mono text-xs">{{ row.usedIp || '—' }}</td>
            <td class="px-3 py-3">
              <Button
                v-if="row.status === 'unused'"
                variant="ghost"
                size="sm"
                :aria-label="`撤销${row.nodeName || row.nodeId}的授权码`"
                @click="target = row"
                >撤销</Button
              ><span v-else class="text-muted-foreground">—</span>
            </td>
          </tr>
        </tbody>
        <tbody v-else-if="loading">
          <tr>
            <td colspan="9" class="p-4"><Skeleton class="h-8 w-full" /></td>
          </tr>
        </tbody>
        <tbody v-else-if="!error">
          <tr>
            <td colspan="9" class="p-8 text-center text-muted-foreground">暂无授权码记录。</td>
          </tr>
        </tbody>
      </table>
    </div>
  </div>
  <ConfirmDialog
    :open="!!target"
    title="撤销授权码"
    :description="`撤销后，「${target?.nodeName || target?.nodeId || ''}」将无法使用这条授权码激活。`"
    confirm-text="撤销"
    destructive
    :busy="busy"
    @update:open="
      (open) => {
        if (!open && !busy) target = null
      }
    "
    @confirm="revoke"
  />
</template>
