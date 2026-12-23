<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ArrowLeft } from 'lucide-vue-next'
import { loadEngineOptions } from '@/composables/analyticsOptions'
import { usePageScope } from '@/composables/usePageScope'
import { useResource } from '@/composables/useResource'
import { useBrandStore } from '@/stores/brand'
import FilterBar from '../components/FilterBar.vue'
import CitationSources from '../components/CitationSources.vue'
import CitationUrlTable from './CitationUrlTable.vue'
import {
  buildWindow,
  citationFiltersFromQuery,
  citationsLinkQuery,
  citationTabFromQuery,
  overviewQueryFromCitations,
  sameQuery,
  type CitationTab,
  type Filters,
} from '../logic'
import { useCitationSources } from '../useCitationSources'
import { useCitationUrls } from '../useCitationUrls'
import { queryDomain, withDomainQuery } from '../domainDetail'

const PAGE_SIZE = 15
const ROUTE_NAME = 'OverviewCitations'
const route = useRoute(),
  router = useRouter()
const brand = useBrandStore()
// 团队/品牌切换时 AppShell 整页重建，旧实例的请求随作用域取消，这里只在 setup 读取一次上下文。
const scope = usePageScope()

// ---------- 筛选与页签 ↔ query（tab / range / engine；域名详情抽屉的 domain 由抽屉维护，这里原样保留） ----------
const filters = ref<Filters>(citationFiltersFromQuery(route.query))
// 带 domain 的分享链接（抽屉只在「域名」Tab 上）进入时落到域名 Tab，抽屉才能自动打开。
const tab = ref<CitationTab>(
  queryDomain(route.query) ? 'domains' : citationTabFromQuery(route.query),
)
const canonicalQuery = computed(() => citationsLinkQuery(tab.value, filters.value))
watch(
  canonicalQuery,
  (canonical) => {
    // 离开页面的同一批次里 route 已指向新页面，不能再改写它的 query。
    if (route.name !== ROUTE_NAME) return
    const query = withDomainQuery(canonical, route.query)
    if (!sameQuery(query, route.query)) void router.replace({ query })
  },
  { immediate: true },
)
watch(
  () => route.query,
  (query) => {
    if (route.name !== ROUTE_NAME) return
    const next = citationFiltersFromQuery(query)
    if (
      next.preset !== filters.value.preset ||
      next.engines.join(',') !== filters.value.engines.join(',')
    )
      filters.value = next
    const nextTab = citationTabFromQuery(query)
    if (nextTab !== tab.value) tab.value = nextTab
  },
)
function selectTab(value: CitationTab) {
  tab.value = value
}
// 页签键盘操作：左右方向键切换并聚焦相邻页签（只有当前页签在 Tab 顺序中）。
function focusSiblingTab(event: KeyboardEvent, step: number) {
  const index = tabs.findIndex((item) => item.value === tab.value)
  const next = tabs[(index + step + tabs.length) % tabs.length]!
  selectTab(next.value)
  const list = (event.currentTarget as HTMLElement).parentElement
  void nextTick(() => list?.querySelector<HTMLElement>(`#citations-tab-${next.value}`)?.focus())
}
const backTo = computed(() => ({
  name: 'Overview',
  query: overviewQueryFromCitations(filters.value),
}))

// ---------- 数据：一次 summary 快照，两个 Tab 共用 ----------
const engines = useResource(() => scope.key ? `${scope.key}:${filters.value.preset}` : '',
  (signal) => loadEngineOptions(scope.siteId, signal, buildWindow(filters.value.preset, brand.currentBrand?.timeZone)))
const sources = useCitationSources({
  contextKey: scope.contextKey,
  siteId: () => scope.siteId,
  // 每次统计重新计算窗口，避免沿用旧的“现在”。
  window: () => buildWindow(filters.value.preset, brand.currentBrand?.timeZone),
  engines: () => filters.value.engines,
  pageSize: PAGE_SIZE,
})
const urls = useCitationUrls({
  summary: () => sources.summary.value,
  siteId: () => scope.siteId,
  limit: PAGE_SIZE,
})

const tabs: { value: CitationTab; label: string }[] = [
  { value: 'domains', label: '引用域名' },
  { value: 'articles', label: '引用文章' },
]
</script>

<template>
  <div class="mx-auto max-w-[1400px] space-y-4">
    <RouterLink
      :to="backTo"
      class="inline-flex items-center gap-1 text-sm text-muted-foreground transition-colors hover:text-foreground"
    >
      <ArrowLeft class="size-4" aria-hidden="true" />
      返回概览
    </RouterLink>

    <p
      v-if="!scope.siteId"
      class="rounded-xl border border-dashed bg-card px-4 py-10 text-center text-sm text-muted-foreground"
    >
      请先在左侧选择一个品牌。
    </p>

    <template v-else>
      <FilterBar
        v-model:filters="filters"
        :engines="{
          data: engines.data.value,
          loading: engines.loading.value,
          error: engines.error.value,
        }"
      />

      <div class="flex items-center gap-6 border-b" role="tablist" aria-label="引用来源页签">
        <button
          v-for="item in tabs"
          :id="`citations-tab-${item.value}`"
          :key="item.value"
          type="button"
          role="tab"
          :aria-selected="tab === item.value"
          :aria-controls="tab === item.value ? `citations-panel-${item.value}` : undefined"
          :tabindex="tab === item.value ? 0 : -1"
          :class="[
            '-mb-px inline-flex h-10 items-center border-b-2 text-sm whitespace-nowrap transition-colors',
            tab === item.value
              ? 'border-primary font-medium text-primary'
              : 'border-transparent text-muted-foreground hover:text-foreground',
          ]"
          @click="selectTab(item.value)"
          @keydown.left.prevent="focusSiblingTab($event, -1)"
          @keydown.right.prevent="focusSiblingTab($event, 1)"
        >
          {{ item.label }}
        </button>
      </div>

      <!-- 两个 Tab 共用页面持有的 sources / urls；切换 Tab 只切换视图，不重新统计。 -->
      <div :id="`citations-panel-${tab}`" role="tabpanel" :aria-labelledby="`citations-tab-${tab}`">
        <CitationSources v-if="tab === 'domains'" :sources="sources" />
        <CitationUrlTable v-else :sources="sources" :urls="urls" />
      </div>
    </template>
  </div>
</template>
