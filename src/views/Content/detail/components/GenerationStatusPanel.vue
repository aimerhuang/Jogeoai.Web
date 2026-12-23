<script setup lang="ts">
import { computed } from 'vue'
import { CircleAlert, Loader2 } from 'lucide-vue-next'
import type { ArticleDetail } from '@/api/content'
import { Button } from '@/components/ui/button'
import { ARTICLE_UNIT_CREDITS } from '../../shared'
import { generationFailureTitle } from '../logic'

/** 没有成功版本时替代编辑器：生成中（页面每 10 秒自动刷新）或生成失败（原因与积分释放状态）。 */
const props = defineProps<{ detail: ArticleDetail; kind: 'generating' | 'failed' }>()

const reservation = computed(() => props.detail.creditStatus.reservationStatus ?? null)
const status = computed(
  () => props.detail.generation?.status ?? props.detail.article.generation?.status ?? null,
)
const failureMessage = computed(
  () =>
    props.detail.generation?.errorMessage ??
    props.detail.article.generation?.errorMessage ??
    '生成服务未返回失败原因',
)
</script>

<template>
  <div
    v-if="kind === 'generating'"
    class="flex flex-col items-center gap-2 rounded-lg border border-dashed px-6 py-14 text-center"
    role="status"
  >
    <Loader2 class="size-6 animate-spin text-primary" aria-hidden="true" />
    <p class="text-base font-medium">文章生成中…</p>
    <p class="text-sm text-muted-foreground">预计几分钟内完成，最长 15 分钟</p>
    <p class="text-xs text-muted-foreground">页面停留期间每 10 秒自动刷新状态</p>
    <p v-if="reservation === 'held'" class="mt-1 text-xs text-muted-foreground">
      已预占 {{ ARTICLE_UNIT_CREDITS }} 积分，生成成功后结算，失败自动释放
    </p>
  </div>

  <div
    v-else
    class="rounded-lg border border-rose-200 bg-rose-50/60 px-5 py-6 text-sm"
    role="alert"
  >
    <div class="flex items-start gap-2">
      <CircleAlert class="mt-0.5 size-4 shrink-0 text-rose-700" aria-hidden="true" />
      <div class="min-w-0 space-y-1.5">
        <p class="font-medium text-rose-700">{{ generationFailureTitle(status) }}</p>
        <p class="break-words text-rose-700/90">{{ failureMessage }}</p>
        <p v-if="reservation === 'released'" class="text-xs text-emerald-700">
          {{ ARTICLE_UNIT_CREDITS }} 积分已释放
        </p>
        <p v-else-if="reservation === 'held'" class="text-xs text-muted-foreground">
          积分预占待释放，稍后刷新查看
        </p>
        <Button as-child variant="outline" size="sm" class="mt-2">
          <RouterLink :to="{ name: 'Content' }">返回文章列表</RouterLink>
        </Button>
      </div>
    </div>
  </div>
</template>
