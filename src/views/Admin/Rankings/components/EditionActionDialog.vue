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
import { charLength, LIMITS, validateWithdrawReason, type ActionSpec } from '../logic'

const props = defineProps<{
  /** 为空时关闭；每次打开都清空原因与错误。 */
  spec: ActionSpec | null
  busy: boolean
  /** 后端返回的错误（中文）。 */
  error: string
}>()
const emit = defineEmits<{ close: []; confirm: [reason: string] }>()

const reason = ref('')
const reasonError = ref('')
watch(
  () => props.spec,
  () => {
    reason.value = ''
    reasonError.value = ''
  },
)
const length = computed(() => charLength(reason.value.trim()))

function submit() {
  if (props.spec?.reason) {
    const invalid = validateWithdrawReason(reason.value)
    if (invalid) {
      reasonError.value = invalid
      return
    }
  }
  reasonError.value = ''
  emit('confirm', reason.value.trim())
}
</script>

<template>
  <Dialog :open="!!spec" @update:open="(value) => !value && !busy && emit('close')">
    <DialogContent class="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
      <template v-if="spec">
        <DialogHeader>
          <DialogTitle>{{ spec.title }}</DialogTitle>
          <DialogDescription class="break-words">{{ spec.description }}</DialogDescription>
        </DialogHeader>
        <ul v-if="spec.notes.length" class="list-disc space-y-1 pl-5 text-sm text-muted-foreground">
          <li
            v-for="note in spec.notes"
            :key="note"
            :class="note.includes('真实') && 'font-medium text-amber-800'"
          >
            {{ note }}
          </li>
        </ul>
        <div v-if="spec.reason" class="space-y-1.5">
          <Label for="ranking-withdraw-reason">下线原因（必填，最多 {{ LIMITS.reason }} 字）</Label>
          <Textarea
            id="ranking-withdraw-reason"
            v-model="reason"
            rows="3"
            placeholder="例如：品牌方申诉别名误匹配，核实后重新计算"
            :aria-invalid="!!reasonError"
            :disabled="busy"
          />
          <div class="flex items-start justify-between gap-3 text-xs">
            <p v-if="reasonError" class="text-rose-700" role="alert">{{ reasonError }}</p>
            <p v-else class="text-muted-foreground">写入后台审计日志与这一期的下线记录。</p>
            <span
              class="shrink-0 tabular-nums"
              :class="length > LIMITS.reason ? 'text-rose-700' : 'text-muted-foreground'"
            >
              {{ length }} / {{ LIMITS.reason }}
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
            @click="submit"
          >
            <Loader2 v-if="busy" class="animate-spin" />
            {{ spec.confirmText }}
          </Button>
        </DialogFooter>
      </template>
    </DialogContent>
  </Dialog>
</template>
