<script setup lang="ts">
import { computed } from 'vue'
import { ExternalLink } from 'lucide-vue-next'
import type { ArticlePublicationLink } from '@/api/content'
import { Button } from '@/components/ui/button'
import { safeHttpUrl } from '@/utils/answer'
import { formatDate, formatDay } from '@/utils/format'
import { ownershipBadge, sortedLinks } from '../logic'

/**
 * 已登记的发布链接（有效在前），网址只经 safeHttpUrl 校验后作为外链；有效链接可停用，确认由调用方处理。
 * 详情页「发布记录」抽屉与列表「管理发布链接」弹框共用。
 */
const props = defineProps<{
  links: ArticlePublicationLink[]
  canDisable: boolean
  busy: boolean
}>()
const emit = defineEmits<{ disable: [link: ArticlePublicationLink] }>()

const rows = computed(() => sortedLinks(props.links))
</script>

<template>
  <p v-if="!rows.length" class="py-10 text-center text-sm text-muted-foreground">
    还没有登记发布链接
  </p>
  <ul v-else class="space-y-3">
    <li
      v-for="link in rows"
      :key="link.linkId"
      class="space-y-2 rounded-lg border px-3 py-2.5 text-sm"
      :class="link.status === 'active' ? '' : 'bg-muted/40'"
    >
      <a
        v-if="safeHttpUrl(link.urlOriginal)"
        :href="safeHttpUrl(link.urlOriginal) ?? undefined"
        target="_blank"
        rel="noopener noreferrer nofollow"
        class="flex items-start gap-1 break-all text-primary hover:underline"
      >
        <span class="min-w-0">{{ link.urlOriginal }}</span>
        <ExternalLink class="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
      </a>
      <p v-else class="break-all">{{ link.urlOriginal }}</p>
      <div class="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
        <span
          class="rounded-sm px-1.5 py-0.5"
          :class="ownershipBadge(link.ownershipMatch).className"
        >
          {{ ownershipBadge(link.ownershipMatch).label }}
        </span>
        <span
          class="rounded-sm px-1.5 py-0.5"
          :class="
            link.status === 'active'
              ? 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200'
              : 'bg-muted text-muted-foreground ring-1 ring-border'
          "
        >
          {{ link.status === 'active' ? '有效' : '已停用' }}
        </span>
        <span>渠道 {{ link.channel || '—' }}</span>
        <span>发布 {{ link.publishedAt ? formatDay(link.publishedAt) : '—' }}</span>
        <span>登记 {{ formatDate(link.createdAt) }}</span>
      </div>
      <div v-if="canDisable && link.status === 'active'" class="flex justify-end">
        <Button
          variant="ghost"
          size="xs"
          class="text-rose-700 hover:text-rose-700"
          :disabled="busy"
          @click="emit('disable', link)"
        >
          停用
        </Button>
      </div>
    </li>
  </ul>
</template>
