<script setup lang="ts">
import { computed } from 'vue'
import type { CollectionScope } from '@/utils/collectionScope'
import { ExternalLink } from 'lucide-vue-next'
import { contentApi } from '@/api/content'
import SiteIcon from '@/components/common/SiteIcon.vue'
import { Button } from '@/components/ui/button'
import { useResource } from '@/composables/useResource'
import { safeHttpUrl } from '@/utils/answer'
import { RECOMMENDED_CHANNEL_LIMIT, channelCitationHint, toNumber } from '../logic'

/**
 * 「推荐渠道」：当前品牌全站近 30 天 AI 回答引用最多的媒体平台（后端按域名类型字典只保留媒体平台，
 * 排除品牌官网、电商B2B、其他与未分类，并按平台合并子域名），只展示名称、图标、引用次数与前往发布链接。
 */
const props = defineProps<{
  siteId: string
  contextKey: string
  collectionScope?: CollectionScope
}>()

const channels = useResource(
  () => (props.contextKey ? `${props.contextKey}:channels:${props.collectionScope ?? 'all'}` : ''),
  (signal) =>
    contentApi.recommendedChannels(
      props.siteId,
      { collectionScope: props.collectionScope, limit: RECOMMENDED_CHANNEL_LIMIT },
      signal,
    ),
)
const items = computed(() => channels.data.value?.items ?? [])
</script>

<template>
  <section
    class="space-y-3 rounded-xl border bg-card p-4"
    aria-labelledby="recommended-channels-title"
  >
    <header class="flex items-baseline justify-between gap-2">
      <h3 id="recommended-channels-title" class="text-sm font-semibold whitespace-nowrap">
        推荐发布渠道
      </h3>
      <span class="text-xs text-muted-foreground">近 30 天 AI 引用</span>
    </header>

    <div v-if="channels.loading.value && !channels.data.value" class="space-y-2" aria-busy="true">
      <div v-for="index in 3" :key="index" class="h-14 animate-pulse rounded-lg bg-muted" />
    </div>
    <p v-else-if="channels.error.value" class="text-xs text-rose-700" role="alert">
      {{ channels.error.value }}
      <button type="button" class="ml-1 text-primary hover:underline" @click="channels.reload()">
        重试
      </button>
    </p>
    <p v-else-if="!items.length" class="text-xs text-muted-foreground">暂无可推荐的渠道</p>
    <ol v-else class="divide-y" aria-label="推荐渠道列表">
      <li
        v-for="item in items"
        :key="item.platformKey ?? item.iconDomain"
        class="flex items-center gap-2.5 py-2.5"
      >
        <SiteIcon :domain="item.iconDomain" class="size-7 rounded-lg text-xs" />
        <div class="min-w-0 flex-1">
          <p class="truncate text-sm font-medium" :title="item.domains.join('、')">
            {{ item.name }}
          </p>
          <p
            class="text-xs text-muted-foreground tabular-nums"
            :title="channelCitationHint(item.citationEvents)"
          >
            {{ toNumber(item.citationEvents) }} 次引用
          </p>
        </div>
        <Button as-child variant="ghost" size="xs" class="shrink-0 text-primary">
          <a
            :href="safeHttpUrl(item.url) ?? undefined"
            target="_blank"
            rel="noopener noreferrer"
            :aria-label="`前往 ${item.name} 发布`"
          >
            前往<ExternalLink class="size-3" aria-hidden="true" />
          </a>
        </Button>
      </li>
    </ol>
  </section>
</template>
