<script setup lang="ts">
import { ArrowDown, ChevronsUpDown } from 'lucide-vue-next'
import type { Article } from '@/api/content'
import { Table, TableBody, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { cn } from '@/lib/utils'
import { SORTABLE_COLUMNS, type ArticleSort, type CitationSort, type RowMenuAction } from '../logic'
import { canEditArticle } from '../shared'
import CitationTableRow from './CitationTableRow.vue'

/**
 * 来源引用表格：表头（引用次数 / 最近被引可点击切换倒序，当前排序高亮），每篇文章一行。
 * 「操作」列固定在右侧，表格再窄也始终可见。加载、错误与空态由页面负责。
 */
const props = defineProps<{
  items: Article[]
  sort: ArticleSort
  now: number
  canWrite: boolean
  /** 当前团队角色与用户：按行判断可否修改（member 仅自己创建的文章）。 */
  role?: string | null
  userId?: string | null
  cancelling: ReadonlySet<string>
  /** 有写操作进行中的行（追踪切换、归档、导出）。 */
  pending?: ReadonlySet<string>
  activeTag?: string | null
  busy?: boolean
}>()
const emit = defineEmits<{
  sort: [column: CitationSort]
  action: [key: RowMenuAction, article: Article]
}>()
const canEdit = (article: Article) =>
  props.canWrite && canEditArticle(props.role, article.createdBy, props.userId)

const COLUMNS: { key: string; label: string; sort?: CitationSort; class?: string }[] = [
  { key: 'source', label: '来源', class: 'pl-4' },
  { key: 'count', label: SORTABLE_COLUMNS.citation_desc, sort: 'citation_desc' },
  { key: 'engines', label: '引用平台' },
  { key: 'last', label: SORTABLE_COLUMNS.last_cited_desc, sort: 'last_cited_desc' },
  // 表头底色是半透明的 bg-muted/40；固定列要盖住滚到下面的内容，所以用等效的不透明色。
  {
    key: 'actions',
    label: '操作',
    class: 'sticky right-0 bg-[color-mix(in_oklab,var(--muted)_40%,var(--card))] pr-4 text-right',
  },
]
function sortButtonClass(active: boolean) {
  return cn(
    '-ml-1 inline-flex items-center gap-1 rounded px-1 py-0.5 transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50',
    active && 'text-primary hover:text-primary',
  )
}
</script>

<template>
  <div class="overflow-hidden rounded-xl border">
    <Table :aria-busy="busy">
      <TableHeader class="bg-muted/40">
        <TableRow class="hover:bg-transparent">
          <TableHead
            v-for="column in COLUMNS"
            :key="column.key"
            :class="cn('h-9 text-xs font-medium text-muted-foreground', column.class)"
            :aria-sort="column.sort ? (sort === column.sort ? 'descending' : 'none') : undefined"
          >
            <button
              v-if="column.sort"
              type="button"
              :class="sortButtonClass(sort === column.sort)"
              :aria-pressed="sort === column.sort"
              @click="emit('sort', column.sort)"
            >
              {{ column.label }}
              <ArrowDown v-if="sort === column.sort" class="size-3" aria-hidden="true" />
              <ChevronsUpDown v-else class="size-3 opacity-50" aria-hidden="true" />
            </button>
            <template v-else>{{ column.label }}</template>
          </TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        <CitationTableRow
          v-for="article in items"
          :key="article.articleId"
          :article="article"
          :now="now"
          :can-write="canWrite"
          :can-edit="canEdit(article)"
          :cancelling="cancelling.has(article.articleId)"
          :pending="pending?.has(article.articleId) ?? false"
          :active-tag="activeTag"
          @action="(key, row) => emit('action', key, row)"
        />
      </TableBody>
    </Table>
  </div>
</template>
