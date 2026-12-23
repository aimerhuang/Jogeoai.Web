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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import type { SubscriptionPlan } from '@/api/subscription'
import {
  EMPTY_BATCH_FORM,
  MONTHS_MAX,
  MONTHS_MIN,
  NOTE_MAX,
  QUANTITY_MAX,
  QUANTITY_MIN,
  REASON_MAX,
  type BatchForm,
} from '../logic'

const props = defineProps<{
  open: boolean
  plans: SubscriptionPlan[]
  busy: boolean
  errors: Partial<Record<keyof BatchForm, string>>
}>()
const emit = defineEmits<{ 'update:open': [value: boolean]; submit: [form: BatchForm] }>()
const form = ref<BatchForm>({ ...EMPTY_BATCH_FORM })
watch(
  () => props.open,
  (open) => {
    if (open) form.value = { ...EMPTY_BATCH_FORM, planCode: props.plans[0]?.code ?? '' }
  },
)
watch(
  () => props.plans,
  (plans) => {
    if (!form.value.planCode && plans[0]) form.value.planCode = plans[0].code
  },
)
</script>

<template>
  <Dialog :open="open" @update:open="emit('update:open', $event)">
    <DialogContent class="sm:max-w-lg">
      <DialogHeader>
        <DialogTitle>生成卡密批次</DialogTitle>
        <DialogDescription>
          明文卡密只在生成后展示一次，数据库仅保存哈希与末 4 位；请在对话框内复制或下载。
        </DialogDescription>
      </DialogHeader>
      <form class="space-y-4" @submit.prevent="emit('submit', { ...form })">
        <div class="space-y-1.5">
          <Label>套餐 <span class="text-destructive">*</span></Label>
          <Select v-model="form.planCode">
            <SelectTrigger class="w-full" aria-label="套餐">
              <SelectValue placeholder="选择套餐" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem v-for="plan in plans" :key="plan.code" :value="plan.code">
                {{ plan.name }}（{{ plan.code }}）
              </SelectItem>
            </SelectContent>
          </Select>
          <p v-if="!plans.length" class="text-xs text-muted-foreground">
            目录中没有启用的付费套餐。
          </p>
          <p v-if="errors.planCode" class="text-xs text-rose-700">{{ errors.planCode }}</p>
        </div>
        <div class="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div class="space-y-1.5">
            <Label for="batch-months">月数（{{ MONTHS_MIN }}–{{ MONTHS_MAX }}）</Label>
            <Input
              id="batch-months"
              v-model="form.months"
              type="number"
              :min="MONTHS_MIN"
              :max="MONTHS_MAX"
              inputmode="numeric"
            />
            <p v-if="errors.months" class="text-xs text-rose-700">{{ errors.months }}</p>
          </div>
          <div class="space-y-1.5">
            <Label for="batch-quantity">数量（{{ QUANTITY_MIN }}–{{ QUANTITY_MAX }}）</Label>
            <Input
              id="batch-quantity"
              v-model="form.quantity"
              type="number"
              :min="QUANTITY_MIN"
              :max="QUANTITY_MAX"
              inputmode="numeric"
            />
            <p v-if="errors.quantity" class="text-xs text-rose-700">{{ errors.quantity }}</p>
          </div>
        </div>
        <div class="space-y-1.5">
          <Label for="batch-expires">卡密有效期（可选）</Label>
          <Input id="batch-expires" v-model="form.expiresAt" type="datetime-local" />
          <p class="text-xs text-muted-foreground">超过该时间未兑换的卡密视为已过期；留空不限。</p>
          <p v-if="errors.expiresAt" class="text-xs text-rose-700">{{ errors.expiresAt }}</p>
        </div>
        <div class="space-y-1.5">
          <Label for="batch-note">备注（可选，最多 {{ NOTE_MAX }} 字）</Label>
          <Textarea id="batch-note" v-model="form.note" rows="2" :maxlength="NOTE_MAX" />
          <p v-if="errors.note" class="text-xs text-rose-700">{{ errors.note }}</p>
        </div>
        <div class="space-y-1.5 rounded-lg border border-dashed bg-muted/30 p-3">
          <Label for="batch-reason">操作原因（可选，最多 {{ REASON_MAX }} 字）</Label>
          <Textarea id="batch-reason" v-model="form.reason" rows="2" />
          <p class="text-xs text-muted-foreground">
            只写入后台审计日志，不会显示在卡密列表中；与上方「备注」不同。
          </p>
          <p v-if="errors.reason" class="text-xs text-rose-700">{{ errors.reason }}</p>
        </div>
        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            :disabled="busy"
            @click="emit('update:open', false)"
            >取消</Button
          >
          <Button type="submit" :disabled="busy || !plans.length">
            <Loader2 v-if="busy" class="animate-spin" />
            生成
          </Button>
        </DialogFooter>
      </form>
    </DialogContent>
  </Dialog>
</template>
