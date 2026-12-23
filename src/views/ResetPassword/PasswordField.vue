<script setup lang="ts">
import { ref } from 'vue'
import { Eye, EyeOff } from 'lucide-vue-next'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'

const props = withDefaults(
  defineProps<{
    id: string
    label: string
    placeholder: string
    error?: string
    hint?: string
    /** 修改密码页的「当前密码」传 current-password，其余是新密码。 */
    autocomplete?: 'new-password' | 'current-password'
  }>(),
  { error: undefined, hint: undefined, autocomplete: 'new-password' },
)
const model = defineModel<string>({ required: true })
const emit = defineEmits<{ (e: 'blur'): void }>()
const visible = ref(false)
</script>

<template>
  <div class="space-y-1.5">
    <Label :for="id">{{ label }}</Label>
    <div class="relative">
      <Input
        :id="id"
        :model-value="model"
        :type="visible ? 'text' : 'password'"
        :autocomplete="autocomplete"
        :placeholder="placeholder"
        class="h-10 pr-10"
        :aria-invalid="Boolean(error)"
        :aria-describedby="error || hint ? `${id}-help` : undefined"
        @update:model-value="model = String($event)"
        @blur="emit('blur')"
      />
      <button
        type="button"
        class="absolute inset-y-0 right-0 flex w-10 items-center justify-center rounded-r-lg text-muted-foreground transition-colors hover:text-foreground focus-visible:text-foreground focus-visible:outline-none"
        :aria-label="visible ? `隐藏${props.label}` : `显示${props.label}`"
        :aria-pressed="visible"
        :title="visible ? '隐藏密码' : '显示密码'"
        @mousedown.prevent
        @click="visible = !visible"
      >
        <EyeOff v-if="visible" class="size-4" />
        <Eye v-else class="size-4" />
      </button>
    </div>
    <p v-if="error" :id="`${id}-help`" class="text-xs text-rose-700">{{ error }}</p>
    <p v-else-if="hint" :id="`${id}-help`" class="text-xs text-muted-foreground">{{ hint }}</p>
  </div>
</template>
