<script setup lang="ts">
import { computed } from 'vue'
import { CircleAlert, Info, Loader2, Sparkles } from 'lucide-vue-next'
import { Button } from '@/components/ui/button'
import { costText, submitLabel } from '../logic'
import type { ArticleStudio } from '../useArticleStudio'

/** 第 1 步底部的提交行：生成按钮、本次消耗与可用积分、不能生成的原因，以及「返回当前稿件」。 */
const props = defineProps<{ studio: ArticleStudio }>()
const emit = defineEmits<{ submit: [] }>()

const studio = computed(() => props.studio)
const regenerate = computed(() => !!studio.value.targetArticleId.value)
const existing = computed(() => studio.value.existingArticle.value)
const replaying = computed(() => !!studio.value.replayable.value)
const blocked = computed(() => !replaying.value && !studio.value.status.value.ready)
const regenerateNote = computed(() => {
  if (!regenerate.value) return ''
  return existing.value?.hasPublication &&
    existing.value.articleId === studio.value.targetArticleId.value
    ? '当前稿件已有发布链接，重新生成将新建一篇文章。'
    : '重新生成会在同一篇文章新增版本，旧内容保留在版本历史中。'
})
</script>

<template>
  <div class="space-y-2">
    <div class="flex flex-wrap items-center gap-x-4 gap-y-2">
      <Button size="lg" class="px-4" :disabled="!studio.canSubmit.value" @click="emit('submit')">
        <Loader2 v-if="studio.submitting.value" class="animate-spin" />
        <Sparkles v-else />
        {{ submitLabel(regenerate) }}
      </Button>
      <p v-if="studio.prepare.value" class="text-xs text-muted-foreground tabular-nums">
        {{ costText(studio.unitPrice.value, studio.availableCredits.value) }}
      </p>
      <Button
        v-if="existing"
        variant="ghost"
        size="lg"
        class="ml-auto"
        @click="studio.openExisting()"
      >
        返回当前稿件
      </Button>
    </div>

    <p role="status" class="text-xs">
      <span
        v-if="studio.selectedLoading.value"
        class="flex items-center gap-1.5 text-muted-foreground"
      >
        <Loader2 class="size-3.5 shrink-0 animate-spin" aria-hidden="true" />
        {{ studio.status.value.text }}
      </span>
      <span v-else-if="replaying" class="flex items-start gap-1.5 text-muted-foreground">
        <Info class="mt-px size-3.5 shrink-0" aria-hidden="true" />
        上次提交结果未知，再次点击将重放同一请求，不会重复扣费
      </span>
      <span v-else-if="blocked" class="flex items-start gap-1.5 text-amber-800">
        <CircleAlert class="mt-px size-3.5 shrink-0" aria-hidden="true" />
        {{ studio.status.value.text }}
      </span>
      <span v-else class="sr-only">{{ studio.status.value.text }}</span>
    </p>

    <p v-if="regenerateNote" class="text-xs text-muted-foreground">{{ regenerateNote }}</p>
    <p v-if="studio.submitError.value" class="text-xs text-rose-700" role="alert">
      {{ studio.submitError.value }}
    </p>
  </div>
</template>
