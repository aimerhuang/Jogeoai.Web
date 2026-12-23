<script setup lang="ts">
import { computed, ref, watch } from 'vue'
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
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { REASON_MAX, reasonLength, type ActionSpec } from '../logic'

const props = defineProps<{
  spec: ActionSpec | null
  busy: boolean
  /** 后端返回的错误（中文）。 */
  error: string
  /** 本地原因校验错误。 */
  reasonError: string
}>()
const emit = defineEmits<{ close: []; confirm: [reason: string] }>()
const reason = ref('')
watch(
  () => props.spec,
  (value, previous) => {
    // 打开或换成另一种操作时清空；同一操作因详情刷新而重算文案时保留已填的原因。
    if (!previous || value?.title !== previous.title) reason.value = ''
  },
)
const length = computed(() => reasonLength(reason.value))
</script>

<template>
  <Dialog :open="!!spec" @update:open="(value) => !value && emit('close')">
    <DialogContent class="sm:max-w-lg">
      <template v-if="spec">
        <DialogHeader>
          <DialogTitle>{{ spec.title }}</DialogTitle>
          <DialogDescription class="break-words">{{ spec.description }}</DialogDescription>
        </DialogHeader>
        <ul v-if="spec.notes.length" class="list-disc space-y-1 pl-5 text-sm text-muted-foreground">
          <li v-for="note in spec.notes" :key="note">{{ note }}</li>
        </ul>
        <div class="space-y-1.5">
          <Label for="admin-user-reason">
            操作原因{{ spec.reasonRequired ? '（必填' : '（可选' }}，最多 {{ REASON_MAX }} 字）
          </Label>
          <Textarea
            id="admin-user-reason"
            v-model="reason"
            rows="3"
            :aria-invalid="!!reasonError"
            :placeholder="spec.reasonRequired ? '必填，写明处置原因' : '可不填'"
          />
          <div class="flex items-start justify-between gap-3 text-xs">
            <p v-if="reasonError" class="text-rose-700" role="alert">{{ reasonError }}</p>
            <p v-else class="text-muted-foreground">只写入后台审计日志，不会通知用户。</p>
            <span
              class="shrink-0 tabular-nums"
              :class="length > REASON_MAX ? 'text-rose-700' : 'text-muted-foreground'"
            >
              {{ length }} / {{ REASON_MAX }}
            </span>
          </div>
        </div>
        <p
          v-if="error"
          class="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700"
          role="alert"
        >
          {{ error }}
        </p>
        <DialogFooter>
          <Button variant="outline" :disabled="busy" @click="emit('close')">取消</Button>
          <Button
            :variant="spec.destructive ? 'destructive' : 'default'"
            :disabled="busy"
            @click="emit('confirm', reason)"
          >
            <Loader2 v-if="busy" class="animate-spin" />
            {{ spec.confirmText }}
          </Button>
        </DialogFooter>
      </template>
    </DialogContent>
  </Dialog>
</template>
