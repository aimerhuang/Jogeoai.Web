<script setup lang="ts">
import { computed, type FunctionalComponent, type VNodeChild } from 'vue'
import { renderAnswerMarkdown } from '@/utils/answerMarkdown'

/** 安全 Markdown 渲染（VNode，不经过 v-html）；解析失败时退回纯文本并提示。 */
const props = defineProps<{ source: string }>()
const rendered = computed(() => renderAnswerMarkdown(props.source))
const Nodes: FunctionalComponent<{ nodes: VNodeChild[] }> = (p) => p.nodes
Nodes.props = ['nodes']
</script>

<template>
  <div>
    <div class="break-words text-sm text-foreground [&>:first-child]:mt-0 [&>:last-child]:mb-0">
      <Nodes :nodes="rendered.nodes" />
    </div>
    <p v-if="rendered.failed" class="mt-2 text-xs text-muted-foreground">
      正文格式解析失败，已按纯文本显示。
    </p>
  </div>
</template>
