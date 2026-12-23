<script setup lang="ts">
import { computed, onScopeDispose, ref, watch } from 'vue'
import { Calendar, Check, ChevronDown, Search, Tag } from 'lucide-vue-next'
import ModelFilter from '@/components/common/ModelFilter.vue'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import type { Tag as TagView } from '@/api/tags'
import type { OptionSource } from '@/composables/analyticsOptions'
import { PRESETS, type Preset, type PromptFilters } from '../logic'

interface Source<T> {
  data: T[] | undefined
  loading: boolean
  error: string
}
/** 筛选条：时间、模型（影响提及率）、标签、搜索。 */
const props = defineProps<{
  filters: PromptFilters
  tags: Source<TagView>
  engines: OptionSource
}>()
const emit = defineEmits<{ 'update:filters': [value: PromptFilters] }>()

const presetLabel = computed(
  () => PRESETS.find((item) => item.value === props.filters.preset)?.label,
)
const tagLabel = computed(
  () => props.tags.data?.find((item) => item.tagId === props.filters.tagId)?.name ?? '提问标签',
)

// 搜索输入防抖，避免每个字符都重新拉取分组和提问。
const draft = ref(props.filters.search)
let timer: ReturnType<typeof setTimeout> | undefined
watch(draft, (value) => {
  clearTimeout(timer)
  timer = setTimeout(() => {
    if (value.trim() !== props.filters.search)
      emit('update:filters', { ...props.filters, search: value.trim() })
  }, 400)
})
watch(
  () => props.filters.search,
  (value) => {
    if (value !== draft.value.trim()) draft.value = value
  },
)
onScopeDispose(() => clearTimeout(timer))

function setPreset(preset: Preset) {
  emit('update:filters', { ...props.filters, preset })
}
function setTag(tagId: string) {
  emit('update:filters', { ...props.filters, tagId })
}
</script>

<template>
  <div class="flex flex-wrap items-center gap-2">
    <span class="text-xs text-muted-foreground">筛选:</span>
    <DropdownMenu>
      <DropdownMenuTrigger as-child>
        <button type="button" class="filter-chip filter-chip-active">
          <Calendar class="size-3.5" />
          <span>{{ presetLabel }}</span>
          <ChevronDown class="size-3.5 opacity-60" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" class="w-40">
        <DropdownMenuItem v-for="item in PRESETS" :key="item.value" @select="setPreset(item.value)">
          <span class="flex-1">{{ item.label }}</span>
          <Check v-if="item.value === filters.preset" class="size-4 text-primary" />
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>

    <ModelFilter
      :source="engines"
      :selected="filters.engines"
      @update:selected="emit('update:filters', { ...filters, engines: $event })"
    />

    <DropdownMenu>
      <DropdownMenuTrigger as-child>
        <button
          type="button"
          class="filter-chip"
          :class="{ 'filter-chip-active': !!filters.tagId }"
          :disabled="tags.loading || !!tags.error"
          :title="tags.error ? `标签加载失败：${tags.error}` : undefined"
        >
          <Tag class="size-3.5" />
          <span class="max-w-32 truncate">{{ tagLabel }}</span>
          <ChevronDown class="size-3.5 opacity-60" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" class="max-h-80 w-52 overflow-y-auto">
        <DropdownMenuItem @select="setTag('')">
          <span class="flex-1">全部标签</span>
          <Check v-if="!filters.tagId" class="size-4 text-primary" />
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem v-if="!tags.data?.length" disabled>暂无标签</DropdownMenuItem>
        <DropdownMenuItem v-for="tag in tags.data" :key="tag.tagId" @select="setTag(tag.tagId)">
          <span class="flex-1 truncate">{{ tag.name }}</span>
          <Check v-if="tag.tagId === filters.tagId" class="size-4 text-primary" />
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>

    <label class="filter-chip w-44 cursor-text focus-within:border-primary/40">
      <Search class="size-3.5 text-muted-foreground" />
      <input
        v-model="draft"
        type="search"
        placeholder="搜索提问"
        class="w-full bg-transparent text-xs outline-none placeholder:text-muted-foreground"
        aria-label="搜索提问"
      />
    </label>
  </div>
</template>

<style scoped>
@reference "@/style.css";
.filter-chip {
  @apply inline-flex h-8 items-center gap-1.5 rounded-lg border bg-card px-2.5 text-xs text-foreground/80 transition-colors hover:bg-muted disabled:cursor-not-allowed disabled:opacity-60;
}
.filter-chip-active {
  @apply border-primary/40 text-primary;
}
</style>
