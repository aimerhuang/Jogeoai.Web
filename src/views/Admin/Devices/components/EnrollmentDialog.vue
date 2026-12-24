<script setup lang="ts">
import { computed, onBeforeUnmount, ref, shallowRef, watch } from 'vue'
import { Loader2 } from 'lucide-vue-next'
import { toast } from 'vue-sonner'
import {
  collectorDevicesApi,
  type EnrollmentReveal as Reveal,
  type Terminal,
} from '@/api/collectorDevices'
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
import { useUserStore } from '@/stores/user'
import { ApiError, errorMessage } from '@/utils/request'
import { TERMINAL_KINDS, terminalTerms, validateEnrollmentForm, type TerminalKind } from '../logic'
import EnrollmentReveal from './EnrollmentReveal.vue'

const props = defineProps<{
  open: boolean
  terminal?: Terminal | null
  /** 重新授权时按现有绑定推断的类型；未知时为 null，由管理员在结果页切换命令。 */
  terminalKind?: TerminalKind | null
}>()
const emit = defineEmits<{ 'update:open': [value: boolean]; changed: [] }>()
const user = useUserStore()
const fresh = () => ({ name: '', maxDevices: 4, ttlMinutes: 30, note: '' })
const form = ref(fresh())
/** 终端类型只决定数量的名称和激活命令，不提交后端。 */
const kind = ref<TerminalKind>('app')
const terms = computed(() => terminalTerms(kind.value))
const errors = ref<ReturnType<typeof validateEnrollmentForm>>({})
const busy = ref(false)
const result = shallowRef<Reveal | null>(null)
let generation = 0
function reset() {
  generation++
  result.value = null
  busy.value = false
  errors.value = {}
  form.value = fresh()
  kind.value = 'app'
}
watch(() => [props.open, props.terminal?.nodeId] as const, reset, { flush: 'sync' })
watch(
  () => user.contextKey,
  () => {
    reset()
    emit('update:open', false)
  },
  { flush: 'sync' },
)
onBeforeUnmount(reset)
function close() {
  if (busy.value) return
  reset()
  emit('update:open', false)
}
async function submit() {
  if (busy.value || result.value) return
  const node = props.terminal
  const check = validateEnrollmentForm(
    { ...form.value, name: node ? node.name || node.nodeId : form.value.name },
    kind.value,
  )
  if (node) delete check.name
  errors.value = check
  if (Object.keys(check).length) return
  const current = generation
  const options = { ttlMinutes: form.value.ttlMinutes, note: form.value.note.trim() || null }
  busy.value = true
  try {
    const reveal = node
      ? await collectorDevicesApi.reauthorize(node.nodeId, options)
      : await collectorDevicesApi.createCode({
          ...options,
          name: form.value.name.trim(),
          maxDevices: form.value.maxDevices,
        })
    if (current !== generation || !props.open) return
    if (node) kind.value = props.terminalKind ?? 'app'
    result.value = reveal
    emit('changed')
  } catch (failure) {
    if (current !== generation) return
    if (!node && failure instanceof ApiError && failure.code === 'APP_NODE_NAME_EXISTS')
      errors.value = { name: failure.message }
    else toast.error(errorMessage(failure))
  } finally {
    if (current === generation) busy.value = false
  }
}
</script>

<template>
  <Dialog :open="open" @update:open="(value) => !value && close()">
    <DialogContent class="max-h-[90dvh] overflow-y-auto sm:max-w-lg" :show-close-button="!busy">
      <DialogHeader>
        <DialogTitle>{{
          result ? '授权码已生成' : terminal?.activatedAt ? '重新授权' : '生成授权码'
        }}</DialogTitle>
        <DialogDescription v-if="result"
          >{{ result.name }} · 关闭后不再显示授权码，请先复制。</DialogDescription
        >
        <!-- 从未激活过的终端没有旧凭证，后端签发的也是首次激活的授权码。 -->
        <DialogDescription v-else-if="terminal && !terminal.activatedAt"
          >为「{{
            terminal.name || terminal.nodeId
          }}」重新生成授权码。它之前未使用的授权码会被撤销。</DialogDescription
        >
        <DialogDescription v-else-if="terminal"
          >为「{{
            terminal.name || terminal.nodeId
          }}」生成授权码。新码被激活后，旧凭证立即失效。</DialogDescription
        >
        <DialogDescription v-else>为一台新的采集电脑授权。</DialogDescription>
      </DialogHeader>
      <template v-if="result">
        <EnrollmentReveal v-model:kind="kind" :result="result" />
        <DialogFooter><Button @click="close">关闭</Button></DialogFooter>
      </template>
      <form v-else class="space-y-4" novalidate @submit.prevent="submit">
        <template v-if="!terminal">
          <div class="space-y-1.5">
            <Label for="terminal-enroll-kind">终端类型</Label>
            <Select v-model="kind"
              ><SelectTrigger id="terminal-enroll-kind" class="w-full"
                ><SelectValue
              /></SelectTrigger>
              <SelectContent>
                <SelectItem v-for="item in TERMINAL_KINDS" :key="item.value" :value="item.value">{{
                  item.label
                }}</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div class="space-y-1.5">
            <Label for="terminal-enroll-name">终端名称</Label>
            <Input
              id="terminal-enroll-name"
              v-model="form.name"
              required
              maxlength="64"
              autocomplete="off"
              :aria-invalid="!!errors.name"
            />
            <p v-if="errors.name" role="alert" class="text-xs text-destructive">
              {{ errors.name }}
            </p>
          </div>
          <div class="space-y-1.5">
            <Label for="terminal-enroll-quota">{{ terms.quota }}</Label>
            <Input
              id="terminal-enroll-quota"
              :model-value="form.maxDevices || ''"
              type="number"
              min="1"
              max="64"
              inputmode="numeric"
              required
              :aria-invalid="!!errors.maxDevices"
              @update:model-value="form.maxDevices = Number($event)"
            />
            <p class="text-xs text-muted-foreground">
              {{ terms.quotaHint }}
            </p>
            <p v-if="errors.maxDevices" role="alert" class="text-xs text-destructive">
              {{ errors.maxDevices }}
            </p>
          </div>
        </template>
        <div class="space-y-1.5">
          <Label for="terminal-enroll-expiry">有效期</Label>
          <Select v-model="form.ttlMinutes"
            ><SelectTrigger id="terminal-enroll-expiry" class="w-full"
              ><SelectValue
            /></SelectTrigger>
            <SelectContent>
              <SelectItem :value="10">10 分钟</SelectItem
              ><SelectItem :value="30">30 分钟</SelectItem>
              <SelectItem :value="120">2 小时</SelectItem
              ><SelectItem :value="1440">24 小时</SelectItem>
            </SelectContent>
          </Select>
          <p v-if="errors.ttlMinutes" role="alert" class="text-xs text-destructive">
            {{ errors.ttlMinutes }}
          </p>
        </div>
        <div class="space-y-1.5">
          <Label for="terminal-enroll-note">备注（可选）</Label>
          <Textarea id="terminal-enroll-note" v-model="form.note" rows="2" maxlength="255" />
          <p v-if="errors.note" role="alert" class="text-xs text-destructive">{{ errors.note }}</p>
        </div>
        <DialogFooter
          ><Button type="button" variant="outline" :disabled="busy" @click="close">取消</Button
          ><Button type="submit" :disabled="busy"
            ><Loader2 v-if="busy" class="animate-spin" />生成授权码</Button
          ></DialogFooter
        >
      </form>
    </DialogContent>
  </Dialog>
</template>
