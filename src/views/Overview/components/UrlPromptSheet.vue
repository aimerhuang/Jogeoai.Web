<script setup lang="ts">
import type { CollectionScope } from '@/utils/collectionScope'

import { computed, watch } from 'vue'
import { ExternalLink, Loader2 } from 'lucide-vue-next'
import type { CitationUrl } from '@/api/citationDomains'
import ModelMark from '@/components/common/ModelMark.vue'
import { Button } from '@/components/ui/button'
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet'
import { Skeleton } from '@/components/ui/skeleton'
import { citationExternalUrl } from '@/utils/citationDomains'
import { resolveModelName } from '@/utils/modelName'
import { articleTitle } from '../logic'
import {
  citationTimesLabel,
  groupPromptCountLabel,
  promptBreakdownSummary,
  promptGroupLabel,
} from '../domainDetail'
import { useUrlPrompts } from '../useUrlPrompts'

/**
 * 文章「数据详情」二级面板（叠在域名详情抽屉之上）：同一快照、同一平台芯片下，
 * 按提问分组列出引用该文章的监测问题与次数。关闭或切换行时取消在途请求并丢弃迟到响应；
 * 快照失效时提示「数据已更新，请刷新」并请抽屉整体刷新。
 */
const props = defineProps<{
  open: boolean
  siteId: string
  /** 文章排行当前快照。 */
  collectionScope?: CollectionScope
  snapshotToken: string
  /** 抽屉选中的平台芯片；空串为全部平台。 */
  engine: string
  row: CitationUrl | null
}>()
const emit = defineEmits<{
  'update:open': [value: boolean]
  /** 快照失效：manual=false 为自动请求（父组件限频），true 为用户点击「刷新」。 */
  refresh: [manual: boolean]
}>()

const prompts = useUrlPrompts({
  siteId: () => props.siteId,
  snapshotToken: () => props.snapshotToken,
  collectionScope: () => props.collectionScope,
  urlHash: () => (props.open && props.row ? props.row.urlHash : ''),
  engine: () => props.engine,
})
const data = prompts.data

const title = computed(() => (props.row ? articleTitle(props.row) : null))
const href = computed(() => (props.row ? citationExternalUrl(props.row.url) : null))
const groups = computed(() => data.value?.groups ?? [])

watch(prompts.requiresRefresh, (value) => {
  if (value && props.open) emit('refresh', false)
})
</script>

<template>
  <Sheet :open="open" @update:open="emit('update:open', $event)">
    <SheetContent class="w-full gap-0 data-[side=right]:w-full data-[side=right]:sm:max-w-xl">
      <SheetHeader class="gap-1.5 border-b pr-12">
        <p class="text-xs text-muted-foreground">
          排名 <span class="tabular-nums">#{{ row?.domainRank ?? '—' }}</span>
        </p>
        <SheetTitle class="line-clamp-2 text-base leading-6 break-all" :title="title?.hint">
          {{ title?.label ?? '数据详情' }}
        </SheetTitle>
        <SheetDescription class="sr-only">
          引用该文章的监测问题按提问分组的次数明细。
        </SheetDescription>
        <a
          v-if="row && href"
          :href="href"
          target="_blank"
          rel="noopener noreferrer"
          class="inline-flex min-w-0 items-center gap-1 text-xs text-muted-foreground hover:text-primary"
          :title="`在新窗口打开 ${row.url}`"
        >
          <ExternalLink class="size-3.5 shrink-0" aria-hidden="true" />
          <span class="truncate">{{ row.url }}</span>
        </a>
        <span v-else-if="row" class="truncate text-xs text-muted-foreground">{{ row.url }}</span>
        <p v-if="engine" class="flex items-center gap-1.5 text-xs text-muted-foreground">
          仅统计
          <ModelMark :engine="engine" size="sm" />
          {{ resolveModelName(engine) }}
        </p>
      </SheetHeader>

      <div class="min-h-0 flex-1 space-y-3 overflow-y-auto bg-muted/30 p-4">
        <div class="flex flex-wrap items-baseline gap-x-2 gap-y-1">
          <h3 class="text-sm font-semibold whitespace-nowrap">引用问题贡献</h3>
          <span v-if="data" class="text-xs text-muted-foreground tabular-nums">
            {{ promptBreakdownSummary(data) }}
          </span>
          <span v-if="data" class="ml-auto text-xs text-muted-foreground tabular-nums">
            共 {{ citationTimesLabel(data.citationEvents) }}
          </span>
          <Loader2
            v-else-if="prompts.loading.value"
            class="ml-auto size-3.5 animate-spin text-muted-foreground"
            aria-hidden="true"
          />
        </div>

        <div v-if="prompts.loading.value && !data" class="space-y-3" aria-busy="true">
          <Skeleton v-for="n in 3" :key="n" class="h-28 w-full rounded-xl" />
        </div>
        <p
          v-else-if="prompts.requiresRefresh.value"
          class="flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-700"
          role="status"
        >
          数据已更新，请刷新
          <Button variant="outline" size="sm" class="ml-auto h-7" @click="emit('refresh', true)">
            刷新
          </Button>
        </p>
        <div
          v-else-if="prompts.error.value"
          class="rounded-xl border border-rose-200 bg-rose-50 px-4 py-8 text-center text-xs text-rose-700"
          role="alert"
        >
          <p>{{ prompts.error.value }}</p>
          <Button variant="outline" size="sm" class="mt-2" @click="prompts.retry">重试</Button>
        </div>
        <p
          v-else-if="data && !groups.length"
          class="rounded-xl border border-dashed bg-card px-4 py-10 text-center text-xs text-muted-foreground"
        >
          当前范围内没有监测问题引用这篇文章
        </p>
        <template v-else-if="data">
          <section
            v-for="group in groups"
            :key="group.groupId ?? 'ungrouped'"
            class="rounded-xl border bg-card"
            :aria-label="`分组 ${promptGroupLabel(group)}`"
          >
            <header class="flex items-center gap-2 border-b px-4 py-2.5">
              <span
                class="min-w-0 truncate text-sm font-medium"
                :class="{ 'text-muted-foreground': !group.name }"
              >
                {{ promptGroupLabel(group) }}
              </span>
              <span class="shrink-0 text-xs text-muted-foreground tabular-nums">
                {{ groupPromptCountLabel(group) }}
              </span>
              <span class="ml-auto shrink-0 text-sm font-semibold tabular-nums">
                {{ citationTimesLabel(group.citationEvents) }}
              </span>
            </header>
            <ol class="divide-y">
              <li
                v-for="(item, index) in group.prompts"
                :key="item.promptId"
                class="flex items-start gap-3 px-4 py-2.5"
              >
                <span class="w-5 shrink-0 pt-px text-xs text-muted-foreground tabular-nums">
                  {{ index + 1 }}
                </span>
                <span class="min-w-0 flex-1 text-sm leading-5 break-words">
                  {{ item.prompt || '（问题文本不可用）' }}
                </span>
                <span class="shrink-0 text-xs text-muted-foreground tabular-nums">
                  {{ citationTimesLabel(item.citationEvents) }}
                </span>
              </li>
            </ol>
          </section>
        </template>
      </div>
    </SheetContent>
  </Sheet>
</template>
