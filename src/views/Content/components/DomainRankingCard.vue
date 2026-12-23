<script setup lang="ts">
import { computed, onScopeDispose, ref, watch } from 'vue'
import { ChevronLeft, ChevronRight, Loader2, RefreshCw, Search } from 'lucide-vue-next'
import { Button } from '@/components/ui/button'
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet'
import { Skeleton } from '@/components/ui/skeleton'
import { usePageScope } from '@/composables/usePageScope'
import { useBrandStore } from '@/stores/brand'
import { formatNumber } from '@/utils/format'
import { SEARCH_DEBOUNCE_MS, SEARCH_MAX_LENGTH } from '../logic'
import DomainDetailSheet from '@/views/Overview/components/DomainDetailSheet.vue'
import { SHEET_LIMIT, useDomainRankings } from '../useDomainRankings'
import ListDomainRow from './ListDomainRow.vue'

/**
 * 右栏「文章引用域名排行」：前 6 行 +「查看全部」抽屉（同一快照）；点击域名打开与概览相同的
 * 域名详情抽屉（绑定排行快照 meta，本地状态，不写路由 query、不显示分享链接）。
 */
const props = withDefaults(
  defineProps<{
    /** 列表「模型」筛选映射的引擎；空数组表示全部模型。按全渠道口径统计。 */
    engines?: string[]
    /** 选中平台的显示名，用于标注排行范围。 */
    platformLabel?: string | null
  }>(),
  { engines: () => [], platformLabel: null },
)
const emit = defineEmits<{
  /** 域名详情抽屉里标记 / 移除了自有 URL（新建、恢复或归档了导入文章）：内容列表需要刷新。 */
  'owned-changed': []
}>()
const scope = usePageScope()
const brand = useBrandStore()
const rankings = useDomainRankings({
  contextKey: scope.contextKey,
  siteId: () => scope.siteId,
  timeZone: () => brand.currentBrand?.timeZone,
  engines: () => props.engines,
})
const {
  card,
  cardLoading,
  cardError,
  cardEmpty,
  totalDomainCount,
  sheetOpen,
  sheetPage,
  sheetIndex,
  sheetLoading,
  sheetError,
  sheetHasNext,
  sheetHasPrev,
  sheetQuery,
} = rankings

// 抽屉内域名搜索：防抖后重置游标从第一页取。
const searchDraft = ref('')
let timer: ReturnType<typeof setTimeout> | undefined
watch(searchDraft, (value) => {
  clearTimeout(timer)
  timer = setTimeout(() => {
    if (value.trim() !== sheetQuery.value) rankings.setSheetQuery(value)
  }, SEARCH_DEBOUNCE_MS)
})
onScopeDispose(() => clearTimeout(timer))

function openAll() {
  clearTimeout(timer)
  searchDraft.value = ''
  rankings.openAll()
}
function onSheetOpen(value: boolean) {
  if (!value) rankings.closeSheet()
}
// ---------- 域名详情抽屉 ----------
// 只需要快照 meta；card 引用不变时保持同一对象，避免抽屉误判快照变化而重拉。
const detailSummary = computed(() => (card.value ? { meta: card.value.meta } : undefined))
// 切换下拉：卡片与「查看全部」当前页已加载的域名。
const detailDomains = computed(() => [
  ...(card.value?.items ?? []).map((row) => row.domain),
  ...(sheetPage.value?.items ?? []).map((row) => row.domain),
])
const detailOpen = ref(false)
const detailDomain = ref('')
function openDetail(domain: string) {
  if (!domain) return
  detailDomain.value = domain
  detailOpen.value = true
}
// 标记 / 移除会改变「已发 N 篇」与内容列表：列表立即刷新（在抽屉下方，不打扰抽屉）；
// 排行在抽屉关闭后再重新冻结快照，避免抽屉内的文章排行因快照更换而整体重拉。
let ownedDirty = false
function onOwnedChanged() {
  ownedDirty = true
  emit('owned-changed')
}
watch(detailOpen, (open) => {
  if (open || !ownedDirty) return
  ownedDirty = false
  void rankings.refreshSnapshot()
})
</script>

<template>
  <section class="rounded-xl border bg-card p-4" aria-labelledby="domain-ranking-title">
    <header class="mb-2 flex items-start gap-2">
      <div class="min-w-0 flex-1">
        <div class="flex flex-wrap items-baseline gap-x-2">
          <h2 id="domain-ranking-title" class="text-sm font-semibold whitespace-nowrap">
            文章引用域名排行
          </h2>
          <span class="text-xs text-muted-foreground">
            近 30 天<template v-if="platformLabel"> · {{ platformLabel }}</template>
          </span>
        </div>
        <p class="mt-1 text-xs text-muted-foreground">
          统计近 30 天内{{ platformLabel || '各大模型平台' }}回答中引用的域名排行
        </p>
      </div>
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label="刷新域名排行"
        :disabled="cardLoading"
        @click="rankings.reloadCard"
      >
        <RefreshCw :class="{ 'animate-spin': cardLoading }" />
      </Button>
    </header>

    <div v-if="cardLoading" class="space-y-2" aria-busy="true">
      <Skeleton v-for="n in 6" :key="n" class="h-11 w-full rounded-lg" />
    </div>
    <div
      v-else-if="cardError"
      class="rounded-lg border border-rose-200 bg-rose-50 px-3 py-4 text-center text-xs text-rose-700"
    >
      <p>{{ cardError }}</p>
      <Button variant="outline" size="xs" class="mt-2" @click="rankings.reloadCard">重试</Button>
    </div>
    <p
      v-else-if="cardEmpty"
      class="rounded-lg border border-dashed px-3 py-6 text-center text-xs text-muted-foreground"
    >
      暂无样本
    </p>
    <template v-else-if="card">
      <ul class="-mx-2">
        <li v-for="(row, index) in card.items" :key="row.domain">
          <ListDomainRow :row="row" :rank="index + 1" @open="openDetail" />
        </li>
      </ul>
      <button
        type="button"
        class="mt-2 w-full rounded-lg py-1.5 text-center text-xs text-muted-foreground hover:bg-muted hover:text-primary"
        @click="openAll"
      >
        共 <span class="tabular-nums">{{ formatNumber(totalDomainCount) }}</span> 条 · 查看全部
      </button>
    </template>

    <Sheet :open="sheetOpen" @update:open="onSheetOpen">
      <SheetContent class="w-full gap-0 sm:max-w-lg">
        <SheetHeader class="border-b pr-12">
          <SheetTitle>文章引用域名排行</SheetTitle>
          <SheetDescription>
            近 30 天{{ platformLabel || '各大模型平台' }}回答中引用的域名，按引用次数降序；「已发 N
            篇」仅表示本系统内容库登记过该域名的发布链接。
          </SheetDescription>
        </SheetHeader>
        <div class="border-b px-4 py-3">
          <label
            class="flex h-8 items-center gap-1.5 rounded-lg border bg-card px-2.5 text-xs focus-within:border-primary/40"
          >
            <Search class="size-3.5 text-muted-foreground" aria-hidden="true" />
            <input
              v-model="searchDraft"
              type="search"
              :maxlength="SEARCH_MAX_LENGTH"
              placeholder="搜索域名"
              class="w-full bg-transparent outline-none placeholder:text-muted-foreground"
              aria-label="搜索域名"
            />
          </label>
        </div>
        <div class="min-h-0 flex-1 overflow-y-auto px-2 py-2">
          <div v-if="sheetLoading && !sheetPage" class="space-y-2 px-2" aria-busy="true">
            <Skeleton v-for="n in 8" :key="n" class="h-11 w-full rounded-lg" />
          </div>
          <div
            v-else-if="sheetError"
            class="m-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-4 text-center text-sm text-rose-700"
          >
            <p>{{ sheetError }}</p>
            <Button variant="outline" size="sm" class="mt-2" @click="rankings.retrySheet">
              重试
            </Button>
          </div>
          <p
            v-else-if="sheetPage && !sheetPage.items.length"
            class="py-10 text-center text-sm text-muted-foreground"
          >
            {{ sheetQuery ? '没有匹配的域名' : '暂无样本' }}
          </p>
          <ul
            v-else-if="sheetPage"
            :aria-busy="sheetLoading"
            :class="{ 'opacity-60': sheetLoading }"
          >
            <li v-for="(row, index) in sheetPage.items" :key="row.domain">
              <ListDomainRow
                :row="row"
                :rank="sheetIndex * SHEET_LIMIT + index + 1"
                @open="openDetail"
              />
            </li>
          </ul>
        </div>
        <footer
          v-if="sheetPage"
          class="flex items-center justify-between gap-2 border-t px-4 py-3 text-xs text-muted-foreground"
        >
          <span>
            共 <span class="tabular-nums">{{ formatNumber(sheetPage.totalDomainCount) }}</span> 条 ·
            第 <span class="tabular-nums">{{ sheetIndex + 1 }}</span> 页
          </span>
          <div class="flex items-center gap-1">
            <Loader2 v-if="sheetLoading" class="size-3.5 animate-spin" aria-hidden="true" />
            <Button
              variant="outline"
              size="icon-sm"
              aria-label="上一页"
              :disabled="!sheetHasPrev || sheetLoading"
              @click="rankings.sheetPrev"
            >
              <ChevronLeft />
            </Button>
            <Button
              variant="outline"
              size="icon-sm"
              aria-label="下一页"
              :disabled="!sheetHasNext || sheetLoading"
              @click="rankings.sheetNext"
            >
              <ChevronRight />
            </Button>
          </div>
        </footer>
      </SheetContent>
    </Sheet>

    <DomainDetailSheet
      v-model:open="detailOpen"
      v-model:domain="detailDomain"
      :domains="detailDomains"
      :summary="detailSummary"
      :site-id="scope.siteId"
      :shareable="false"
      @refresh="rankings.refreshSnapshot()"
      @owned-changed="onOwnedChanged"
    />
  </section>
</template>
