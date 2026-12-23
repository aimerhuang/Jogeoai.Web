<script setup lang="ts">
import { computed } from 'vue'
import { NodeViewWrapper, nodeViewProps } from '@tiptap/vue-3'
import { Film, GripVertical, Trash2 } from 'lucide-vue-next'
import { VIDEO_PROVIDER_LABEL, VIDEO_TITLE_MAX } from '../logic'
import type { VideoProvider } from './markdown'

const props = defineProps(nodeViewProps)

const attrs = computed(() => props.node.attrs as Record<string, string | null>)
const source = computed(() => {
  const { src, provider, videoId, raw } = attrs.value
  if (raw) return { label: '无法识别的视频块，将按原文保存', detail: raw }
  if (src?.startsWith('/blog/videos/')) return { label: '本站视频', detail: src }
  if (src) return { label: '视频直链', detail: src }
  return { label: VIDEO_PROVIDER_LABEL[provider as VideoProvider] ?? '视频', detail: videoId ?? '' }
})
// 指令属性值不能包含双引号或换行。
function setTitle(value: string) {
  props.updateAttributes({ title: value.replace(/["\r\n]/g, '') || null })
}
const localSrc = computed(() =>
  attrs.value.src?.startsWith('/blog/videos/') ? attrs.value.src : null,
)
</script>

<template>
  <NodeViewWrapper
    class="article-video group/video my-6 rounded-xl border bg-card p-3"
    :class="selected ? 'border-primary ring-2 ring-primary/20' : ''"
  >
    <div contenteditable="false" class="flex items-start gap-3">
      <button
        type="button"
        data-drag-handle
        draggable="true"
        class="mt-1 inline-flex size-7 shrink-0 cursor-grab items-center justify-center rounded-lg text-muted-foreground hover:bg-muted"
        aria-label="拖动视频"
        title="拖动调整位置"
      >
        <GripVertical class="size-4" />
      </button>
      <div
        class="flex size-16 shrink-0 items-center justify-center overflow-hidden rounded-lg border bg-muted"
      >
        <img v-if="attrs.poster" :src="attrs.poster" alt="" class="size-full object-cover" />
        <Film v-else class="size-6 text-muted-foreground" aria-hidden="true" />
      </div>
      <div class="min-w-0 flex-1 space-y-2">
        <p class="text-sm font-medium" :class="attrs.raw ? 'text-destructive' : ''">
          {{ source.label }}
        </p>
        <p class="truncate font-mono text-xs text-muted-foreground" :title="source.detail">
          {{ source.detail }}
        </p>
        <input
          v-if="!attrs.raw"
          :value="attrs.title ?? ''"
          :maxlength="VIDEO_TITLE_MAX"
          aria-label="视频说明"
          placeholder="视频说明（显示为视频标题，也用于搜索引擎理解视频）"
          class="h-8 w-full rounded-lg border bg-background px-2.5 text-sm outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/30"
          @input="setTitle(($event.target as HTMLInputElement).value)"
        />
        <video
          v-if="localSrc"
          :src="localSrc"
          :poster="attrs.poster ?? undefined"
          controls
          preload="metadata"
          class="max-h-60 rounded-lg border"
        />
      </div>
      <button
        type="button"
        class="inline-flex size-7 shrink-0 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted hover:text-destructive"
        aria-label="删除视频"
        title="删除视频"
        @click="deleteNode()"
      >
        <Trash2 class="size-4" />
      </button>
    </div>
  </NodeViewWrapper>
</template>
