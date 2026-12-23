<script setup lang="ts">
import { computed } from 'vue'
import { Info, Loader2 } from 'lucide-vue-next'
import { tagClass } from '@/components/common/tag'
import { cn } from '@/lib/utils'
import { ARTICLE_TYPE_TEXT } from '../logic'
import type { ArticleStudio } from '../useArticleStudio'

/** 文章类型：默认用后端推荐的，可改；不可用的置灰并显示后端给的原因。原生单选框，方向键可切换。 */
const props = defineProps<{ studio: ArticleStudio; canWrite: boolean }>()

const view = computed(() =>
  props.studio.selectedReady.value ? props.studio.articleTypes.value : null,
)
const options = computed(() =>
  (view.value?.options ?? []).map((option) => ({
    ...option,
    ...ARTICLE_TYPE_TEXT[option.type],
    checked: option.type === props.studio.articleType.value,
    detected: option.type === view.value?.detected,
    disabled: !option.available || !props.canWrite,
  })),
)
</script>

<template>
  <div>
    <fieldset v-if="view" class="grid grid-cols-1 gap-2 sm:grid-cols-3">
      <legend class="sr-only">文章类型</legend>
      <label
        v-for="option in options"
        :key="option.type"
        :data-type="option.type"
        :class="
          cn(
            'flex flex-col gap-1 rounded-lg border px-3 py-2.5 transition-colors has-focus-visible:border-ring has-focus-visible:ring-3 has-focus-visible:ring-ring/50',
            option.checked && 'border-primary bg-primary-soft',
            !option.disabled && 'cursor-pointer',
            !option.disabled && !option.checked && 'hover:bg-muted/60',
            !option.available && 'bg-muted/40 text-muted-foreground',
          )
        "
      >
        <input
          type="radio"
          name="article-type"
          class="sr-only"
          :value="option.type"
          :checked="option.checked"
          :disabled="option.disabled"
          @change="studio.setArticleType(option.type)"
        />
        <span class="flex flex-wrap items-center gap-1.5 text-sm font-medium">
          <span :class="option.checked && 'text-primary'">{{ option.label }}</span>
          <span v-if="option.detected" :class="tagClass()">系统判定</span>
        </span>
        <span class="text-xs text-muted-foreground">{{ option.hint }}</span>
        <span v-if="!option.available" class="text-xs text-amber-800">
          {{ option.unavailableReasonLabel || '当前不可用' }}
        </span>
      </label>
    </fieldset>
    <p
      v-else-if="studio.selectedLoading.value"
      class="flex min-h-9 items-center gap-1.5 text-sm text-muted-foreground"
    >
      <Loader2 class="size-3.5 animate-spin" aria-hidden="true" />
      正在判定文章类型…
    </p>
    <p v-else class="flex min-h-9 items-center text-sm text-muted-foreground">
      选择问题后自动判定。
    </p>
    <p
      v-if="view && studio.articleTypeNotice.value"
      class="mt-2 flex items-start gap-1.5 text-xs text-amber-800"
      role="status"
    >
      <Info class="mt-px size-3.5 shrink-0" aria-hidden="true" />
      {{ studio.articleTypeNotice.value }}
    </p>
  </div>
</template>
