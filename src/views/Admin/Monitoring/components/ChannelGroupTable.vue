<script setup lang="ts">
import { computed, ref } from 'vue'
import { ChevronDown, ChevronRight } from 'lucide-vue-next'
import { tagClass } from '@/components/common/tag'
import { channelLabel, formatAge, formatRate, providerLabel, type ChannelRow } from '../logic'

/** 按渠道折叠的分组表：默认三行（API、App、网页），展开后是 Provider（网页端采集 / 桌面网页采集等）与模型明细。 */
const props = defineProps<{
  rows: ChannelRow[]
  now: number
  /** 窗口部分是否已加载（未加载时窗口列显示「—」而不是 0）。 */
  windowLoaded: boolean
  /** 实时部分是否已加载。 */
  liveLoaded: boolean
}>()
const emit = defineEmits<{ provider: [provider: string] }>()

const expanded = ref(new Set<string>())
function toggle(channel: string) {
  const next = new Set(expanded.value)
  if (next.has(channel)) next.delete(channel)
  else next.add(channel)
  expanded.value = next
}
const hasWeb = computed(() => props.rows.some((row) => row.collectorFailedTasks !== null))
const num = (value: number, loaded: boolean) => (loaded ? value.toLocaleString('zh-CN') : '—')
</script>

<template>
  <div class="overflow-x-auto rounded-xl border bg-card">
    <table class="w-full min-w-[1100px] text-sm">
      <thead class="bg-muted/40 text-xs font-medium text-muted-foreground">
        <tr>
          <th scope="col" class="px-4 py-3 text-left font-medium">渠道 / Provider / 模型</th>
          <th scope="col" class="px-3 py-3 text-right font-medium">排队中</th>
          <th scope="col" class="px-3 py-3 text-right font-medium">执行中</th>
          <th scope="col" class="px-3 py-3 text-right font-medium">最早排队</th>
          <th scope="col" class="px-3 py-3 text-right font-medium">已完成</th>
          <th scope="col" class="px-3 py-3 text-right font-medium">失败</th>
          <th scope="col" class="px-3 py-3 text-right font-medium">未采集</th>
          <th scope="col" class="px-3 py-3 text-right font-medium">成功率</th>
          <th v-if="hasWeb" scope="col" class="px-4 py-3 text-right font-medium">失败的采集任务</th>
        </tr>
      </thead>
      <tbody class="divide-y">
        <template v-for="row in rows" :key="row.channel">
          <tr class="bg-muted/20 font-medium">
            <td class="px-4 py-2.5">
              <button
                type="button"
                class="inline-flex items-center gap-1.5 rounded-sm hover:underline focus-visible:underline focus-visible:outline-none disabled:no-underline"
                :aria-expanded="expanded.has(row.channel)"
                :disabled="!row.groups.length"
                @click="toggle(row.channel)"
              >
                <component
                  :is="expanded.has(row.channel) ? ChevronDown : ChevronRight"
                  class="size-4 text-muted-foreground"
                  :class="!row.groups.length && 'opacity-30'"
                  aria-hidden="true"
                />
                {{ channelLabel(row.channel) }}
                <span class="text-xs font-normal text-muted-foreground">
                  {{ row.groups.length }} 组
                </span>
              </button>
            </td>
            <td class="px-3 py-2.5 text-right tabular-nums">{{ num(row.queued, liveLoaded) }}</td>
            <td class="px-3 py-2.5 text-right tabular-nums">{{ num(row.running, liveLoaded) }}</td>
            <td class="px-3 py-2.5 text-right whitespace-nowrap tabular-nums">
              {{ liveLoaded ? formatAge(row.oldestQueuedAt, now) : '—' }}
            </td>
            <td class="px-3 py-2.5 text-right tabular-nums">
              {{ num(row.completed, windowLoaded) }}
            </td>
            <td class="px-3 py-2.5 text-right tabular-nums">{{ num(row.failed, windowLoaded) }}</td>
            <td class="px-3 py-2.5 text-right tabular-nums">
              {{ num(row.notCollected, windowLoaded) }}
            </td>
            <td class="px-3 py-2.5 text-right tabular-nums">
              {{ windowLoaded ? formatRate(row.successRate) : '—' }}
            </td>
            <td v-if="hasWeb" class="px-4 py-2.5 text-right tabular-nums">
              {{
                row.collectorFailedTasks === null ? '' : num(row.collectorFailedTasks, windowLoaded)
              }}
            </td>
          </tr>
          <template v-if="expanded.has(row.channel)">
            <tr v-for="group in row.groups" :key="`${group.provider}:${group.engine}`">
              <td class="py-2 pr-3 pl-10">
                <div class="flex flex-wrap items-center gap-1.5">
                  <span>{{ group.engineName }}</span>
                  <button
                    type="button"
                    :class="tagClass('neutral', 'hover:bg-primary-soft hover:text-primary')"
                    :title="`查看 ${providerLabel(group.provider)} 的轮次`"
                    @click="emit('provider', group.provider)"
                  >
                    {{ providerLabel(group.provider) }}
                  </button>
                </div>
              </td>
              <td class="px-3 py-2 text-right tabular-nums">{{ num(group.queued, liveLoaded) }}</td>
              <td class="px-3 py-2 text-right tabular-nums">
                {{ num(group.running, liveLoaded) }}
              </td>
              <td class="px-3 py-2 text-right whitespace-nowrap tabular-nums">
                {{ liveLoaded ? formatAge(group.oldestQueuedAt, now) : '—' }}
              </td>
              <td class="px-3 py-2 text-right tabular-nums">
                {{ num(group.completed, windowLoaded) }}
              </td>
              <td class="px-3 py-2 text-right tabular-nums">
                {{ num(group.failed, windowLoaded) }}
              </td>
              <td class="px-3 py-2 text-right tabular-nums">
                {{ num(group.notCollected, windowLoaded) }}
              </td>
              <td class="px-3 py-2 text-right tabular-nums">
                {{ windowLoaded ? formatRate(group.successRate) : '—' }}
              </td>
              <td v-if="hasWeb" class="px-4 py-2 text-right tabular-nums">
                {{
                  group.collectorFailedTasks === null
                    ? ''
                    : num(group.collectorFailedTasks, windowLoaded)
                }}
              </td>
            </tr>
          </template>
        </template>
      </tbody>
    </table>
    <p v-if="hasWeb" class="border-t px-4 py-2.5 text-xs text-muted-foreground">
      「失败的采集任务」是桌面网页采集器的终态失败数，不计入失败和成功率；网页端采集的失败计入「未采集」。
    </p>
  </div>
</template>
