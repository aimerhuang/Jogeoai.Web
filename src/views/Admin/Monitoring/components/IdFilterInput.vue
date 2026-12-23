<script setup lang="ts">
import { ref, watch } from 'vue'
import { X } from 'lucide-vue-next'
import { Input } from '@/components/ui/input'
import { isGuid } from '../logic'

/** 租户 ID / 品牌 ID 筛选：回车或失焦时生效；不是 GUID 时提示并不生效（后端对非 GUID 返回 400）。 */
const props = defineProps<{ modelValue: string | null; label: string }>()
const emit = defineEmits<{ 'update:modelValue': [value: string | null] }>()

const text = ref(props.modelValue ?? '')
const invalid = ref(false)
watch(
  () => props.modelValue,
  (value) => {
    if ((value ?? '') !== text.value.trim()) text.value = value ?? ''
    invalid.value = false
  },
)
function apply() {
  const value = text.value.trim()
  if (value && !isGuid(value)) {
    invalid.value = true
    return
  }
  invalid.value = false
  if ((value || null) !== props.modelValue) emit('update:modelValue', value || null)
}
function clear() {
  text.value = ''
  apply()
}
</script>

<template>
  <div class="relative w-80">
    <Input
      v-model="text"
      class="pr-8 font-mono text-xs"
      :placeholder="`${label}（GUID，回车生效）`"
      :aria-label="label"
      :aria-invalid="invalid || undefined"
      :title="invalid ? `${label}必须是 GUID` : undefined"
      @keydown.enter="apply"
      @blur="apply"
    />
    <button
      v-if="text"
      type="button"
      class="absolute top-1/2 right-2 -translate-y-1/2 rounded-sm text-muted-foreground hover:text-foreground"
      :aria-label="`清除${label}`"
      @click="clear"
    >
      <X class="size-4" />
    </button>
    <p v-if="invalid" class="mt-1 text-xs text-rose-700" role="alert">{{ label }}必须是 GUID。</p>
  </div>
</template>
