<script setup lang="ts">
import { ref, watch } from 'vue'
import { Loader2 } from 'lucide-vue-next'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import type { GroupRowModel } from '../usePromptsPage'

const props = defineProps<{ open: boolean; group: GroupRowModel | null; saving: boolean }>()
const emit = defineEmits<{ 'update:open': [value: boolean]; save: [name: string] }>()
const name = ref('')
const error = ref('')
watch(
  () => props.open,
  (open) => {
    if (!open) return
    name.value = props.group?.name ?? ''
    error.value = ''
  },
  { immediate: true },
)
function submit() {
  const value = name.value.trim()
  if (!value || value.length > 100) {
    error.value = '分组名称须为 1-100 个字符'
    return
  }
  if (props.group && value === props.group.name) {
    emit('update:open', false)
    return
  }
  emit('save', value)
}
</script>

<template>
  <Dialog :open="open" @update:open="emit('update:open', $event)">
    <DialogContent class="sm:max-w-md">
      <DialogHeader>
        <DialogTitle>{{ group ? '重命名分组' : '新建分组' }}</DialogTitle>
        <DialogDescription>分组用于归类提问并在概览中按分组查看表现。</DialogDescription>
      </DialogHeader>
      <form class="space-y-1.5" @submit.prevent="submit">
        <Label for="group-name">分组名称</Label>
        <Input id="group-name" v-model="name" maxlength="100" placeholder="例如：公共提示词" />
        <p v-if="error" class="text-xs text-destructive">{{ error }}</p>
      </form>
      <DialogFooter>
        <Button variant="outline" :disabled="saving" @click="emit('update:open', false)">
          取消
        </Button>
        <Button :disabled="saving" @click="submit">
          <Loader2 v-if="saving" class="animate-spin" />
          {{ group ? '保存' : '创建' }}
        </Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>
</template>
