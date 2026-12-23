<script setup lang="ts">
import { Check, FileText, Sparkles, WandSparkles } from 'lucide-vue-next'
import type { CreationMethod } from './logic'

/** 步骤 1 的三种添加方式；单选卡片，可随时切换。compact：只显示图标与标题的分段切换。 */
defineProps<{ compact?: boolean }>()
const model = defineModel<CreationMethod>({ required: true })

const methods = [
  {
    value: 'ai' as const,
    title: 'AI 推荐',
    description: 'AI 基于品牌信息推荐监测方向，勾选确认即可添加',
    hint: '适合还没想好测什么',
    icon: WandSparkles,
  },
  {
    value: 'keyword' as const,
    title: '从核心词拓展',
    short: '核心词拓展',
    description: '选择或输入核心词，拓展 10 个相关提问后批量添加',
    hint: '适合已有品牌词或品类词',
    icon: Sparkles,
  },
  {
    value: 'import' as const,
    title: '粘贴导入',
    description: '粘贴文本，一次创建多条监测问题',
    hint: '适合已有整理好的清单',
    icon: FileText,
  },
]
</script>

<template>
  <div v-if="compact" class="flex w-full rounded-lg bg-muted p-0.5 sm:inline-flex sm:w-auto" role="radiogroup" aria-label="选择监测问题的方式">
    <button
      v-for="method in methods"
      :key="method.value"
      type="button"
      role="radio"
      :aria-checked="model === method.value"
      class="flex flex-1 items-center justify-center gap-1.5 rounded-md px-3 py-1 text-sm whitespace-nowrap transition-colors"
      :class="model === method.value ? 'bg-card font-medium text-primary shadow-xs' : 'text-muted-foreground hover:text-foreground'"
      @click="model = method.value"
    >
      <component :is="method.icon" class="size-4 shrink-0" aria-hidden="true" />
      {{ method.short ?? method.title }}
    </button>
  </div>
  <div v-else class="grid grid-cols-1 gap-3 md:grid-cols-3" role="radiogroup" aria-label="选择监测问题的方式">
    <button
      v-for="method in methods"
      :key="method.value"
      type="button"
      role="radio"
      :aria-checked="model === method.value"
      class="relative flex flex-col items-start gap-2 rounded-xl border-2 p-4 text-left transition-colors"
      :class="model === method.value ? 'border-primary/60 bg-primary-soft/60' : 'border-border bg-card hover:bg-muted/40'"
      @click="model = method.value"
    >
      <span
        v-if="model === method.value"
        class="absolute top-3 right-3 flex size-5 items-center justify-center rounded-full bg-primary text-primary-foreground"
        aria-hidden="true"
      >
        <Check class="size-3.5" />
      </span>
      <span
        class="flex size-10 items-center justify-center rounded-lg"
        :class="model === method.value ? 'bg-primary text-primary-foreground' : 'bg-muted text-muted-foreground'"
      >
        <component :is="method.icon" class="size-5" aria-hidden="true" />
      </span>
      <span class="text-base font-semibold" :class="model === method.value ? 'text-primary' : ''">
        {{ method.title }}
      </span>
      <span class="min-h-10 text-sm text-muted-foreground">{{ method.description }}</span>
      <span
        class="rounded-md px-2 py-0.5 text-xs"
        :class="model === method.value ? 'bg-primary-soft text-primary' : 'bg-muted text-muted-foreground'"
      >
        {{ method.hint }}
      </span>
    </button>
  </div>
</template>
