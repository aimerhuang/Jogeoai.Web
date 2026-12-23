<script setup lang="ts">
import { onBeforeUnmount, ref } from 'vue'
import { Loader2 } from 'lucide-vue-next'
import type { ArticleModel } from '@/api/modelConfig'
import { Button } from '@/components/ui/button'
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { maskedHint, validateArticleModel, type ArticleModelDraft } from '../logic'

const props = defineProps<{
  /** 编辑的模型；新增时为空。 */
  model: ArticleModel | null
  draft: ArticleModelDraft
  busy: boolean
  feedback: string
  save: (draft: ArticleModelDraft) => Promise<boolean>
}>()
const emit = defineEmits<{ close: [] }>()
const form = ref({ ...props.draft })
const validation = ref<string | null>(null)
const creating = !props.model
const keyPlaceholder = props.model?.credentialConfigured
  ? `留空则保留原 Key（当前 ${maskedHint(props.model.credentialHint)}）`
  : creating
    ? '输入 API Key'
    : '当前未配置 Key，请输入'
function close() {
  if (props.busy) return
  form.value.credential = ''
  emit('close')
}
async function submit() {
  if (props.busy) return
  validation.value = validateArticleModel(form.value, creating)
  if (validation.value) return
  if (await props.save(form.value)) {
    form.value.credential = ''
    emit('close')
  }
}
onBeforeUnmount(() => {
  form.value.credential = ''
})
</script>
<template>
  <!-- 右侧滑出：不遮住列表，可以对照其他模型填写。 -->
  <Sheet open @update:open="(open) => !open && close()">
    <SheetContent class="w-full gap-0 data-[side=right]:sm:max-w-lg" :show-close-button="!busy">
      <SheetHeader class="border-b pr-12">
        <SheetTitle>{{ model ? `编辑${model.name}` : '新增文章写作模型' }}</SheetTitle>
        <SheetDescription
          >仅支持 OpenAI 兼容 Chat Completions
          接口。保存后，下一次文章写作、结构提取或智能微调即按新配置调用。</SheetDescription
        >
      </SheetHeader>
      <form class="flex min-h-0 flex-1 flex-col" novalidate @submit.prevent="submit">
        <div class="flex-1 space-y-4 overflow-y-auto p-4">
          <div class="flex items-center justify-between gap-3 rounded-lg bg-muted/50 px-3 py-2.5">
            <Label for="article-model-enabled">启用</Label>
            <Switch id="article-model-enabled" v-model="form.enabled" :disabled="busy" />
          </div>
          <div class="space-y-1.5">
            <Label for="article-model-name">名称</Label>
            <Input
              id="article-model-name"
              v-model="form.name"
              maxlength="64"
              autocomplete="off"
              placeholder="例如 DeepSeek（默认）"
              :disabled="busy"
            />
          </div>
          <div class="space-y-1.5">
            <Label for="article-model-url">接口地址</Label>
            <Input
              id="article-model-url"
              v-model="form.apiUrl"
              type="url"
              maxlength="2048"
              autocomplete="off"
              placeholder="https://…/chat/completions"
              aria-describedby="article-model-url-hint"
              :disabled="busy"
            />
            <p id="article-model-url-hint" class="text-xs text-muted-foreground">
              填写完整的 /chat/completions 地址。
            </p>
          </div>
          <div class="space-y-1.5">
            <Label for="article-model-model">模型名</Label>
            <Input
              id="article-model-model"
              v-model="form.model"
              maxlength="128"
              autocomplete="off"
              :disabled="busy"
            />
          </div>
          <div class="space-y-1.5">
            <Label for="article-model-credential">API Key</Label>
            <Input
              id="article-model-credential"
              v-model="form.credential"
              name="article-model-credential"
              type="password"
              maxlength="4096"
              autocomplete="new-password"
              data-1p-ignore
              data-lpignore="true"
              spellcheck="false"
              :placeholder="keyPlaceholder"
              :disabled="busy"
            />
          </div>
          <div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div class="space-y-1.5">
              <Label for="article-model-priority">优先级</Label>
              <Input
                id="article-model-priority"
                v-model="form.priority"
                type="number"
                inputmode="numeric"
                min="1"
                max="999"
                step="1"
                aria-describedby="article-model-priority-hint"
                :disabled="busy"
              />
              <p id="article-model-priority-hint" class="text-xs text-muted-foreground">
                1–999，数字越小越先调用。
              </p>
            </div>
            <div class="space-y-1.5">
              <Label for="article-model-timeout">超时（秒）</Label>
              <Input
                id="article-model-timeout"
                v-model="form.timeoutSeconds"
                type="number"
                inputmode="numeric"
                min="30"
                max="900"
                step="1"
                aria-describedby="article-model-timeout-hint"
                :disabled="busy"
              />
              <p id="article-model-timeout-hint" class="text-xs text-muted-foreground">
                30–900 秒；第一个模型超时过长会挤占备用模型的时间。
              </p>
            </div>
          </div>
          <div class="flex items-start justify-between gap-3 rounded-lg border px-3 py-2.5">
            <div class="space-y-0.5">
              <Label for="article-model-thinking">关闭思考</Label>
              <p id="article-model-thinking-hint" class="text-xs text-muted-foreground">
                仅 DeepSeek 等支持 thinking 参数的接口开启。
              </p>
            </div>
            <Switch
              id="article-model-thinking"
              v-model="form.disableThinking"
              aria-describedby="article-model-thinking-hint"
              :disabled="busy"
            />
          </div>
          <p v-if="validation || feedback" role="alert" class="text-sm text-destructive">
            {{ validation || feedback }}
          </p>
        </div>
        <SheetFooter class="flex-row justify-end border-t"
          ><Button type="button" variant="outline" :disabled="busy" @click="close">取消</Button
          ><Button type="submit" :disabled="busy"
            ><Loader2 v-if="busy" class="animate-spin" />{{ model ? '保存' : '新增' }}</Button
          ></SheetFooter
        >
      </form>
    </SheetContent>
  </Sheet>
</template>
