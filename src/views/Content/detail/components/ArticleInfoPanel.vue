<script setup lang="ts">
import { computed } from 'vue'
import type { ArticleDetail } from '@/api/content'
import { safeHttpUrl } from '@/utils/answer'

/**
 * 正文上方的一行来源说明：平台生成文章显示关联提问（未使用知识库时提示人工核对品牌事实）；
 * 导入 / AI 引用发现文章显示来源链接。没有可显示的内容时不渲染。
 */
const props = defineProps<{ detail: ArticleDetail }>()

const generation = computed(() => props.detail.generation ?? null)
const prompt = computed(() => generation.value?.prompt ?? props.detail.article.prompt ?? null)
const sourceLink = computed(() => {
  if (generation.value) return null
  const links = props.detail.publicationLinks
  const discovered = links.find((link) => link.discoveredCheckId)
  if (discovered) return discovered
  return [...links].sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt))[0] ?? null
})
const sourceHref = computed(() => safeHttpUrl(sourceLink.value?.urlOriginal) ?? null)
const withoutRag = computed(() => generation.value?.withoutRag === true)
</script>

<template>
  <dl
    v-if="prompt || sourceLink || withoutRag"
    class="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-2 text-sm"
  >
    <template v-if="prompt">
      <dt class="text-muted-foreground">关联提问</dt>
      <dd>
        <RouterLink
          :to="{ name: 'Prompts' }"
          class="break-words text-primary hover:underline"
          title="前往用户提问"
        >
          {{ prompt.content }}
        </RouterLink>
      </dd>
    </template>
    <template v-if="sourceLink">
      <dt class="text-muted-foreground">来源链接</dt>
      <dd>
        <a
          v-if="sourceHref"
          :href="sourceHref"
          target="_blank"
          rel="noopener noreferrer nofollow"
          class="break-all text-primary hover:underline"
        >
          {{ sourceLink.urlOriginal }}
        </a>
        <span v-else class="break-all">{{ sourceLink.urlOriginal }}</span>
      </dd>
    </template>
    <template v-if="withoutRag">
      <dt class="sr-only">知识库依据</dt>
      <dd class="col-span-2 text-xs text-amber-700">未使用品牌知识库生成，品牌事实请人工核对</dd>
    </template>
  </dl>
</template>
