<script setup lang="ts">
import { NodeViewContent, NodeViewWrapper, nodeViewProps } from '@tiptap/vue-3'
import { Info, Lightbulb, TriangleAlert, X } from 'lucide-vue-next'
import { CALLOUT_OPTIONS, type CalloutKind } from './markdown'

const props = defineProps(nodeViewProps)

const icons = { tip: Lightbulb, note: Info, warning: TriangleAlert }

function unwrap() {
  const pos = props.getPos()
  if (typeof pos !== 'number') return
  // 选中提示框内的全部内容再上提，整段内容保留在原位置。
  props.editor
    .chain()
    .focus()
    .setTextSelection({ from: pos + 1, to: pos + props.node.nodeSize - 1 })
    .lift('callout')
    .run()
}
</script>

<template>
  <NodeViewWrapper
    as="aside"
    class="article-callout my-6 rounded-xl border bg-muted/60 px-4 py-3"
    :data-kind="node.attrs.kind"
  >
    <div
      contenteditable="false"
      class="mb-1 flex items-center gap-2 text-xs text-muted-foreground select-none"
    >
      <component
        :is="icons[node.attrs.kind as CalloutKind] ?? Info"
        class="size-4"
        aria-hidden="true"
      />
      <select
        :value="node.attrs.kind"
        aria-label="提示框类型"
        class="h-6 rounded-sm border bg-card px-1 text-xs"
        @change="updateAttributes({ kind: ($event.target as HTMLSelectElement).value })"
      >
        <option v-for="option in CALLOUT_OPTIONS" :key="option.value" :value="option.value">
          {{ option.label }}
        </option>
      </select>
      <button
        type="button"
        class="ml-auto inline-flex items-center gap-0.5 rounded-sm px-1 hover:text-foreground"
        title="取消提示框，保留里面的内容"
        @click="unwrap"
      >
        <X class="size-3.5" aria-hidden="true" />
        取消提示框
      </button>
    </div>
    <NodeViewContent class="article-callout-body" />
  </NodeViewWrapper>
</template>
