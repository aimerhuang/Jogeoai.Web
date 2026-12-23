<script setup lang="ts">
import { computed } from 'vue'
import { NodeViewWrapper, nodeViewProps } from '@tiptap/vue-3'
import { GripVertical, Trash2, TriangleAlert } from 'lucide-vue-next'
import { IMAGE_ALT_MAX, IMAGE_CAPTION_MAX } from '../logic'

const props = defineProps(nodeViewProps)

const alt = computed(() => String(props.node.attrs.alt ?? ''))
const caption = computed(() => String(props.node.attrs.title ?? ''))
const missingAlt = computed(() => !alt.value.trim())

function setAlt(value: string) {
  props.updateAttributes({ alt: value.slice(0, IMAGE_ALT_MAX) })
}
function setCaption(value: string) {
  props.updateAttributes({ title: value.slice(0, IMAGE_CAPTION_MAX) || null })
}
</script>

<template>
  <NodeViewWrapper
    as="figure"
    class="article-image group/image my-6 rounded-xl border bg-card p-3"
    :class="selected ? 'border-primary ring-2 ring-primary/20' : ''"
  >
    <div class="relative">
      <img
        :src="node.attrs.src"
        :alt="alt"
        draggable="false"
        class="mx-auto h-auto max-h-[480px] max-w-full rounded-lg"
      />
      <button
        type="button"
        data-drag-handle
        draggable="true"
        class="absolute top-2 left-2 inline-flex size-7 cursor-grab items-center justify-center rounded-lg border bg-card text-muted-foreground opacity-0 group-hover/image:opacity-100"
        aria-label="拖动图片"
        title="拖动调整位置"
      >
        <GripVertical class="size-4" />
      </button>
      <button
        type="button"
        class="absolute top-2 right-2 inline-flex size-7 items-center justify-center rounded-lg border bg-card text-muted-foreground opacity-0 group-hover/image:opacity-100 hover:text-destructive focus-visible:opacity-100"
        aria-label="删除图片"
        title="删除图片"
        @click="deleteNode()"
      >
        <Trash2 class="size-4" />
      </button>
    </div>
    <div contenteditable="false" class="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
      <label class="flex flex-col gap-1">
        <span class="flex items-center gap-1 text-xs font-medium text-muted-foreground">
          替代文字 alt
          <span v-if="missingAlt" class="inline-flex items-center gap-0.5 text-amber-700">
            <TriangleAlert class="size-3" aria-hidden="true" />
            必填
          </span>
        </span>
        <input
          :value="alt"
          :maxlength="IMAGE_ALT_MAX"
          data-image-alt
          placeholder="描述图片内容，例如：GEO 优化流程图"
          class="h-8 rounded-lg border bg-background px-2.5 text-sm outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/30"
          :class="missingAlt ? 'border-amber-300' : ''"
          @input="setAlt(($event.target as HTMLInputElement).value)"
        />
      </label>
      <label class="flex flex-col gap-1">
        <span class="text-xs font-medium text-muted-foreground">图注（可选，显示在图片下方）</span>
        <input
          :value="caption"
          :maxlength="IMAGE_CAPTION_MAX"
          placeholder="例如：图 1　GEO 优化流程"
          class="h-8 rounded-lg border bg-background px-2.5 text-sm outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/30"
          @input="setCaption(($event.target as HTMLInputElement).value)"
        />
      </label>
    </div>
  </NodeViewWrapper>
</template>
