<script setup lang="ts">
import { computed } from 'vue'
import { ChevronLeft, ChevronRight, Loader2 } from 'lucide-vue-next'
import { Button } from '@/components/ui/button'
import { visiblePageItems } from '../logic'

/**
 * 顺序游标分页的页码条（引用域名 / 引用文章共用）：已加载的页可点击回看，
 * 未加载的页灰显，只能按顺序「下一页」加载。
 */
const props = defineProps<{
  /** 总页数（由筛选后的总数推算）。 */
  totalPages: number
  pageIndex: number
  /** 已加载（已缓存）的页数。 */
  loadedPages: number
  hasPrevious: boolean
  hasNext: boolean
  loading: boolean
  /** 快照失效等需要整体刷新时禁止继续加载下一页。 */
  nextDisabled?: boolean
  label: string
}>()
const emit = defineEmits<{ previous: []; next: []; go: [index: number] }>()
const items = computed(() => visiblePageItems(props.totalPages, props.pageIndex))
</script>

<template>
  <nav class="ml-auto flex items-center gap-1" :aria-label="label">
    <Button
      variant="ghost"
      size="icon-sm"
      aria-label="上一页"
      :disabled="!hasPrevious || loading"
      @click="emit('previous')"
    >
      <ChevronLeft />
    </Button>
    <template v-for="(item, index) in items" :key="`${item}-${index}`">
      <span v-if="item === 'gap'" class="px-1" aria-hidden="true">…</span>
      <button
        v-else
        type="button"
        class="min-w-7 rounded-md border px-1.5 py-1 text-xs tabular-nums transition-colors"
        :class="
          item === pageIndex
            ? 'border-primary bg-primary-soft/60 font-semibold text-primary'
            : item < loadedPages
              ? 'border-transparent hover:bg-muted'
              : 'cursor-default border-transparent opacity-50'
        "
        :aria-current="item === pageIndex ? 'page' : undefined"
        :disabled="item >= loadedPages || loading"
        :title="item >= loadedPages ? '按顺序翻页后可用' : undefined"
        @click="emit('go', item)"
      >
        {{ item + 1 }}
      </button>
    </template>
    <Button
      variant="ghost"
      size="icon-sm"
      aria-label="下一页"
      :disabled="!hasNext || loading || nextDisabled"
      @click="emit('next')"
    >
      <Loader2 v-if="loading" class="animate-spin" />
      <ChevronRight v-else />
    </Button>
  </nav>
</template>
