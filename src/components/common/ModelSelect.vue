<script setup lang="ts">
import { computed, ref } from 'vue'
import { Check } from 'lucide-vue-next'
import ModelMark from '@/components/common/ModelMark.vue'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import type { OptionSource } from '@/composables/analyticsOptions'
import { cn } from '@/lib/utils'
import { engineChoices, groupOptions, modelFilterLabel } from '@/utils/modelGroup'
import ModelFilterTrigger from './ModelFilterTrigger.vue'

/**
 * 「模型」单选下拉（团队视图与内容管理的接口只接受一个模型）。触发器与面板与多选 ModelFilter 同一样式：
 * 第一项「全部模型」，其余按「国内大模型」「国外大模型」分组、两列带图标列出，不能整组选择；点选即生效。
 * modelValue 为空字符串表示全部模型。
 */
const props = defineProps<{
  source: OptionSource
  modelValue: string
}>()
const emit = defineEmits<{ 'update:modelValue': [value: string] }>()

const open = ref(false)
const choices = computed(() =>
  engineChoices(props.source.data, props.modelValue ? [props.modelValue] : []),
)
const sections = computed(() => groupOptions(choices.value))
const applied = computed(() =>
  props.modelValue ? [props.modelValue] : choices.value.map((choice) => choice.value),
)
const label = computed(() =>
  modelFilterLabel(props.modelValue ? [props.modelValue] : [], choices.value),
)
const hint = computed(() => {
  if (props.source.error) return `模型加载失败：${props.source.error}`
  if (props.source.loading) return '模型加载中…'
  return undefined
})

function pick(value: string) {
  if (value !== props.modelValue) emit('update:modelValue', value)
  open.value = false
}

function optionClass(active: boolean) {
  return cn(
    'flex h-9 w-full items-center gap-2 rounded-lg px-2 text-left text-sm transition-colors focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none',
    active ? 'bg-primary-soft font-medium text-primary' : 'hover:bg-muted',
  )
}
</script>

<template>
  <Popover v-model:open="open">
    <PopoverTrigger as-child>
      <ModelFilterTrigger
        :choices="choices"
        :applied="applied"
        :label="label"
        :active="!!modelValue"
        :disabled="source.loading || (!!source.error && !modelValue)"
        :title="hint"
        :aria-busy="source.loading"
        :aria-label="`模型：${label}`"
        data-model-select
      />
    </PopoverTrigger>
    <PopoverContent
      align="start"
      class="max-h-(--reka-popover-content-available-height) w-[min(26rem,calc(100vw-2rem))] gap-0 p-0"
    >
      <div class="flex items-center border-b px-3 py-2.5">
        <p class="text-sm font-medium">模型</p>
      </div>
      <div class="min-h-0 space-y-2 overflow-y-auto p-2" role="radiogroup" aria-label="模型">
        <button
          type="button"
          role="radio"
          :aria-checked="!modelValue"
          :class="optionClass(!modelValue)"
          @click="pick('')"
        >
          <span class="flex-1 truncate">全部模型</span>
          <Check v-if="!modelValue" class="size-4 shrink-0" aria-hidden="true" />
        </button>
        <section v-for="section in sections" :key="section.group" :aria-label="section.label">
          <p class="flex h-8 items-center px-2 text-xs font-medium text-muted-foreground">
            {{ section.label }}
            <span class="ml-auto font-normal tabular-nums">{{ section.options.length }}</span>
          </p>
          <ul class="grid grid-cols-2 gap-1">
            <li v-for="choice in section.options" :key="choice.value" class="min-w-0">
              <button
                type="button"
                role="radio"
                :aria-checked="modelValue === choice.value"
                :class="optionClass(modelValue === choice.value)"
                :title="choice.label"
                @click="pick(choice.value)"
              >
                <ModelMark :engine="choice.value" size="md" />
                <span class="flex-1 truncate">{{ choice.label }}</span>
                <Check
                  v-if="modelValue === choice.value"
                  class="size-4 shrink-0"
                  aria-hidden="true"
                />
              </button>
            </li>
          </ul>
        </section>
      </div>
    </PopoverContent>
  </Popover>
</template>
