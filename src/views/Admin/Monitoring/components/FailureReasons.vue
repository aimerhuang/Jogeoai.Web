<script setup lang="ts">
import { tagClass } from '@/components/common/tag'
import type { AdminMonitoringFailureReason } from '@/api/adminMonitoring'
import { categoryLabel, count, providerLabel, reasonLabel } from '../logic'

defineProps<{ reasons: AdminMonitoringFailureReason[] }>()
const emit = defineEmits<{ provider: [provider: string] }>()
</script>

<template>
  <div class="overflow-x-auto rounded-xl border bg-card">
    <table class="w-full min-w-[720px] text-sm">
      <thead class="bg-muted/40 text-xs font-medium text-muted-foreground">
        <tr>
          <th scope="col" class="px-4 py-3 text-left font-medium">原因码</th>
          <th scope="col" class="px-3 py-3 text-left font-medium">类别</th>
          <th scope="col" class="px-3 py-3 text-right font-medium">检测数</th>
          <th scope="col" class="px-4 py-3 text-left font-medium">
            涉及的 Provider（点击查看轮次）
          </th>
        </tr>
      </thead>
      <tbody v-if="!reasons.length">
        <tr>
          <td colspan="4" class="px-4 py-10 text-center text-sm text-muted-foreground">
            这段时间没有失败或未采集的检测。
          </td>
        </tr>
      </tbody>
      <tbody v-else class="divide-y">
        <tr v-for="reason in reasons" :key="`${reason.code}:${reason.category}`">
          <td class="px-4 py-2.5">
            <code class="font-mono text-xs">{{ reason.code }}</code>
            <span v-if="reasonLabel(reason.code)" class="ml-2 text-xs text-muted-foreground">
              {{ reasonLabel(reason.code) }}
            </span>
          </td>
          <td class="px-3 py-2.5">
            <span :class="tagClass(reason.category === 'failed' ? 'bad' : 'warn')">
              {{ categoryLabel(reason.category) }}
            </span>
          </td>
          <td class="px-3 py-2.5 text-right tabular-nums">
            {{ count(reason.count).toLocaleString('zh-CN') }}
          </td>
          <td class="px-4 py-2.5">
            <div class="flex flex-wrap gap-1">
              <button
                v-for="provider in reason.providers"
                :key="provider"
                type="button"
                :class="tagClass('neutral', 'hover:bg-primary-soft hover:text-primary')"
                :title="`查看 ${providerLabel(provider)} 的轮次`"
                @click="emit('provider', provider)"
              >
                {{ providerLabel(provider) }}
              </button>
            </div>
          </td>
        </tr>
      </tbody>
    </table>
  </div>
</template>
