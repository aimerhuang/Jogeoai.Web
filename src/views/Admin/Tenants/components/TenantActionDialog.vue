<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { Loader2 } from 'lucide-vue-next'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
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
import type { TenantRole } from '@/api/adminTenants'
import { REASON_MAX, reasonLength } from '@/views/Admin/Users/logic'
import {
  EXCEED_CONFIRM_LABEL,
  EXCEED_CONFIRM_TEXT,
  isRole,
  ROLE_OPTIONS,
  type ActionSpec,
  type ConfirmInput,
  type PendingAction,
} from '../logic'

const props = defineProps<{
  /** 待确认的操作；每次打开都是新对象，据此清空表单。 */
  action: PendingAction | null
  spec: ActionSpec | null
  busy: boolean
  /** 后端返回的错误，或本地的超限勾选 / 角色校验错误（中文）。 */
  error: string
  /** 本地原因校验错误。 */
  reasonError: string
  /** 本地目标用户校验错误（仅加入成员）。 */
  targetError: string
  /** 后端返回成员超限之后的说明；非空时显示必须勾选的确认。 */
  overLimit: string | null
}>()
const emit = defineEmits<{ close: []; confirm: [input: ConfirmInput] }>()

const reason = ref('')
const target = ref('')
const role = ref<TenantRole>('member')
const allowExceed = ref(false)
// 打开或换成另一个操作时清空；同一操作因详情刷新而重算文案、或进入超限确认时保留已填内容。
watch(
  () => props.action,
  () => {
    reason.value = ''
    target.value = ''
    role.value = 'member'
    allowExceed.value = false
  },
)
// 超限状态被清空（关闭、换操作、成功）时取消勾选。
watch(
  () => props.overLimit,
  (value) => {
    if (!value) allowExceed.value = false
  },
)
const length = computed(() => reasonLength(reason.value))
const isAdd = computed(() => props.action?.kind === 'add')
const roleModel = computed({
  get: () => role.value,
  set: (value: string) => {
    if (isRole(value)) role.value = value
  },
})

function submit() {
  emit('confirm', {
    reason: reason.value,
    ...(isAdd.value ? { target: target.value, role: role.value } : {}),
    allowExceed: allowExceed.value,
  })
}
</script>

<template>
  <Dialog :open="!!spec" @update:open="(value) => !value && emit('close')">
    <DialogContent class="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
      <template v-if="spec">
        <DialogHeader>
          <DialogTitle>{{ spec.title }}</DialogTitle>
          <DialogDescription class="break-words">{{ spec.description }}</DialogDescription>
        </DialogHeader>
        <ul v-if="spec.notes.length" class="list-disc space-y-1 pl-5 text-sm text-muted-foreground">
          <li v-for="note in spec.notes" :key="note">{{ note }}</li>
        </ul>

        <template v-if="isAdd">
          <div class="space-y-1.5">
            <Label for="admin-tenant-member-target">目标用户（注册邮箱或用户 ID）</Label>
            <Input
              id="admin-tenant-member-target"
              v-model="target"
              autocomplete="off"
              maxlength="320"
              placeholder="name@example.com，或完整的用户 ID"
              :aria-invalid="!!targetError"
              :disabled="busy"
            />
            <p v-if="targetError" class="text-xs text-rose-700" role="alert">{{ targetError }}</p>
            <p v-else class="text-xs text-muted-foreground">
              按格式自动识别：完整的用户 ID 按用户 ID 查找，其余按注册邮箱查找。
            </p>
          </div>
          <div class="space-y-1.5">
            <Label for="admin-tenant-member-role">角色</Label>
            <Select v-model="roleModel" :disabled="busy">
              <SelectTrigger id="admin-tenant-member-role" class="w-40" aria-label="角色">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem v-for="item in ROLE_OPTIONS" :key="item.value" :value="item.value">
                  {{ item.label }}
                </SelectItem>
              </SelectContent>
            </Select>
          </div>
        </template>

        <div class="space-y-1.5">
          <Label for="admin-tenant-reason">操作原因（必填，最多 {{ REASON_MAX }} 字）</Label>
          <Textarea
            id="admin-tenant-reason"
            v-model="reason"
            rows="3"
            placeholder="必填，写明操作原因"
            :aria-invalid="!!reasonError"
            :disabled="busy"
          />
          <div class="flex items-start justify-between gap-3 text-xs">
            <p v-if="reasonError" class="text-rose-700" role="alert">{{ reasonError }}</p>
            <p v-else class="text-muted-foreground">只写入后台审计日志，不向团队成员展示。</p>
            <span
              class="shrink-0 tabular-nums"
              :class="length > REASON_MAX ? 'text-rose-700' : 'text-muted-foreground'"
            >
              {{ length }} / {{ REASON_MAX }}
            </span>
          </div>
        </div>

        <div
          v-if="overLimit"
          class="space-y-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2.5 text-sm text-amber-800"
          role="alert"
        >
          <p class="font-medium">成员数已达到套餐上限</p>
          <p>{{ overLimit }}</p>
          <p class="text-xs">
            系统管理员可以声明允许超限后继续；超限之后不做任何自动清理，审计日志会记下这次超限。
          </p>
          <div class="flex items-center gap-2">
            <Checkbox
              id="admin-tenant-allow-exceed"
              :model-value="allowExceed"
              :disabled="busy"
              @update:model-value="(checked) => (allowExceed = checked === true)"
            />
            <label for="admin-tenant-allow-exceed" class="cursor-pointer font-medium">
              {{ EXCEED_CONFIRM_LABEL }}
            </label>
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
            :disabled="busy || (!!overLimit && !allowExceed)"
            @click="submit"
          >
            <Loader2 v-if="busy" class="animate-spin" />
            {{ overLimit && allowExceed ? EXCEED_CONFIRM_TEXT : spec.confirmText }}
          </Button>
        </DialogFooter>
      </template>
    </DialogContent>
  </Dialog>
</template>
