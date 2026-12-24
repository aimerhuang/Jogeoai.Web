<script setup lang="ts">
import { computed, ref } from 'vue'
import { Loader2, Maximize2, Minimize2, Pencil, Undo2 } from 'lucide-vue-next'
import { Button } from '@/components/ui/button'
import { formatDate } from '@/utils/format'
import { BODY_MAX, TITLE_MAX, toNumber, type ArticleVersion } from '../logic'
import HintTooltip from './HintTooltip.vue'
import LanguageSelect from './LanguageSelect.vue'
import MarkdownView from './MarkdownView.vue'
import RichTextEditor from './RichTextEditor.vue'

/**
 * 正文区：阅读模式渲染 Markdown；编辑模式是标题 + 富文本编辑器（保存仍为 Markdown），可全屏。
 * 历史版本只读并显示返回最新版本的横幅。保存/退出确认由页面处理。
 */
const props = defineProps<{
  version: ArticleVersion | null
  viewingHistory: boolean
  editing: boolean
  saving: boolean
  /** 当前用户可编辑这篇文章（决定是否显示「编辑」）。 */
  canEdit: boolean
  /** 有值时「编辑」禁用并提示原因。 */
  blockedReason: string
  needsLanguage: boolean
  /** 上传正文图片，返回可写入正文的地址。 */
  uploadImage: (file: File) => Promise<string>
}>()
const emit = defineEmits<{
  'start-edit': []
  'request-exit': []
  save: []
  'back-to-latest': []
}>()
const draft = defineModel<{ title: string; bodyMarkdown: string }>('draft', { required: true })
const language = defineModel<string>('language', { required: true })

const fullscreen = ref(false)
const uploading = ref(false)

const bodyLength = computed(() => draft.value.bodyMarkdown.length)
const titleLength = computed(() => draft.value.title.trim().length)
const draftError = computed(() => {
  if (!draft.value.title.trim()) return '标题不能为空'
  if (titleLength.value > TITLE_MAX) return `标题不能超过 ${TITLE_MAX} 字`
  if (!draft.value.bodyMarkdown.trim()) return '正文不能为空'
  if (bodyLength.value > BODY_MAX) return `正文不能超过 ${BODY_MAX} 字符`
  return ''
})
const canSave = computed(() => !props.saving && !uploading.value && !draftError.value)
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

function onKeydown(event: KeyboardEvent) {
  if (event.key === 'Escape' && fullscreen.value) {
    event.preventDefault()
    fullscreen.value = false
  } else if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 's') {
    event.preventDefault()
    if (canSave.value) emit('save')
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
        : 'rounded-lg border'
    "
    @keydown="onKeydown"
  >
    <RichTextEditor
      :model-value="draft.bodyMarkdown"
      :upload-image="uploadImage"
      :fill="fullscreen"
      @update:model-value="setBody"
      @uploading="uploading = $event"
    >
      <template #actions>
        <span v-if="draftError" class="text-xs text-destructive" role="alert">
          {{ draftError }}
        </span>
        <LanguageSelect v-if="needsLanguage" v-model="language" />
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
        <Button variant="ghost" size="sm" :disabled="saving" @click="requestExit">退出编辑</Button>
        <Button size="sm" :disabled="!canSave" @click="emit('save')">
          <Loader2 v-if="saving" class="animate-spin" />保存
        </Button>
      </template>
      <template #header>
        <!-- 长标题自动换行；标题本身是单行文字，回车不换行。 -->
        <textarea
          :value="draft.title"
          rows="1"
          class="mb-3 field-sizing-content w-full resize-none border-b bg-transparent pb-3 text-xl font-semibold outline-none placeholder:text-muted-foreground focus-visible:border-ring"
          :maxlength="TITLE_MAX + 20"
          placeholder="文章标题"
          aria-label="文章标题"
          @keydown.enter.prevent
          @input="setTitle(($event.target as HTMLTextAreaElement).value.replace(/\s*\n\s*/g, ' '))"
        />
      </template>
    </RichTextEditor>
  </div>
</template>
