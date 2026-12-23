<script setup lang="ts">
import { computed } from 'vue'
import { ExternalLink } from 'lucide-vue-next'
import { usePageScope } from '@/composables/usePageScope'
import { useBrandStore } from '@/stores/brand'
import { citationExternalUrl, citationSiteUrl } from '@/utils/citationDomains'
import { formatNumber } from '@/utils/format'
import {
  articleTitle,
  buildWindow,
  citationEmptyText,
  citationsLinkQuery,
  rankChange,
  toNumber,
  type CitationTab,
  type Preset,
  type RankingCardState,
} from '../logic'
import { useCitationSources } from '../useCitationSources'
import { useCitationUrls } from '../useCitationUrls'
import { useDomainDrawer } from '../useDomainDrawer'
import CitationCategoryBadge from './CitationCategoryBadge.vue'
import DomainDetailSheet from './DomainDetailSheet.vue'
import RankBadge from './RankBadge.vue'
import RankingCard from './RankingCard.vue'
import SiteIcon from '@/components/common/SiteIcon.vue'

const TOP = 5
const props = defineProps<{ preset: Preset; engines: string[] }>()

const brand = useBrandStore()
// 团队/品牌切换时 AppShell 整页重建；这里只在 setup 读取一次上下文，避免旧实例在同一批次按新品牌先发一轮统计。
const scope = usePageScope()
// 一次 summary 冻结快照：域名 Top5 取 /domains 第一页，文章 Top5 用同一 snapshotToken 拉 /urls，
// 两个「共 N 条」都取自这次 summary 的 metrics，保证四个数字口径一致。
const sources = useCitationSources({
  contextKey: scope.contextKey,
  siteId: () => scope.siteId,
  // 与概览 KPI 同一预设；每次重新计算窗口避免沿用旧的“现在”。
  window: () => buildWindow(props.preset, brand.currentBrand?.timeZone),
  engines: () => props.engines,
  pageSize: TOP,
})
const urls = useCitationUrls({
  summary: () => sources.summary.value,
  siteId: () => scope.siteId,
  limit: TOP,
})
const { summary, summaryLoading, summaryError, requiresRefresh } = sources
// 域名详情抽屉：沿用同一 summary 快照；带 ?domain= 进入（分享链接）时 summary 就绪后自动打开。
const drawer = useDomainDrawer({ ready: () => !!summary.value })
const loadedDomains = computed(() =>
  sources.pages.value.flatMap((page) => page.items.map((row) => row.domain)),
)

const STALE = '来源快照已失效，请重新统计。'
interface Card {
  state: RankingCardState
  message: string
  retryLabel: string
  retry: () => void
}
const loading: Card = { state: 'loading', message: '', retryLabel: '', retry: () => {} }
const emptyText = computed(() => citationEmptyText(summary.value?.metrics))

/** summary 未就绪时两张卡共享的状态；就绪后返回 null，由各自的分页状态决定。 */
const summaryCard = computed<Card | null>(() => {
  if (summary.value) return null
  if (summaryError.value && !summaryLoading.value)
    return {
      state: 'error',
      message: summaryError.value,
      retryLabel: '重新统计',
      retry: () => void sources.reload(),
    }
  return loading
})
function pageCard(options: {
  hasPage: boolean
  empty: boolean
  error: string
  needsRefresh: boolean
  retry: () => void
}): Card {
  if (options.hasPage)
    return options.empty
      ? { state: 'empty', message: emptyText.value, retryLabel: '', retry: () => {} }
      : { state: 'ready', message: '', retryLabel: '', retry: () => {} }
  if (options.needsRefresh)
    return {
      state: 'error',
      message: options.error || summaryError.value || STALE,
      retryLabel: '重新统计',
      retry: () => void sources.reload(),
    }
  if (options.error)
    return { state: 'error', message: options.error, retryLabel: '重试', retry: options.retry }
  return loading
}
const domainCard = computed<Card>(
  () =>
    summaryCard.value ??
    pageCard({
      hasPage: !!sources.currentPage.value,
      empty: !sources.currentPage.value?.items.length,
      error: sources.domainsError.value,
      needsRefresh: requiresRefresh.value,
      retry: sources.retryDomains,
    }),
)
const urlCard = computed<Card>(
  () =>
    summaryCard.value ??
    pageCard({
      hasPage: !!urls.currentPage.value,
      empty: !urls.currentPage.value?.items.length,
      error: urls.error.value,
      needsRefresh: requiresRefresh.value || urls.requiresRefresh.value,
      retry: urls.retry,
    }),
)

const domainRows = computed(() => (sources.currentPage.value?.items ?? []).slice(0, TOP))
const urlRows = computed(() => (urls.currentPage.value?.items ?? []).slice(0, TOP))
const domainTotal = computed(() =>
  summary.value ? toNumber(summary.value.metrics.distinctDomains) : null,
)
const urlTotal = computed(() =>
  summary.value ? toNumber(summary.value.metrics.distinctUrls) : null,
)
// 跳转引用来源页并继承预设与模型筛选，不传快照（该页重新统计）。
const moreLink = (tab: CitationTab) => ({
  name: 'OverviewCitations',
  query: citationsLinkQuery(tab, { preset: props.preset, engines: props.engines }),
})
</script>

<template>
  <div class="grid grid-cols-1 gap-4 lg:grid-cols-2">
    <RankingCard
      title="引用域名排行榜"
      hint="所选时间与模型范围内被引用最多的外部域名，按引用事件计数；名次变化与上一等长周期（相同模型范围）比较，「新」表示上期未出现。"
      :columns="['排名', '域名', '引用次数']"
      :state="domainCard.state"
      :message="domainCard.message"
      :retry-label="domainCard.retryLabel"
      :total="domainTotal"
      :more-to="moreLink('domains')"
      @retry="domainCard.retry()"
    >
      <tr v-for="row in domainRows" :key="row.domain" class="hover:bg-muted/30">
        <td class="px-4 py-3">
          <div class="flex items-center gap-1.5">
            <span class="w-4 font-medium tabular-nums">{{ row.rank }}</span>
            <RankBadge :change="rankChange(row.rank, row.previousRank, 'previousRank' in row)" />
          </div>
        </td>
        <td class="px-4 py-3">
          <div class="flex min-w-0 items-center gap-2">
            <SiteIcon :domain="row.domain" />
            <button
              type="button"
              class="min-w-0 truncate text-left hover:text-primary"
              :title="`查看 ${row.domain} 的引用详情`"
              @click="drawer.show(row.domain)"
            >
              {{ row.domain }}
            </button>
            <CitationCategoryBadge
              :category="row.websiteCategory"
              :basis="row.categoryBasis?.description"
              compact
            />
            <a
              v-if="citationSiteUrl(row.domain)"
              :href="citationSiteUrl(row.domain)!"
              target="_blank"
              rel="noopener noreferrer"
              class="shrink-0 text-muted-foreground hover:text-primary"
              :title="row.domain"
              :aria-label="`在新窗口打开 ${row.domain}`"
            >
              <ExternalLink class="size-3.5" aria-hidden="true" />
            </a>
          </div>
        </td>
        <td class="px-4 py-3 text-right font-medium tabular-nums">
          {{ formatNumber(row.citationEvents) }}
        </td>
      </tr>
    </RankingCard>

    <RankingCard
      title="引用文章排行榜"
      hint="所选时间与模型范围内被引用最多的外部文章（规范化 URL），同一回答内同一 URL 只计一次；与域名榜使用同一统计快照。"
      :columns="['排名', '文章标题', '引用次数']"
      :state="urlCard.state"
      :message="urlCard.message"
      :retry-label="urlCard.retryLabel"
      :total="urlTotal"
      :more-to="moreLink('articles')"
      @retry="urlCard.retry()"
    >
      <tr v-for="row in urlRows" :key="row.urlHash" class="hover:bg-muted/30">
        <td class="px-4 py-3 font-medium tabular-nums">{{ row.rank }}</td>
        <td class="px-4 py-3">
          <div class="flex min-w-0 items-center gap-2">
            <SiteIcon :domain="row.domain" />
            <span class="min-w-0 flex-1 truncate" :title="articleTitle(row).hint">
              {{ articleTitle(row).label }}
            </span>
            <a
              v-if="citationExternalUrl(row.url)"
              :href="citationExternalUrl(row.url)!"
              target="_blank"
              rel="noopener noreferrer"
              class="shrink-0 text-muted-foreground hover:text-primary"
              :title="row.url"
              :aria-label="`在新窗口打开原文：${articleTitle(row).label}`"
            >
              <ExternalLink class="size-3.5" aria-hidden="true" />
            </a>
          </div>
        </td>
        <td class="px-4 py-3 text-right font-medium tabular-nums">
          {{ formatNumber(row.citationEvents) }}
        </td>
      </tr>
    </RankingCard>

    <DomainDetailSheet
      :open="drawer.open.value"
      :domain="drawer.domain.value"
      :domains="loadedDomains"
      :summary="summary"
      :site-id="scope.siteId"
      @update:open="drawer.setOpen"
      @update:domain="drawer.show"
      @refresh="sources.reload()"
    />
  </div>
</template>
