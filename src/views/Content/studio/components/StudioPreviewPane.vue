<script setup lang="ts">
import { computed } from 'vue'
import { CircleAlert, Download, Loader2, RotateCcw } from 'lucide-vue-next'
import { RouterLink } from 'vue-router'
import type { ArticleDetail } from '@/api/content'
import { tagClass } from '@/components/common/tag'
import { Button } from '@/components/ui/button'
import { formatNumber } from '@/utils/format'
import MarkdownView from '../../detail/components/MarkdownView.vue'
import { ARTICLE_UNIT_CREDITS } from '../../shared'
import { isTerminal, reservationText, type StudioGeneration } from '../logic'

/**
 * 第 2 步右栏：任务成功后只读预览文章当前版本。「发布」进入文章详情页并直接打开富文本编辑（query edit=1），
 * 编辑保存与关联发布链接在详情页完成；「导出」直接下载当前版本的 Word 文档。
 */
const props = defineProps<{
  generation: StudioGeneration | null
  article: ArticleDetail | null
  articleLoading: boolean
  articleError: string
  exporting: boolean
}>()
const emit = defineEmits<{ regenerate: []; reloadArticle: []; export: [] }>()

const status = computed(() => props.generation?.status ?? null)
const done = computed(() => isTerminal(status.value))
const failed = computed(() => done.value && status.value !== 'succeeded')
const version = computed(() => props.article?.currentVersion ?? null)
const reservation = computed(() =>
  props.generation ? reservationText(props.generation.reservationStatus, ARTICLE_UNIT_CREDITS) : '',
)
const failureText = computed(() => {
  const generation = props.generation
  if (!generation) return ''
  if (status.value === 'cancelled') return '生成任务已取消'
  if (status.value === 'stale') return '生成任务已失效'
  return generation.errorMessage || generation.errorCode || '文章生成失败'
})
</script>

<template>
  <section class="flex min-h-[560px] flex-col" aria-label="文章预览">
    <header class="flex min-h-13 flex-wrap items-center gap-x-3 gap-y-2 border-b px-4 py-2.5">
      <h2 class="text-sm font-semibold">文章预览</h2>
      <template v-if="version">
        <span :class="tagClass('neutral', 'tabular-nums')">v{{ version.versionNo }}</span>
        <span class="text-xs text-muted-foreground tabular-nums">
          {{ formatNumber(version.contentLength) }} 字
        </span>
      </template>
      <div v-if="article" class="ml-auto flex items-center gap-2">
        <Button
          v-if="version"
          variant="outline"
          size="sm"
          title="导出为 Word 文档（.docx）"
          :disabled="exporting"
          @click="emit('export')"
        >
          <Loader2 v-if="exporting" class="animate-spin" />
          <Download v-else />导出
        </Button>
        <Button :variant="failed ? 'outline' : 'default'" size="sm" as-child>
          <RouterLink
            :to="{
              name: 'ContentDetail',
              params: { articleId: article.article.articleId },
              query: { edit: '1' },
            }"
          >
            发布
          </RouterLink>
        </Button>
      </div>
    </header>

    <div class="flex-1 overflow-y-auto px-5 py-6 sm:px-8">
      <!-- 写作中 -->
      <div
        v-if="!done"
        class="flex h-full min-h-80 flex-col items-center justify-center gap-2 text-center text-sm text-muted-foreground"
        role="status"
      >
        <Loader2 class="size-5 animate-spin text-primary" aria-hidden="true" />
        <p>文章写作中，完成后在此显示正文</p>
        <p v-if="reservation" class="text-xs">{{ reservation }}</p>
      </div>

      <!-- 失败 / 取消 / 失效 -->
      <div
        v-else-if="failed"
        class="mx-auto flex max-w-md flex-col items-center gap-3 py-16 text-center"
        role="alert"
      >
        <CircleAlert class="size-6 text-rose-700" aria-hidden="true" />
        <p class="text-sm font-medium text-rose-700">{{ failureText }}</p>
        <p v-if="reservation" class="text-xs text-muted-foreground">{{ reservation }}</p>
        <Button @click="emit('regenerate')">
          <RotateCcw />
          重新生成
        </Button>
      </div>

      <!-- 成功：当前版本只读 -->
      <template v-else>
        <div v-if="articleLoading && !article" class="mx-auto max-w-3xl space-y-3" aria-busy="true">
          <div class="h-6 w-2/3 animate-pulse rounded-sm bg-muted" />
          <div class="h-4 w-full animate-pulse rounded-sm bg-muted" />
          <div class="h-4 w-5/6 animate-pulse rounded-sm bg-muted" />
        </div>
        <p v-else-if="articleError" class="text-sm text-rose-700" role="alert">
          读取文章失败：{{ articleError }}
          <button type="button" class="ml-2 underline" @click="emit('reloadArticle')">重试</button>
        </p>
        <article v-else-if="version" class="mx-auto max-w-3xl">
          <h1 class="mb-4 text-xl font-semibold break-words">{{ version.title }}</h1>
          <MarkdownView :source="version.bodyMarkdown" class="leading-7" />
        </article>
      </template>
    </div>
  </section>
</template>
