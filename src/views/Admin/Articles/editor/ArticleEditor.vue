<script setup lang="ts">
import { computed, nextTick, ref, watch, type Component } from 'vue'
import { EditorContent, useEditor } from '@tiptap/vue-3'
import { NodeRange } from '@tiptap/pm/model'
import { findWrapping } from '@tiptap/pm/transform'
import type { EditorView } from '@tiptap/pm/view'
import { toast } from 'vue-sonner'
import {
  Bold,
  ChevronDown,
  Code,
  Columns3,
  Film,
  ImagePlus,
  Italic,
  Link2,
  List,
  ListOrdered,
  Loader2,
  Minus,
  Quote,
  Redo2,
  Rows3,
  SquareCode,
  Strikethrough,
  Table as TableIcon,
  Trash2,
  Undo2,
  MessageSquareText,
} from 'lucide-vue-next'
import { blogArticlesApi } from '@/api/blogArticles'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Input } from '@/components/ui/input'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { cn } from '@/lib/utils'
import { errorMessage } from '@/utils/request'
import { IMAGE_ACCEPT, imageSizeError } from '../logic'
import { articleExtensions } from './extensions'
import {
  CALLOUT_OPTIONS,
  docToMarkdown,
  markdownToDoc,
  safeBlogLink,
  type CalloutKind,
  type VideoAttrs,
} from './markdown'
import VideoDialog from './VideoDialog.vue'

const props = defineProps<{ modelValue: string; invalid?: boolean }>()
const emit = defineEmits<{ 'update:modelValue': [value: string]; busy: [value: boolean] }>()

let lastEmitted = props.modelValue
const editor = useEditor({
  extensions: articleExtensions('从这里开始写正文。输入「## 」加空格可直接变成 H2 小标题'),
  content: markdownToDoc(props.modelValue),
  editorProps: {
    attributes: {
      class: 'article-prose',
      'aria-label': '正文',
      role: 'textbox',
      'aria-multiline': 'true',
    },
    handlePaste: (_view, event) => uploadFromTransfer(event.clipboardData),
    handleDrop: (view, event, _slice, moved) =>
      !moved && uploadFromTransfer(event.dataTransfer, dropPosition(view, event)),
  },
  onUpdate: ({ editor: current }) => {
    lastEmitted = docToMarkdown(current.getJSON())
    emit('update:modelValue', lastEmitted)
  },
})

watch(
  () => props.modelValue,
  (value) => {
    if (!editor.value || value === lastEmitted) return
    lastEmitted = value
    editor.value.commands.setContent(markdownToDoc(value), { emitUpdate: false })
  },
)

// ---------- 工具栏 ----------
interface Tool {
  label: string
  shortcut?: string
  icon: Component
  active?: () => boolean
  run: () => void
}

const chain = () => editor.value!.chain().focus()
const is = (name: string, attrs?: Record<string, unknown>) =>
  editor.value?.isActive(name, attrs) ?? false

const blockTypes = [
  {
    label: '正文',
    title: '普通段落',
    active: () => is('paragraph'),
    run: () => chain().setParagraph().run(),
  },
  ...([2, 3, 4] as const).map((level) => ({
    label: `H${level}`,
    title: `${level === 2 ? '二级标题：文章的主要章节' : level === 3 ? '三级标题：章节下的小节' : '四级标题'}（Ctrl+Alt+${level}）`,
    active: () => is('heading', { level }),
    run: () => chain().toggleHeading({ level }).run(),
  })),
]

const markTools: Tool[] = [
  {
    label: '粗体',
    shortcut: 'Ctrl+B',
    icon: Bold,
    active: () => is('bold'),
    run: () => chain().toggleBold().run(),
  },
  {
    label: '斜体',
    shortcut: 'Ctrl+I',
    icon: Italic,
    active: () => is('italic'),
    run: () => chain().toggleItalic().run(),
  },
  {
    label: '删除线',
    icon: Strikethrough,
    active: () => is('strike'),
    run: () => chain().toggleStrike().run(),
  },
  {
    label: '行内代码',
    icon: Code,
    active: () => is('code'),
    run: () => chain().toggleCode().run(),
  },
]

const blockTools: Tool[] = [
  {
    label: '无序列表',
    icon: List,
    active: () => is('bulletList'),
    run: () => chain().toggleBulletList().run(),
  },
  {
    label: '有序列表',
    icon: ListOrdered,
    active: () => is('orderedList'),
    run: () => chain().toggleOrderedList().run(),
  },
  {
    label: '引用',
    icon: Quote,
    active: () => is('blockquote'),
    run: () => chain().toggleBlockquote().run(),
  },
  {
    label: '代码块',
    icon: SquareCode,
    active: () => is('codeBlock'),
    run: () => chain().toggleCodeBlock().run(),
  },
  {
    label: '表格',
    icon: TableIcon,
    active: () => is('table'),
    run: () => chain().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run(),
  },
  { label: '分隔线', icon: Minus, run: () => chain().setHorizontalRule().run() },
]

const tableTools: Tool[] = [
  { label: '下方插入行', icon: Rows3, run: () => chain().addRowAfter().run() },
  { label: '右侧插入列', icon: Columns3, run: () => chain().addColumnAfter().run() },
  { label: '删除当前行', icon: Rows3, run: () => chain().deleteRow().run() },
  { label: '删除当前列', icon: Columns3, run: () => chain().deleteColumn().run() },
  { label: '删除表格', icon: Trash2, run: () => chain().deleteTable().run() },
]

function setCallout(kind: CalloutKind) {
  if (is('callout')) {
    chain().updateAttributes('callout', { kind }).run()
    return
  }
  if (chain().wrapIn('callout', { kind }).run()) return
  // 光标在列表、引用等嵌套结构里时，包住所在的整个顶层块（如整个列表）。
  const { state, view } = editor.value!
  const { $from, $to } = state.selection
  const range =
    $from.depth > 0
      ? new NodeRange(state.doc.resolve($from.before(1)), state.doc.resolve($to.after(1)), 0)
      : null
  const wrapping = range && findWrapping(range, state.schema.nodes.callout!, { kind })
  if (range && wrapping) view.dispatch(state.tr.wrap(range, wrapping).scrollIntoView())
  else toast.error('这里不能放提示框（提示框里不能包含视频或另一个提示框）')
}

// ---------- 链接 ----------
const linkOpen = ref(false)
const linkHref = ref('')
const linkError = ref('')
watch(linkOpen, (open) => {
  if (!open) return
  linkHref.value = String(editor.value?.getAttributes('link').href ?? '')
  linkError.value = ''
})
function applyLink() {
  const href = linkHref.value.trim()
  if (!href) return removeLink()
  if (!safeBlogLink(href)) {
    linkError.value = '只支持 http(s)、mailto、站内路径（/ 开头）和页内锚点（# 开头）'
    return
  }
  const current = editor.value!
  if (current.state.selection.empty && !current.isActive('link'))
    chain()
      .insertContent({ type: 'text', text: href, marks: [{ type: 'link', attrs: { href } }] })
      .run()
  else chain().extendMarkRange('link').setLink({ href }).run()
  linkOpen.value = false
}
function removeLink() {
  chain().extendMarkRange('link').unsetLink().run()
  linkOpen.value = false
}

// ---------- 图片与视频 ----------
const uploading = ref(0)
const imageInput = ref<HTMLInputElement>()
const videoOpen = ref(false)
watch(uploading, (count) => emit('busy', count > 0))

function dropPosition(view: EditorView, event: DragEvent): number | undefined {
  return view.posAtCoords({ left: event.clientX, top: event.clientY })?.pos
}

function uploadFromTransfer(transfer: DataTransfer | null, position?: number): boolean {
  const files = Array.from(transfer?.files ?? []).filter((file) => file.type.startsWith('image/'))
  if (!files.length) return false
  void uploadImages(files, position)
  return true
}

async function uploadImages(files: File[], position?: number) {
  for (const file of files) {
    if (!IMAGE_ACCEPT.split(',').includes(file.type)) {
      toast.error(`${file.name}：只支持 PNG、JPEG、WebP 或 GIF`)
      continue
    }
    const sizeError = imageSizeError(file)
    if (sizeError) {
      toast.error(`${file.name}：${sizeError}`)
      continue
    }
    uploading.value++
    try {
      const { url } = await blogArticlesApi.uploadImage(file)
      const node = { type: 'image', attrs: { src: url, alt: '', title: null } }
      if (position === undefined) chain().insertContent(node).run()
      else chain().insertContentAt(position, node).run()
      await nextTick()
      // 上传后直接把光标放到 alt 输入框，提醒补写替代文字。
      editor.value?.view.dom
        .querySelector(`img[src="${url}"]`)
        ?.closest('figure')
        ?.querySelector<HTMLInputElement>('[data-image-alt]')
        ?.focus()
    } catch (failure) {
      toast.error(errorMessage(failure))
    } finally {
      uploading.value--
    }
  }
}

function onImageFiles(event: Event) {
  const input = event.target as HTMLInputElement
  void uploadImages(Array.from(input.files ?? []))
  input.value = ''
}

/** 视频只能放在顶层：插在光标所在顶层块之后；光标所在段落为空时替换该段。 */
function insertVideo(attrs: VideoAttrs) {
  const { $from } = editor.value!.state.selection
  const node = { type: 'video', attrs }
  if ($from.depth === 0) chain().insertContentAt($from.pos, node).run()
  else if ($from.depth === 1 && !$from.parent.textContent && $from.parent.type.name === 'paragraph')
    chain()
      .insertContentAt({ from: $from.before(1), to: $from.after(1) }, node)
      .run()
  else chain().insertContentAt($from.after(1), node).run()
}

// ---------- 对外 ----------
/** 跳到第 index 个小标题（大纲点击）。 */
function focusHeading(index: number) {
  const current = editor.value
  if (!current) return
  let seen = -1
  let target: number | null = null
  current.state.doc.descendants((node, pos) => {
    if (target !== null) return false
    if (node.type.name === 'heading' && ++seen === index) target = pos
    return true
  })
  if (target === null) return
  current
    .chain()
    .focus()
    .setTextSelection(target + 1)
    .run()
  ;(current.view.nodeDOM(target) as HTMLElement | null)?.scrollIntoView({
    block: 'center',
    behavior: 'smooth',
  })
}
defineExpose({ focusHeading })

const toolClass = (active?: boolean) =>
  cn(
    'inline-flex h-8 min-w-8 items-center justify-center rounded-lg px-1.5 text-sm text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:pointer-events-none disabled:opacity-50',
    active && 'bg-primary-soft text-primary hover:bg-primary-soft hover:text-primary',
  )
const inTable = computed(() => is('table'))
</script>

<template>
  <div
    class="flex min-w-0 flex-col rounded-xl border bg-card"
    :class="invalid ? 'border-destructive' : ''"
  >
    <div
      v-if="editor"
      class="sticky top-14 z-10 flex flex-wrap items-center gap-0.5 rounded-t-xl border-b bg-card/95 px-2 py-1.5 backdrop-blur"
      role="toolbar"
      aria-label="正文格式"
    >
      <Tooltip>
        <TooltipTrigger as-child>
          <button
            type="button"
            :class="toolClass()"
            :disabled="!editor.can().undo()"
            aria-label="撤销"
            @click="chain().undo().run()"
          >
            <Undo2 class="size-4" />
          </button>
        </TooltipTrigger>
        <TooltipContent>撤销（Ctrl+Z）</TooltipContent>
      </Tooltip>
      <Tooltip>
        <TooltipTrigger as-child>
          <button
            type="button"
            :class="toolClass()"
            :disabled="!editor.can().redo()"
            aria-label="重做"
            @click="chain().redo().run()"
          >
            <Redo2 class="size-4" />
          </button>
        </TooltipTrigger>
        <TooltipContent>重做（Ctrl+Shift+Z）</TooltipContent>
      </Tooltip>
      <span class="mx-1 h-5 w-px bg-border" aria-hidden="true" />

      <div
        class="flex items-center rounded-lg bg-muted/60 p-0.5"
        role="group"
        aria-label="段落格式"
      >
        <Tooltip v-for="item in blockTypes" :key="item.label">
          <TooltipTrigger as-child>
            <button
              type="button"
              :class="
                cn(
                  'h-7 rounded-md px-2 text-xs font-semibold text-muted-foreground hover:text-foreground',
                  item.active() && 'bg-card text-primary shadow-xs hover:text-primary',
                )
              "
              :aria-pressed="item.active()"
              @click="item.run()"
            >
              {{ item.label }}
            </button>
          </TooltipTrigger>
          <TooltipContent>{{ item.title }}</TooltipContent>
        </Tooltip>
      </div>
      <span class="mx-1 h-5 w-px bg-border" aria-hidden="true" />

      <Tooltip v-for="tool in markTools" :key="tool.label">
        <TooltipTrigger as-child>
          <button
            type="button"
            :class="toolClass(tool.active?.())"
            :aria-label="tool.label"
            :aria-pressed="tool.active?.()"
            @click="tool.run()"
          >
            <component :is="tool.icon" class="size-4" />
          </button>
        </TooltipTrigger>
        <TooltipContent
          >{{ tool.label
          }}<template v-if="tool.shortcut">（{{ tool.shortcut }}）</template></TooltipContent
        >
      </Tooltip>

      <Popover v-model:open="linkOpen">
        <Tooltip>
          <TooltipTrigger as-child>
            <PopoverTrigger as-child>
              <button type="button" :class="toolClass(is('link'))" aria-label="链接">
                <Link2 class="size-4" />
              </button>
            </PopoverTrigger>
          </TooltipTrigger>
          <TooltipContent>链接（内链有助于 SEO）</TooltipContent>
        </Tooltip>
        <PopoverContent class="w-80 space-y-2" align="start">
          <form class="space-y-2" @submit.prevent="applyLink">
            <Input
              v-model="linkHref"
              placeholder="https://… 或 /free-check"
              class="font-mono"
              autofocus
            />
            <p class="text-xs" :class="linkError ? 'text-destructive' : 'text-muted-foreground'">
              {{ linkError || '站内页面用 / 开头的路径，例如 /blog/what-is-geo' }}
            </p>
            <div class="flex justify-end gap-2">
              <Button v-if="is('link')" type="button" variant="ghost" size="sm" @click="removeLink"
                >移除链接</Button
              >
              <Button type="submit" size="sm">确定</Button>
            </div>
          </form>
        </PopoverContent>
      </Popover>
      <span class="mx-1 h-5 w-px bg-border" aria-hidden="true" />

      <Tooltip v-for="tool in blockTools" :key="tool.label">
        <TooltipTrigger as-child>
          <button
            type="button"
            :class="toolClass(tool.active?.())"
            :aria-label="tool.label"
            :aria-pressed="tool.active?.()"
            @click="tool.run()"
          >
            <component :is="tool.icon" class="size-4" />
          </button>
        </TooltipTrigger>
        <TooltipContent>{{ tool.label }}</TooltipContent>
      </Tooltip>

      <DropdownMenu>
        <DropdownMenuTrigger as-child>
          <button type="button" :class="toolClass(is('callout'))" aria-label="提示框">
            <MessageSquareText class="size-4" />
            <ChevronDown class="size-3" />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start">
          <DropdownMenuItem
            v-for="option in CALLOUT_OPTIONS"
            :key="option.value"
            @select="setCallout(option.value)"
          >
            {{ option.label }}框
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <span class="mx-1 h-5 w-px bg-border" aria-hidden="true" />

      <button
        type="button"
        :class="toolClass()"
        :disabled="uploading > 0"
        @click="imageInput?.click()"
      >
        <Loader2 v-if="uploading > 0" class="size-4 animate-spin" />
        <ImagePlus v-else class="size-4" />
        <span class="ml-1">图片</span>
      </button>
      <button type="button" :class="toolClass()" @click="videoOpen = true">
        <Film class="size-4" />
        <span class="ml-1">视频</span>
      </button>
      <input
        ref="imageInput"
        type="file"
        :accept="IMAGE_ACCEPT"
        multiple
        class="hidden"
        @change="onImageFiles"
      />

      <div
        v-if="inTable"
        class="flex w-full items-center gap-0.5 border-t pt-1.5 mt-1"
        role="group"
        aria-label="表格"
      >
        <span class="mr-1 text-xs text-muted-foreground">表格</span>
        <button
          v-for="tool in tableTools"
          :key="tool.label"
          type="button"
          :class="toolClass()"
          @click="tool.run()"
        >
          <component :is="tool.icon" class="size-4" />
          <span class="ml-1 text-xs">{{ tool.label }}</span>
        </button>
      </div>
    </div>

    <div class="article-editor relative py-6 pr-6 pl-14">
      <slot name="header" />
      <EditorContent :editor="editor" />
    </div>

    <VideoDialog v-model:open="videoOpen" @insert="insertVideo" />
  </div>
</template>

<style>
@reference "@/style.css";

/* 正文排版与官网文章页（src/blog/blog.css 的 .blog-prose）保持一致，左侧显示标题层级。 */
.article-prose {
  @apply min-h-[480px] text-base leading-8 break-words text-foreground/85 outline-none;
}
.article-prose > * + * {
  @apply mt-5;
}
.article-prose h2,
.article-prose h3,
.article-prose h4,
.article-prose h5,
.article-prose h6 {
  @apply relative text-foreground;
}
.article-prose h2 {
  @apply mt-12 mb-4 text-xl leading-snug font-bold tracking-tight;
}
.article-prose h3,
.article-prose h4,
.article-prose h5,
.article-prose h6 {
  @apply mt-8 mb-3 text-base font-semibold;
}
.article-prose > :first-child {
  @apply mt-0;
}
.article-prose :is(h2, h3, h4, h5, h6)::before,
.article-heading-label {
  @apply absolute -left-10 inline-flex h-5 w-8 items-center justify-center rounded-sm bg-muted font-mono text-xs font-semibold text-muted-foreground;
}
.article-prose :is(h2, h3, h4, h5, h6)::before {
  top: calc(50% - 0.625rem);
}
.article-heading-label.is-h1 {
  @apply top-2.5 bg-primary text-primary-foreground;
}
.article-prose h2::before {
  content: 'H2';
  @apply bg-primary-soft text-primary;
}
.article-prose h3::before {
  content: 'H3';
}
.article-prose h4::before {
  content: 'H4';
}
.article-prose h5::before {
  content: 'H5';
}
.article-prose h6::before {
  content: 'H6';
}
.article-prose ul,
.article-prose ol {
  @apply space-y-1 pl-6;
}
.article-prose ul {
  @apply list-disc;
}
.article-prose ol {
  @apply list-decimal;
}
.article-prose li > p {
  @apply my-0;
}
.article-prose li::marker {
  @apply text-muted-foreground;
}
.article-prose a {
  @apply text-primary underline decoration-primary/40 underline-offset-4;
}
.article-prose strong {
  @apply font-semibold text-foreground;
}
.article-prose blockquote {
  @apply rounded-r-lg border-l-2 border-primary/40 bg-muted px-5 py-3 text-muted-foreground;
}
.article-prose code {
  @apply rounded-sm bg-muted px-1.5 py-0.5 font-mono text-sm text-foreground;
}
.article-prose pre {
  @apply overflow-x-auto rounded-xl border bg-muted p-4 text-sm leading-6;
}
.article-prose pre code {
  @apply bg-transparent p-0;
}
.article-prose table {
  @apply w-full table-fixed border-separate border-spacing-0 overflow-hidden rounded-xl border bg-card text-sm leading-6;
}
.article-prose th,
.article-prose td {
  @apply relative border-0 border-b px-4 py-3 text-left align-top;
}
.article-prose th + th,
.article-prose td + td {
  @apply border-l;
}
.article-prose tr:last-child > td {
  @apply border-b-0;
}
.article-prose th {
  @apply bg-muted font-semibold text-foreground;
}
.article-prose .selectedCell {
  @apply bg-primary-soft;
}
.article-prose hr {
  @apply my-10;
}
.article-prose hr.ProseMirror-selectednode {
  @apply border-primary;
}
.article-prose .article-callout-body > :first-child {
  @apply mt-0;
}
.article-prose .article-callout-body > * + * {
  @apply mt-3;
}
.article-prose p.is-empty::before {
  content: attr(data-placeholder);
  @apply pointer-events-none float-left h-0 text-muted-foreground/60;
}
.article-prose :is(h2, h3, h4, h5, h6).is-empty::after {
  content: attr(data-placeholder);
  @apply pointer-events-none absolute top-0 left-0 text-muted-foreground/60;
}
.article-prose .ProseMirror-gapcursor::after {
  @apply border-foreground;
}
</style>
