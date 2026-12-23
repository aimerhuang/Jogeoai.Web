<script setup lang="ts">
import { computed } from 'vue'
import ModelMark from '@/components/common/ModelMark.vue'
import SiteIcon from '@/components/common/SiteIcon.vue'
import { tagClass } from '@/components/common/tag'
import { cn } from '@/lib/utils'
import { safeHttpUrl } from '@/utils/answer'
import { formatNumber } from '@/utils/format'
import { resolveModelName } from '@/utils/modelName'
import { sourceCountText, splitSources, type SourceRow, type StudioGeneration } from '../logic'

/** 左栏「竞品高权重引用源」：已抓 X / 命中 Y；每条标题（失败显示原因，可点开原文）、域名、引擎、被引次数；联网搜索来源单独分组。 */
const props = defineProps<{ generation: StudioGeneration | null }>()

const groups = computed(() => splitSources(props.generation?.sources))
const sections = computed(() =>
  [
    { key: 'citation', title: '高频引用源', rows: groups.value.citations },
    { key: 'web_search', title: '联网搜索来源', rows: groups.value.webSearch },
  ].filter((section) => section.rows.length),
)
const href = (row: SourceRow) => safeHttpUrl(row.url)
const rowTitle = (row: SourceRow) => (row.failed ? `${row.title}：${row.url}` : row.title)
const engineNames = (row: SourceRow) =>
  row.engines.map((engine) => resolveModelName(engine)).join('、')
</script>

<template>
  <section aria-label="竞品高权重引用源">
    <header class="flex items-center justify-between gap-3 px-4 py-3">
      <h2 class="text-sm font-semibold">竞品高权重引用源</h2>
      <p class="text-xs text-muted-foreground tabular-nums">
        {{ generation ? sourceCountText(generation) : '—' }}
      </p>
    </header>
    <p v-if="generation && !sections.length" class="px-4 pb-4 text-xs text-muted-foreground">
      {{
        generation.status === 'pending' || generation.status === 'running'
          ? '引用源整理中…'
          : '没有可用的引用源'
      }}
    </p>
    <div v-for="section in sections" :key="section.key" class="px-4 pb-3">
      <p
        v-if="sections.length > 1 || section.key === 'web_search'"
        class="flex items-center justify-between gap-2 pb-1 text-xs text-muted-foreground"
      >
        {{ section.title }}
        <span class="tabular-nums">{{ section.rows.length }}</span>
      </p>
      <ul>
        <li v-for="row in section.rows" :key="row.id" class="flex items-start gap-2.5 py-2">
          <SiteIcon :domain="row.domain" class="mt-0.5 size-4 rounded-sm" />
          <div class="min-w-0 flex-1">
            <a
              v-if="href(row)"
              :href="href(row)!"
              target="_blank"
              rel="noopener noreferrer"
              :class="
                cn(
                  'block truncate text-sm leading-5 hover:underline',
                  row.failed && 'text-rose-700',
                )
              "
              :title="rowTitle(row)"
            >
              {{ row.title }}
            </a>
            <p
              v-else
              :class="cn('truncate text-sm leading-5', row.failed && 'text-rose-700')"
              :title="rowTitle(row)"
            >
              {{ row.title }}
            </p>
            <p
              class="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground"
            >
              <span class="max-w-36 truncate">{{ row.domain }}</span>
              <span
                v-if="row.engines.length"
                class="inline-flex items-center gap-0.5"
                role="img"
                :aria-label="`引用引擎：${engineNames(row)}`"
              >
                <ModelMark v-for="engine in row.engines" :key="engine" :engine="engine" size="sm" />
              </span>
              <span v-if="section.key === 'citation'" class="tabular-nums">
                被引 {{ formatNumber(row.citationCount) }} 次
              </span>
              <span v-if="row.isCompetitor" :class="tagClass()">竞品</span>
            </p>
          </div>
        </li>
      </ul>
    </div>
  </section>
</template>
