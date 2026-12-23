<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { Check, ChevronDown, Plus, Search } from 'lucide-vue-next'
import { tagClass } from '@/components/common/tag'
import { cn } from '@/lib/utils'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { GROUP_NAME_MAX, groupKey, groupPickerOptions, type GroupRef } from './logic'

/**
 * 分组单选：列出品牌全部已有分组（含刚新建的空分组）与本批将新建的分组，可搜索；
 * 搜索词不与任何分组同名时可直接新建。值为分组名，'' 表示默认分组（等于提问句），null 表示未统一。
 */
const props = withDefaults(
  defineProps<{
    modelValue: string | null
    groups: readonly GroupRef[]
    pendingNames?: readonly string[]
    placeholder?: string
    defaultLabel?: string
    ariaLabel?: string
    triggerClass?: string
  }>(),
  {
    pendingNames: () => [],
    placeholder: '选择分组',
    defaultLabel: '默认（同提问句）',
    ariaLabel: '分组',
    triggerClass: undefined,
  },
)
const emit = defineEmits<{ 'update:modelValue': [value: string] }>()

const open = ref(false)
const keyword = ref('')
watch(open, (value) => {
  if (value) keyword.value = ''
})

const existingKeys = computed(() => new Set(props.groups.map((group) => groupKey(group.name))))
const picker = computed(() => groupPickerOptions(props.groups, props.pendingNames, keyword.value))
const currentKey = computed(() => (props.modelValue ? groupKey(props.modelValue) : props.modelValue))
const isNew = computed(() => !!props.modelValue && !existingKeys.value.has(groupKey(props.modelValue)))
const label = computed(() => {
  if (props.modelValue === null) return props.placeholder
  return props.modelValue || props.defaultLabel
})

function choose(value: string) {
  emit('update:modelValue', value)
  open.value = false
}
function onEnter() {
  if (picker.value.create) choose(picker.value.create)
  else if (picker.value.options.length) choose(picker.value.options[0]!.name)
}
</script>

<template>
  <Popover v-model:open="open">
    <PopoverTrigger as-child>
      <button
        type="button"
        :aria-label="ariaLabel"
        :title="modelValue || undefined"
        :class="
          cn(
            'flex h-8 min-w-0 items-center gap-1 rounded-lg border bg-card px-2 text-left text-xs hover:bg-muted',
            triggerClass,
          )
        "
      >
        <span class="min-w-0 flex-1 truncate" :class="modelValue ? '' : 'text-muted-foreground'">{{ label }}</span>
        <span v-if="isNew" :class="tagClass('neutral', 'h-4 px-1')">新</span>
        <ChevronDown class="size-3.5 shrink-0 opacity-60" aria-hidden="true" />
      </button>
    </PopoverTrigger>
    <PopoverContent align="end" class="w-[min(18rem,calc(100vw-2rem))] gap-0 p-0">
      <div class="flex items-center gap-2 border-b px-3 py-2">
        <Search class="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
        <input
          v-model="keyword"
          type="search"
          :maxlength="GROUP_NAME_MAX"
          class="h-7 min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground"
          placeholder="搜索或输入新分组名"
          aria-label="搜索或输入新分组名"
          @keydown.enter.prevent="onEnter"
        />
      </div>
      <ul class="max-h-64 overflow-y-auto py-1" role="listbox" :aria-label="ariaLabel">
        <li v-if="picker.create">
          <button
            type="button"
            role="option"
            :aria-selected="false"
            class="flex w-full items-center gap-2 px-3 py-1.5 text-left text-sm text-primary hover:bg-muted"
            @click="choose(picker.create)"
          >
            <Plus class="size-3.5 shrink-0" aria-hidden="true" />
            <span class="min-w-0 flex-1 truncate">新建分组「{{ picker.create }}」</span>
          </button>
        </li>
        <li v-if="!keyword.trim()">
          <button
            type="button"
            role="option"
            :aria-selected="modelValue === ''"
            class="flex w-full items-center gap-2 px-3 py-1.5 text-left text-sm hover:bg-muted"
            @click="choose('')"
          >
            <Check class="size-3.5 shrink-0" :class="modelValue === '' ? '' : 'invisible'" aria-hidden="true" />
            <span class="min-w-0 flex-1 truncate text-muted-foreground">{{ defaultLabel }}</span>
          </button>
        </li>
        <li v-for="option in picker.options" :key="option.name">
          <button
            type="button"
            role="option"
            :aria-selected="currentKey === groupKey(option.name)"
            class="flex w-full items-center gap-2 px-3 py-1.5 text-left text-sm hover:bg-muted"
            :title="option.name"
            @click="choose(option.name)"
          >
            <Check
              class="size-3.5 shrink-0"
              :class="currentKey === groupKey(option.name) ? '' : 'invisible'"
              aria-hidden="true"
            />
            <span class="min-w-0 flex-1 truncate">{{ option.name }}</span>
            <span v-if="!option.existing" :class="tagClass('neutral')">将新建</span>
          </button>
        </li>
        <li
          v-if="!picker.options.length && !picker.create"
          class="px-3 py-4 text-center text-xs text-muted-foreground"
        >
          {{ keyword.trim() ? '没有匹配的分组' : '暂无分组，输入名称即可新建' }}
        </li>
      </ul>
    </PopoverContent>
  </Popover>
</template>
