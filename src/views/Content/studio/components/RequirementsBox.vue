<script setup lang="ts">
import { Textarea } from '@/components/ui/textarea'
import { cn } from '@/lib/utils'
import type { ArticleStudio } from '../useArticleStudio'

/** 自定义写作要求（选填）：计数 x / 5000，超限标红并阻止提交（不截断用户输入）。 */
defineProps<{ studio: ArticleStudio }>()
</script>

<template>
  <div>
    <Textarea
      v-model="studio.requirements.value"
      rows="4"
      class="min-h-24 resize-y text-sm"
      placeholder="例如：面向采购负责人，重点解释使用场景和选择标准；语气客观，不使用夸张宣传。"
      aria-label="自定义写作要求"
      :aria-invalid="studio.requirementsInfo.value.over || undefined"
    />
    <p
      :class="
        cn(
          'mt-1 text-right text-xs tabular-nums',
          studio.requirementsInfo.value.over ? 'text-rose-700' : 'text-muted-foreground',
        )
      "
      aria-live="polite"
    >
      <span v-if="studio.requirementsInfo.value.over">超出上限，请删减后再生成，当前 </span>
      {{ studio.requirementsInfo.value.text }}
    </p>
  </div>
</template>
