<script setup lang="ts">
import { ExternalLink, Loader2 } from 'lucide-vue-next'
import { RouterLink } from 'vue-router'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import type { ArticleStudio } from '../useArticleStudio'

/** 品牌知识库：自动引用条数（来自 prepare 的素材预览）+「维护知识库」新标签页打开。 */
defineProps<{ studio: ArticleStudio }>()
</script>

<template>
  <div class="flex min-h-9 flex-wrap items-center gap-x-3 gap-y-2">
    <p
      v-if="studio.selectedLoading.value"
      class="flex min-w-48 flex-1 items-center gap-1.5 text-sm text-muted-foreground"
    >
      <Loader2 class="size-3.5 animate-spin" aria-hidden="true" />
      正在自动引用知识库…
    </p>
    <p
      v-else-if="studio.selectedReady.value"
      :class="
        cn(
          'min-w-48 flex-1 text-sm',
          studio.knowledge.value.tone === 'warn' && 'text-amber-800',
          studio.knowledge.value.tone === 'muted' && 'text-muted-foreground',
        )
      "
    >
      {{ studio.knowledge.value.text }}
    </p>
    <p v-else class="min-w-48 flex-1 text-sm text-muted-foreground">选择问题后自动引用相关知识。</p>
    <Button variant="outline" size="sm" as-child>
      <RouterLink :to="{ name: 'Knowledge' }" target="_blank">
        维护知识库
        <ExternalLink aria-hidden="true" />
      </RouterLink>
    </Button>
  </div>
</template>
