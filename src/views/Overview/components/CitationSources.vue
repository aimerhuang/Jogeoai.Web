<script setup lang="ts">
import { computed, defineAsyncComponent, ref, watch } from 'vue'
import { ExternalLink, Info, Loader2, RefreshCw, Search, X } from 'lucide-vue-next'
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
import { usePageScope } from '@/composables/usePageScope'
import { useBrandStore } from '@/stores/brand'
import {
  citationPercentage,
  citationSiteUrl as siteUrl,
  websiteCategories,
  websiteCategoryColor,
  type WebsiteCategory,
} from '@/utils/citationDomains'
import { formatNumber } from '@/utils/format'
import { rankChange } from '../logic'
import type { CitationSourcesInstance } from '../useCitationSources'
import { useDomainDrawer } from '../useDomainDrawer'
import CursorPager from './CursorPager.vue'
import CitationCategoryBadge from './CitationCategoryBadge.vue'
import DomainDetailSheet from './DomainDetailSheet.vue'
import RankBadge from './RankBadge.vue'
import SiteIcon from '@/components/common/SiteIcon.vue'

const CitationDonut = defineAsyncComponent(() => import('./CitationDonut.vue'))
const ALL = '__all__'
/**
 * 引用来源页「引用域名」Tab。数据实例由页面持有并与「引用文章」Tab 共用同一 summary 快照，
 * 切换 Tab 不重新统计；实例在组件生命周期内不变（团队/品牌切换时整页重建）。
 */
const props = defineProps<{ sources: CitationSourcesInstance }>()

const brand = useBrandStore()
const scope = usePageScope()
const sources = props.sources
const {
  filters,
  searchDraft,
  summary,
  categories,
  currentPage,
  pageIndex,
  pages,
  pageSize,
  totalPages,
  filteredCount,
  hasNext,
  hasPrevious,
  summaryLoading,
  domainsLoading,
  summaryError,
  domainsError,
  requiresRefresh,
  hasTableFilters,
} = sources

const donut = ref<InstanceType<typeof CitationDonut>>()
const total = computed(() => Number(summary.value?.metrics.citationEvents ?? 0))
const eligible = computed(() => Number(summary.value?.metrics.eligibleAnswers ?? 0))
// 图例按占比降序展示；颜色跟随类别本身，不随名次变化。
const legend = computed(() =>
  categories.value.filter((item) => item.count > 0).sort((a, b) => b.count - a.count),
)
const categoryModel = computed({
  get: () => filters.value.websiteCategory || ALL,
  set: (value: string) =>
    sources.applyFilters({ websiteCategory: value === ALL ? '' : (value as WebsiteCategory) }),
})
function coverageWidth(ratio: { value: null | number | string } | undefined): number {
  const value = Number(ratio?.value)
  return Number.isFinite(value) && value > 0 ? Math.max(2, Math.round(value * 100)) : 0
}
const configurationOutdated = computed(() =>
  Boolean(
    summary.value &&
    (summary.value.meta.configurationOutdated ||
      Number(brand.currentBrand?.subjectConfigVersion) >
        Number(summary.value.meta.subjectConfigVersion)),
  ),
)
watch(
  () => filters.value.websiteCategory,
  () => donut.value?.highlight(),
)
// 域名详情抽屉：沿用页面共享的 summary 快照；带 ?domain= 进入（分享链接）时 summary 就绪后自动打开。
const drawer = useDomainDrawer({ ready: () => !!summary.value })
const loadedDomains = computed(() =>
  pages.value.flatMap((page) => page.items.map((row) => row.domain)),
)
</script>

<template>
  <section class="rounded-xl border bg-card" aria-labelledby="citation-sources-title">
    <header class="flex flex-wrap items-center gap-3 border-b px-5 py-4">
      <div class="flex items-center gap-1.5">
        <h2 id="citation-sources-title" class="text-sm font-semibold">域名来源</h2>
        <Tooltip>
          <TooltipTrigger as-child>
            <Info class="size-3.5 cursor-help text-muted-foreground" aria-hidden="true" />
          </TooltipTrigger>
          <TooltipContent class="max-w-72">
            所选时间与模型范围内，大模型回答引用的外部域名。占比按引用事件计算；覆盖率 =
            引用该域名的合格回答数 / 全部合格回答数，不同域名可覆盖同一回答，因此不相加。
          </TooltipContent>
        </Tooltip>
      </div>
      <div class="ml-auto flex flex-wrap items-center gap-2">
        <label
          class="flex h-8 w-48 items-center gap-1.5 rounded-lg border bg-card px-2.5 text-xs focus-within:border-primary/40"
        >
          <Search class="size-3.5 text-muted-foreground" />
          <input
            v-model="searchDraft"
            type="search"
            placeholder="搜索域名"
            class="w-full bg-transparent outline-none placeholder:text-muted-foreground"
            aria-label="搜索域名"
            :disabled="requiresRefresh || !summary"
            @keydown.enter.prevent="sources.applyFilters({ q: searchDraft })"
          />
          <button
            v-if="filters.q"
            type="button"
            class="text-muted-foreground hover:text-foreground"
            aria-label="清除域名搜索"
            @click="sources.applyFilters({ q: '' })"
          >
            <X class="size-3.5" />
          </button>
        </label>
        <Select v-model="categoryModel" :disabled="requiresRefresh || !summary">
          <SelectTrigger class="h-8 w-40 text-xs" aria-label="筛选网站类别">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem :value="ALL">所有类别</SelectItem>
            <SelectItem v-for="item in websiteCategories" :key="item.value" :value="item.value">
              <span class="inline-flex items-center gap-2">
                <i
                  class="size-2 rounded-full"
                  :style="{ backgroundColor: item.color }"
                  aria-hidden="true"
                />
                {{ item.label }}
              </span>
            </SelectItem>
          </SelectContent>
        </Select>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="刷新域名来源"
          :disabled="summaryLoading"
          @click="sources.reload"
        >
          <RefreshCw :class="{ 'animate-spin': summaryLoading }" />
        </Button>
      </div>
    </header>

    <div v-if="summaryLoading && !summary" class="grid grid-cols-1 gap-6 p-5 lg:grid-cols-[260px_1fr]">
      <div class="space-y-4">
        <Skeleton class="mx-auto size-48 rounded-full" />
        <Skeleton class="h-40 w-full" />
      </div>
      <Skeleton class="h-80 w-full" />
    </div>

    <div
      v-else-if="summaryError && !summary"
      class="px-5 py-10 text-center text-sm text-muted-foreground"
      role="alert"
    >
      <p>{{ summaryError }}</p>
      <Button variant="outline" size="sm" class="mt-3" @click="sources.reload">重新统计</Button>
    </div>

    <template v-else-if="summary">
      <p
        v-if="requiresRefresh || configurationOutdated"
        class="mx-5 mt-4 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-700"
        role="status"
      >
        <template v-if="requiresRefresh">
          {{ summaryError || domainsError || '来源快照已失效，请刷新域名来源。' }}
        </template>
        <template v-else>品牌配置已变化，当前结果仍使用旧配置；新分析发布后刷新即可更新。</template>
      </p>

      <div class="grid grid-cols-1 gap-6 p-5 lg:grid-cols-[260px_1fr]">
        <!-- 左：类别分布 -->
        <aside class="min-w-0">
          <CitationDonut
            ref="donut"
            :slices="categories"
            :total="total"
            :selected="filters.websiteCategory"
            :disabled="requiresRefresh"
            @select="
              (value) => sources.applyFilters({ websiteCategory: value as WebsiteCategory | '' })
            "
          />
          <ul v-if="legend.length" class="mt-4 space-y-0.5" aria-label="网站类别引用占比">
            <li v-for="item in legend" :key="item.value">
              <button
                type="button"
                class="flex w-full items-center gap-2.5 rounded-md px-2 py-1.5 text-left text-sm transition-colors hover:bg-muted"
                :class="
                  filters.websiteCategory === item.value &&
                  'bg-primary-soft/60 ring-1 ring-primary/30'
                "
                :aria-pressed="filters.websiteCategory === item.value"
                :disabled="requiresRefresh"
                @click="
                  sources.applyFilters({
                    websiteCategory: filters.websiteCategory === item.value ? '' : item.value,
                  })
                "
                @mouseenter="donut?.highlight(item.label)"
                @mouseleave="donut?.highlight()"
                @focus="donut?.highlight(item.label)"
                @blur="donut?.highlight()"
              >
                <i
                  class="size-2.5 shrink-0 rounded-sm"
                  :style="{ backgroundColor: item.color }"
                  aria-hidden="true"
                />
                <span class="min-w-0 flex-1 truncate">{{ item.label }}</span>
                <span class="font-medium tabular-nums">{{ citationPercentage(item.ratio) }}</span>
              </button>
            </li>
          </ul>
          <p v-else class="mt-4 text-center text-xs text-muted-foreground">
            {{ eligible === 0 ? '所选范围内没有合格回答' : '合格回答中没有外部引用' }}
          </p>
        </aside>

        <!-- 右：域名表 -->
        <div class="min-w-0">
          <!-- 窄屏横向滚动：固定列宽超出屏幕时不能把域名列压成 0 宽。 -->
          <div class="overflow-x-auto rounded-lg border">
            <table class="w-full min-w-[680px] text-sm">
              <thead class="bg-muted/40 text-xs text-muted-foreground">
                <tr>
                  <th scope="col" class="w-24 px-4 py-2.5 text-left font-medium">
                    <Tooltip>
                      <TooltipTrigger as-child>
                        <span class="cursor-help underline decoration-dotted underline-offset-4"
                          >排名</span
                        >
                      </TooltipTrigger>
                      <TooltipContent class="max-w-64">
                        全部域名中的名次，搜索或按类别筛选后不重新编号；徽标为与上一等长周期相比的名次变化。
                      </TooltipContent>
                    </Tooltip>
                  </th>
                  <th scope="col" class="px-4 py-2.5 text-left font-medium">域名</th>
                  <th scope="col" class="w-36 px-4 py-2.5 text-left font-medium">类别</th>
                  <th scope="col" class="w-24 px-4 py-2.5 text-right font-medium">引用次数</th>
                  <th scope="col" class="w-44 px-4 py-2.5 text-left font-medium">
                    <Tooltip>
                      <TooltipTrigger as-child>
                        <span class="cursor-help underline decoration-dotted underline-offset-4"
                          >覆盖率</span
                        >
                      </TooltipTrigger>
                      <TooltipContent>引用该域名的合格回答占全部合格回答的比例</TooltipContent>
                    </Tooltip>
                  </th>
                </tr>
              </thead>
              <tbody class="divide-y" :aria-busy="domainsLoading">
                <tr v-if="domainsLoading && !currentPage">
                  <td colspan="5" class="px-4 py-8 text-center text-xs text-muted-foreground">
                    <Loader2 class="mr-1 inline size-3 animate-spin" />正在加载域名…
                  </td>
                </tr>
                <tr v-else-if="domainsError && !currentPage">
                  <td colspan="5" class="px-4 py-8 text-center text-xs text-rose-700">
                    {{ domainsError }}
                    <button
                      v-if="!requiresRefresh"
                      type="button"
                      class="ml-2 text-primary hover:underline"
                      @click="sources.retryDomains"
                    >
                      重试
                    </button>
                  </td>
                </tr>
                <tr v-else-if="currentPage && !currentPage.items.length">
                  <td colspan="5" class="px-4 py-8 text-center text-xs text-muted-foreground">
                    {{
                      hasTableFilters ? '没有匹配筛选条件的域名。' : '当前范围内没有外部引用域名。'
                    }}
                    <button
                      v-if="hasTableFilters"
                      type="button"
                      class="ml-2 text-primary hover:underline"
                      @click="sources.resetFilters"
                    >
                      清除筛选
                    </button>
                  </td>
                </tr>
                <tr
                  v-for="row in currentPage?.items ?? []"
                  :key="row.domain"
                  class="hover:bg-muted/30"
                >
                  <td class="px-4 py-2.5">
                    <div class="flex items-center gap-1.5">
                      <span class="w-6 font-medium tabular-nums">{{ row.rank }}</span>
                      <RankBadge
                        :change="rankChange(row.rank, row.previousRank, 'previousRank' in row)"
                      />
                    </div>
                  </td>
                  <td class="max-w-0 px-4 py-2.5">
                    <div class="flex items-center gap-2.5">
                      <SiteIcon :domain="row.domain" />
                      <button
                        type="button"
                        class="min-w-0 truncate text-left hover:text-primary"
                        :title="`查看 ${row.domain} 的引用详情`"
                        @click="drawer.show(row.domain)"
                      >
                        {{ row.domain }}
                      </button>
                      <a
                        v-if="siteUrl(row.domain)"
                        :href="siteUrl(row.domain)!"
                        target="_blank"
                        rel="noopener noreferrer"
                        class="shrink-0 text-muted-foreground hover:text-primary"
                        :title="row.domain"
                        :aria-label="`在新窗口打开 ${row.domain}`"
                      >
                        <ExternalLink class="size-3" aria-hidden="true" />
                      </a>
                      <span
                        v-if="row.ownership === 'owned'"
                        class="shrink-0 rounded-sm bg-primary-soft px-1.5 py-px text-xs font-medium text-primary"
                        title="已确认为本品牌自有域名"
                      >
                        自有
                      </span>
                    </div>
                  </td>
                  <td class="px-4 py-2.5">
                    <CitationCategoryBadge
                      :category="row.websiteCategory"
                      :basis="row.categoryBasis?.description"
                    />
                  </td>
                  <td class="px-4 py-2.5 text-right tabular-nums">
                    <span class="font-medium">{{ formatNumber(row.citationEvents) }}</span>
                    <span class="ml-1 text-xs text-muted-foreground">{{
                      citationPercentage(row.eventShare)
                    }}</span>
                  </td>
                  <td class="px-4 py-2.5">
                    <div class="flex items-center gap-2">
                      <span class="h-1.5 flex-1 overflow-hidden rounded-full bg-muted">
                        <span
                          class="block h-full rounded-full"
                          :style="{
                            width: `${coverageWidth(row.answerCoverage)}%`,
                            backgroundColor: websiteCategoryColor(row.websiteCategory),
                          }"
                        />
                      </span>
                      <span class="w-12 text-right font-medium tabular-nums">{{
                        citationPercentage(row.answerCoverage)
                      }}</span>
                    </div>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>

          <footer
            v-if="currentPage"
            class="mt-3 flex flex-wrap items-center gap-3 text-xs text-muted-foreground"
          >
            <span class="tabular-nums">
              {{ hasTableFilters ? '筛选结果' : '共' }} {{ formatNumber(filteredCount) }} 个域名
              <template v-if="summary.metrics.distinctDomains != null && hasTableFilters">
                · 全部 {{ formatNumber(summary.metrics.distinctDomains) }} 个
              </template>
            </span>
            <span v-if="domainsError" class="text-rose-700">{{ domainsError }}</span>
            <CursorPager
              label="域名分页"
              :total-pages="totalPages"
              :page-index="pageIndex"
              :loaded-pages="pages.length"
              :has-previous="hasPrevious"
              :has-next="hasNext"
              :loading="domainsLoading"
              :next-disabled="requiresRefresh"
              @previous="sources.previousPage"
              @next="sources.nextPage"
              @go="sources.goToPage"
            />
            <span class="sr-only">每页 {{ pageSize }} 个</span>
          </footer>
        </div>
      </div>
    </template>

    <p v-else class="px-5 py-10 text-center text-sm text-muted-foreground">
      请先在左侧选择一个品牌。
    </p>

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
  </section>
</template>
