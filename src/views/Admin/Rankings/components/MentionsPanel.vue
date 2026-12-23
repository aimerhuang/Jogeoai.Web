<script setup lang="ts">
import { computed } from 'vue'
import { ChevronLeft, ChevronRight, Loader2 } from 'lucide-vue-next'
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
import type { RankingMentionPage, RankingResultBrand } from '@/api/adminRankings'
import { count } from '@/views/Admin/Users/logic'
import { MENTION_PAGE_SIZE, platformName, splitSnippet } from '../logic'

const props = defineProps<{
  brands: RankingResultBrand[]
  brandId: string | null
  offset: number
  page: RankingMentionPage | null
  loading: boolean
  error: string
}>()
const emit = defineEmits<{ select: [brandId: string]; page: [direction: 1 | -1]; reload: [] }>()

const NONE = '__none__'
const model = computed({
  get: () => props.brandId ?? NONE,
  set: (value: string) => {
    if (value !== NONE) emit('select', value)
  },
})
const brand = computed(() => props.brands.find((item) => item.id === props.brandId) ?? null)
const total = computed(() => count(props.page?.total))
const range = computed(() => {
  const items = props.page?.items.length ?? 0
  return items ? `${props.offset + 1}–${props.offset + items}` : '0'
})
</script>

<template>
  <section
    id="ranking-mentions"
    class="rounded-xl border bg-card"
    aria-labelledby="ranking-mentions-title"
  >
    <div class="flex flex-wrap items-center gap-3 border-b px-4 py-3">
      <h3 id="ranking-mentions-title" class="text-base font-semibold">命中片段抽查</h3>
      <span class="text-xs text-muted-foreground">
        用这一期冻结的品牌词现算：命中文字加前后各 40 字、所属平台和问题，用来发现别名误匹配。
      </span>
      <Select v-model="model">
        <SelectTrigger class="ml-auto w-56" aria-label="选择品牌">
          <SelectValue placeholder="选择要抽查的品牌" />
        </SelectTrigger>
        <SelectContent>
          <SelectItem :value="NONE" disabled>选择要抽查的品牌</SelectItem>
          <SelectItem v-for="item in brands" :key="item.id" :value="item.id">
            {{ item.displayName }}
          </SelectItem>
        </SelectContent>
      </Select>
    </div>
    <div
      v-if="brand?.terms.length"
      class="flex flex-wrap items-center gap-1 border-b px-4 py-2 text-xs"
    >
      <span class="text-muted-foreground">匹配词：</span>
      <span v-for="term in brand.terms" :key="term" :class="tagClass()">{{ term }}</span>
    </div>

    <div v-if="!brandId" class="px-4 py-10 text-center text-sm text-muted-foreground">
      选择一个品牌，或在排名预览里点「抽查」。
    </div>
    <div v-else-if="loading && !page" class="space-y-2 px-4 py-3">
      <Skeleton v-for="n in 3" :key="n" class="h-16 w-full" />
    </div>
    <div v-else-if="error" class="px-4 py-10 text-center text-sm text-muted-foreground">
      <p role="alert">加载失败：{{ error }}</p>
      <Button class="mt-3" variant="outline" size="sm" @click="emit('reload')">重试</Button>
    </div>
    <div
      v-else-if="page && !page.items.length"
      class="px-4 py-10 text-center text-sm text-muted-foreground"
    >
      {{ total ? '这一页没有片段。' : '这一期的合格回答里没有命中这个品牌。' }}
    </div>
    <ol v-else-if="page" class="divide-y">
      <li
        v-for="(item, index) in page.items"
        :key="`${item.checkId}:${item.offsetStart}:${index}`"
        class="space-y-1.5 px-4 py-3"
      >
        <div class="flex flex-wrap items-center gap-2 text-xs">
          <span :class="tagClass()">{{ platformName(item.platform) }}</span>
          <span class="min-w-0 text-muted-foreground">问题：{{ item.question }}</span>
        </div>
        <p class="text-sm leading-6 break-words whitespace-pre-wrap">
          <template
            v-for="(part, partIndex) in splitSnippet(
              item.snippet,
              item.matchedText,
              item.offsetStart,
            )"
            :key="partIndex"
          >
            <mark
              v-if="part.hit"
              class="rounded-sm bg-primary-soft px-0.5 font-semibold text-primary"
              >{{ part.text }}</mark
            >
            <template v-else>{{ part.text }}</template>
          </template>
        </p>
      </li>
    </ol>

    <div
      v-if="brandId && page && total"
      class="flex items-center justify-between gap-3 border-t px-4 py-2.5 text-xs"
    >
      <span class="text-muted-foreground tabular-nums">
        第 {{ range }} 条，共 {{ total }} 处命中
        <Loader2 v-if="loading" class="ml-1 inline size-3.5 animate-spin" aria-label="加载中" />
      </span>
      <div class="flex items-center gap-2">
        <Button
          variant="outline"
          size="sm"
          :disabled="loading || offset <= 0"
          @click="emit('page', -1)"
        >
          <ChevronLeft />
          上一页
        </Button>
        <Button
          variant="outline"
          size="sm"
          :disabled="loading || offset + MENTION_PAGE_SIZE >= total"
          @click="emit('page', 1)"
        >
          下一页
          <ChevronRight />
        </Button>
      </div>
    </div>
  </section>
</template>
