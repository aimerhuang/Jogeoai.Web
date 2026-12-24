<script setup lang="ts">
import { computed } from 'vue'
import { ExternalLink, Info, Loader2, RefreshCw } from 'lucide-vue-next'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { citationExternalUrl, citationPercentage } from '@/utils/citationDomains'
import { formatNumber } from '@/utils/format'
import { articleTitle, citationEmptyText } from '../logic'
import type { CitationSourcesInstance } from '../useCitationSources'
import type { CitationUrlsInstance } from '../useCitationUrls'
import CursorPager from '../components/CursorPager.vue'
import SiteIcon from '@/components/common/SiteIcon.vue'

/**
 * 引用来源页「引用文章」Tab：按页面持有的 summary 快照分页拉 /urls（顺序游标、已加载页可回看）。
 * summary 的加载/失败/重新统计由 sources 负责，本表只负责 URL 分页；两个实例在组件生命周期内不变。
 */
const props = defineProps<{ sources: CitationSourcesInstance; urls: CitationUrlsInstance }>()
const sources = props.sources,
  urls = props.urls
const { summary, summaryLoading, summaryError } = sources
const { currentPage, pageIndex, pages, limit, totalPages, filteredCount, hasNext, hasPrevious } =
  urls
const { loading, error } = urls

// 快照过期或不一致：域名侧与文章侧任一发现都需要整体重新统计。
const needsRefresh = computed(() => sources.requiresRefresh.value || urls.requiresRefresh.value)
</script>

<template>
  <section class="rounded-xl border bg-card" aria-labelledby="citation-urls-title">
    <header class="flex flex-wrap items-center gap-3 border-b px-5 py-4">
      <div class="flex items-center gap-1.5">
        <h2 id="citation-urls-title" class="text-sm font-semibold">文章来源</h2>
        <Tooltip>
          <TooltipTrigger as-child>
            <Info class="size-3.5 cursor-help text-muted-foreground" aria-hidden="true" />
          </TooltipTrigger>
          <TooltipContent class="max-w-72">
            所选时间与模型范围内，大模型回答引用的外部文章（规范化 URL），同一回答内同一 URL
            只计一次；占比按引用事件计算，与「引用域名」使用同一统计快照。
          </TooltipContent>
        </Tooltip>
      </div>
      <Button
        variant="ghost"
        size="icon-sm"
        class="ml-auto"
        aria-label="重新统计引用来源"
        :disabled="summaryLoading"
        @click="sources.reload"
      >
        <RefreshCw :class="{ 'animate-spin': summaryLoading }" />
      </Button>
    </header>

    <div v-if="summaryLoading && !summary" class="space-y-3 p-5">
      <Skeleton v-for="index in 6" :key="index" class="h-8 w-full" />
    </div>

    <div
      v-else-if="summaryError && !summary"
      class="px-5 py-10 text-center text-sm text-muted-foreground"
      role="alert"
    >
      <p>{{ summaryError }}</p>
      <Button variant="outline" size="sm" class="mt-3" @click="sources.reload">重新统计</Button>
    </div>

    <div v-else-if="summary" class="p-5">
      <p
        v-if="needsRefresh"
        class="mb-4 flex flex-wrap items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-700"
        role="status"
      >
        {{ error || summaryError || sources.domainsError.value || '来源快照已失效，请重新统计。' }}
        <button
          type="button"
          class="font-medium text-primary hover:underline"
          :disabled="summaryLoading"
          @click="sources.reload"
        >
          重新统计
        </button>
      </p>

      <!-- 窄屏横向滚动：固定列宽超出屏幕时不能把标题列压成 0 宽。 -->
      <div class="overflow-x-auto rounded-lg border">
        <table class="w-full min-w-[720px] table-fixed text-sm">
          <thead class="bg-muted/40 text-xs text-muted-foreground">
            <tr>
              <th scope="col" class="w-20 px-4 py-2.5 text-left font-medium">
                <Tooltip>
                  <TooltipTrigger as-child>
                    <span class="cursor-help underline decoration-dotted underline-offset-4"
                      >排名</span
                    >
                  </TooltipTrigger>
                  <TooltipContent>全部文章中的名次，按引用次数降序</TooltipContent>
                </Tooltip>
              </th>
              <th scope="col" class="px-4 py-2.5 text-left font-medium">文章标题</th>
              <th scope="col" class="w-56 px-4 py-2.5 text-left font-medium">来源域名</th>
              <th scope="col" class="w-36 px-4 py-2.5 text-right font-medium">引用次数</th>
            </tr>
          </thead>
          <tbody class="divide-y" :aria-busy="loading">
            <tr v-if="loading && !currentPage">
              <td colspan="4" class="px-4 py-8 text-center text-xs text-muted-foreground">
                <Loader2 class="mr-1 inline size-3 animate-spin" />正在加载文章…
              </td>
            </tr>
            <tr v-else-if="!currentPage && (error || needsRefresh)">
              <td colspan="4" class="px-4 py-8 text-center text-xs text-rose-700" role="alert">
                {{ error || '来源快照已失效，请重新统计。' }}
                <button
                  v-if="!needsRefresh"
                  type="button"
                  class="ml-2 text-primary hover:underline"
                  @click="urls.retry"
                >
                  重试
                </button>
              </td>
            </tr>
            <tr v-else-if="currentPage && !currentPage.items.length">
              <td colspan="4" class="px-4 py-8 text-center text-xs text-muted-foreground">
                {{ citationEmptyText(summary.metrics) }}
              </td>
            </tr>
            <tr
              v-for="row in currentPage?.items ?? []"
              :key="row.urlHash"
              class="hover:bg-muted/30"
            >
              <td class="px-4 py-2.5 font-medium tabular-nums">{{ row.rank }}</td>
              <td class="px-4 py-2.5">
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
              <td class="truncate px-4 py-2.5 text-muted-foreground" :title="row.domain">
                {{ row.domain }}
              </td>
              <td class="px-4 py-2.5 text-right tabular-nums">
                <span class="font-medium">{{ formatNumber(row.citationEvents) }}</span>
                <span class="ml-1 text-xs text-muted-foreground">{{
                  citationPercentage(row.eventShare)
                }}</span>
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      <footer
        v-if="currentPage"
        class="mt-3 flex flex-wrap items-center gap-3 text-xs text-muted-foreground"
      >
        <span class="tabular-nums">共 {{ formatNumber(filteredCount) }} 条</span>
        <span v-if="error && !needsRefresh" class="text-rose-700">
          {{ error }}
          <button type="button" class="ml-1 text-primary hover:underline" @click="urls.retry">
            重试
          </button>
        </span>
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
        <span class="sr-only">每页 {{ limit }} 条</span>
      </footer>
    </div>

    <p v-else class="px-5 py-10 text-center text-sm text-muted-foreground">
      请先在左侧选择一个品牌。
    </p>
  </section>
</template>
