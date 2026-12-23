<script setup lang="ts">
import { computed } from 'vue'
import { ArrowDown, ArrowUp, ChevronsUpDown } from 'lucide-vue-next'
import type { SourceItem, SourceSort } from '@/api/sources'
import { Checkbox } from '@/components/ui/checkbox'
import { Table, TableBody, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { cn } from '@/lib/utils'
import {
  canRemove,
  SORT_COLUMN_LABELS,
  sortDirection,
  type SortColumn,
  type SourceMenuAction,
} from '../logic'
import SourceRow from './SourceRow.vue'

/**
 * 信源表格：表头（引用次数 / 发布日期 / 最早被引 / 最近被引可排序，再点切换正序倒序），写入角色带勾选列。
 * 「操作」列固定在右侧。加载、错误与空态由页面负责。
 */
const props = defineProps<{
  items: SourceItem[]
  sort: SourceSort
  canWrite: boolean
  selected: ReadonlySet<string>
  pending: ReadonlySet<string>
  busy?: boolean
}>()
const emit = defineEmits<{
  sort: [column: SortColumn]
  select: [linkId: string, value: boolean]
  'select-all': [value: boolean]
  detail: [item: SourceItem]
  action: [key: SourceMenuAction, item: SourceItem]
}>()

const selectable = computed(() => props.canWrite)
const removable = computed(() => props.items.filter((item) => canRemove(item, props.canWrite)))
const allState = computed<boolean | 'indeterminate'>(() => {
  const total = removable.value.length
  const checked = removable.value.filter((item) => props.selected.has(item.linkId)).length
  if (!total || !checked) return false
  return checked === total ? true : 'indeterminate'
})

const COLUMNS: { key: string; label: string; sort?: SortColumn; class?: string }[] = [
  { key: 'source', label: '来源' },
  { key: 'count', label: SORT_COLUMN_LABELS.citation, sort: 'citation' },
  { key: 'engines', label: '引用平台' },
  { key: 'published', label: SORT_COLUMN_LABELS.published, sort: 'published' },
  { key: 'first', label: SORT_COLUMN_LABELS.first_cited, sort: 'first_cited' },
  { key: 'last', label: SORT_COLUMN_LABELS.last_cited, sort: 'last_cited' },
  // 表头底色是半透明的 bg-muted/40；固定列要盖住滚到下面的内容，所以用等效的不透明色。
  {
    key: 'actions',
    label: '操作',
    class: 'sticky right-0 bg-[color-mix(in_oklab,var(--muted)_40%,var(--card))] pr-4 text-right',
  },
]
function ariaSort(column: SortColumn) {
  const direction = sortDirection(props.sort, column)
  return direction === 'desc' ? 'descending' : direction === 'asc' ? 'ascending' : 'none'
}
function sortButtonClass(active: boolean) {
  return cn(
    '-ml-1 inline-flex items-center gap-1 rounded px-1 py-0.5 whitespace-nowrap transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50',
    active && 'text-primary hover:text-primary',
  )
}
</script>

<template>
  <div class="overflow-hidden rounded-xl border">
    <Table :aria-busy="busy">
      <TableHeader class="bg-muted/40">
        <TableRow class="hover:bg-transparent">
          <TableHead v-if="selectable" class="h-9 w-10 pl-4">
            <Checkbox
              :model-value="allState"
              :disabled="!removable.length"
              aria-label="全选本页可移除的信源"
              @update:model-value="emit('select-all', $event === true)"
            />
          </TableHead>
          <TableHead
            v-for="column in COLUMNS"
            :key="column.key"
            :class="
              cn(
                'h-9 text-xs font-medium text-muted-foreground',
                column.key === 'source' && !selectable && 'pl-4',
                column.class,
              )
            "
            :aria-sort="column.sort ? ariaSort(column.sort) : undefined"
          >
            <button
              v-if="column.sort"
              type="button"
              :class="sortButtonClass(!!sortDirection(sort, column.sort))"
              @click="emit('sort', column.sort)"
            >
              {{ column.label }}
              <ArrowDown
                v-if="sortDirection(sort, column.sort) === 'desc'"
                class="size-3"
                aria-hidden="true"
              />
              <ArrowUp
                v-else-if="sortDirection(sort, column.sort) === 'asc'"
                class="size-3"
                aria-hidden="true"
              />
              <ChevronsUpDown v-else class="size-3 opacity-50" aria-hidden="true" />
            </button>
            <template v-else>{{ column.label }}</template>
          </TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        <SourceRow
          v-for="item in items"
          :key="item.linkId"
          :item="item"
          :can-write="canWrite"
          :selectable="selectable"
          :selected="selected.has(item.linkId)"
          :pending="pending.has(item.urlHash)"
          @select="emit('select', item.linkId, $event)"
          @detail="emit('detail', $event)"
          @action="(key, row) => emit('action', key, row)"
        />
      </TableBody>
    </Table>
  </div>
</template>
