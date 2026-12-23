<script setup lang="ts">
import { computed, nextTick, reactive, ref, watch } from 'vue'
import { Check, Loader2, Plus } from 'lucide-vue-next'
import type { AcceptableValue } from 'reka-ui'
import type { BrandKnowledgeItemWrite } from '@/api/knowledgeItems'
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
import { Input } from '@/components/ui/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import { DIMENSIONS, dimensionMeta, isDimension } from '../dimensions'
import {
  CONTENT_MAX_LENGTH,
  characterCount,
  itemFormValid,
  knowledgeItemErrorText,
  normalizeContent,
  sameItemForm,
  toItemWrite,
  validateItemForm,
  type KnowledgeItemForm,
} from '../logic'

/**
 * 添加 / 编辑知识（共用）。字段：维度（下拉 + 填写提示）、标题 1–100 字、内容 1–2000 字（计数）。
 * 添加模式有「保存并继续添加」：保存后保留维度、清空标题与内容；编辑模式未修改时保存禁用。
 * 关闭时若有未保存修改先确认放弃。保存由父组件的 `submit` 执行，失败时抛出错误，这里就地显示。
 */
const props = defineProps<{
  open: boolean
  mode: 'add' | 'edit'
  /** 打开时的初值（预选维度、「从品牌资料导入」的预填、编辑的当前内容），也是脏检查基线。 */
  initial: KnowledgeItemForm
  /** 添加模式的剩余额度；为 0 时保存类按钮禁用。 */
  remaining: number
  submit: (write: BrandKnowledgeItemWrite) => Promise<void>
}>()
const emit = defineEmits<{ 'update:open': [value: boolean] }>()

const form = reactive<KnowledgeItemForm>({ dimension: '', title: '', content: '' })
const baseline = ref<KnowledgeItemForm>({ dimension: '', title: '', content: '' })
const touched = reactive({ title: false, content: false })
const busy = ref(false)
const serverError = ref('')
const confirmDiscard = ref(false)

function reset(value: KnowledgeItemForm) {
  form.dimension = value.dimension
  form.title = value.title
  form.content = value.content
  baseline.value = { ...value }
  touched.title = false
  touched.content = false
  serverError.value = ''
}

watch(
  () => props.open,
  (open) => {
    if (open) {
      reset(props.initial)
      busy.value = false
      confirmDiscard.value = false
    }
  },
  { immediate: true },
)

const errors = computed(() => validateItemForm(form))
const valid = computed(() => itemFormValid(form))
const dirty = computed(() => !sameItemForm(form, baseline.value))
const contentCount = computed(() => characterCount(normalizeContent(form.content)))
const hint = computed(() => (form.dimension ? dimensionMeta(form.dimension).hint : ''))
const quotaBlocked = computed(() => props.mode === 'add' && props.remaining <= 0)
const canSave = computed(
  () => valid.value && !busy.value && !quotaBlocked.value && (props.mode === 'add' || dirty.value),
)
// 标题超长时立即提示；为空只在离开输入框后提示，避免首屏一片红。
const titleError = computed(() => (touched.title || form.title ? errors.value.title : ''))
const contentError = computed(() =>
  touched.content || contentCount.value > CONTENT_MAX_LENGTH ? errors.value.content : '',
)

function onDimension(value: AcceptableValue) {
  if (isDimension(value)) form.dimension = value
}

async function save(continueAdding: boolean) {
  if (!canSave.value) return
  busy.value = true
  serverError.value = ''
  try {
    await props.submit(toItemWrite(form))
    if (!props.open) return
    if (continueAdding) {
      reset({ dimension: form.dimension, title: '', content: '' })
      await nextTick()
      document.getElementById('knowledge-item-title')?.focus()
    } else {
      emit('update:open', false)
    }
  } catch (failure) {
    serverError.value = knowledgeItemErrorText(failure)
  } finally {
    busy.value = false
  }
}

function requestClose() {
  if (busy.value) return
  if (dirty.value) confirmDiscard.value = true
  else emit('update:open', false)
}
function onOpenChange(value: boolean) {
  if (!value) requestClose()
}
function discard() {
  confirmDiscard.value = false
  emit('update:open', false)
}
</script>

<template>
  <Dialog :open="open" @update:open="onOpenChange">
    <DialogContent class="sm:max-w-xl">
      <DialogHeader>
        <DialogTitle>{{ mode === 'add' ? '添加知识' : '编辑知识' }}</DialogTitle>
        <DialogDescription class="sr-only">
          选择维度并填写标题与内容，保存后 AI 推荐监测问题和写稿都会参考。
        </DialogDescription>
      </DialogHeader>

      <form
        class="grid grid-cols-1 gap-x-4 gap-y-4 sm:grid-cols-[5.5rem_minmax(0,1fr)]"
        @submit.prevent="save(false)"
      >
        <label for="knowledge-item-dimension" class="text-sm sm:pt-1.5">
          选择维度 <span class="text-destructive">*</span>
        </label>
        <div class="min-w-0 space-y-1.5">
          <Select :model-value="form.dimension || undefined" @update:model-value="onDimension">
            <SelectTrigger id="knowledge-item-dimension" class="w-full" aria-required="true">
              <SelectValue placeholder="请选择维度" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem v-for="item in DIMENSIONS" :key="item.key" :value="item.key">
                {{ item.label }}
              </SelectItem>
            </SelectContent>
          </Select>
          <p v-if="hint" class="text-xs text-muted-foreground">{{ hint }}</p>
        </div>

        <label for="knowledge-item-title" class="text-sm sm:pt-1.5">
          标题 <span class="text-destructive">*</span>
        </label>
        <div class="min-w-0 space-y-1.5">
          <Input
            id="knowledge-item-title"
            v-model="form.title"
            :placeholder="form.dimension === 'faq' ? '写成一个问题' : '一句话概括这条知识'"
            :aria-invalid="!!titleError"
            aria-required="true"
            autocomplete="off"
            @blur="touched.title = true"
          />
          <p v-if="titleError" class="text-xs text-destructive">{{ titleError }}</p>
        </div>

        <label for="knowledge-item-content" class="text-sm sm:pt-1.5">
          内容 <span class="text-destructive">*</span>
        </label>
        <div class="min-w-0 space-y-1.5">
          <Textarea
            id="knowledge-item-content"
            v-model="form.content"
            class="max-h-80 min-h-32 resize-y"
            :placeholder="
              form.dimension === 'faq' ? '写清回答' : '填写具体事实，尽量给出可验证的信息'
            "
            :aria-invalid="!!contentError"
            aria-required="true"
            @blur="touched.content = true"
          />
          <div class="flex items-start justify-between gap-3 text-xs">
            <p v-if="contentError" class="text-destructive">{{ contentError }}</p>
            <span v-else />
            <span
              :class="[
                'shrink-0 tabular-nums',
                contentCount > CONTENT_MAX_LENGTH ? 'text-destructive' : 'text-muted-foreground',
              ]"
              aria-live="polite"
              >{{ contentCount }}/{{ CONTENT_MAX_LENGTH }}</span
            >
          </div>
        </div>

        <p
          v-if="serverError"
          class="rounded-lg bg-rose-50 px-3 py-2 text-xs text-rose-700 sm:col-span-2"
          role="alert"
        >
          {{ serverError }}
        </p>
        <p
          v-else-if="quotaBlocked"
          class="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800 sm:col-span-2"
          role="status"
        >
          已达到每个品牌的知识条数上限，请删除或合并后再添加。
        </p>

        <DialogFooter class="sm:col-span-2">
          <Button type="button" variant="outline" :disabled="busy" @click="requestClose">
            取消
          </Button>
          <Button
            v-if="mode === 'add'"
            type="button"
            variant="outline"
            :disabled="!canSave"
            @click="save(true)"
          >
            <Plus />
            保存并继续添加
          </Button>
          <Button type="submit" :disabled="!canSave">
            <Loader2 v-if="busy" class="animate-spin" />
            <Check v-else />
            保存
          </Button>
        </DialogFooter>
      </form>
    </DialogContent>
  </Dialog>

  <ConfirmDialog
    v-model:open="confirmDiscard"
    title="放弃未保存的修改？"
    description="关闭后，本次填写的内容不会保存。"
    confirm-text="放弃修改"
    destructive
    @confirm="discard"
  />
</template>
