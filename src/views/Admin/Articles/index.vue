<script setup lang="ts">
import { computed, ref } from 'vue'
import { ExternalLink, Loader2, Plus, RefreshCw } from 'lucide-vue-next'
import {
  blogArticlesApi,
  type BlogArticleListItem,
  type BlogArticleStatus,
} from '@/api/blogArticles'
import { tagClass } from '@/components/common/tag'
import { Button } from '@/components/ui/button'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { useCursorList } from '@/composables/useCursorList'
import { useUserStore } from '@/stores/user'
import { formatDate } from '@/utils/format'
import { PAGE_SIZE, STATUS_OPTIONS, statusLabel, statusTone } from './logic'

const ALL = '__all__'
const COLUMNS = 6
const user = useUserStore()
const status = ref<BlogArticleStatus | ''>('')
const statusModel = computed({
  get: () => status.value || ALL,
  set: (value: string) => {
    status.value = value === ALL ? '' : (value as BlogArticleStatus)
  },
})

const list = useCursorList<BlogArticleListItem>(
  () => `${user.contextKey}:${status.value}`,
  (params, signal) =>
    blogArticlesApi.list(
      { status: status.value || undefined, cursor: params.cursor, limit: PAGE_SIZE },
      signal,
    ),
)
</script>

<template>
  <div class="mx-auto max-w-[1400px] space-y-5">
    <div class="flex flex-wrap items-start gap-4">
      <div class="min-w-0">
        <h2 class="text-xl font-semibold tracking-tight">文章管理</h2>
        <p class="mt-1 text-sm text-muted-foreground">
          官网 /blog 的文章。发布后出现在文章列表、sitemap
          和首页「最新文章」；已发布的文章只能下线。
        </p>
      </div>
      <div class="ml-auto flex items-center gap-2">
        <Button
          variant="ghost"
          size="icon"
          aria-label="刷新"
          :disabled="list.loading.value"
          @click="list.reload"
        >
          <RefreshCw :class="{ 'animate-spin': list.loading.value }" />
        </Button>
        <Button as-child>
          <RouterLink :to="{ name: 'AdminArticleNew' }">
            <Plus />
            新建文章
          </RouterLink>
        </Button>
      </div>
    </div>

    <section class="flex flex-wrap items-center gap-2 rounded-xl border bg-card px-4 py-3">
      <Select v-model="statusModel">
        <SelectTrigger class="w-32" aria-label="状态"><SelectValue /></SelectTrigger>
        <SelectContent>
          <SelectItem :value="ALL">全部状态</SelectItem>
          <SelectItem v-for="item in STATUS_OPTIONS" :key="item.value" :value="item.value">
            {{ item.label }}
          </SelectItem>
        </SelectContent>
      </Select>
    </section>

    <div class="overflow-x-auto rounded-xl border bg-card">
      <table class="w-full min-w-[880px] text-sm">
        <thead class="bg-muted/40 text-xs font-medium text-muted-foreground">
          <tr>
            <th scope="col" class="px-4 py-3 text-left font-medium">标题</th>
            <th scope="col" class="px-3 py-3 text-left font-medium">状态</th>
            <th scope="col" class="px-3 py-3 text-left font-medium">slug</th>
            <th scope="col" class="px-3 py-3 text-left font-medium">发布时间</th>
            <th scope="col" class="px-3 py-3 text-left font-medium">更新时间</th>
            <th scope="col" class="px-4 py-3 text-right font-medium">操作</th>
          </tr>
        </thead>
        <tbody v-if="list.loading.value && !list.items.value.length">
          <tr v-for="n in 5" :key="n">
            <td :colspan="COLUMNS" class="px-4 py-2.5"><Skeleton class="h-7 w-full" /></td>
          </tr>
        </tbody>
        <tbody v-else-if="!list.items.value.length">
          <tr>
            <td :colspan="COLUMNS" class="px-4 py-14 text-center text-sm text-muted-foreground">
              <template v-if="list.error.value">
                加载失败：{{ list.error.value }}
                <button
                  type="button"
                  class="ml-2 text-primary hover:underline"
                  @click="list.reload"
                >
                  重试
                </button>
              </template>
              <template v-else-if="status">没有{{ statusLabel(status) }}的文章。</template>
              <template v-else>还没有文章，点击「新建文章」开始写第一篇。</template>
            </td>
          </tr>
        </tbody>
        <tbody v-else class="divide-y">
          <tr v-for="article in list.items.value" :key="article.id" class="hover:bg-muted/30">
            <td class="max-w-[360px] px-4 py-2.5">
              <RouterLink
                :to="{ name: 'AdminArticleEdit', params: { id: article.id } }"
                class="line-clamp-1 font-medium hover:text-primary"
                :title="article.title"
              >
                {{ article.title }}
              </RouterLink>
            </td>
            <td class="px-3 py-2.5">
              <span :class="tagClass(statusTone(article.status))">
                {{ statusLabel(article.status) }}
              </span>
            </td>
            <td class="px-3 py-2.5 font-mono text-xs text-muted-foreground">{{ article.slug }}</td>
            <td class="px-3 py-2.5 tabular-nums">
              {{ article.publishedAt ? formatDate(article.publishedAt) : '未发布' }}
            </td>
            <td class="px-3 py-2.5 tabular-nums">{{ formatDate(article.updatedAt) }}</td>
            <td class="px-4 py-2.5 text-right whitespace-nowrap">
              <a
                v-if="article.status === 'published'"
                :href="`/blog/${article.slug}`"
                target="_blank"
                rel="noopener"
                class="mr-3 inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground"
              >
                线上页面
                <ExternalLink class="size-3.5" aria-hidden="true" />
              </a>
              <RouterLink
                :to="{ name: 'AdminArticleEdit', params: { id: article.id } }"
                class="text-xs text-primary hover:underline"
              >
                编辑
              </RouterLink>
            </td>
          </tr>
        </tbody>
      </table>
      <div
        v-if="list.items.value.length && (list.nextCursor.value || list.error.value)"
        class="flex justify-center border-t px-4 py-3"
      >
        <p v-if="list.error.value" class="text-sm text-muted-foreground">
          加载失败：{{ list.error.value }}
        </p>
        <Button
          v-else
          variant="ghost"
          size="sm"
          :disabled="list.loading.value"
          @click="list.loadMore"
        >
          <Loader2 v-if="list.loading.value" class="animate-spin" />
          加载更多
        </Button>
      </div>
    </div>
  </div>
</template>
