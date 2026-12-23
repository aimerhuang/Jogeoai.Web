<script setup lang="ts">
import { computed, ref } from 'vue'
import { ChevronDown, Globe, Search } from 'lucide-vue-next'
import SiteIcon from '@/components/common/SiteIcon.vue'
import type { Schema } from '@/types'
import { safeHttpUrl } from '@/utils/answer'
import {
  citationDomain,
  citationTitle,
  displaySearchQueries,
  searchQueryLabel,
  sourceCountLabel,
} from '../logic'

type Citation = Schema<'AnalysisCitationView'>

const props = defineProps<{
  queries: string[]
  queryAvailability: string
  citations: Citation[]
  app?: Schema<'AppAnswerView'> | null
  webTotal?: number | string | null
  /** 非 App 回答的来源可用状态（resultQuality.citations.availability）。 */
  citationAvailability?: string | null
  unlinked?: Schema<'AppSourceWithoutUrlView'>[] | null
}>()

const open = ref(false)
const terms = computed(() => displaySearchQueries(props.queries))
// 没有采集到搜索词状态时为 null：摘要和展开区都不出现搜索词一栏。
const queryLabel = computed(() => searchQueryLabel(props.queryAvailability, terms.value.length))
const showQueries = computed(() => props.queryAvailability === 'available' && terms.value.length > 0)
const rows = computed(() => [
  ...props.citations.map((citation) => ({
    title: citationTitle(citation),
    domain: citationDomain(citation),
    href: safeHttpUrl(citation.url),
    label: citationDomain(citation),
  })),
  ...(props.unlinked ?? []).map((source) => ({
    title: source.title || source.site || '未提供标题',
    domain: '',
    href: null,
    label: [source.title && source.site !== source.title ? source.site : null, source.list, '无链接'].filter(Boolean).join(' · '),
  })),
])
const sourceLabel = computed(() => sourceCountLabel(props.app, rows.value.length, props.webTotal, props.citationAvailability))
const summary = computed(() => [queryLabel.value, sourceLabel.value].filter(Boolean).join(' · '))
</script>

<template>
  <div class="border-b">
    <button
      type="button"
      class="flex w-full items-center gap-2 px-4 py-2.5 text-left text-sm text-foreground/80 hover:text-foreground"
      :aria-expanded="open"
      @click="open = !open"
    >
      <Search class="size-3.5 text-muted-foreground" aria-hidden="true" />
      <span class="tabular-nums">{{ summary }}</span>
      <ChevronDown
        class="ml-auto size-4 text-muted-foreground transition-transform"
        :class="{ 'rotate-180': open }"
        aria-hidden="true"
      />
    </button>

    <div v-if="open" class="space-y-3 px-4 pb-3">
      <div v-if="queryLabel">
        <p class="mb-1.5 text-xs text-muted-foreground">搜索词</p>
        <ul v-if="showQueries" class="flex flex-wrap gap-1.5" aria-label="搜索词">
          <li
            v-for="(query, index) in terms"
            :key="index"
            class="rounded-md bg-primary-soft px-2 py-0.5 text-xs text-primary"
          >
            “{{ query }}”
          </li>
        </ul>
        <p v-else class="text-xs text-muted-foreground">{{ queryLabel }}</p>
      </div>
      <div>
        <p class="mb-1.5 text-xs text-muted-foreground">参考资料</p>
        <p v-if="!rows.length" class="text-xs text-muted-foreground">{{ sourceLabel }}</p>
        <p
          v-if="rows.length && webTotal != null && Number(webTotal) > rows.length"
          class="mb-2 text-xs text-muted-foreground"
        >
          模型共引用 {{ webTotal }} 条来源，以下是已取得的 {{ rows.length }} 条。
        </p>
        <p v-if="app?.sourcesWithoutUrlTruncated" class="mb-2 text-xs text-muted-foreground">
          来源较多，此处保留了 {{ rows.length }} 条，原始记录共 {{ app.citationsTotal }} 条。
        </p>
        <p v-if="app?.citationsPartial" class="mb-2 text-xs text-muted-foreground">部分来源读取失败，以下为已取得的资料。</p>
        <ol v-if="rows.length" class="max-h-[340px] divide-y overflow-auto rounded-md border bg-card">
          <li v-for="(row, index) in rows" :key="index">
            <!-- 不安全的链接（非 http(s)）只显示文字，不生成 href。 -->
            <component
              :is="row.href ? 'a' : 'div'"
              v-bind="
                row.href ? { href: row.href, target: '_blank', rel: 'noopener noreferrer' } : {}
              "
              class="flex items-start gap-2.5 px-3 py-2"
              :class="row.href ? 'hover:bg-muted/60' : ''"
            >
              <span
                class="mt-0.5 inline-flex size-5 shrink-0 items-center justify-center rounded-full bg-muted text-xs text-muted-foreground tabular-nums"
              >
                {{ index + 1 }}
              </span>
              <span class="min-w-0 flex-1">
                <span class="line-clamp-1 text-sm text-foreground">{{ row.title }}</span>
                <span class="mt-0.5 flex items-center gap-1 text-xs text-muted-foreground">
                  <SiteIcon v-if="row.domain" :domain="row.domain" class="size-4 text-[9px]" />
                  <Globe v-else class="size-3 shrink-0" aria-hidden="true" />
                  <span class="truncate">{{ row.label || '未知来源' }}</span>
                </span>
              </span>
            </component>
          </li>
        </ol>
      </div>
    </div>
  </div>
</template>
