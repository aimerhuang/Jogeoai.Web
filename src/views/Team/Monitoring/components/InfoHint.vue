<script setup lang="ts">
import { Info } from 'lucide-vue-next'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'

/** ⓘ 说明：点击（或键盘回车 / 空格）展开，悬停显示同一文字（title）。 */
defineProps<{
  /** 按钮的可读名称，如「官方接口说明」。 */
  label: string
  /** 说明文字；多段用数组。 */
  text: string | string[]
}>()
</script>

<template>
  <Popover>
    <PopoverTrigger as-child>
      <button
        type="button"
        class="inline-flex size-5 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
        :aria-label="label"
        :title="Array.isArray(text) ? text.join('\n') : text"
      >
        <Info class="size-3.5" aria-hidden="true" />
      </button>
    </PopoverTrigger>
    <PopoverContent align="start" class="w-72 gap-1.5 text-xs leading-5">
      <p v-for="(line, index) in Array.isArray(text) ? text : [text]" :key="index">{{ line }}</p>
    </PopoverContent>
  </Popover>
</template>
