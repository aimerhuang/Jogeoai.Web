<script setup lang="ts">
import { ChevronLeft, ChevronRight, Info } from 'lucide-vue-next'
import { RouterLink } from 'vue-router'
import DeltaPill from '@/components/common/DeltaPill.vue'
import { Button } from '@/components/ui/button'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import type { TeamBrandRow } from '@/api/team'
import {
  brandInitial,
  columnDelta,
  columnReason,
  DELTA_KIND,
  PAGE_SIZES,
  pageRangeText,
  normalizePageSize,
  type ColumnDef,
  type Page,
  type PageSize,
} from '../logic'

/**
 * 品牌维度表：手写 table，品牌列固定在左，表头带指标说明；四个核心指标右侧显示环比小标，
 * 行业排名列由后端恒返回空值而显示「-」。分页在表尾。
 */
defineProps<{
  columns: ColumnDef[]
  page: Page<TeamBrandRow>
  pageSize: PageSize
  loading: boolean
  error: string
  /** 404：旧版 API 没有团队汇总接口，不提供重试。 */
  legacy: boolean
  /** 当前按单个品牌筛选（空态文案不同）。 */
  filtered: boolean
}>()
const emit = defineEmits<{
  'update:page': [value: number]
  'update:pageSize': [value: PageSize]
  reload: []
}>()
const SKELETON_ROWS = 3
</script>

<template>
  <div class="rounded-xl border bg-card">
    <!-- relative：让表格里绝对定位的读屏文字（sr-only）以滚动容器为包含块，否则会把整页撑出横向滚动条。 -->
    <div class="relative overflow-x-auto">
      <table class="w-full min-w-max text-sm">
        <thead class="text-xs text-muted-foreground">
          <tr class="border-b">
            <th
              v-for="column in columns"
              :key="column.key"
              scope="col"
              class="whitespace-nowrap px-4 py-3 font-medium"
              :class="[
                column.align === 'right' ? 'text-right' : 'text-left',
                column.sticky && 'sticky left-0 z-10 bg-card',
              ]"
            >
              <span
                class="inline-flex items-center gap-1"
                :class="column.align === 'right' && 'justify-end'"
              >
                {{ column.title }}
                <Tooltip v-if="column.hint">
                  <TooltipTrigger as-child>
                    <Info class="size-3.5 opacity-70" aria-hidden="true" />
                  </TooltipTrigger>
                  <span class="sr-only">{{ column.hint }}</span>
                  <TooltipContent class="max-w-64">{{ column.hint }}</TooltipContent>
                </Tooltip>
              </span>
            </th>
          </tr>
        </thead>

        <tbody v-if="loading && !page.items.length">
          <tr v-for="n in SKELETON_ROWS" :key="n" class="border-b last:border-b-0">
            <td
              v-for="column in columns"
              :key="column.key"
              class="px-4 py-3"
              :class="column.sticky && 'sticky left-0 z-10 bg-card'"
            >
              <Skeleton class="h-5" :class="column.sticky ? 'w-40' : 'ml-auto w-16'" />
            </td>
          </tr>
        </tbody>

        <tbody v-else-if="error">
          <tr>
            <td :colspan="columns.length" class="px-4 py-14 text-center text-sm">
              <p class="text-rose-700" role="alert">{{ error }}</p>
              <Button
                v-if="!legacy"
                variant="outline"
                size="sm"
                class="mt-3"
                @click="emit('reload')"
              >
                重试
              </Button>
            </td>
          </tr>
        </tbody>

        <tbody v-else-if="!page.items.length">
          <tr>
            <td
              :colspan="columns.length"
              class="px-4 py-14 text-center text-sm text-muted-foreground"
            >
              <template v-if="filtered">所选品牌不在团队的启用品牌中。</template>
              <template v-else>
                尚未添加品牌。
                <RouterLink to="/team/brands" class="ml-1 text-primary hover:underline">
                  前往品牌管理添加
                </RouterLink>
              </template>
            </td>
          </tr>
        </tbody>

        <tbody v-else>
          <tr
            v-for="row in page.items"
            :key="row.siteId"
            class="border-b transition-colors last:border-b-0 hover:bg-muted/30"
          >
            <td
              v-for="column in columns"
              :key="column.key"
              class="whitespace-nowrap px-4 py-3 tabular-nums"
              :class="[
                column.align === 'right' ? 'text-right' : 'text-left',
                column.sticky && 'sticky left-0 z-10 bg-card',
              ]"
            >
              <template v-if="column.key === 'brand'">
                <span class="inline-flex items-center gap-2.5">
                  <span
                    class="inline-flex size-7 shrink-0 items-center justify-center rounded-full bg-primary-soft text-xs font-semibold text-primary"
                    aria-hidden="true"
                  >
                    {{ brandInitial(row.name) }}
                  </span>
                  <span class="font-semibold" :title="row.primaryDomain ?? '未填写官网'">{{
                    row.name
                  }}</span>
                </span>
              </template>
              <template v-else-if="column.metric && column.kind">
                <span class="inline-flex items-center justify-end gap-1.5">
                  <span
                    class="font-semibold"
                    :class="column.value(row) === '-' && 'text-muted-foreground'"
                    :title="columnReason(column, row) ?? undefined"
                  >
                    {{ column.value(row) }}
                  </span>
                  <DeltaPill :delta="columnDelta(column, row)" :kind="DELTA_KIND[column.kind]" />
                </span>
              </template>
              <template v-else>
                <span :class="column.value(row) === '-' && 'text-muted-foreground'">
                  {{ column.value(row) }}
                </span>
              </template>
            </td>
          </tr>
        </tbody>
      </table>
    </div>

    <div
      class="flex flex-wrap items-center justify-end gap-x-5 gap-y-2 border-t px-4 py-2.5 text-xs"
    >
      <label class="inline-flex items-center gap-2 text-muted-foreground">
        每页行数
        <Select
          :model-value="String(pageSize)"
          @update:model-value="emit('update:pageSize', normalizePageSize($event))"
        >
          <SelectTrigger size="sm" class="h-7 w-16 text-xs" aria-label="每页行数">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem v-for="size in PAGE_SIZES" :key="size" :value="String(size)">
              {{ size }}
            </SelectItem>
          </SelectContent>
        </Select>
      </label>
      <span class="tabular-nums text-muted-foreground">{{ pageRangeText(page) }}</span>
      <nav class="inline-flex items-center gap-1" aria-label="品牌分页">
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="上一页"
          :disabled="page.page <= 1"
          @click="emit('update:page', page.page - 1)"
        >
          <ChevronLeft />
        </Button>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="下一页"
          :disabled="page.page >= page.pageCount"
          @click="emit('update:page', page.page + 1)"
        >
          <ChevronRight />
        </Button>
      </nav>
    </div>
  </div>
</template>
