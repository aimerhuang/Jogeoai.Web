<script setup lang="ts">
import { computed, ref } from 'vue'
import { ChevronDown, ListFilter, Search } from 'lucide-vue-next'
import { Checkbox } from '@/components/ui/checkbox'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import type { Option, OptionSource } from '@/composables/analyticsOptions'
import { filterChipClass } from './filterChip'

/**
 * 「提问范围」：一个面板分「分组」「标签」两段，传入 promptOptions 时多一段带搜索的「具体提问」。
 * 取代原来的分组、标签、具体提问三个下拉；三个 v-model 与页面原有的筛选字段一一对应，勾选即生效，
 * 请求参数与地址栏参数不变。
 */
const props = defineProps<{
  groupOptions: OptionSource
  tagOptions: OptionSource
  promptOptions?: OptionSource
}>()
const groupIds = defineModel<string[]>('groupIds', { required: true })
const tags = defineModel<string[]>('tags', { required: true })
const promptIds = defineModel<string[]>('promptIds', { default: () => [] })

const count = computed(
  () =>
    groupIds.value.length + tags.value.length + (props.promptOptions ? promptIds.value.length : 0),
)
const label = computed(() => (count.value ? `已选 ${count.value} 项` : '全部提问'))
const query = ref('')
const visiblePrompts = computed(() => {
  const keyword = query.value.trim().toLowerCase()
  const options = props.promptOptions?.data ?? []
  return keyword
    ? options.filter((option) => option.label.toLowerCase().includes(keyword))
    : options
})

type Section = {
  key: 'groupIds' | 'tags' | 'promptIds'
  title: string
  source: OptionSource
  options: Option[]
  model: { value: string[] }
}
const sections = computed<Section[]>(() => [
  {
    key: 'groupIds',
    title: '分组',
    source: props.groupOptions,
    options: props.groupOptions.data ?? [],
    model: groupIds,
  },
  {
    key: 'tags',
    title: '标签',
    source: props.tagOptions,
    options: props.tagOptions.data ?? [],
    model: tags,
  },
  ...(props.promptOptions
    ? [
        {
          key: 'promptIds' as const,
          title: '具体提问',
          source: props.promptOptions,
          options: visiblePrompts.value,
          model: promptIds,
        },
      ]
    : []),
])

function toggle(model: { value: string[] }, value: string, on: boolean) {
  model.value = on
    ? [...new Set([...model.value, value])]
    : model.value.filter((item) => item !== value)
}
function clear() {
  groupIds.value = []
  tags.value = []
  if (props.promptOptions) promptIds.value = []
}
function emptyText(section: Section) {
  if (section.source.loading) return '加载中…'
  if (section.source.error) return `加载失败：${section.source.error}`
  return section.key === 'promptIds' && query.value.trim() ? '没有匹配的提问' : '暂无可选项'
}
</script>

<template>
  <Popover>
    <PopoverTrigger as-child>
      <button
        type="button"
        :class="filterChipClass(count > 0)"
        :aria-label="`提问范围：${label}`"
        data-prompt-scope
      >
        <ListFilter class="size-3.5" aria-hidden="true" />
        <span class="max-w-40 truncate">{{ label }}</span>
        <ChevronDown class="size-3.5 opacity-60" aria-hidden="true" />
      </button>
    </PopoverTrigger>
    <PopoverContent align="start" class="w-80 gap-0 p-0">
      <div class="flex items-center border-b px-3 py-2.5">
        <p class="text-sm font-medium">提问范围</p>
        <button
          v-if="count"
          type="button"
          class="ml-auto text-xs text-primary hover:underline"
          @click="clear"
        >
          清除
        </button>
      </div>
      <div class="max-h-96 overflow-y-auto">
        <section
          v-for="section in sections"
          :key="section.key"
          class="border-b px-2 py-2 last:border-b-0"
          :aria-label="section.title"
        >
          <p class="px-2 pb-1 text-xs font-medium text-muted-foreground">
            {{ section.title }}
            <span v-if="section.model.value.length" class="tabular-nums">
              · 已选 {{ section.model.value.length }}
            </span>
          </p>
          <label
            v-if="section.key === 'promptIds'"
            class="mx-1 mb-1 flex h-8 items-center gap-1.5 rounded-lg border bg-card px-2 text-xs focus-within:border-primary/40"
          >
            <Search class="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
            <input
              v-model="query"
              type="search"
              placeholder="搜索提问"
              class="w-full min-w-0 bg-transparent outline-none placeholder:text-muted-foreground"
              aria-label="搜索提问"
            />
          </label>
          <p v-if="!section.options.length" class="px-2 py-1.5 text-xs text-muted-foreground">
            {{ emptyText(section) }}
          </p>
          <ul v-else class="space-y-0.5">
            <li v-for="option in section.options" :key="option.value">
              <label
                class="flex min-h-8 cursor-pointer items-center gap-2 rounded-lg px-2 py-1 text-sm transition-colors hover:bg-muted"
                :title="option.label"
              >
                <Checkbox
                  :model-value="section.model.value.includes(option.value)"
                  @update:model-value="(on) => toggle(section.model, option.value, on === true)"
                />
                <span class="min-w-0 flex-1 truncate">{{ option.label }}</span>
                <span
                  v-if="option.count !== undefined"
                  class="shrink-0 text-xs text-muted-foreground tabular-nums"
                >
                  {{ option.count }}
                </span>
              </label>
            </li>
          </ul>
        </section>
      </div>
    </PopoverContent>
  </Popover>
</template>
