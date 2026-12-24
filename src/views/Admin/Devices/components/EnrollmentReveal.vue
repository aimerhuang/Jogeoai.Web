<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { Copy } from 'lucide-vue-next'
import { toast } from 'vue-sonner'
import type { EnrollmentReveal } from '@/api/collectorDevices'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { API_BASE_URL } from '@/utils/request'
import {
  activationCommand,
  defaultApiOrigin,
  localDeadline,
  remaining,
  TERMINAL_KINDS,
  type TerminalKind,
} from '../logic'

const props = defineProps<{ result: EnrollmentReveal }>()
/** 终端类型：决定激活命令，可在这里切换。 */
const kind = defineModel<TerminalKind>('kind', { required: true })
const origin = ref(defaultApiOrigin(API_BASE_URL, window.location))
const now = ref(Date.now())
// 组件在收到生成结果时创建：有效期从这一刻起按服务端给的时长计算，不受本机时钟快慢影响。
const deadline = localDeadline(props.result.createdAt, props.result.expiresAt, now.value)
const expired = computed(() => deadline <= now.value)
const command = computed(() => activationCommand(origin.value, props.result.code, kind.value))
let timer: ReturnType<typeof setInterval>
onMounted(() => {
  timer = setInterval(() => {
    now.value = Date.now()
  }, 1000)
})
onBeforeUnmount(() => clearInterval(timer))

async function copy(value: string | null, label: string) {
  if (!value || Date.now() >= deadline) return
  try {
    await navigator.clipboard.writeText(value)
    toast.success(`已复制${label}`)
  } catch {
    toast.error('无法访问剪贴板，请选中文字后手动复制。')
  }
}
</script>

<template>
  <div class="space-y-4">
    <div class="rounded-lg border bg-muted/30 p-3">
      <div class="flex items-center justify-between gap-2 text-xs text-muted-foreground">
        <span>授权码</span>
        <span class="tabular-nums" :class="{ 'text-destructive': expired }">{{
          remaining(deadline, now)
        }}</span>
      </div>
      <div class="mt-2 flex items-center justify-between gap-2">
        <code class="select-all break-all font-mono text-xl font-semibold tracking-wide">{{
          result.code
        }}</code>
        <Button
          variant="ghost"
          size="icon-sm"
          :disabled="expired"
          aria-label="复制授权码"
          @click="copy(result.code, '授权码')"
          ><Copy
        /></Button>
      </div>
    </div>
    <div class="space-y-1.5">
      <Label for="activation-api-origin">API 地址</Label>
      <Input
        id="activation-api-origin"
        v-model="origin"
        type="url"
        autocomplete="off"
        spellcheck="false"
        :aria-invalid="!command"
      />
      <p class="text-xs" :class="command ? 'text-muted-foreground' : 'text-destructive'">
        {{
          command ? '填写采集电脑可以访问的服务器地址。' : '请输入有效的 HTTP 或 HTTPS 服务器地址。'
        }}
      </p>
    </div>
    <div class="space-y-2">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <Label for="terminal-activation-command">在采集电脑上运行</Label>
        <Select v-model="kind"
          ><SelectTrigger size="sm" class="w-36" aria-label="终端类型"
            ><SelectValue
          /></SelectTrigger>
          <SelectContent>
            <SelectItem v-for="item in TERMINAL_KINDS" :key="item.value" :value="item.value">{{
              item.label
            }}</SelectItem>
          </SelectContent>
        </Select>
      </div>
      <div class="flex items-start gap-2 rounded-lg border bg-muted/30 p-2.5">
        <code
          id="terminal-activation-command"
          class="min-w-0 flex-1 select-all break-all font-mono text-sm"
          >{{ command || '请先检查 API 地址。' }}</code
        >
        <Button
          variant="outline"
          size="sm"
          :disabled="!command || expired"
          @click="copy(command, '激活命令')"
          ><Copy />复制命令</Button
        >
      </div>
    </div>
  </div>
</template>
