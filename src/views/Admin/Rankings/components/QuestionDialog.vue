<script setup lang="ts">
import { ref, watch } from 'vue'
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
import { Textarea } from '@/components/ui/textarea'
import type { RankingQuestion } from '@/api/adminRankings'
import { charLength, LIMITS, questionChange, validateQuestion } from '../logic'

const props = defineProps<{
  open: boolean
  /** 为空表示新增。 */
  question: RankingQuestion | null
  categories: string[]
  /** 启用的问题里已有的示例数（不含本题），用于提示 6 个上限。 */
  examples: number
  busy: boolean
  save: (content: string, category: string, isExample: boolean) => Promise<string | null>
}>()
const emit = defineEmits<{ close: [] }>()

const content = ref('')
const category = ref('')
const isExample = ref(false)
const error = ref('')
watch(
  () => [props.open, props.question?.id] as const,
  ([open]) => {
    if (!open) return
    content.value = props.question?.content ?? ''
    category.value = props.question?.category ?? ''
    isExample.value = props.question?.isExample ?? false
    error.value = ''
  },
  { immediate: true },
)

async function submit() {
  const invalid = validateQuestion(content.value, category.value)
  if (invalid) {
    error.value = invalid
    return
  }
  if (
    props.question &&
    !questionChange(props.question, content.value, category.value, isExample.value)
  ) {
    emit('close')
    return
  }
  error.value = ''
  const failure = await props.save(content.value.trim(), category.value.trim(), isExample.value)
  if (failure) error.value = failure
  else emit('close')
}
</script>

<template>
  <Dialog :open="open" @update:open="(value) => !value && !busy && emit('close')">
    <DialogContent class="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
      <DialogHeader>
        <DialogTitle>{{ question ? '编辑问题' : '新增问题' }}</DialogTitle>
        <DialogDescription>
          问题文本不公开，只有标记为示例的问题出现在公开页面；分类名公开显示。改动从下一期采集起生效，已经开始采集的各期按当时冻结的问题计算。
        </DialogDescription>
      </DialogHeader>
      <form class="space-y-4" @submit.prevent="submit">
        <div class="space-y-1.5">
          <Label for="ranking-question-content"
            >问题文本（单行，最多 {{ LIMITS.question }} 字）</Label
          >
          <Textarea
            id="ranking-question-content"
            v-model="content"
            rows="3"
            placeholder="例如：3000 元左右拍照好的手机推荐哪款？"
            :disabled="busy"
            @keydown.enter.prevent
          />
          <p
            class="text-right text-xs tabular-nums"
            :class="
              charLength(content.trim()) > LIMITS.question
                ? 'text-rose-700'
                : 'text-muted-foreground'
            "
          >
            {{ charLength(content.trim()) }} / {{ LIMITS.question }}
          </p>
          <p v-if="question" class="text-xs text-muted-foreground">
            修改文本会停用原来的提问并新建一条，之后各期使用新文本。
          </p>
        </div>
        <div class="space-y-1.5">
          <Label for="ranking-question-category"
            >分类（公开显示，最多 {{ LIMITS.category }} 字）</Label
          >
          <Input
            id="ranking-question-category"
            v-model="category"
            list="ranking-question-categories"
            autocomplete="off"
            placeholder="例如：拍照"
            :disabled="busy"
          />
          <datalist id="ranking-question-categories">
            <option v-for="item in categories" :key="item" :value="item" />
          </datalist>
        </div>
        <div class="flex items-start gap-2">
          <Checkbox
            id="ranking-question-example"
            :model-value="isExample"
            :disabled="busy"
            @update:model-value="(checked) => (isExample = checked === true)"
          />
          <div class="space-y-0.5">
            <label for="ranking-question-example" class="cursor-pointer text-sm font-medium">
              作为公开示例
            </label>
            <p class="text-xs text-muted-foreground tabular-nums">
              启用的问题里最多 {{ LIMITS.examples }} 个示例，已有 {{ examples }} 个（不含本题）。
            </p>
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
          <Button type="button" variant="outline" :disabled="busy" @click="emit('close')">
            取消
          </Button>
          <Button type="submit" :disabled="busy">
            <Loader2 v-if="busy" class="animate-spin" />
            {{ question ? '保存' : '新增问题' }}
          </Button>
        </DialogFooter>
      </form>
    </DialogContent>
  </Dialog>
</template>
