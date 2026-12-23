<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { BookmarkMinus, BookmarkPlus, ChartBar, Loader2, Search, X } from 'lucide-vue-next'
import type { CitationUrl } from '@/api/citationDomains'
import type { OwnedUrlMarkResult } from '@/api/content'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { Switch } from '@/components/ui/switch'
import { useUserStore } from '@/stores/user'
import { citationExternalUrl } from '@/utils/citationDomains'
import { formatNumber } from '@/utils/format'
import { SEARCH_DEBOUNCE_MS } from '@/views/Content/logic'
import { canWriteContent } from '@/views/Content/shared'
import { articleTitle } from '../logic'
import { ownedUrlLabel, promptCountLabel } from '../domainDetail'
import type { CitationUrlsInstance } from '../useCitationUrls'
import { useOwnedUrlMark } from '../useOwnedUrlMark'
import CursorPager from './CursorPager.vue'

/** 后端 q 只接受 1–100 个字符。 */
const SEARCH_MAX_LENGTH = 100

/**
 * 域名详情「文章排行」：域内名次 domainRank（搜索、仅看我的不重新编号）、标题（无标题回退 URL）、
 * 自有 / 非自有、多提问引用标签和引用次数。搜索去抖后提交，开关立即提交；分页沿用 CursorPager。
 * 写权限成员可「标记 / 移除」自有（登记 / 停用内容管理发布链接，成功后原位重拉当前页）；
 * 「数据详情」交给抽屉打开问题引用明细。只读成员只看标记状态与数据详情。
 */
const props = defineProps<{
  urls: CitationUrlsInstance
  /** 当前品牌（标记 / 移除写接口）。 */
  siteId: string
  /** 已提交的搜索词。 */
  q: string
  mine: boolean
  /** 快照需要整体刷新时禁止继续翻页与分区重试。 */
  needsRefresh?: boolean
}>()
const emit = defineEmits<{
  'update:q': [value: string]
  'update:mine': [value: boolean]
  detail: [row: CitationUrl]
  /** 标记 / 移除已写入（内容管理页据此刷新文章列表与域名排行）。 */
  'owned-changed': [result: OwnedUrlMarkResult]
}>()

const urls = props.urls
const { currentPage, pages, pageIndex, totalPages, filteredCount, hasNext, hasPrevious } = urls
const loading = urls.loading
const error = urls.error

const user = useUserStore()
const canWrite = computed(() => canWriteContent(user.currentTenant?.role))
const owned = useOwnedUrlMark({
  siteId: () => props.siteId,
  onChanged: async (result) => {
    emit('owned-changed', result)
    await urls.reloadCurrentPage()
  },
})
const pending = owned.pending

const draft = ref(props.q)
let timer: ReturnType<typeof setTimeout> | undefined
watch(
  () => props.q,
  (value) => {
    if (value !== draft.value.trim()) draft.value = value
  },
)
function commit() {
  clearTimeout(timer)
  const value = draft.value.trim().slice(0, SEARCH_MAX_LENGTH)
  if (value !== props.q) emit('update:q', value)
}
function onInput() {
  clearTimeout(timer)
  timer = setTimeout(commit, SEARCH_DEBOUNCE_MS)
}
function clearSearch() {
  draft.value = ''
  commit()
}
onBeforeUnmount(() => clearTimeout(timer))

const rows = computed(() => currentPage.value?.items ?? [])
const emptyText = computed(() => {
  if (props.mine && props.q) return `没有匹配「${props.q}」的自有文章`
  if (props.mine) return '暂无自有文章被引用'
  if (props.q) return `没有匹配「${props.q}」的文章`
  return '暂无文章'
})
</script>

<template>
  <section class="rounded-xl border bg-card" aria-label="文章排行">
    <header class="flex flex-wrap items-center gap-3 border-b px-4 py-3">
      <h3 class="text-sm font-semibold">文章排行</h3>
      <span v-if="filteredCount !== null" class="text-xs text-muted-foreground tabular-nums">
        共 {{ formatNumber(filteredCount) }} 篇
      </span>
      <div class="ml-auto flex flex-wrap items-center gap-3">
        <label
          class="flex h-8 w-48 items-center gap-1.5 rounded-lg border bg-card px-2.5 text-xs focus-within:border-primary/40"
        >
          <Search class="size-3.5 text-muted-foreground" aria-hidden="true" />
          <input
            v-model="draft"
            type="search"
            placeholder="搜索文章"
            aria-label="搜索文章"
            :maxlength="SEARCH_MAX_LENGTH"
            class="w-full bg-transparent outline-none placeholder:text-muted-foreground"
            :disabled="needsRefresh"
            @input="onInput"
            @keydown.enter.prevent="commit"
          />
          <button
            v-if="draft"
            type="button"
            class="text-muted-foreground hover:text-foreground"
            aria-label="清除文章搜索"
            @click="clearSearch"
          >
            <X class="size-3.5" aria-hidden="true" />
          </button>
        </label>
        <label class="inline-flex cursor-pointer items-center gap-2 text-xs">
          <Switch
            :model-value="mine"
            size="sm"
            :disabled="needsRefresh"
            aria-label="仅看自有文章"
            @update:model-value="emit('update:mine', $event === true)"
          />
          仅看我的
        </label>
      </div>
    </header>

    <div v-if="loading && !currentPage" class="space-y-2 p-4" aria-busy="true">
      <Skeleton v-for="n in 5" :key="n" class="h-12 w-full" />
    </div>
    <div
      v-else-if="error && !currentPage"
      class="px-4 py-8 text-center text-xs text-rose-700"
      role="alert"
    >
      <p>{{ error }}</p>
      <Button v-if="!needsRefresh" variant="outline" size="sm" class="mt-2" @click="urls.retry">
        重试
      </Button>
    </div>
    <div
      v-else-if="currentPage && !rows.length"
      class="px-4 py-10 text-center text-xs text-muted-foreground"
    >
      <p>{{ emptyText }}</p>
      <p v-if="mine" class="mt-1">「自有」文章需要在信源管理中导入链接或在此标记后才会统计。</p>
    </div>
    <ol v-else-if="currentPage" class="divide-y" :aria-busy="loading">
      <li
        v-for="row in rows"
        :key="row.urlHash"
        class="flex items-center gap-3 px-4 py-3 hover:bg-muted/30"
      >
        <span class="w-6 shrink-0 text-sm font-medium text-muted-foreground tabular-nums">
          {{ row.domainRank ?? '—' }}
        </span>
        <div class="min-w-0 flex-1 space-y-1">
          <a
            v-if="citationExternalUrl(row.url)"
            :href="citationExternalUrl(row.url)!"
            target="_blank"
            rel="noopener noreferrer"
            class="block truncate text-sm hover:text-primary"
            :title="articleTitle(row).hint"
          >
            {{ articleTitle(row).label }}
          </a>
          <span v-else class="block truncate text-sm" :title="articleTitle(row).hint">
            {{ articleTitle(row).label }}
          </span>
          <div class="flex flex-wrap items-center gap-1.5">
            <span
              class="inline-flex items-center gap-1 text-xs"
              :class="row.isMine ? 'text-primary' : 'text-muted-foreground'"
              :title="row.isMine ? '命中信源管理中的有效信源链接' : '未在信源管理中登记'"
            >
              <span
                class="size-1.5 rounded-full"
                :class="row.isMine ? 'bg-primary' : 'bg-muted-foreground/50'"
                aria-hidden="true"
              />
              {{ ownedUrlLabel(row.isMine) }}
            </span>
            <Button
              v-if="canWrite"
              variant="outline"
              size="xs"
              class="h-5 px-1.5 text-xs"
              :disabled="pending.has(row.urlHash) || needsRefresh"
              :aria-label="
                row.isMine
                  ? `移除自有标记：${articleTitle(row).label}`
                  : `标记为自有：${articleTitle(row).label}`
              "
              @click="owned.toggle(row)"
            >
              <Loader2 v-if="pending.has(row.urlHash)" class="animate-spin" />
              <BookmarkMinus v-else-if="row.isMine" />
              <BookmarkPlus v-else />
              {{ row.isMine ? '移除' : '标记' }}
            </Button>
            <span
              v-if="promptCountLabel(row.promptCount)"
              class="rounded-sm border px-1.5 py-px text-xs text-muted-foreground tabular-nums"
            >
              {{ promptCountLabel(row.promptCount) }}
            </span>
          </div>
        </div>
        <div class="shrink-0 text-right">
          <p class="text-xs text-muted-foreground">引用次数</p>
          <p class="text-sm font-semibold tabular-nums">{{ formatNumber(row.citationEvents) }}</p>
        </div>
        <Button
          variant="outline"
          size="xs"
          class="shrink-0"
          :disabled="needsRefresh"
          :aria-label="`数据详情：${articleTitle(row).label}`"
          @click="emit('detail', row)"
        >
          <ChartBar />
          数据详情
        </Button>
      </li>
    </ol>

    <footer
      v-if="currentPage && rows.length"
      class="flex flex-wrap items-center gap-3 border-t px-4 py-2 text-xs text-muted-foreground"
    >
      <span v-if="error" class="text-rose-700">{{ error }}</span>
      <Loader2 v-if="loading" class="size-3 animate-spin" aria-hidden="true" />
      <CursorPager
        label="文章分页"
        :total-pages="totalPages"
        :page-index="pageIndex"
        :loaded-pages="pages.length"
        :has-previous="hasPrevious"
        :has-next="hasNext"
        :loading="loading"
        :next-disabled="needsRefresh"
        @previous="urls.previousPage"
        @next="urls.nextPage"
        @go="urls.goToPage"
      />
    </footer>
  </section>
</template>
