<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { CircleAlert, Loader2, Plus } from 'lucide-vue-next'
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
import { domainErrorText, domainInputError, NOTE_MAX_LENGTH, noteError } from '../domainLogic'

/**
 * 添加自有域名弹窗：只填主机名，备注可选。提交由父组件完成（submit 返回 Promise），失败时保留输入并显示原因；
 * 版本冲突时父组件已重新读取列表，这里提示后允许直接再次提交。
 */
const props = defineProps<{
  open: boolean
  /** 已有的自有域名（主域名与附加域名），用于本地查重。 */
  existing: string[]
  submit: (domain: string, note: string) => Promise<void>
}>()
const emit = defineEmits<{ 'update:open': [value: boolean] }>()

const domain = ref('')
const note = ref('')
const touched = ref(false)
const saving = ref(false)
const serverError = ref('')

watch(
  () => props.open,
  (open) => {
    if (open) return
    domain.value = ''
    note.value = ''
    touched.value = false
    serverError.value = ''
  },
)

const domainError = computed(() => domainInputError(domain.value, props.existing))
const noteMessage = computed(() => noteError(note.value))
const canSave = computed(() => !domainError.value && !noteMessage.value && !saving.value)

async function save() {
  touched.value = true
  if (!canSave.value) return
  saving.value = true
  serverError.value = ''
  try {
    await props.submit(domain.value, note.value)
    emit('update:open', false)
  } catch (failure) {
    serverError.value = domainErrorText(failure)
  } finally {
    saving.value = false
  }
}
function onOpenChange(value: boolean) {
  if (!value && saving.value) return
  emit('update:open', value)
}
</script>

<template>
  <Dialog :open="open" @update:open="onOpenChange">
    <DialogContent class="gap-4 sm:max-w-md">
      <DialogHeader>
        <DialogTitle>添加自有域名</DialogTitle>
        <DialogDescription
          >添加后，系统会自动识别该域名下已发现及后续发现的引用文章。</DialogDescription
        >
      </DialogHeader>

      <div class="space-y-1 rounded-lg bg-muted/60 px-3 py-2.5 text-xs leading-5">
        <p class="text-foreground/80">只需填写主域名，不含 http://、https://、端口、路径或参数。</p>
        <p class="text-muted-foreground">示例：example.com　　示例：blog.example.com</p>
      </div>

      <form class="space-y-4" novalidate @submit.prevent="save">
        <div class="space-y-1.5">
          <Label for="owned-domain-input">域名</Label>
          <Input
            id="owned-domain-input"
            v-model="domain"
            placeholder="example.com"
            autocomplete="off"
            spellcheck="false"
            :aria-invalid="touched && !!domainError"
            @blur="touched = true"
          />
          <p v-if="touched && domainError" class="text-xs text-rose-700">{{ domainError }}</p>
        </div>
        <div class="space-y-1.5">
          <Label for="owned-domain-note">
            备注
            <span class="text-xs font-normal text-muted-foreground">（选填）</span>
          </Label>
          <Input
            id="owned-domain-note"
            v-model="note"
            placeholder="例如：公司官网"
            :aria-invalid="!!noteMessage"
          />
          <p v-if="noteMessage" class="text-xs text-rose-700">{{ noteMessage }}</p>
          <p v-else class="text-xs text-muted-foreground">最多 {{ NOTE_MAX_LENGTH }} 字</p>
        </div>

        <div
          class="flex items-start gap-1.5 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs leading-5 text-amber-800"
          role="note"
        >
          <CircleAlert class="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
          <p>
            新增域名需要重新分析后生效，概览、可见度分析中的「自有引用」统计会随之更新；该域名下被
            AI 引用的链接会自动登记为信源并开启追踪，每条每天消耗 10 积分。
          </p>
        </div>

        <p v-if="serverError" class="text-xs text-rose-700" role="alert">{{ serverError }}</p>

        <DialogFooter>
          <Button type="button" variant="outline" :disabled="saving" @click="onOpenChange(false)">
            取消
          </Button>
          <Button type="submit" :disabled="saving || (touched && !canSave)">
            <Loader2 v-if="saving" class="animate-spin" />
            <Plus v-else />
            添加域名
          </Button>
        </DialogFooter>
      </form>
    </DialogContent>
  </Dialog>
</template>
