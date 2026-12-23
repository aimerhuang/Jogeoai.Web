<script setup lang="ts">
import { computed, onScopeDispose, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { toast } from 'vue-sonner'
import {
  ArrowRight,
  ChevronUp,
  CircleHelp,
  Library,
  Loader2,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  X,
} from 'lucide-vue-next'
import { contentApi } from '@/api/content'
import type { SourceItem } from '@/api/sources'
import ConfirmDialog from '@/components/common/ConfirmDialog.vue'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { loadEngineOptions } from '@/composables/analyticsOptions'
import { useResource } from '@/composables/useResource'
import { copyText } from '@/utils/answer'
import { formatNumber } from '@/utils/format'
import { resolveModelName } from '@/utils/modelName'
import { errorMessage } from '@/utils/request'
import CitationEvidenceSheet from '../../Content/detail/components/CitationEvidenceSheet.vue'
import {
  canRemove,
  DEFAULT_FILTERS,
  dropBrandScopedIds,
  filtersFromQuery,
  hitRateText,
  normalizeSearch,
  pageQuery,
  removalHashes,
  sameQuery,
  SEARCH_DEBOUNCE_MS,
  SEARCH_MAX_LENGTH,
  sourceHref,
  sourceTitle,
  toggleSort,
  type SortColumn,
  type SourceFilters,
  type SourceMenuAction,
} from '../logic'
import { useSourceEvidence } from '../useSourceEvidence'
import { useSourceList } from '../useSourceList'
import SourceFilterBar from './SourceFilterBar.vue'
import SourceImportPanel from './SourceImportPanel.vue'
import SourceTable from './SourceTable.vue'

/**
 * 「信源清单」标签页：顶部统计、导入面板、提示条、筛选、可排序表格（勾选、批量移除）、数据详情。
 * 筛选写进 URL（tab 由父页面维护）；换品牌时父页面整页重建并通过 switched 告知丢弃引用平台。
 */
const props = defineProps<{
  siteId: string
  contextKey: () => string
  canWrite: boolean
  /** 本次挂载是换品牌后的第一次进入：URL 中的引用平台属于原品牌，丢弃。 */
  switched: boolean
}>()

const ROUTE_NAME = 'Sources'
const route = useRoute(),
  router = useRouter()

// ---------- 筛选与 URL ----------
const initial = filtersFromQuery(route.query)
const filters = ref<SourceFilters>(props.switched ? dropBrandScopedIds(initial) : initial)
function syncQuery() {
  if (route.name !== ROUTE_NAME) return
  const query = pageQuery('list', filters.value)
  if (!sameQuery(query, route.query)) void router.replace({ query })
}
syncQuery()
watch(() => JSON.stringify(filters.value), syncQuery, { flush: 'sync' })
// 外部改了 query（如在本页点侧边栏「信源管理」回到不带参数的 /sources）：采用 URL 中的筛选，保持 URL 与列表一致。
watch(
  () => route.query,
  (query) => {
    if (route.name !== ROUTE_NAME) return
    if (sameQuery(pageQuery('list', filters.value), pageQuery('list', filtersFromQuery(query))))
      return
    filters.value = filtersFromQuery(query)
  },
)

function setFilters(value: Partial<SourceFilters>) {
  filters.value = { ...filters.value, ...value }
}
function onSort(column: SortColumn) {
  setFilters({ sort: toggleSort(filters.value.sort, column) })
}

// 搜索防抖：1–200 字，空串表示不搜索。
const searchDraft = ref(filters.value.q)
let searchTimer: ReturnType<typeof setTimeout> | undefined
watch(searchDraft, (value) => {
  clearTimeout(searchTimer)
  searchTimer = setTimeout(() => {
    const q = normalizeSearch(value)
    if (q !== filters.value.q) setFilters({ q })
  }, SEARCH_DEBOUNCE_MS)
})
watch(
  () => filters.value.q,
  (q) => {
    if (q !== normalizeSearch(searchDraft.value)) searchDraft.value = q
  },
)
function clearSearch() {
  clearTimeout(searchTimer)
  searchDraft.value = ''
  if (filters.value.q) setFilters({ q: '' })
}
function clearFilters() {
  clearTimeout(searchTimer)
  searchDraft.value = ''
  filters.value = { ...DEFAULT_FILTERS, sort: filters.value.sort }
}
onScopeDispose(() => clearTimeout(searchTimer))

// ---------- 数据 ----------
const list = useSourceList({
  contextKey: props.contextKey,
  siteId: () => props.siteId,
  filters,
})
const { items } = list
// 引用平台选项：信源统计不限区间，不传窗口。
const options = useResource(props.contextKey, (signal) => loadEngineOptions(props.siteId, signal))
const engineSource = computed(() => {
  const selected = filters.value.engine
  const data = options.data.value ?? []
  return {
    data:
      selected && !data.some((item) => item.value === selected)
        ? [...data, { value: selected, label: resolveModelName(selected) }]
        : data,
    loading: options.loading.value,
    error: options.error.value,
  }
})
const hitRate = computed(() => hitRateText(list.citedLinks.value, list.totalLinks.value))

let disposed = false
onScopeDispose(() => {
  disposed = true
})

function refresh() {
  void list.reload()
}

// ---------- 导入 ----------
const importOpen = ref(false)
function onImported() {
  importOpen.value = false
  void list.reload()
}

// ---------- 勾选与移除 ----------
const selected = ref<ReadonlySet<string>>(new Set())
// 列表重载或翻页后只保留仍在列表中的勾选；筛选变化时整体清空。
watch(items, (rows) => {
  const ids = new Set(rows.map((row) => row.linkId))
  const kept = [...selected.value].filter((id) => ids.has(id))
  if (kept.length !== selected.value.size) selected.value = new Set(kept)
})
watch(
  () => JSON.stringify(filters.value),
  () => {
    selected.value = new Set()
  },
)
function onSelect(linkId: string, value: boolean) {
  const next = new Set(selected.value)
  if (value) next.add(linkId)
  else next.delete(linkId)
  selected.value = next
}
function onSelectAll(value: boolean) {
  selected.value = value
    ? new Set(
        items.value.filter((item) => canRemove(item, props.canWrite)).map((item) => item.linkId),
      )
    : new Set()
}
const selectedHashes = computed(() => removalHashes(items.value, selected.value, props.canWrite))

/** 进行中的移除（按 URL 摘要）：菜单「移除信源」禁用。 */
const pending = ref<ReadonlySet<string>>(new Set())
const removeTargets = ref<SourceItem[]>([])
const removing = ref(false)
const removeOpen = computed({
  get: () => removeTargets.value.length > 0,
  set: (value) => {
    if (!value && !removing.value) removeTargets.value = []
  },
})
const removeTitle = computed(() =>
  removeTargets.value.length > 1
    ? `移除选中的 ${removeTargets.value.length} 条信源？`
    : '移除这条信源？',
)
const removeDescription = computed(() => {
  const generated = removeTargets.value.some((item) => item.sourceKind === 'ai_generated')
  return [
    '移除后停止追踪这些链接，不再计入信源清单与引用统计；已产生的历史记录保留。',
    generated ? '平台生成文章的这条发布链接也会一并停用，文章本身仍在内容管理中。' : '',
  ]
    .filter(Boolean)
    .join('\n')
})
function askRemove(targets: SourceItem[]) {
  if (!targets.length) return
  removeTargets.value = targets
}
function askRemoveSelected() {
  const hashes = new Set(selectedHashes.value)
  const seen = new Set<string>()
  askRemove(
    items.value.filter((item) => {
      const hash = item.urlHash?.toLowerCase()
      if (!selected.value.has(item.linkId) || !hashes.has(hash) || seen.has(hash)) return false
      seen.add(hash)
      return true
    }),
  )
}
async function confirmRemove() {
  const targets = removeTargets.value
  if (!targets.length || removing.value) return
  const hashes = removalHashes(targets, new Set(targets.map((item) => item.linkId)), props.canWrite)
  removing.value = true
  pending.value = new Set(hashes)
  let removed = 0
  let failure: unknown = null
  try {
    for (const hash of hashes) {
      try {
        await contentApi.unmarkOwnedUrl(props.siteId, hash)
        removed++
      } catch (error) {
        failure = error
        break
      }
      if (disposed) return
    }
  } finally {
    removing.value = false
    pending.value = new Set()
  }
  if (disposed) return
  removeTargets.value = []
  selected.value = new Set()
  if (removed) toast.success(`已移除 ${formatNumber(removed)} 条信源`)
  if (failure)
    toast.error(
      removed
        ? `已移除 ${removed} 条，其余移除失败：${errorMessage(failure)}`
        : `移除失败：${errorMessage(failure)}`,
    )
  void list.reload()
}

// ---------- 行操作 ----------
async function copyLink(item: SourceItem) {
  const href = sourceHref(item)
  if (!href) return
  try {
    await copyText(href)
    toast.success('链接已复制')
  } catch {
    toast.error('复制失败，请手动复制链接', { description: href, duration: 10_000 })
  }
}
function onAction(key: SourceMenuAction, item: SourceItem) {
  switch (key) {
    case 'open': {
      const href = sourceHref(item)
      if (href) window.open(href, '_blank', 'noopener,noreferrer')
      return
    }
    case 'copy':
      return void copyLink(item)
    case 'article':
      return void router.push({ name: 'ContentDetail', params: { articleId: item.articleId } })
    case 'remove':
      return askRemove([item])
  }
}

// ---------- 数据详情 ----------
const evidence = useSourceEvidence({ siteId: () => props.siteId })
const evidenceOpen = ref(false)
function openDetail(item: SourceItem) {
  evidence.open(item, filters.value.engine)
  evidenceOpen.value = true
}
watch(evidenceOpen, (open) => {
  if (!open) evidence.close()
})
const evidenceDescription = computed(() => {
  const target = evidence.target.value
  if (!target) return ''
  const engine = evidence.engine.value
  const scope = engine ? `${resolveModelName(engine)}中` : ''
  return `${scope}引用了「${sourceTitle(target)}」这条链接的回答（全部历史，按采集时间倒序）`
})
</script>

<template>
  <div class="space-y-4">
    <!-- 提示条：自动匹配说明与手动标记入口 -->
    <div
      class="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl border bg-muted/40 px-4 py-3 text-sm"
      role="note"
    >
      <CircleHelp class="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
      <p class="min-w-0 flex-1 text-foreground/80">
        <span class="font-medium text-foreground">发现漏匹配？</span>
        同一篇文章的链接可能携带额外参数，系统会自动识别相等或互相包含的链接；若仍未匹配，可到「引用来源」打开对应域名，在它的文章引用排名中手动标记。
      </p>
      <!-- 标记入口只在域名详情抽屉的文章排行里（「引用域名」页签）；「引用文章」页签没有标记操作。 -->
      <Button v-if="canWrite" as-child variant="outline" size="sm" class="rounded-full">
        <RouterLink :to="{ name: 'OverviewCitations' }">
          前往标记
          <ArrowRight />
        </RouterLink>
      </Button>
    </div>

    <div class="rounded-xl border bg-card">
      <!-- 标题行：统计 / 刷新 / 导入 / 搜索 -->
      <div class="flex flex-wrap items-center gap-3 border-b px-4 py-3">
        <div class="flex min-w-60 flex-1 flex-wrap items-baseline gap-x-2 gap-y-1">
          <h2 class="text-base font-semibold whitespace-nowrap">信源清单</h2>
          <p class="text-xs text-muted-foreground" data-testid="source-stats">
            <template v-if="list.totalLinks.value !== null">
              · 共 <span class="tabular-nums">{{ formatNumber(list.totalLinks.value) }}</span> 条 ·
              已被 AI 引用
              <span class="tabular-nums">{{ formatNumber(list.citedLinks.value ?? 0) }}</span> 条 ·
              命中率 <span class="tabular-nums">{{ hitRate }}</span>
            </template>
            <template v-else-if="list.loading.value">· 加载中…</template>
          </p>
        </div>
        <div class="flex flex-wrap items-center gap-2">
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="刷新"
            title="刷新"
            :disabled="list.loading.value"
            @click="refresh"
          >
            <RefreshCw :class="list.loading.value ? 'animate-spin' : ''" />
          </Button>
          <template v-if="canWrite">
            <Button
              v-if="importOpen"
              variant="outline"
              class="rounded-full px-4"
              :aria-expanded="true"
              @click="importOpen = false"
            >
              <ChevronUp />
              收起导入
            </Button>
            <Button
              v-else
              class="rounded-full px-4"
              :aria-expanded="false"
              @click="importOpen = true"
            >
              <Plus />
              导入信源
            </Button>
          </template>
          <label
            class="flex h-8 w-56 items-center gap-1.5 rounded-lg border bg-card px-2.5 text-xs focus-within:border-primary/40"
          >
            <Search class="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
            <input
              v-model="searchDraft"
              type="search"
              :maxlength="SEARCH_MAX_LENGTH"
              placeholder="搜索标题、链接或日期"
              class="w-full min-w-0 bg-transparent outline-none placeholder:text-muted-foreground [&::-webkit-search-cancel-button]:hidden"
              aria-label="搜索标题、链接或日期"
            />
            <button
              v-if="searchDraft"
              type="button"
              class="text-muted-foreground hover:text-foreground"
              aria-label="清除搜索"
              @click="clearSearch"
            >
              <X class="size-3" />
            </button>
          </label>
        </div>
      </div>

      <!-- 收起只隐藏不卸载：确认导入进行中收起时，完成后仍能提示并刷新列表，已填写的内容也不丢。 -->
      <SourceImportPanel
        v-if="canWrite"
        v-show="importOpen"
        :site-id="siteId"
        @imported="onImported"
      />

      <!-- 筛选 -->
      <div class="flex flex-wrap items-center gap-3 border-b px-4 py-3">
        <SourceFilterBar
          :filters="filters"
          :counts="list.counts.value"
          :engines="engineSource"
          @update:filters="filters = $event"
        />
        <Button
          v-if="canWrite && selectedHashes.length"
          variant="destructive"
          size="sm"
          class="ml-auto"
          @click="askRemoveSelected"
        >
          <Trash2 />
          移除选中（{{ selectedHashes.length }}）
        </Button>
      </div>

      <section class="min-w-0 space-y-3 p-4" aria-label="信源表格">
        <div v-if="list.loading.value && !items.length" class="space-y-2" aria-busy="true">
          <Skeleton v-for="n in 6" :key="n" class="h-16 w-full rounded-lg" />
        </div>

        <div
          v-else-if="list.pageError.value"
          class="rounded-xl border border-rose-200 bg-rose-50 px-4 py-8 text-center text-sm text-rose-700"
          role="alert"
        >
          <p>信源加载失败：{{ list.pageError.value }}</p>
          <Button variant="outline" size="sm" class="mt-3" @click="refresh">重试</Button>
        </div>

        <div
          v-else-if="list.noSources.value"
          class="flex flex-col items-center gap-3 rounded-xl border border-dashed px-6 py-16 text-center"
        >
          <span
            class="inline-flex size-14 items-center justify-center rounded-xl bg-primary-soft text-primary"
            aria-hidden="true"
          >
            <Library class="size-7" />
          </span>
          <p class="text-sm font-semibold">还没有信源</p>
          <p class="max-w-md text-xs text-muted-foreground">
            大模型引用自有域名下的链接时会自动归入信源；也可以导入已发布文章的链接开始追踪。
          </p>
          <Button
            v-if="canWrite && !importOpen"
            class="mt-1 rounded-full px-5"
            @click="importOpen = true"
          >
            <Plus />
            导入信源
          </Button>
        </div>

        <div
          v-else-if="list.empty.value"
          class="flex flex-col items-center gap-2 rounded-xl border border-dashed px-6 py-12 text-center text-sm text-muted-foreground"
        >
          <p>当前筛选下没有信源</p>
          <Button variant="outline" size="sm" @click="clearFilters">清除筛选</Button>
        </div>

        <template v-else>
          <SourceTable
            :items="items"
            :sort="filters.sort"
            :can-write="canWrite"
            :selected="selected"
            :pending="pending"
            :busy="list.loading.value"
            @sort="onSort"
            @select="onSelect"
            @select-all="onSelectAll"
            @detail="openDetail"
            @action="onAction"
          />
          <div
            v-if="list.loadMoreError.value || list.hasMore.value"
            class="flex flex-col items-center gap-2 pt-2 pb-1 text-xs text-muted-foreground"
          >
            <template v-if="list.loadMoreError.value">
              <p class="text-rose-700">加载更多失败：{{ list.loadMoreError.value }}</p>
              <Button variant="outline" size="sm" @click="list.loadMore">重试</Button>
            </template>
            <Button
              v-else-if="list.hasMore.value"
              variant="outline"
              size="sm"
              :disabled="list.loading.value"
              @click="list.loadMore"
            >
              <Loader2 v-if="list.loading.value" class="animate-spin" />
              加载更多
            </Button>
          </div>
        </template>
      </section>
    </div>

    <CitationEvidenceSheet
      v-model:open="evidenceOpen"
      :items="evidence.items.value"
      :loading="evidence.loading.value"
      :loaded="evidence.loaded.value"
      :error="evidence.error.value"
      :has-more="evidence.hasMore.value"
      window-label=""
      :description="evidenceDescription"
      @more="evidence.loadMore()"
      @retry="evidence.retry()"
    />
    <ConfirmDialog
      v-model:open="removeOpen"
      :title="removeTitle"
      :description="removeDescription"
      confirm-text="移除"
      destructive
      :busy="removing"
      @confirm="confirmRemove"
    />
  </div>
</template>
