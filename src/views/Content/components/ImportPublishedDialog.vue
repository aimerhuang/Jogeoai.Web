<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { toast } from 'vue-sonner'
import { ArrowLeft, CircleAlert, Loader2, X } from 'lucide-vue-next'
import { contentApi } from '@/api/content'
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
import { Textarea } from '@/components/ui/textarea'
import type { Schema } from '@/types'
import { safeHttpUrl } from '@/utils/answer'
import { errorMessage } from '@/utils/request'
import {
  IMPORT_TITLE_MAX_LENGTH,
  IMPORT_URL_LIMIT,
  importErrorText,
  importStatusMeta,
  importTitleError,
  isImportable,
  needsManualTitle,
  parseImportUrls,
} from '../logic'

type Preview = Schema<'ArticleImportPreviewView'>
type PreviewItem = Schema<'ArticleImportPreviewItem'>

/**
 * 导入已发布文章：粘贴 1–20 个链接 → 预览（读取状态、重复识别）→ 确认导入。
 * 不可读且没有标题的链接必须手动填写标题；幂等键首次确认时生成，失败重试沿用，重新预览后作废。
 */
const props = defineProps<{ open: boolean; siteId: string }>()
const emit = defineEmits<{ 'update:open': [value: boolean]; imported: [count: number] }>()

const text = ref('')
const inputError = ref('')
const preview = ref<Preview | null>(null)
const titles = ref<Record<string, string>>({})
const previewing = ref(false)
const confirming = ref(false)
const confirmError = ref('')
const repreviewSuggested = ref(false)
let idempotencyKey: string | null = null
let previewGeneration = 0

function reset() {
  previewGeneration++
  text.value = ''
  inputError.value = ''
  preview.value = null
  titles.value = {}
  previewing.value = false
  confirming.value = false
  confirmError.value = ''
  repreviewSuggested.value = false
  idempotencyKey = null
}
watch(
  () => props.open,
  (open) => {
    if (!open) reset()
  },
)

const parsed = computed(() => parseImportUrls(text.value, (value) => safeHttpUrl(value) !== null))
const items = computed(() => preview.value?.items ?? [])
const importable = computed(() => items.value.filter(isImportable))
const titleRequired = computed(() => importable.value.filter(needsManualTitle))
const titleErrors = computed(() =>
  Object.fromEntries(
    titleRequired.value.map((item) => [
      item.urlHash!,
      importTitleError(titles.value[item.urlHash!]),
    ]),
  ),
)
const canConfirm = computed(
  () =>
    !!preview.value &&
    importable.value.length > 0 &&
    Object.values(titleErrors.value).every((message) => !message) &&
    !confirming.value,
)

async function runPreview() {
  inputError.value = parsed.value.error
  if (inputError.value || previewing.value) return
  const id = ++previewGeneration
  previewing.value = true
  confirmError.value = ''
  repreviewSuggested.value = false
  try {
    const result = await contentApi.importPreview(props.siteId, parsed.value.urls)
    if (id !== previewGeneration) return
    preview.value = result
    titles.value = {}
    idempotencyKey = null
  } catch (failure) {
    if (id !== previewGeneration) return
    // 预览结果页（移除链接 / 重新预览）没有输入框错误区：失败写到结果页的错误条，避免静默失败。
    const message = importErrorText(failure).message
    if (preview.value) confirmError.value = message
    else inputError.value = message
  } finally {
    if (id === previewGeneration) previewing.value = false
  }
}

/** 从输入中移除某个链接并重新预览（后端确认时不跳过任何可导入条目）。 */
function removeItem(item: PreviewItem) {
  const target = item.urlOriginal.trim()
  text.value = text.value
    .split(/\r?\n/)
    .filter((line) => line.trim() !== target)
    .join('\n')
  if (!parsed.value.urls.length) {
    preview.value = null
    return
  }
  void runPreview()
}

function backToInput() {
  previewGeneration++
  preview.value = null
  titles.value = {}
  idempotencyKey = null
  confirmError.value = ''
  repreviewSuggested.value = false
  previewing.value = false
}

async function confirm() {
  const current = preview.value
  if (!current || !canConfirm.value) return
  idempotencyKey ??= crypto.randomUUID()
  confirming.value = true
  confirmError.value = ''
  repreviewSuggested.value = false
  try {
    const result = await contentApi.importConfirm(
      props.siteId,
      {
        previewId: current.previewId,
        requestHash: current.requestHash,
        titleOverrides: titleRequired.value.map((item) => ({
          urlHash: item.urlHash!,
          title: (titles.value[item.urlHash!] ?? '').trim(),
        })),
      },
      idempotencyKey,
    )
    const count = Array.isArray(result) ? result.length : 0
    toast(`已导入 ${count} 篇文章，已开启追踪`)
    emit('imported', count)
    emit('update:open', false)
  } catch (failure) {
    const { message, action } = importErrorText(failure)
    confirmError.value = message || errorMessage(failure)
    repreviewSuggested.value = action === 'repreview'
    if (action === 'repreview') idempotencyKey = null
  } finally {
    confirming.value = false
  }
}
</script>

<template>
  <Dialog :open="open" @update:open="emit('update:open', $event)">
    <DialogContent class="max-h-[calc(100vh-2rem)] gap-4 overflow-y-auto p-6 sm:max-w-2xl">
      <DialogHeader>
        <DialogTitle class="text-base">导入已发布文章</DialogTitle>
        <DialogDescription>
          粘贴已在外部平台发布的文章链接，导入后自动开启引用追踪。导入本身免费；追踪中的链接从次日起每条每日消耗 10 积分。
        </DialogDescription>
      </DialogHeader>

      <!-- 第一步：输入链接 -->
      <div v-if="!preview" class="space-y-2">
        <Textarea
          v-model="text"
          rows="8"
          class="min-h-40 font-mono text-xs"
          :placeholder="`每行一个链接，最多 ${IMPORT_URL_LIMIT} 个，例如：\nhttps://www.example.com/blog/post-1`"
          aria-label="文章链接"
          :aria-invalid="!!inputError || undefined"
          :disabled="previewing"
        />
        <div class="flex items-center justify-between text-xs text-muted-foreground">
          <span>仅支持 http / https 公开链接</span>
          <span
            class="tabular-nums"
            :class="{ 'text-rose-700': parsed.urls.length > IMPORT_URL_LIMIT }"
          >
            {{ parsed.urls.length + parsed.invalid.length }} / {{ IMPORT_URL_LIMIT }}
          </span>
        </div>
        <p v-if="inputError" class="text-xs text-rose-700" role="alert">{{ inputError }}</p>
      </div>

      <!-- 第二步：预览结果 -->
      <div v-else class="space-y-3">
        <p class="text-xs text-muted-foreground">
          共 {{ items.length }} 个链接，可导入
          <b class="text-foreground tabular-nums">{{ importable.length }}</b> 篇。
          <template v-if="titleRequired.length">无法读取正文的链接需要手动填写标题。</template>
        </p>
        <ul class="max-h-[50vh] space-y-2 overflow-y-auto pr-1">
          <li
            v-for="item in items"
            :key="item.urlHash ?? item.urlOriginal"
            class="space-y-1.5 rounded-lg border px-3 py-2.5"
          >
            <div class="flex items-start gap-2">
              <div class="min-w-0 flex-1 space-y-0.5">
                <p class="truncate text-sm font-medium">{{ item.title || '（未读取到标题）' }}</p>
                <p
                  class="truncate font-mono text-xs text-muted-foreground"
                  :title="item.urlOriginal"
                >
                  {{ item.urlOriginal }}
                </p>
              </div>
              <span
                v-if="item.duplicate"
                class="inline-flex h-5 shrink-0 items-center rounded-sm bg-muted px-2 text-xs text-muted-foreground ring-1 ring-border"
              >
                已存在
              </span>
              <span
                v-else-if="!isImportable(item)"
                class="inline-flex h-5 shrink-0 items-center rounded-sm bg-rose-50 px-2 text-xs text-rose-700 ring-1 ring-rose-200"
              >
                无法导入
              </span>
              <span
                v-else
                class="inline-flex h-5 shrink-0 items-center rounded-sm px-2 text-xs"
                :class="importStatusMeta(item.readStatus).className"
              >
                {{ importStatusMeta(item.readStatus).label }}
              </span>
              <button
                type="button"
                class="shrink-0 rounded p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground"
                :aria-label="`移除 ${item.urlOriginal}`"
                :disabled="previewing || confirming"
                @click="removeItem(item)"
              >
                <X class="size-3.5" />
              </button>
            </div>
            <!-- 只提示，不跳转详情页：列表不再进入文章详情。 -->
            <p v-if="item.duplicate" class="text-xs text-muted-foreground">
              该链接已登记在其他文章中，不会重复导入{{
                item.existingArticleId ? '；可在文章列表中搜索查看已有文章' : ''
              }}。
            </p>
            <p
              v-else-if="item.errorMessage && item.readStatus !== 'ready'"
              class="flex items-start gap-1 text-xs text-amber-700"
            >
              <CircleAlert class="mt-0.5 size-3 shrink-0" aria-hidden="true" />
              {{ item.errorMessage }}
            </p>
            <div v-if="needsManualTitle(item)" class="space-y-1">
              <Input
                v-model="titles[item.urlHash!]"
                :maxlength="IMPORT_TITLE_MAX_LENGTH"
                class="h-8"
                placeholder="手动填写文章标题（必填，不超过 200 字）"
                :aria-label="`${item.urlOriginal} 的标题`"
                :aria-invalid="!!titleErrors[item.urlHash!] || undefined"
              />
              <p class="text-xs text-muted-foreground">
                不需要导入该链接时，点击右上角 × 移除。
              </p>
            </div>
          </li>
        </ul>
        <div
          v-if="confirmError"
          class="flex flex-wrap items-center gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700"
          role="alert"
        >
          <span class="min-w-0 flex-1">{{ confirmError }}</span>
          <Button
            v-if="repreviewSuggested"
            size="xs"
            variant="outline"
            class="bg-card"
            @click="runPreview"
          >
            重新预览
          </Button>
        </div>
      </div>

      <DialogFooter class="gap-2 sm:justify-between">
        <p class="self-center text-xs text-muted-foreground">
          导入免费；开启追踪后每条链接每日消耗 10 积分
        </p>
        <div class="flex justify-end gap-2">
          <template v-if="!preview">
            <Button variant="outline" @click="emit('update:open', false)">取消</Button>
            <Button :disabled="previewing || !text.trim()" @click="runPreview">
              <Loader2 v-if="previewing" class="animate-spin" />
              预览
            </Button>
          </template>
          <template v-else>
            <Button variant="outline" :disabled="confirming" @click="backToInput">
              <ArrowLeft />
              修改链接
            </Button>
            <Button :disabled="!canConfirm || previewing" @click="confirm">
              <Loader2 v-if="confirming || previewing" class="animate-spin" />
              确认导入{{ importable.length ? ` ${importable.length} 篇` : '' }}
            </Button>
          </template>
        </div>
      </DialogFooter>
    </DialogContent>
  </Dialog>
</template>
