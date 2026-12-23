<script setup lang="ts">
/**
 * 首页「最新文章」：调用匿名接口取最近 3 篇已发布文章。加载中显示骨架；接口失败或没有文章时整块不渲染，不放示例文章。
 * 文章页由后端输出（/blog/{slug}），这里用普通链接整页跳转，不走 SPA 路由。
 */
import { onBeforeUnmount, onMounted, ref } from 'vue'
import { ArrowRight } from 'lucide-vue-next'
import { publicBlogApi, type BlogPublicArticle } from '@/api/blogArticles'
import { Skeleton } from '@/components/ui/skeleton'
import { formatDay } from '@/utils/format'

const state = ref<'loading' | 'ready' | 'hidden'>('loading')
const articles = ref<BlogPublicArticle[]>([])
let controller: AbortController | undefined

onMounted(async () => {
  controller = new AbortController()
  try {
    const result = await publicBlogApi.latest(3, controller.signal)
    articles.value = result.items
    state.value = result.items.length ? 'ready' : 'hidden'
  } catch {
    if (!controller.signal.aborted) state.value = 'hidden'
  }
})
onBeforeUnmount(() => controller?.abort())
</script>

<template>
  <section
    v-if="state !== 'hidden'"
    id="articles"
    aria-labelledby="articles-title"
    :aria-busy="state === 'loading'"
    class="home-wrap scroll-mt-20 border-t border-border py-16 sm:py-24"
  >
    <div class="flex flex-wrap items-end justify-between gap-4">
      <h2 id="articles-title" class="text-figure font-semibold tracking-tight text-foreground">
        最新文章
      </h2>
      <a
        href="/blog"
        class="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
      >
        全部文章
        <ArrowRight aria-hidden="true" class="size-4" />
      </a>
    </div>

    <ul class="mt-8 grid grid-cols-1 gap-5 md:grid-cols-3">
      <template v-if="state === 'loading'">
        <li v-for="n in 3" :key="n" class="space-y-3 rounded-xl border border-border bg-card p-5">
          <Skeleton class="h-5 w-4/5" />
          <Skeleton class="h-4 w-full" />
          <Skeleton class="h-4 w-2/3" />
        </li>
      </template>
      <li
        v-for="article in articles"
        v-else
        :key="article.slug"
        class="group overflow-hidden rounded-xl border border-border bg-card transition-colors hover:border-primary/40"
      >
        <a :href="`/blog/${article.slug}`" class="flex h-full flex-col">
          <img
            v-if="article.coverImageUrl"
            :src="article.coverImageUrl"
            alt=""
            loading="lazy"
            decoding="async"
            class="aspect-[16/9] w-full border-b border-border object-cover"
          />
          <div class="flex flex-1 flex-col gap-2 p-5">
            <h3 class="text-base font-semibold text-foreground group-hover:text-primary">
              {{ article.title }}
            </h3>
            <p v-if="article.summary" class="line-clamp-3 text-sm leading-relaxed text-muted-foreground">
              {{ article.summary }}
            </p>
            <time
              :datetime="article.publishedAt"
              class="mt-auto pt-2 text-xs text-muted-foreground tabular-nums"
            >
              {{ formatDay(article.publishedAt) }}
            </time>
          </div>
        </a>
      </li>
    </ul>
  </section>
</template>
