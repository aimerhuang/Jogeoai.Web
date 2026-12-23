<script setup lang="ts">
import { computed, ref, watch, type Component } from 'vue'
import { useDebounceFn } from '@vueuse/core'
import { Globe, MessagesSquare, Search, Tag, X } from 'lucide-vue-next'
import ModelFilter from '@/components/common/ModelFilter.vue'
import MultiSelectChip from '@/components/common/MultiSelectChip.vue'
import { Input } from '@/components/ui/input'
import type { OptionSource } from '@/composables/analyticsOptions'
import DateRangePicker from '@/views/Insights/components/DateRangePicker.vue'
import {
  clearReputationScope,
  effectiveEngines,
  hasReputationScope,
  MENTION_OPTIONS,
  normalizeSearch,
  reputationScopeDetail,
  SEARCH_MAX_LENGTH,
  type AnswerFilters,
  type MentionFilter,
} from '../logic'

/**
 * 页面顶部的筛选栏：日期、模型、提问标签、提及状态与搜索（去抖 400ms 或回车），模型点「应用」生效，其余每项改动立即生效；
 * 来自其他页面的条件（引用域名、品牌口碑下钻）以可移除的标签跟在后面。
 */
const props = defineProps<{
  filters: AnswerFilters
  /** 模型选项；生效中但不在品牌选项里的模型由模型控件自行补上。 */
  engines: OptionSource
  tags: OptionSource
  timeZone?: string
}>()
const emit = defineEmits<{
  'update:filters': [value: AnswerFilters]
  'update:engines': [value: string[]]
}>()

function update(patch: Partial<AnswerFilters>) {
  emit('update:filters', { ...props.filters, ...patch })
}

// ---------- 搜索 ----------
const draft = ref(props.filters.search)
watch(
  () => props.filters.search,
  (value) => {
    if (value !== normalizeSearch(draft.value)) draft.value = value
  },
)
function commitSearch() {
  const search = normalizeSearch(draft.value)
  if (search !== props.filters.search) update({ search })
}
const commitDebounced = useDebounceFn(commitSearch, 400)
function onInput(value: string | number) {
  draft.value = String(value)
  void commitDebounced()
}
function clearSearch() {
  draft.value = ''
  commitSearch()
}

function setMention(mention: MentionFilter) {
  if (mention !== props.filters.mention) update({ mention })
}

// ---------- 来自其他页面的条件 ----------
interface ScopeChip {
  key: string
  icon: Component
  text: string
  title?: string
  removeLabel: string
  remove: () => void
}
const scopeChips = computed<ScopeChip[]>(() => {
  const filters = props.filters
  const chips: ScopeChip[] = []
  // 域名详情抽屉「查看回答记录」带来的被引域名。
  if (filters.citedDomain) {
    const text = `引用域名：${filters.citedDomain}`
    chips.push({
      key: 'citedDomain',
      icon: Globe,
      text,
      title: text,
      removeLabel: '移除引用域名筛选',
      remove: () => update({ citedDomain: '' }),
    })
  }
  // 品牌口碑页的下钻：悬停显示具体条件。
  if (hasReputationScope(filters))
    chips.push({
      key: 'reputation',
      icon: MessagesSquare,
      text: `来自：${filters.origin || '品牌口碑'}`,
      title: reputationScopeDetail(filters),
      removeLabel: '清除来自品牌口碑的筛选',
      remove: () => emit('update:filters', clearReputationScope(filters)),
    })
  return chips
})
</script>

<template>
  <div class="flex flex-wrap items-center gap-2" role="group" aria-label="筛选回答记录">
    <DateRangePicker
      :model-value="filters.range"
      :time-zone="timeZone"
      @update:model-value="update({ range: $event })"
    />
    <ModelFilter
      :source="engines"
      :selected="effectiveEngines(filters)"
      @update:selected="emit('update:engines', $event)"
    />
    <MultiSelectChip
      :icon="Tag"
      all-label="全部标签"
      :source="tags"
      :selected="filters.tags"
      @update:selected="update({ tags: $event })"
    />
    <div
      class="inline-flex h-8 items-center gap-0.5 rounded-lg border bg-muted/40 p-0.5"
      role="group"
      aria-label="提及状态"
    >
      <button
        v-for="option in MENTION_OPTIONS"
        :key="option.value"
        type="button"
        class="h-full rounded-md px-2.5 text-xs transition-colors"
        :class="
          filters.mention === option.value
            ? 'bg-card font-medium text-primary'
            : 'text-muted-foreground hover:text-foreground'
        "
        :aria-pressed="filters.mention === option.value"
        @click="setMention(option.value)"
      >
        {{ option.label }}
      </button>
    </div>
    <div class="relative w-full sm:w-56">
      <Search
        class="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground"
        aria-hidden="true"
      />
      <Input
        :model-value="draft"
        type="text"
        placeholder="搜索提问"
        aria-label="搜索提问"
        :maxlength="SEARCH_MAX_LENGTH"
        class="h-8 pl-8 text-sm"
        :class="draft ? 'pr-8' : ''"
        @update:model-value="onInput"
        @keydown.enter.prevent="commitSearch"
      />
      <button
        v-if="draft"
        type="button"
        class="absolute top-1/2 right-2 -translate-y-1/2 rounded text-muted-foreground hover:text-foreground"
        aria-label="清除搜索"
        @click="clearSearch"
      >
        <X class="size-3.5" aria-hidden="true" />
      </button>
    </div>
    <span
      v-for="chip in scopeChips"
      :key="chip.key"
      class="inline-flex h-8 max-w-full min-w-0 items-center gap-1.5 rounded-lg border border-primary/30 bg-primary-soft/60 pr-1.5 pl-2.5 text-xs text-primary"
      :title="chip.title"
    >
      <component :is="chip.icon" class="size-3.5 shrink-0" aria-hidden="true" />
      <span class="truncate">{{ chip.text }}</span>
      <button
        type="button"
        class="inline-flex size-5 shrink-0 items-center justify-center rounded-md hover:bg-primary-soft"
        :aria-label="chip.removeLabel"
        @click="chip.remove"
      >
        <X class="size-3" aria-hidden="true" />
      </button>
    </span>
  </div>
</template>
