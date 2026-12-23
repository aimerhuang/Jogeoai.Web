<script setup lang="ts">
import { computed, ref, type FunctionalComponent, type VNodeChild } from 'vue'
import { useResizeObserver } from '@vueuse/core'
import { AlertTriangle, ChevronDown } from 'lucide-vue-next'
import { renderAnswerMarkdown } from '@/utils/answerMarkdown'
import { answerDisplayText, answerUnavailableText, qualityNotices, type DetailView } from '../logic'

/** 回答正文：质量说明条 → 安全 Markdown（品牌命中高亮）→ 折叠 480px + 渐隐 + 展开全文。采集失败只显示失败说明。 */
const props = defineProps<{ detail: DetailView; highlights: string[] }>()

const COLLAPSED_HEIGHT = 480
const unavailable = computed(() => answerUnavailableText(props.detail))
const notices = computed(() => qualityNotices(props.detail.resultQuality))
const rendered = computed(() =>
  unavailable.value
    ? null
    : renderAnswerMarkdown(answerDisplayText(props.detail.answer), {
        highlights: props.highlights,
      }),
)
// 渲染函数组件：把 VNode 列表挂进模板，不经过 v-html。
const Nodes: FunctionalComponent<{ nodes: VNodeChild[] }> = (p) => p.nodes
Nodes.props = ['nodes']

// 内容元素不受裁剪容器限制，其实际高度超过阈值即为溢出；展开后沿用最后一次测量，保留「收起」。
const content = ref<HTMLElement>()
const expanded = ref(false)
const overflowing = ref(false)
useResizeObserver(content, ([entry]) => {
  overflowing.value = (entry?.contentRect.height ?? 0) > COLLAPSED_HEIGHT
})
</script>

<template>
  <div class="px-4 py-3">
    <ul
      v-if="notices.length"
      class="mb-3 space-y-1 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800"
      role="status"
    >
      <li v-for="notice in notices" :key="notice" class="flex items-start gap-1.5">
        <AlertTriangle class="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
        <span>{{ notice }}</span>
      </li>
    </ul>

    <p
      v-if="unavailable"
      class="rounded-lg border px-3 py-2 text-sm"
      :class="
        detail.status === 'failed'
          ? 'border-rose-200 bg-rose-50 text-rose-700'
          : 'bg-card text-muted-foreground'
      "
      role="status"
    >
      {{ unavailable }}
    </p>

    <template v-else-if="rendered">
      <div class="relative" :class="expanded ? '' : 'max-h-[480px] overflow-hidden'">
        <div
          ref="content"
          class="text-sm text-foreground [&>:first-child]:mt-0 [&>:last-child]:mb-0"
        >
          <Nodes :nodes="rendered.nodes" />
        </div>
        <div
          v-if="overflowing && !expanded"
          class="pointer-events-none absolute inset-x-0 bottom-0 h-20 bg-gradient-to-t from-background to-transparent"
          aria-hidden="true"
        />
      </div>
      <p v-if="rendered.failed" class="mt-2 text-xs text-muted-foreground">
        正文格式解析失败，已按纯文本显示。
      </p>
      <div v-if="overflowing" class="mt-2 flex justify-center">
        <button
          type="button"
          class="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
          :aria-expanded="expanded"
          @click="expanded = !expanded"
        >
          {{ expanded ? '收起' : '展开全文' }}
          <ChevronDown
            class="size-3.5 transition-transform"
            :class="{ 'rotate-180': expanded }"
            aria-hidden="true"
          />
        </button>
      </div>
    </template>
  </div>
</template>
