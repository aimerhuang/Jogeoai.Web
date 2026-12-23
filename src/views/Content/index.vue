<script setup lang="ts">
import { computed, onScopeDispose, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { toast } from 'vue-sonner'
import { FilePlus2, Loader2, Plus, TriangleAlert, X } from 'lucide-vue-next'
import type { Article } from '@/api/content'
import { contentApi } from '@/api/content'
import ConfirmDialog from '@/components/common/ConfirmDialog.vue'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { loadEngineOptions } from '@/composables/analyticsOptions'
import { createCitationWindow } from '@/utils/window'
import { brandChangedSinceLastPage } from '@/composables/brandScope'
import { usePageScope } from '@/composables/usePageScope'
import { useResource } from '@/composables/useResource'
import { useUserStore } from '@/stores/user'
import { copyText } from '@/utils/answer'
import { formatNumber } from '@/utils/format'
import { errorMessage } from '@/utils/request'
import CitationFilterBar from './components/CitationFilterBar.vue'
import CitationTable from './components/CitationTable.vue'
import LinkManageDialog from './components/LinkManageDialog.vue'
import TagEditDialog from './components/TagEditDialog.vue'
import { actionErrorText, exportFileName, isNotFound } from './detail/logic'
import { downloadBlob } from './detail/useArticleDetail'
import {
  DEFAULT_FILTERS,
  dropBrandScopedIds,
  filtersFromQuery,
  filtersToQuery,
  engineOptions,
  nextMonitorStatus,
  normalizeSearch,
  primaryLinkHref,
  sameQuery,
  SEARCH_DEBOUNCE_MS,
  toggleSort,
  type ArticleFilters,
  type CitationSort,
  type RowMenuAction,
} from './logic'
import { canWriteContent } from './shared'
import { useArticleList } from './useArticleList'
import { useArticleTags } from './useArticleTags'

// 顶部栏标题与说明由 AppShell 按路由 meta 渲染；本页从筛选条开始。
const route = useRoute(),
  router = useRouter()
const user = useUserStore()
const scope = usePageScope()

const role = computed(() => user.currentTenant?.role)
const userId = computed(() => user.userInfo?.userId)
const canWrite = computed(() => canWriteContent(role.value))

// ---------- 筛选与 URL ----------
// 换品牌后 URL 中的引用平台、标签 ID 属于原品牌：丢弃。改版前的旧参数与无法识别的取值回退默认。
// 本页不提供采集渠道筛选，旧链接里的 collectionScope 一并丢弃。两种情况都立即把 URL 改写为规范形式。
const initial = { ...filtersFromQuery(route.query), collectionScope: undefined }
const switched = brandChangedSinceLastPage(scope.siteId)
const filters = ref<ArticleFilters>(switched ? dropBrandScopedIds(initial) : initial)
const initialQuery = filtersToQuery(filters.value)
if (!sameQuery(initialQuery, route.query)) void router.replace({ query: initialQuery })

function setFilters(value: Partial<ArticleFilters>) {
  filters.value = { ...filters.value, ...value }
}
function onSort(column: CitationSort) {
  setFilters({ sort: toggleSort(filters.value.sort, column) })
}
watch(
  () => JSON.stringify(filters.value),
  () => {
    const query = filtersToQuery(filters.value)
    if (!sameQuery(query, filtersToQuery(filtersFromQuery(route.query))))
      void router.replace({ query })
  },
  { flush: 'sync' },
)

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
onScopeDispose(() => clearTimeout(searchTimer))

function clearFilters() {
  clearTimeout(searchTimer)
  searchDraft.value = ''
  filters.value = { ...DEFAULT_FILTERS, sort: filters.value.sort }
}

// ---------- 数据 ----------
const list = useArticleList({
  contextKey: scope.contextKey,
  siteId: () => scope.siteId,
  filters,
})
const { items } = list
const tags = useArticleTags({ contextKey: scope.contextKey, siteId: () => scope.siteId })
const options = useResource(
  () => (scope.key ? `${scope.key}:${filters.value.days}` : ''),
  (signal) => loadEngineOptions(scope.siteId, signal, createCitationWindow(filters.value.days)),
)
const engineSource = computed(() => {
  const selected = filters.value.engine
  const data = options.data.value ?? []
  return {
    data:
      selected && !data.some((item) => item.value === selected)
        ? [...data, ...engineOptions(undefined, selected)]
        : data,
    loading: options.loading.value,
    error: options.error.value,
  }
})
const activeTagName = computed(() =>
  filters.value.tagId ? (tags.tagName(filters.value.tagId) ?? '已选标签') : null,
)

// 「排队超时」判定随时间刷新。
const now = ref(Date.now())
const clock = setInterval(() => {
  now.value = Date.now()
}, 30_000)
onScopeDispose(() => clearInterval(clock))

// ---------- 新建 ----------
// 本页只列平台生成的文章；导入已发布文章的链接改在「信源管理」进行。

// 「+ 文章」直接进入文章创作页；失败行「重新生成」带上问题与原文章（无发布链接时在同一文章生成新版本）。
function openStudio(query: { promptId?: string; articleId?: string } = {}) {
  void router.push({ name: 'ContentStudio', query })
}
function onRegenerate(article: Article) {
  if (!article.prompt?.promptId) return
  openStudio({ promptId: article.prompt.promptId, articleId: article.articleId })
}
async function cancelQueued(article: Article) {
  try {
    await list.cancelQueued(article)
    toast('已取消排队中的生成，预占积分已释放')
  } catch (failure) {
    toast.error(errorMessage(failure))
  }
}

// ---------- 行「···」操作 ----------
// 页面卸载（含换品牌整页重建）后不再提示或刷新。
let disposed = false
onScopeDispose(() => {
  disposed = true
})

/** 有写操作进行中的行：菜单写操作项禁用，避免重复提交。 */
const pending = ref<ReadonlySet<string>>(new Set())
async function withPending(article: Article, task: () => Promise<void>) {
  const id = article.articleId
  if (pending.value.has(id)) return
  pending.value = new Set([...pending.value, id])
  try {
    await task()
  } finally {
    const next = new Set(pending.value)
    next.delete(id)
    pending.value = next
  }
}

// 弹框：每次打开递增 session 作为 key，弹框内部的详情状态随之重新挂载。
const linkTarget = ref<Article | null>(null)
const linkOpen = ref(false)
const tagTarget = ref<Article | null>(null)
const tagOpen = ref(false)
const dialogSession = ref(0)
function openLinks(article: Article) {
  dialogSession.value++
  linkTarget.value = article
  linkOpen.value = true
}
function openTags(article: Article) {
  dialogSession.value++
  tagTarget.value = article
  tagOpen.value = true
}
/** 弹框内写操作成功：原位刷新该行（标签弹框新建的标签另经 tags.upsert 同步标签缓存）。 */
function onDialogChanged(target: Article | null) {
  if (target && !disposed) void list.refreshOne(target.articleId)
}
function onDialogMissing() {
  if (disposed) return
  toast.error('文章不存在或已归档，已刷新列表')
  void list.reload()
}

function openArticle(article: Article) {
  const href = primaryLinkHref(article)
  if (href) window.open(href, '_blank', 'noopener,noreferrer')
}
async function copyLink(article: Article) {
  const href = primaryLinkHref(article)
  if (!href) return
  try {
    await copyText(href)
    toast.success('链接已复制')
  } catch {
    // 剪贴板不可用：在提示里给出地址供手动复制（表格本身不显示网址）。
    toast.error('复制失败，请手动复制链接', { description: href, duration: 10_000 })
  }
}

async function toggleMonitor(article: Article) {
  const status = nextMonitorStatus(article)
  await withPending(article, async () => {
    try {
      await contentApi.setMonitor(scope.siteId, article.articleId, status)
      if (disposed) return
      toast.success(status === 'active' ? '已开启追踪' : '已暂停追踪')
      // 刷新完成前该行保持忙碌：菜单文案仍是旧状态时不能再次切换（refreshOne 不抛错）。
      await list.refreshOne(article.articleId)
    } catch (failure) {
      if (!disposed) toast.error(actionErrorText(failure))
    }
  })
}

async function exportArticle(article: Article) {
  await withPending(article, async () => {
    try {
      const blob = await contentApi.exportMarkdown(scope.siteId, article.articleId)
      if (!disposed) downloadBlob(blob, exportFileName(article.title))
    } catch (failure) {
      if (!disposed)
        toast.error(isNotFound(failure) ? '当前没有可导出的版本' : errorMessage(failure))
    }
  })
}

// 菜单「编辑正文」与行标题（有正文版本时）都进入详情页。
function openEditor(article: Article) {
  void router.push({ name: 'ContentDetail', params: { articleId: article.articleId } })
}

const archiveTarget = ref<Article | null>(null)
const archiving = ref(false)
const archiveOpen = computed({
  get: () => !!archiveTarget.value,
  set: (value) => {
    if (!value && !archiving.value) archiveTarget.value = null
  },
})
async function confirmArchive() {
  const article = archiveTarget.value
  if (!article || archiving.value) return
  archiving.value = true
  try {
    await withPending(article, async () => {
      try {
        await contentApi.archive(scope.siteId, article.articleId)
        if (disposed) return
        toast.success('文章已归档，历史版本与链接已保留')
        archiveTarget.value = null
        // 归档后不在 status=active 列表中：重取第一页，行消失、计数随之更新。
        void list.reload()
      } catch (failure) {
        if (!disposed) toast.error(actionErrorText(failure))
      }
    })
  } finally {
    archiving.value = false
  }
}

function onRowAction(key: RowMenuAction, article: Article) {
  switch (key) {
    case 'open':
      return openArticle(article)
    case 'copy':
      return void copyLink(article)
    case 'links':
      return openLinks(article)
    case 'monitor':
      return void toggleMonitor(article)
    case 'tags':
      return openTags(article)
    case 'export':
      return void exportArticle(article)
    case 'edit':
      return openEditor(article)
    case 'regenerate':
      return onRegenerate(article)
    case 'cancel':
      return void cancelQueued(article)
    case 'archive':
      archiveTarget.value = article
      return
  }
}
</script>

<template>
  <div class="mx-auto flex max-w-[1400px] flex-col gap-4">
    <p
      v-if="!scope.siteId"
      class="rounded-xl border border-dashed bg-card px-4 py-10 text-center text-sm text-muted-foreground"
    >
      请先在左侧选择一个品牌。
    </p>

    <div v-else class="rounded-xl border bg-card">
      <!-- 引用筛选 / 操作 -->
      <div class="flex flex-wrap items-center gap-3 border-b px-4 py-3">
        <CitationFilterBar
          :filters="filters"
          :counts="list.citedCounts.value"
          :engines="engineSource"
          :search="searchDraft"
          @update:filters="filters = $event"
          @update:search="searchDraft = $event"
          @clear-search="clearSearch"
        />
        <div class="ml-auto flex items-center gap-2">
          <Button v-if="canWrite" class="rounded-full px-4" @click="openStudio()">
            <Plus />
            文章
          </Button>
        </div>
      </div>

      <section class="min-w-0 space-y-3 p-4" aria-label="文章引用表格">
        <div
          v-if="list.legacy.value"
          class="flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800"
          role="status"
        >
          <TriangleAlert class="size-3.5 shrink-0" aria-hidden="true" />
          API 未更新，阶段为估算值
        </div>

        <div class="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          <span v-if="list.totalCount.value !== null">
            共 <span class="tabular-nums">{{ formatNumber(list.totalCount.value) }}</span> 篇文章
          </span>
          <span v-else-if="list.loading.value">加载中…</span>
          <button
            v-if="activeTagName"
            type="button"
            class="inline-flex items-center gap-1 rounded-sm bg-primary-soft px-2 py-0.5 text-primary hover:bg-primary/15"
            :aria-label="`清除标签筛选 ${activeTagName}`"
            @click="setFilters({ tagId: '' })"
          >
            标签：{{ activeTagName }}
            <X class="size-3" aria-hidden="true" />
          </button>
        </div>

        <div v-if="list.loading.value && !items.length" class="space-y-2" aria-busy="true">
          <Skeleton v-for="n in 6" :key="n" class="h-14 w-full rounded-lg" />
        </div>

        <div
          v-else-if="list.pageError.value"
          class="rounded-xl border border-rose-200 bg-rose-50 px-4 py-8 text-center text-sm text-rose-700"
          role="alert"
        >
          <p>文章加载失败：{{ list.pageError.value }}</p>
          <Button variant="outline" size="sm" class="mt-3" @click="list.reload">重试</Button>
        </div>

        <div
          v-else-if="list.noArticles.value"
          class="flex flex-col items-center gap-3 rounded-xl border border-dashed px-6 py-16 text-center"
        >
          <span
            class="inline-flex size-14 items-center justify-center rounded-2xl bg-primary-soft text-primary"
            aria-hidden="true"
          >
            <FilePlus2 class="size-7" />
          </span>
          <p class="text-sm font-semibold">还没有平台生成的文章</p>
          <Button v-if="canWrite" class="mt-1 rounded-full px-5" @click="openStudio()">
            <Plus />
            创建文章
          </Button>
        </div>

        <div
          v-else-if="list.empty.value"
          class="flex flex-col items-center gap-2 rounded-xl border border-dashed px-6 py-12 text-center text-sm text-muted-foreground"
        >
          <p>当前筛选下没有文章</p>
          <Button variant="outline" size="sm" @click="clearFilters">清除筛选</Button>
        </div>

        <template v-else>
          <CitationTable
            :items="items"
            :sort="filters.sort"
            :now="now"
            :can-write="canWrite"
            :role="role"
            :user-id="userId"
            :cancelling="list.cancelling.value"
            :pending="pending"
            :active-tag="activeTagName"
            :busy="list.loading.value"
            @sort="onSort"
            @action="onRowAction"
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

    <LinkManageDialog
      v-if="linkTarget"
      :key="`links-${dialogSession}`"
      v-model:open="linkOpen"
      :article="linkTarget"
      :site-id="scope.siteId"
      :context-key="scope.key"
      :role="role"
      :user-id="userId"
      @changed="onDialogChanged(linkTarget)"
      @missing="onDialogMissing"
    />
    <TagEditDialog
      v-if="tagTarget"
      :key="`tags-${dialogSession}`"
      v-model:open="tagOpen"
      :article="tagTarget"
      :site-id="scope.siteId"
      :context-key="scope.key"
      :role="role"
      :user-id="userId"
      @saved="onDialogChanged(tagTarget)"
      @tag-created="tags.upsert"
      @missing="onDialogMissing"
    />
    <ConfirmDialog
      v-model:open="archiveOpen"
      title="归档这篇文章？"
      description="归档后文章不再出现在列表中，历史版本与发布链接都会保留。"
      confirm-text="归档"
      destructive
      :busy="archiving"
      @confirm="confirmArchive"
    />
  </div>
</template>
