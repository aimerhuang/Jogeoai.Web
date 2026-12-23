<script setup lang="ts">
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'

/** 有提示文字时用可聚焦的 span 包住插槽（禁用按钮本身不触发 Tooltip）；没有时原样渲染。 */
withDefaults(defineProps<{ text?: string | null; block?: boolean }>(), {
  text: '',
  block: false,
})
</script>

<template>
  <Tooltip v-if="text">
    <TooltipTrigger as-child>
      <span tabindex="0" class="rounded-lg" :class="block ? 'flex w-full' : 'inline-flex shrink-0'">
        <slot />
      </span>
    </TooltipTrigger>
    <TooltipContent>{{ text }}</TooltipContent>
  </Tooltip>
  <slot v-else />
</template>
