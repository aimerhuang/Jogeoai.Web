<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { Ellipsis, Loader2 } from 'lucide-vue-next'
import { toast } from 'vue-sonner'
import { collectorDevicesApi, type Terminal } from '@/api/collectorDevices'
import ConfirmDialog from '@/components/common/ConfirmDialog.vue'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { useUserStore } from '@/stores/user'
import { ApiError, errorMessage } from '@/utils/request'
import { terminalTerms, type TerminalKind } from '../logic'

const props = defineProps<{ terminal: Terminal; kind: TerminalKind | null }>()
const emit = defineEmits<{ changed: []; reauthorize: [] }>()
const user = useUserStore()
const name = computed(() => props.terminal.name || props.terminal.nodeId)
const edit = ref<'name' | 'quota' | null>(null)
const action = ref<'disable' | 'revoke' | 'reauthorize' | null>(null)
const value = ref('')
const error = ref('')
const busy = ref(false)
const device = computed(() => terminalTerms(props.kind).device)
const confirmations = computed(() => ({
  disable: {
    title: '停用采集终端',
    description: `停用后，这台电脑上的全部${device.value}将停止领取任务。管理员可随时恢复。`,
    button: '停用',
  },
  revoke: {
    title: '吊销终端凭证',
    description: '这台电脑将立即无法采集，直到重新授权并完成激活。',
    button: '吊销凭证',
  },
  reauthorize: {
    title: '重新授权采集终端',
    description: '新授权码被使用后，旧凭证立即失效。生成新码也会撤销这台终端之前未使用的授权码。',
    button: '继续重新授权',
  },
}))
const confirm = computed(() => action.value && confirmations.value[action.value])
watch(
  () => [user.contextKey, props.terminal.nodeId],
  () => {
    edit.value = null
    action.value = null
    error.value = ''
  },
)
function startEdit(field: 'name' | 'quota') {
  error.value = ''
  value.value = field === 'name' ? name.value : String(props.terminal.maxDevices ?? '')
  edit.value = field
}
async function write(operation: () => Promise<unknown>) {
  if (busy.value) return
  busy.value = true
  const key = user.contextKey
  try {
    await operation()
    if (key !== user.contextKey) return
    edit.value = null
    action.value = null
    emit('changed')
  } catch (failure) {
    if (key !== user.contextKey) return
    if (
      edit.value === 'name' &&
      failure instanceof ApiError &&
      failure.code === 'APP_NODE_NAME_EXISTS'
    )
      error.value = failure.message
    else toast.error(errorMessage(failure))
  } finally {
    busy.value = false
  }
}
async function save() {
  error.value = ''
  const node = props.terminal
  if (edit.value === 'name') {
    const next = value.value.trim()
    if (!next || next.length > 64) {
      error.value = '请输入 1–64 个字符的终端名称。'
      return
    }
    await write(() => collectorDevicesApi.rename(node.nodeId, next))
  } else if (edit.value === 'quota') {
    const next = Number(value.value)
    const min = Math.max(1, Number(node.devices ?? 0))
    if (!Number.isInteger(next) || next < min || next > 64) {
      error.value = `${device.value}配额须为 ${min}–64 之间的整数。`
      return
    }
    await write(() => collectorDevicesApi.setQuota(node.nodeId, next))
  }
}
function resume() {
  void write(() => collectorDevicesApi.setNodeEnabled(props.terminal.nodeId, true))
}
// 从未激活过的终端没有旧凭证可失效：直接打开生成授权码的对话框，不走“重新授权”的确认。
function startReauthorize() {
  if (props.terminal.activatedAt) action.value = 'reauthorize'
  else emit('reauthorize')
}
function applyAction() {
  if (action.value === 'reauthorize') {
    action.value = null
    emit('reauthorize')
    return
  }
  if (action.value === 'disable')
    void write(() => collectorDevicesApi.setNodeEnabled(props.terminal.nodeId, false))
  if (action.value === 'revoke')
    void write(() => collectorDevicesApi.revokeCredential(props.terminal.nodeId))
}
</script>

<template>
  <DropdownMenu>
    <DropdownMenuTrigger as-child
      ><Button variant="ghost" size="icon-sm" :aria-label="`${name}的终端操作`" :disabled="busy"
        ><Ellipsis /></Button
    ></DropdownMenuTrigger>
    <DropdownMenuContent align="end">
      <DropdownMenuItem @select="startEdit('name')">改名</DropdownMenuItem>
      <DropdownMenuItem @select="startEdit('quota')">调整配额</DropdownMenuItem>
      <DropdownMenuItem @select="startReauthorize">{{
        terminal.activatedAt ? '重新授权' : '生成授权码'
      }}</DropdownMenuItem>
      <DropdownMenuSeparator />
      <DropdownMenuItem v-if="terminal.status === 'disabled'" @select="resume"
        >恢复终端</DropdownMenuItem
      >
      <DropdownMenuItem v-else variant="destructive" @select="action = 'disable'"
        >停用终端</DropdownMenuItem
      >
      <DropdownMenuItem
        variant="destructive"
        :disabled="terminal.state === 'revoked' || !terminal.activatedAt"
        @select="action = 'revoke'"
        >吊销凭证</DropdownMenuItem
      >
    </DropdownMenuContent>
  </DropdownMenu>
  <Dialog
    :open="edit !== null"
    @update:open="
      (open) => {
        if (!open && !busy) edit = null
      }
    "
  >
    <DialogContent class="sm:max-w-md" :show-close-button="!busy">
      <DialogHeader
        ><DialogTitle>{{ edit === 'name' ? '修改终端名称' : `调整${device}配额` }}</DialogTitle
        ><DialogDescription>{{ name }}</DialogDescription></DialogHeader
      >
      <form class="space-y-4" novalidate @submit.prevent="save">
        <div class="space-y-1.5">
          <Label :for="`edit-${terminal.nodeId}`">{{
            edit === 'name' ? '终端名称' : `${device}配额`
          }}</Label>
          <Input
            :id="`edit-${terminal.nodeId}`"
            :model-value="value"
            :type="edit === 'name' ? 'text' : 'number'"
            :maxlength="64"
            :min="1"
            :max="64"
            required
            :aria-invalid="!!error"
            @update:model-value="value = String($event)"
          />
          <p v-if="edit === 'quota'" class="text-xs text-muted-foreground">
            当前已登记 {{ Number(terminal.devices ?? 0) }} 个{{ device }}。请按实际数量设置，最多 64
            个。
          </p>
          <p v-if="error" role="alert" class="text-xs text-destructive">{{ error }}</p>
        </div>
        <DialogFooter
          ><Button type="button" variant="outline" :disabled="busy" @click="edit = null"
            >取消</Button
          ><Button type="submit" :disabled="busy"
            ><Loader2 v-if="busy" class="animate-spin" />保存</Button
          ></DialogFooter
        >
      </form>
    </DialogContent>
  </Dialog>
  <ConfirmDialog
    :open="!!confirm"
    :title="confirm?.title ?? ''"
    :description="`「${name}」${confirm?.description ?? ''}`"
    :confirm-text="confirm?.button"
    :destructive="action !== 'reauthorize'"
    :busy="busy"
    @update:open="
      (open) => {
        if (!open && !busy) action = null
      }
    "
    @confirm="applyAction"
  />
</template>
