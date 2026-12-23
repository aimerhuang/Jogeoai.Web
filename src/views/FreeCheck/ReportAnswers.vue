<script setup lang="ts">
import { ChevronDown, ExternalLink } from 'lucide-vue-next'
import ModelMark from '@/components/common/ModelMark.vue'
import type { Schema } from '@/types'
import { safeHttpUrl } from '@/utils/answer'
const props = defineProps<{
  prompts: string[]
  cells: Schema<'FreeCheckCell'>[]
  unlocked: boolean
  brand: string
  competitor: string
}>()
function cellsFor(index: number) {
  return props.cells.filter((cell) => Number(cell.promptIndex) === index)
}
function mention(value: boolean | null) {
  return value === true ? '提及' : value === false ? '未提及' : '暂无分析'
}
/**
 * brandRank 只是本品牌与竞品在同一条回答里的先后（1 在前、2 在后），不是回答推荐清单里的名次，
 * 所以只在两者都被提及时说明先后。
 */
function order(cell: Schema<'FreeCheckCell'>) {
  if (cell.brandMentioned !== true || cell.competitorMentioned !== true) return null
  const rank = cell.brandRank == null ? null : Number(cell.brandRank)
  return rank === 1 ? '先于竞品被提及' : rank === 2 ? '晚于竞品被提及' : null
}
</script>

<template>
  <section aria-labelledby="report-answers" class="space-y-4">
    <h2 id="report-answers" class="text-xl font-semibold">逐题查看平台回答</h2>
    <article
      v-for="(prompt, index) in prompts"
      :key="prompt"
      class="overflow-hidden rounded-xl border bg-card"
    >
      <header class="flex items-start gap-3 border-b bg-muted/60 px-4 py-4 sm:px-6">
        <span
          class="shrink-0 rounded-sm border bg-card px-2 py-0.5 text-xs text-muted-foreground"
          >{{ index < 2 ? '品类提问' : '对比提问' }}</span
        >
        <h3 class="min-w-0 break-words text-base font-semibold">{{ prompt }}</h3>
      </header>
      <div class="divide-y">
        <div v-for="cell in cellsFor(index)" :key="cell.engine" class="px-4 py-4 sm:px-6">
          <div class="flex flex-wrap items-center gap-x-5 gap-y-2 text-sm">
            <div class="flex min-w-24 items-center gap-2 font-semibold">
              <ModelMark :engine="cell.engine" />{{ cell.displayName }}
            </div>
            <template v-if="cell.status === 'done'">
              <span class="min-w-0 break-all"
                ><span class="text-muted-foreground">{{ brand }}</span> ·
                {{ mention(cell.brandMentioned) }}</span
              >
              <span class="min-w-0 break-all"
                ><span class="text-muted-foreground">{{ competitor }}</span> ·
                {{ mention(cell.competitorMentioned) }}</span
              >
              <span v-if="order(cell)" class="text-primary">{{ order(cell) }}</span>
              <span class="tabular-nums text-muted-foreground">{{
                cell.citationCount == null ? '引用数未知' : `${cell.citationCount} 条引用`
              }}</span>
            </template>
            <span v-else class="text-muted-foreground">{{
              cell.status === 'no_answer' ? '无回答' : '未采集'
            }}</span>
          </div>
          <p
            v-if="cell.summary"
            class="mt-2 break-words text-sm leading-relaxed text-muted-foreground"
          >
            {{ cell.summary }}
          </p>
          <details v-if="unlocked && cell.status === 'done'" class="group mt-3 text-sm">
            <summary
              class="inline-flex cursor-pointer list-none items-center gap-1.5 font-medium text-primary focus-visible:outline-ring"
            >
              回答全文与引用<ChevronDown class="size-4 group-open:rotate-180" />
            </summary>
            <p
              class="mt-3 max-h-96 overflow-y-auto whitespace-pre-wrap break-words rounded-lg bg-muted p-4 leading-relaxed"
            >
              {{ cell.answer }}
            </p>
            <ul
              v-if="cell.citations?.length || cell.sourcesWithoutUrl?.length"
              class="mt-3 space-y-2 break-all"
            >
              <li v-for="(citation, i) in cell.citations" :key="`url-${i}`">
                <a
                  v-if="safeHttpUrl(citation.url)"
                  :href="safeHttpUrl(citation.url)!"
                  target="_blank"
                  rel="noopener noreferrer"
                  referrerpolicy="no-referrer"
                  class="inline-flex max-w-full items-start gap-1.5 text-primary hover:underline"
                  ><ExternalLink class="mt-0.5 size-4 shrink-0" />{{
                    citation.title || citation.domain || citation.url
                  }}</a
                >
                <span v-else>{{ citation.title || citation.domain || '未提供可用链接' }}</span>
              </li>
              <li
                v-for="(source, i) in cell.sourcesWithoutUrl"
                :key="`text-${i}`"
                class="text-muted-foreground"
              >
                {{ source.title || source.site || '未命名来源' }} · 无链接
              </li>
            </ul>
          </details>
        </div>
      </div>
    </article>
  </section>
</template>
