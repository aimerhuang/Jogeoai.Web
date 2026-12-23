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
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import type { PlanCode } from '@/api/planCodes'
import { REASON_MAX } from '../logic'

const props = defineProps<{ target: PlanCode | null; busy: boolean; error: string }>()
const emit = defineEmits<{ 'update:open': [value: boolean]; confirm: [reason: string] }>()
const reason = ref('')
watch(
  () => props.target,
  () => {
    reason.value = ''
  },
)
</script>

<template>
  <Dialog :open="!!target" @update:open="emit('update:open', $event)">
    <DialogContent class="sm:max-w-md">
      <DialogHeader>
        <DialogTitle>作废卡密</DialogTitle>
        <DialogDescription>
          {{ target ? `作废后该卡密（末 4 位 ${target.codeHint}）将无法兑换，且不可恢复。` : '' }}
        </DialogDescription>
      </DialogHeader>
      <div class="space-y-1.5">
        <Label for="revoke-reason">作废原因（可选，最多 {{ REASON_MAX }} 字）</Label>
        <Textarea id="revoke-reason" v-model="reason" rows="3" />
        <p class="text-xs text-muted-foreground">只写入后台审计日志。</p>
        <p v-if="error" class="text-xs text-rose-700" role="alert">{{ error }}</p>
      </div>
      <DialogFooter>
        <Button variant="outline" :disabled="busy" @click="emit('update:open', false)">取消</Button>
        <Button variant="destructive" :disabled="busy" @click="emit('confirm', reason)">
          <Loader2 v-if="busy" class="animate-spin" />
          作废
        </Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>
</template>
