<script setup lang="ts">
import { computed } from 'vue'
import type { ArticleDomainRankingRow } from '@/api/content'
import SiteIcon from '@/components/common/SiteIcon.vue'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { websiteCategoryLabel } from '@/utils/citationDomains'
import { formatNumber } from '@/utils/format'
import { rankClass, toCount } from '../logic'

/** 域名排行的一行（卡片与「查看全部」共用）；点击打开该域名的详情抽屉。 */
const props = defineProps<{ row: ArticleDomainRankingRow; rank: number }>()
const emit = defineEmits<{ open: [domain: string] }>()

const registered = computed(() => toCount(props.row.registeredArticleCount) ?? 0)
</script>

<template>
  <div
    class="flex w-full cursor-pointer items-center gap-3 rounded-lg px-2 py-2 text-left transition-colors hover:bg-muted focus-visible:bg-muted focus-visible:outline-none"
    role="button"
    tabindex="0"
    :aria-label="`查看 ${row.domain} 的引用详情`"
    @click="emit('open', row.domain)"
    @keydown.enter.prevent="emit('open', row.domain)"
    @keydown.space.prevent="emit('open', row.domain)"
  >
    <span class="w-5 shrink-0 text-center text-sm tabular-nums" :class="rankClass(rank)">
      {{ rank }}
    </span>
    <SiteIcon
      :domain="row.domain"
      class="size-7 rounded-lg text-xs"
      :title="websiteCategoryLabel(row.websiteCategory)"
    />
    <span class="min-w-0 flex-1">
      <span class="block truncate text-sm" :title="row.domain">{{ row.domain }}</span>
      <Tooltip>
        <TooltipTrigger as-child>
          <span
            class="text-xs"
            :class="registered > 0 ? 'text-primary' : 'text-muted-foreground italic'"
          >
            {{ registered > 0 ? `已发 ${formatNumber(registered)} 篇` : '该域名下无发文' }}
          </span>
        </TooltipTrigger>
        <TooltipContent>仅表示本系统内容库是否登记过该域名的发布链接</TooltipContent>
      </Tooltip>
    </span>
    <span class="shrink-0 text-right leading-tight">
      <b class="block text-sm font-semibold tabular-nums">{{ formatNumber(row.citationEvents) }}</b>
      <span class="text-xs text-muted-foreground">次引用</span>
    </span>
  </div>
</template>
