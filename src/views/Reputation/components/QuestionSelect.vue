<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { Check, ChevronDown, MessageSquareText, Search } from 'lucide-vue-next'
import { filterChipClass } from '@/components/common/filterChip'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import type { OptionSource } from '@/composables/analyticsOptions'

/** 监测问题多选：显示问题总数，支持关键词搜索；选项只列当前品牌的问题。 */
const props = defineProps<{ source: OptionSource; selected: string[] }>()
const emit = defineEmits<{ 'update:selected': [value: string[]] }>()

const open = ref(false)
const keyword = ref('')
watch(open, (value) => {
  if (value) keyword.value = ''
})
const total = computed(() => props.source.data?.length)
const summary = computed(() => {
  if (!props.selected.length)
    return total.value === undefined ? '全部监测问题' : `全部监测问题 ${total.value}`
  if (props.selected.length === 1) {
    const label = props.source.data?.find((o) => o.value === props.selected[0])?.label
    return label ?? '已选 1 个问题'
  }
  return `已选 ${props.selected.length} 个问题`
})
const visible = computed(() => {
  const text = keyword.value.trim().toLowerCase()
  const options = props.source.data ?? []
  return text ? options.filter((o) => o.label.toLowerCase().includes(text)) : options
})
function toggle(value: string) {
  emit(
    'update:selected',
    props.selected.includes(value)
      ? props.selected.filter((v) => v !== value)
      : [...props.selected, value],
  )
}
</script>

<template>
  <Popover v-model:open="open">
    <PopoverTrigger as-child>
      <button
        type="button"
        :class="filterChipClass(selected.length > 0)"
        :disabled="source.loading || !!source.error"
        :title="source.error ? `选项加载失败：${source.error}` : undefined"
      >
        <MessageSquareText class="size-3.5" aria-hidden="true" />
        <span class="max-w-48 truncate">{{ summary }}</span>
        <ChevronDown class="size-3.5 opacity-60" aria-hidden="true" />
      </button>
    </PopoverTrigger>
    <PopoverContent align="start" class="w-[min(22rem,calc(100vw-2rem))] gap-0 p-0">
      <div class="flex items-center gap-2 border-b px-3 py-2">
        <Search class="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
        <input
          v-model="keyword"
          type="search"
          class="h-7 min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground"
          placeholder="搜索监测问题"
          aria-label="搜索监测问题"
        />
      </div>
      <div class="flex items-center justify-between px-3 py-1.5 text-xs text-muted-foreground">
        <span>共 {{ total ?? 0 }} 个，已选 {{ selected.length }} 个</span>
        <button
          v-if="selected.length"
          type="button"
          class="text-primary hover:underline"
          @click="emit('update:selected', [])"
        >
          清除（全部问题）
        </button>
      </div>
      <ul class="max-h-72 overflow-y-auto pb-1" role="listbox" aria-multiselectable="true">
        <li v-if="!visible.length" class="px-3 py-4 text-center text-xs text-muted-foreground">
          {{ source.data?.length ? '没有匹配的问题' : '暂无监测问题' }}
        </li>
        <li v-for="option in visible" :key="option.value">
          <button
            type="button"
            role="option"
            :aria-selected="selected.includes(option.value)"
            class="flex w-full items-start gap-2 px-3 py-1.5 text-left text-sm hover:bg-muted"
            :title="option.label"
            @click="toggle(option.value)"
          >
            <span
              class="mt-0.5 inline-flex size-4 shrink-0 items-center justify-center rounded border"
              :class="
                selected.includes(option.value)
                  ? 'border-primary bg-primary text-primary-foreground'
                  : 'bg-card'
              "
            >
              <Check v-if="selected.includes(option.value)" class="size-3" aria-hidden="true" />
            </span>
            <span class="line-clamp-2 min-w-0 flex-1">{{ option.label }}</span>
          </button>
        </li>
      </ul>
    </PopoverContent>
  </Popover>
</template>
