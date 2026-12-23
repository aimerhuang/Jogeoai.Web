<script setup lang="ts">
import { ExternalLink, Loader2 } from 'lucide-vue-next'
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
import { safeHttpUrl } from '@/utils/answer'
import { formatDate } from '@/utils/format'
import { resolveModelName } from '@/utils/modelName'
import type { MonitoringEvidence } from '../logic'

/** 引用证据：引用了本文链接的真实回答（平台、提问快照、采集时间、被引用 URL），游标分页。 */
defineProps<{
  items: MonitoringEvidence[]
  loading: boolean
  loaded: boolean
  error: string
  hasMore: boolean
  windowLabel: string
  /** 覆盖默认说明（信源管理的「数据详情」按单条链接、不限区间）。 */
  description?: string
}>()
const emit = defineEmits<{ more: []; retry: [] }>()
const open = defineModel<boolean>('open', { required: true })
</script>

<template>
  <Sheet v-model:open="open">
    <SheetContent side="right" class="w-full gap-0 sm:max-w-lg">
      <SheetHeader class="border-b">
        <SheetTitle>引用证据</SheetTitle>
        <SheetDescription>
          {{ description || `${windowLabel}内引用了本文发布链接的回答` }}
        </SheetDescription>
      </SheetHeader>
      <div class="min-h-0 flex-1 overflow-y-auto p-4">
        <div v-if="loading && !items.length" class="space-y-3" aria-busy="true">
          <Skeleton v-for="n in 4" :key="n" class="h-20 w-full rounded-lg" />
        </div>
        <div
          v-else-if="error && !items.length"
          class="rounded-lg border border-rose-200 bg-rose-50 px-3 py-4 text-center text-sm text-rose-700"
        >
          <p>{{ error }}</p>
          <Button variant="outline" size="sm" class="mt-2" @click="emit('retry')">重试</Button>
        </div>
        <p
          v-else-if="loaded && !items.length"
          class="py-10 text-center text-sm text-muted-foreground"
        >
          本期未观测到引用
        </p>
        <ul v-else class="space-y-3">
          <li
            v-for="item in items"
            :key="`${item.checkId}:${item.publicationLinkId}:${item.url}`"
            class="space-y-1.5 rounded-lg border px-3 py-2.5 text-sm"
          >
            <div class="flex items-center justify-between gap-2 text-xs text-muted-foreground">
              <span class="inline-flex items-center gap-1.5 text-foreground">
                <ModelMark :engine="item.engine" size="sm" />
                {{ resolveModelName(item.engine) }}
              </span>
              <time :datetime="item.capturedAt ?? undefined">{{
                formatDate(item.capturedAt)
              }}</time>
            </div>
            <p class="break-words">{{ item.promptSnapshot }}</p>
            <a
              v-if="safeHttpUrl(item.url)"
              :href="safeHttpUrl(item.url) ?? undefined"
              target="_blank"
              rel="noopener noreferrer nofollow"
              class="flex items-start gap-1 break-all text-xs text-primary hover:underline"
            >
              <span class="min-w-0">{{ item.title || item.url }}</span>
              <ExternalLink class="mt-0.5 size-3 shrink-0" aria-hidden="true" />
            </a>
            <p v-else class="break-all text-xs text-muted-foreground">{{ item.url }}</p>
          </li>
        </ul>
        <p v-if="error && items.length" class="mt-3 text-center text-xs text-rose-700">
          {{ error }}
        </p>
        <div v-if="hasMore" class="mt-4 flex justify-center">
          <Button variant="outline" size="sm" :disabled="loading" @click="emit('more')">
            <Loader2 v-if="loading" class="animate-spin" />加载更多
          </Button>
        </div>
      </div>
    </SheetContent>
  </Sheet>
</template>
