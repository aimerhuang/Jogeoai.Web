<script setup lang="ts">
import { computed, nextTick, ref } from 'vue'
import {
  Eye,
  EyeOff,
  Heading2,
  Link2,
  List,
  ListOrdered,
  Loader2,
  Maximize2,
  Minimize2,
  Pencil,
  Undo2,
  X,
} from 'lucide-vue-next'
import { Button } from '@/components/ui/button'
import { formatDate } from '@/utils/format'
import {
  BODY_MAX,
  TITLE_MAX,
  insertLink,
  toNumber,
  toggleHeading,
  toggleLinePrefix,
  type ArticleVersion,
  type TextEdit,
} from '../logic'
import HintTooltip from './HintTooltip.vue'
import LanguageSelect from './LanguageSelect.vue'
import MarkdownView from './MarkdownView.vue'

/**
 * 正文区：阅读模式渲染 Markdown；编辑模式提供标题、Markdown 文本框、插入工具栏、预览与全屏。
 * 历史版本只读并显示返回最新版本的横幅。保存/退出确认由页面处理。
 */
const props = defineProps<{
  version: ArticleVersion | null
  viewingHistory: boolean
  editing: boolean
  saving: boolean
  dirty: boolean
  /** 当前用户可编辑这篇文章（决定是否显示「编辑」）。 */
  canEdit: boolean
  /** 有值时「编辑」禁用并提示原因。 */
  blockedReason: string
  needsLanguage: boolean
}>()
const emit = defineEmits<{
  'start-edit': []
  'request-exit': []
  save: []
  'back-to-latest': []
}>()
const draft = defineModel<{ title: string; bodyMarkdown: string }>('draft', { required: true })
const language = defineModel<string>('language', { required: true })

const preview = ref(false)
const fullscreen = ref(false)
const textarea = ref<HTMLTextAreaElement>()

const bodyLength = computed(() => draft.value.bodyMarkdown.length)
const titleLength = computed(() => draft.value.title.trim().length)
const draftError = computed(() => {
  if (!draft.value.title.trim()) return '标题不能为空'
  if (titleLength.value > TITLE_MAX) return `标题不能超过 ${TITLE_MAX} 字`
  if (!draft.value.bodyMarkdown.trim()) return '正文不能为空'
  if (bodyLength.value > BODY_MAX) return `正文不能超过 ${BODY_MAX} 字符`
  return ''
})
// 版本号与切换由页面经 #version 插槽提供；这里只补更新时间与字数。
const versionMeta = computed(() => {
  const version = props.version
  if (!version) return ''
  const length = toNumber(version.contentLength)
  return `${formatDate(version.createdAt)}${length == null ? '' : ` · ${length.toLocaleString('zh-CN')} 字`}`
})

function setBody(value: string) {
  draft.value = { ...draft.value, bodyMarkdown: value }
}
function setTitle(value: string) {
  draft.value = { ...draft.value, title: value }
}

/** 工具栏插入：读取文本框选区，替换后恢复选区。 */
async function apply(transform: (text: string, start: number, end: number) => TextEdit) {
  if (preview.value) preview.value = false
  await nextTick()
  const element = textarea.value
  const text = draft.value.bodyMarkdown
  const start = element?.selectionStart ?? text.length
  const end = element?.selectionEnd ?? text.length
  const result = transform(text, start, end)
  setBody(result.text)
  await nextTick()
  element?.focus()
  element?.setSelectionRange(result.start, result.end)
}
const tools = [
  {
    label: '二级标题',
    icon: Heading2,
    run: () => apply((text, start, end) => toggleHeading(text, start, end)),
  },
  {
    label: '无序列表',
    icon: List,
    run: () => apply((text, start, end) => toggleLinePrefix(text, start, end, 'bullet')),
  },
  {
    label: '有序列表',
    icon: ListOrdered,
    run: () => apply((text, start, end) => toggleLinePrefix(text, start, end, 'ordered')),
  },
  { label: '插入链接', icon: Link2, run: () => apply(insertLink) },
]

function onKeydown(event: KeyboardEvent) {
  if (event.key === 'Escape' && fullscreen.value) {
    event.preventDefault()
    fullscreen.value = false
  } else if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 's') {
    event.preventDefault()
    if (!draftError.value && !props.saving) emit('save')
  }
}
function requestExit() {
  fullscreen.value = false
  emit('request-exit')
}
</script>

<template>
  <!-- 阅读模式 -->
  <div v-if="!editing" class="rounded-lg border">
    <div
      v-if="viewingHistory && version"
      class="flex flex-wrap items-center justify-between gap-2 rounded-t-lg border-b bg-amber-50 px-4 py-2 text-xs text-amber-800"
      role="status"
    >
      <span> 正在查看历史版本 v{{ toNumber(version.versionNo) }}（只读） </span>
      <Button variant="outline" size="xs" @click="emit('back-to-latest')">
        <Undo2 />返回最新版本
      </Button>
    </div>
    <div class="flex items-center justify-between gap-2 border-b px-4 py-2">
      <div class="flex min-w-0 items-center gap-2 text-xs text-muted-foreground">
        <slot name="version" />
        <span class="truncate tabular-nums">{{ versionMeta }}</span>
      </div>
      <HintTooltip v-if="canEdit && !viewingHistory" :text="blockedReason">
        <Button variant="outline" size="sm" :disabled="!!blockedReason" @click="emit('start-edit')">
          <Pencil />编辑
        </Button>
      </HintTooltip>
    </div>
    <div class="px-5 py-4">
      <MarkdownView v-if="version" :source="version.bodyMarkdown" />
      <p v-else class="py-10 text-center text-sm text-muted-foreground">没有可读取的正文版本</p>
    </div>
  </div>

  <!-- 编辑模式 -->
  <div
    v-else
    :class="
      fullscreen
        ? 'fixed inset-0 z-50 flex flex-col overflow-hidden bg-background'
        : 'flex flex-col rounded-lg border'
    "
    @keydown="onKeydown"
  >
    <div class="grid grid-cols-[1fr_auto_1fr] items-center gap-2 border-b px-3 py-2">
      <div class="flex min-w-0 items-center gap-2">
        <Button variant="ghost" size="sm" :aria-pressed="preview" @click="preview = !preview">
          <EyeOff v-if="preview" />
          <Eye v-else />
          {{ preview ? '返回编辑' : '预览' }}
        </Button>
      </div>
      <div class="flex items-center gap-0.5" role="toolbar" aria-label="Markdown 插入工具">
        <Button
          v-for="tool in tools"
          :key="tool.label"
          variant="ghost"
          size="icon-sm"
          :aria-label="tool.label"
          :title="tool.label"
          @click="tool.run"
        >
          <component :is="tool.icon" />
        </Button>
      </div>
      <div class="flex items-center justify-end gap-1.5">
        <Button variant="ghost" size="sm" :disabled="saving" @click="requestExit">
          <X />退出编辑
        </Button>
        <Button size="sm" :disabled="saving || !!draftError" @click="emit('save')">
          <Loader2 v-if="saving" class="animate-spin" />保存
        </Button>
        <Button
          variant="ghost"
          size="icon-sm"
          :aria-label="fullscreen ? '退出全屏' : '全屏编辑'"
          :title="fullscreen ? '退出全屏' : '全屏编辑'"
          @click="fullscreen = !fullscreen"
        >
          <Minimize2 v-if="fullscreen" />
          <Maximize2 v-else />
        </Button>
      </div>
    </div>

    <div
      class="min-h-0 flex-1 space-y-3 overflow-y-auto p-4"
      :class="fullscreen ? 'mx-auto w-full max-w-4xl' : ''"
    >
      <div class="flex flex-wrap items-center gap-3">
        <input
          :value="draft.title"
          class="h-9 min-w-0 flex-1 rounded-lg border border-input bg-transparent px-2.5 text-base font-semibold outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
          :maxlength="TITLE_MAX + 20"
          placeholder="文章标题"
          aria-label="文章标题"
          @input="setTitle(($event.target as HTMLInputElement).value)"
        />
        <LanguageSelect v-if="needsLanguage" v-model="language" />
      </div>
      <p v-if="needsLanguage" class="text-xs text-muted-foreground">
        该文章语言未知，保存前请确认文章语言。
      </p>

      <div v-if="preview" class="min-h-[420px] rounded-lg border px-5 py-4">
        <MarkdownView v-if="draft.bodyMarkdown.trim()" :source="draft.bodyMarkdown" />
        <p v-else class="text-sm text-muted-foreground">正文为空</p>
      </div>
      <textarea
        v-else
        ref="textarea"
        :value="draft.bodyMarkdown"
        class="field-sizing-content min-h-[420px] w-full resize-y rounded-lg border border-input bg-transparent px-3 py-2.5 font-mono text-sm leading-6 outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
        spellcheck="false"
        aria-label="文章正文（Markdown）"
        @input="setBody(($event.target as HTMLTextAreaElement).value)"
      />
    </div>

    <div class="flex items-center justify-between gap-2 border-t px-4 py-2 text-xs">
      <span v-if="draftError" class="text-destructive">{{ draftError }}</span>
      <span v-else class="text-muted-foreground">
        {{ dirty ? '有未保存的修改' : '暂无修改' }} · 保存后生成新版本（Ctrl/⌘ + S）
      </span>
      <span
        class="text-muted-foreground tabular-nums"
        :class="{ 'text-destructive': bodyLength > BODY_MAX }"
      >
        {{ bodyLength.toLocaleString('zh-CN') }} / {{ BODY_MAX.toLocaleString('zh-CN') }}
      </span>
    </div>
  </div>
</template>
