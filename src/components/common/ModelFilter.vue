<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { Check, Minus } from 'lucide-vue-next'
import ModelMark from '@/components/common/ModelMark.vue'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import type { OptionSource } from '@/composables/analyticsOptions'
import {
  engineChoices,
  engineSelection,
  groupCheckState,
  groupOptions,
  modelFilterLabel,
  toggleValues,
} from '@/utils/modelGroup'
import ModelFilterTrigger from './ModelFilterTrigger.vue'

/**
 * 全站共用的「模型」多选筛选：面板分「国内大模型」「国外大模型」两组，组标题可整组勾选，每个模型只出现一次。
 * selected 为空数组表示全部模型；勾选后点「应用」才生效，避免整组勾选连发多次请求。选项加载中时禁用。
 * 触发器按组列出生效中模型的图标（未筛选即全部）；面板一次展示全部模型，只有窗口高度放不下时才滚动。
 */
const props = defineProps<{
  source: OptionSource
  selected: string[]
}>()
const emit = defineEmits<{ 'update:selected': [value: string[]] }>()

const open = ref(false)
const draft = ref<string[]>([])
const choices = computed(() => engineChoices(props.source.data, props.selected))
const sections = computed(() => groupOptions(choices.value))
const applied = computed(() =>
  props.selected.length ? props.selected : choices.value.map((choice) => choice.value),
)
// 每次打开都以生效中的选择为初值；点外部或「取消」关闭即放弃改动。
watch(open, (value) => {
  if (value) draft.value = [...applied.value]
})

const label = computed(() => modelFilterLabel(props.selected, choices.value))
const checkedCount = (values: readonly string[]) =>
  values.filter((value) => draft.value.includes(value)).length
const disabled = computed(() => props.source.loading || !choices.value.length)

function apply() {
  if (!draft.value.length) return
  const next = engineSelection(choices.value, draft.value)
  if (JSON.stringify(next) !== JSON.stringify(engineSelection(choices.value, applied.value)))
    emit('update:selected', next)
  open.value = false
}
</script>

<template>
  <Popover v-model:open="open">
    <PopoverTrigger as-child>
      <ModelFilterTrigger
        :choices="choices"
        :applied="applied"
        :label="label"
        :active="selected.length > 0"
        :disabled="disabled"
        :title="source.error && !source.data?.length ? `模型加载失败：${source.error}` : undefined"
        :aria-busy="source.loading"
        :aria-label="`按模型筛选：${label}`"
        data-model-filter
      />
    </PopoverTrigger>
    <PopoverContent
      align="start"
      class="max-h-(--reka-popover-content-available-height) w-[min(26rem,calc(100vw-2rem))] gap-0 p-0"
    >
      <div class="flex items-center gap-3 border-b px-3 py-2.5">
        <p class="text-sm font-medium">模型</p>
        <button
          type="button"
          class="ml-auto text-xs text-muted-foreground transition-colors hover:text-foreground"
          @click="draft = choices.map((choice) => choice.value)"
        >
          全选
        </button>
        <button
          type="button"
          class="text-xs text-muted-foreground transition-colors hover:text-foreground"
          @click="draft = []"
        >
          清空
        </button>
      </div>
      <div class="min-h-0 space-y-2 overflow-y-auto p-2">
        <section v-for="section in sections" :key="section.group" :aria-label="section.label">
          <label
            class="flex h-8 cursor-pointer items-center gap-2 px-2 text-xs font-medium text-muted-foreground"
          >
            <Checkbox
              :model-value="
                groupCheckState(
                  section.options.map((option) => option.value),
                  draft,
                )
              "
              :aria-label="`整组选择${section.label}`"
              @update:model-value="
                (on) =>
                  (draft = toggleValues(
                    draft,
                    section.options.map((option) => option.value),
                    on === true,
                  ))
              "
            >
              <template #default="{ modelValue }">
                <Minus v-if="modelValue === 'indeterminate'" />
                <Check v-else />
              </template>
            </Checkbox>
            {{ section.label }}
            <span class="ml-auto font-normal tabular-nums">
              {{ checkedCount(section.options.map((option) => option.value)) }} /
              {{ section.options.length }}
            </span>
          </label>
          <ul class="grid grid-cols-2 gap-1">
            <li v-for="choice in section.options" :key="choice.value" class="min-w-0">
              <label
                class="flex h-9 cursor-pointer items-center gap-2 rounded-lg px-2 text-sm transition-colors"
                :class="draft.includes(choice.value) ? 'bg-primary-soft' : 'hover:bg-muted'"
                :title="choice.label"
              >
                <Checkbox
                  :model-value="draft.includes(choice.value)"
                  @update:model-value="
                    (on) => (draft = toggleValues(draft, [choice.value], on === true))
                  "
                />
                <ModelMark :engine="choice.value" size="md" />
                <span class="truncate">{{ choice.label }}</span>
              </label>
            </li>
          </ul>
        </section>
      </div>
      <div class="flex items-center gap-2 border-t px-3 py-2.5">
        <span class="text-xs text-muted-foreground tabular-nums">
          {{ draft.length }} / {{ choices.length }}
        </span>
        <Button variant="ghost" size="sm" class="ml-auto" @click="open = false">取消</Button>
        <Button size="sm" :disabled="!draft.length" @click="apply">
          <Check />
          应用
        </Button>
      </div>
    </PopoverContent>
  </Popover>
</template>
