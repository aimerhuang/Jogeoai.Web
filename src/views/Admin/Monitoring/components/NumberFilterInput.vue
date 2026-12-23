<script setup lang="ts">
import { ref, watch } from 'vue'
import { Input } from '@/components/ui/input'

/** 数字筛选：回车或失焦时生效；空值清除条件，越界或非法时提示并不生效。 */
const props = defineProps<{
  modelValue: number | null
  label: string
  min: number
  max: number
  integer?: boolean
  suffix: string
  disabled?: boolean
  hint?: string
}>()
const emit = defineEmits<{ 'update:modelValue': [value: number | null] }>()

const text = ref(props.modelValue === null ? '' : String(props.modelValue))
const invalid = ref(false)
watch(
  () => props.modelValue,
  (value) => {
    text.value = value === null ? '' : String(value)
    invalid.value = false
  },
)
function apply() {
  const raw = String(text.value ?? '').trim()
  if (!raw) {
    invalid.value = false
    if (props.modelValue !== null) emit('update:modelValue', null)
    return
  }
  const value = Number(raw)
  if (
    !Number.isFinite(value) ||
    value < props.min ||
    value > props.max ||
    (props.integer && !Number.isInteger(value))
  ) {
    invalid.value = true
    return
  }
  invalid.value = false
  if (value !== props.modelValue) emit('update:modelValue', value)
}
</script>

<template>
  <label class="flex items-center gap-1.5 text-xs text-muted-foreground" :title="hint">
    <span class="shrink-0">{{ label }}</span>
    <Input
      v-model="text"
      class="w-20 text-right tabular-nums"
      inputmode="decimal"
      :aria-label="label"
      :aria-invalid="invalid || undefined"
      :disabled="disabled"
      :title="invalid ? `请输入 ${min}–${max}${integer ? ' 的整数' : ''}` : hint"
      @keydown.enter="apply"
      @blur="apply"
    />
    <span class="shrink-0">{{ suffix }}</span>
    <span v-if="invalid" class="text-rose-700" role="alert">
      请输入 {{ min }}–{{ max }}{{ integer ? ' 的整数' : '' }}
    </span>
  </label>
</template>
