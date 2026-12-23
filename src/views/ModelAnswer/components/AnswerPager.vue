<script setup lang="ts">
import { ChevronLeft, ChevronRight } from 'lucide-vue-next'
import { Button } from '@/components/ui/button'
import { pagePosition } from '../logic'

/** 底部分页：「共 N 条」（总数缺失不显示）· 上一页 / 下一页 · 「当前页 / 总页数」。游标分页不能跳页。 */
defineProps<{
  pageIndex: number
  totalCount: number | null
  hasNext: boolean
  loading: boolean
}>()
const emit = defineEmits<{ prev: []; next: [] }>()
</script>

<template>
  <nav
    class="flex h-11 shrink-0 items-center gap-2 border-t px-3 text-xs text-muted-foreground tabular-nums"
    aria-label="回答列表分页"
  >
    <span v-if="totalCount !== null">共 {{ totalCount }} 条</span>
    <div class="ml-auto flex items-center gap-1">
      <Button
        variant="outline"
        size="icon-xs"
        aria-label="上一页"
        :disabled="pageIndex === 0 || loading"
        @click="emit('prev')"
      >
        <ChevronLeft />
      </Button>
      <span class="min-w-12 text-center text-foreground">
        {{ pagePosition(pageIndex, totalCount) }}
      </span>
      <Button
        variant="outline"
        size="icon-xs"
        aria-label="下一页"
        :disabled="!hasNext || loading"
        @click="emit('next')"
      >
        <ChevronRight />
      </Button>
    </div>
  </nav>
</template>
