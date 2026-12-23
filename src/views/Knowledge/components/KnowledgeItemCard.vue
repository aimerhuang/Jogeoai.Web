<script setup lang="ts">
import { computed } from 'vue'
import { Link2, Pencil, Trash2, TriangleAlert } from 'lucide-vue-next'
import type { BrandKnowledgeItem } from '@/api/knowledgeItems'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { dimensionMeta } from '../dimensions'
import { itemSourceMarker, itemSyncFailed, SYNC_FAILED_TEXT } from '../logic'

/** 一条知识：维度徽标、单行标题、两行截断的内容、来源标记，右侧编辑 / 删除（无权限时隐藏；窄屏移到下方，避免挤掉标题）。 */
const props = defineProps<{ item: BrandKnowledgeItem; canManage: boolean }>()
const emit = defineEmits<{ edit: [item: BrandKnowledgeItem]; remove: [item: BrandKnowledgeItem] }>()

const meta = computed(() => dimensionMeta(props.item.dimension))
const source = computed(() => itemSourceMarker(props.item))
const syncFailed = computed(() => itemSyncFailed(props.item))
</script>

<template>
  <article class="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-start sm:gap-4">
    <div class="min-w-0 flex-1">
      <div class="flex min-w-0 items-center gap-2">
        <span
          :class="[
            'inline-flex h-5.5 shrink-0 items-center gap-1 rounded-md px-1.5 text-xs font-medium',
            meta.badgeClass,
          ]"
        >
          <component :is="meta.icon" class="size-3.5" aria-hidden="true" />
          {{ meta.label }}
        </span>
        <h3 class="min-w-0 truncate text-sm font-semibold" :title="item.title">
          {{ item.title }}
        </h3>
        <Tooltip v-if="source">
          <TooltipTrigger as-child>
            <span
              tabindex="0"
              class="inline-flex size-5 shrink-0 cursor-default items-center justify-center rounded text-muted-foreground hover:text-foreground"
              :aria-label="source.url ? `${source.label}：${source.url}` : source.label"
            >
              <Link2 class="size-3.5" aria-hidden="true" />
            </span>
          </TooltipTrigger>
          <TooltipContent class="max-w-96 break-all">
            {{ source.label }}<template v-if="source.url">：{{ source.url }}</template>
          </TooltipContent>
        </Tooltip>
      </div>
      <p
        class="mt-1.5 line-clamp-2 text-sm leading-6 break-words whitespace-pre-line text-muted-foreground"
      >
        {{ item.content }}
      </p>
      <p
        v-if="syncFailed"
        class="mt-1.5 inline-flex items-center gap-1 text-xs text-amber-700"
        role="status"
      >
        <TriangleAlert class="size-3.5" aria-hidden="true" />
        {{ SYNC_FAILED_TEXT }}
      </p>
    </div>

    <div v-if="canManage" class="flex shrink-0 items-center gap-1 self-end sm:self-center">
      <Button variant="outline" @click="emit('edit', item)">
        <Pencil />
        编辑
      </Button>
      <Button variant="ghost" class="text-muted-foreground" @click="emit('remove', item)">
        <Trash2 />
        删除
      </Button>
    </div>
  </article>
</template>
