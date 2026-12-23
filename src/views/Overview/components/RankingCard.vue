<script setup lang="ts">
import { useId } from 'vue'
import type { RouteLocationRaw } from 'vue-router'
import { ArrowRight, Info } from 'lucide-vue-next'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { formatNumber } from '@/utils/format'
import type { RankingCardState } from '../logic'

/**
 * 首页榜单卡：标题 + ⓘ、三列表格（表体由插槽提供）、页脚「共 N 条 · 查看全部」。
 * 加载、失败、空数据分别展示；total 为 null（统计未完成）时不显示页脚。
 */
defineProps<{
  title: string
  hint: string
  columns: [string, string, string]
  state: RankingCardState
  message?: string
  retryLabel?: string
  total: number | null
  moreTo: RouteLocationRaw
  rows?: number
}>()
const emit = defineEmits<{ retry: [] }>()
const titleId = useId()
</script>

<template>
  <section class="flex min-w-0 flex-col" :aria-labelledby="titleId">
    <!-- 标题在卡片外上方，与「分组数据总览」一致。 -->
    <header class="mb-3 flex items-center gap-1.5">
      <h2 :id="titleId" class="text-sm font-semibold">{{ title }}</h2>
      <Tooltip>
        <TooltipTrigger as-child>
          <Info class="size-3.5 cursor-help text-muted-foreground" aria-hidden="true" />
        </TooltipTrigger>
        <span class="sr-only">{{ hint }}</span>
        <TooltipContent class="max-w-72">{{ hint }}</TooltipContent>
      </Tooltip>
    </header>
    <div class="flex flex-1 flex-col overflow-hidden rounded-xl border bg-card">
      <table class="w-full table-fixed text-sm">
        <thead class="border-b bg-muted/40 text-xs text-muted-foreground">
          <tr>
            <th scope="col" class="w-20 px-4 py-2.5 text-left font-medium">{{ columns[0] }}</th>
            <th scope="col" class="px-4 py-2.5 text-left font-medium">{{ columns[1] }}</th>
            <th scope="col" class="w-24 px-4 py-2.5 text-right font-medium">{{ columns[2] }}</th>
          </tr>
        </thead>
        <tbody class="divide-y" :aria-busy="state === 'loading'">
          <template v-if="state === 'loading'">
            <tr v-for="index in rows ?? 5" :key="index">
              <td class="px-4 py-3"><Skeleton class="h-4 w-8" /></td>
              <td class="px-4 py-3"><Skeleton class="h-4 w-3/4" /></td>
              <td class="px-4 py-3"><Skeleton class="ml-auto h-4 w-10" /></td>
            </tr>
          </template>
          <tr v-else-if="state === 'error'">
            <td colspan="3" class="px-4 py-10 text-center text-xs" role="alert">
              <p class="text-rose-700">{{ message }}</p>
              <Button variant="outline" size="sm" class="mt-3" @click="emit('retry')">
                {{ retryLabel ?? '重试' }}
              </Button>
            </td>
          </tr>
          <tr v-else-if="state === 'empty'">
            <td colspan="3" class="px-4 py-10 text-center text-xs text-muted-foreground">
              {{ message }}
            </td>
          </tr>
          <slot v-else />
        </tbody>
      </table>
      <footer
        v-if="total !== null"
        class="mt-auto flex items-center justify-end gap-3 border-t px-4 py-3 text-xs text-muted-foreground"
      >
        <span class="tabular-nums">共 {{ formatNumber(total) }} 条</span>
        <RouterLink
          :to="moreTo"
          class="inline-flex items-center gap-0.5 font-medium text-primary hover:underline"
        >
          查看全部
          <ArrowRight class="size-3.5" aria-hidden="true" />
        </RouterLink>
      </footer>
    </div>
  </section>
</template>
