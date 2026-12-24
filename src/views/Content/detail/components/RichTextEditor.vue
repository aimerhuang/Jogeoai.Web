<script setup lang="ts">
import { computed, ref, watch, type Component } from 'vue'
import { EditorContent, useEditor } from '@tiptap/vue-3'
import type { EditorView } from '@tiptap/pm/view'
import { toast } from 'vue-sonner'
import {
  Bold,
  ImagePlus,
  Italic,
  Link2,
  List,
  ListOrdered,
  Loader2,
  Minus,
  Quote,
  Redo2,
  Strikethrough,
  Table as TableIcon,
  Undo2,
} from 'lucide-vue-next'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { cn } from '@/lib/utils'
import { errorMessage } from '@/utils/request'
import { docToMarkdown, markdownToDoc } from '@/views/Admin/Articles/editor/markdown'
import { IMAGE_ACCEPT, imageFileError, normalizeLinkInput, richTextExtensions } from '../richText'

/**
 * 文章正文的富文本编辑器：界面只有所见即所得内容，保存仍为 Markdown（与导出、智能微调等接口一致）。
 * 未改动或改回原样时输出原文，不因写法规范化产生「有修改」。
 */
const props = defineProps<{ uploadImage: (file: File) => Promise<string>; fill?: boolean }>()
const emit = defineEmits<{ uploading: [value: boolean] }>()
const model = defineModel<string>({ required: true })

let source = model.value
let baseline = ''
let lastEmitted = source
const editor = useEditor({
  extensions: richTextExtensions(),
  content: markdownToDoc(source, 'article'),
  editorProps: {
    attributes: {
      class: 'rich-text',
      'aria-label': '文章正文',
      role: 'textbox',
      'aria-multiline': 'true',
    },
    handlePaste: (_view, event) => uploadFromTransfer(event.clipboardData),
    handleDrop: (view, event, _slice, moved) =>
      !moved && uploadFromTransfer(event.dataTransfer, dropPosition(view, event)),
  },
  onBeforeCreate: ({ editor: current }) => {
    baseline = docToMarkdown(current.options.content as object, 'article')
  },
  onUpdate: ({ editor: current }) => {
    const markdown = docToMarkdown(current.getJSON(), 'article')
    lastEmitted = markdown === baseline ? source : markdown
    model.value = lastEmitted
  },
})
watch(model, (value) => {
  if (!editor.value || value === lastEmitted) return
  source = lastEmitted = value
  const doc = markdownToDoc(value, 'article')
  baseline = docToMarkdown(doc, 'article')
  editor.value.commands.setContent(doc, { emitUpdate: false })
})

// ---------- 工具栏 ----------
interface Tool {
  label: string
  icon: Component
  active?: () => boolean
  run: () => void
}
const chain = () => editor.value!.chain().focus()
const is = (name: string, attrs?: Record<string, unknown>) =>
  editor.value?.isActive(name, attrs) ?? false

const blockTypes = [
  { label: '正文', active: () => is('paragraph'), run: () => chain().setParagraph().run() },
  {
    label: '大标题',
    active: () => is('heading', { level: 2 }),
    run: () => chain().toggleHeading({ level: 2 }).run(),
  },
  {
    label: '小标题',
    active: () => is('heading', { level: 3 }),
    run: () => chain().toggleHeading({ level: 3 }).run(),
  },
]
const markTools: Tool[] = [
  { label: '加粗', icon: Bold, active: () => is('bold'), run: () => chain().toggleBold().run() },
  {
    label: '斜体',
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
    label: '插入表格',
    icon: TableIcon,
    active: () => is('table'),
    run: () => chain().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run(),
  },
  { label: '分隔线', icon: Minus, run: () => chain().setHorizontalRule().run() },
]
const tableTools = [
  { label: '插入行', run: () => chain().addRowAfter().run() },
  { label: '插入列', run: () => chain().addColumnAfter().run() },
  { label: '删除行', run: () => chain().deleteRow().run() },
  { label: '删除列', run: () => chain().deleteColumn().run() },
  { label: '删除表格', run: () => chain().deleteTable().run() },
]
const inTable = computed(() => is('table'))
const toolClass = (active?: boolean) =>
  cn(
    'inline-flex h-8 min-w-8 items-center justify-center rounded-lg px-1.5 text-xs text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:pointer-events-none disabled:opacity-50',
    active && 'bg-primary-soft text-primary hover:bg-primary-soft hover:text-primary',
  )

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
  if (!linkHref.value.trim()) return removeLink()
  const href = normalizeLinkInput(linkHref.value)
  if (!href) {
    linkError.value = '请输入有效的网址'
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

// ---------- 图片 ----------
const uploading = ref(0)
const imageInput = ref<HTMLInputElement>()
watch(uploading, (count) => emit('uploading', count > 0))

function dropPosition(view: EditorView, event: DragEvent): number | undefined {
  return view.posAtCoords({ left: event.clientX, top: event.clientY })?.pos
}
function uploadFromTransfer(transfer: DataTransfer | null, position?: number): boolean {
  // 从 Word、网页复制时剪贴板同时带有文字和截图，此时按文字粘贴。
  if (transfer?.types.includes('text/html') && transfer.getData('text/plain').trim()) return false
  const files = Array.from(transfer?.files ?? []).filter((file) => file.type.startsWith('image/'))
  if (!files.length) return false
  void uploadImages(files, position)
  return true
}
async function uploadImages(files: File[], position?: number) {
  for (const file of files) {
    const invalid = imageFileError(file)
    if (invalid) {
      toast.error(`${file.name}：${invalid}`)
      continue
    }
    uploading.value++
    try {
      const src = await props.uploadImage(file)
      // 上传期间可能已退出编辑。
      if (!editor.value || editor.value.isDestroyed) return
      // 新插入的图片独立成段，不与文字挤在一行。
      const image = {
        type: 'paragraph',
        content: [{ type: 'image', attrs: { src, alt: file.name.replace(/\.[^.]+$/, '') } }],
      }
      if (position === undefined) chain().insertContent(image).run()
      else
        chain()
          .insertContentAt(Math.min(position, editor.value.state.doc.content.size), image)
          .run()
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
</script>

<template>
  <div class="flex min-w-0 flex-col" :class="fill ? 'min-h-0 flex-1' : ''">
    <div
      v-if="editor"
      class="z-10 flex flex-wrap items-center gap-0.5 rounded-t-lg border-b bg-card px-2 py-1.5"
      :class="fill ? '' : 'sticky top-14'"
      role="toolbar"
      aria-label="正文格式"
    >
      <button
        type="button"
        :class="toolClass()"
        :disabled="!editor.can().undo()"
        aria-label="撤销"
        title="撤销"
        @click="chain().undo().run()"
      >
        <Undo2 class="size-4" />
      </button>
      <button
        type="button"
        :class="toolClass()"
        :disabled="!editor.can().redo()"
        aria-label="重做"
        title="重做"
        @click="chain().redo().run()"
      >
        <Redo2 class="size-4" />
      </button>
      <span class="mx-1 h-5 w-px bg-border" aria-hidden="true" />
      <button
        v-for="item in blockTypes"
        :key="item.label"
        type="button"
        :class="toolClass(item.active())"
        :aria-pressed="item.active()"
        @click="item.run()"
      >
        {{ item.label }}
      </button>
      <span class="mx-1 h-5 w-px bg-border" aria-hidden="true" />
      <button
        v-for="tool in markTools"
        :key="tool.label"
        type="button"
        :class="toolClass(tool.active?.())"
        :aria-label="tool.label"
        :title="tool.label"
        :aria-pressed="tool.active?.()"
        @click="tool.run()"
      >
        <component :is="tool.icon" class="size-4" />
      </button>
      <Popover v-model:open="linkOpen">
        <PopoverTrigger as-child>
          <button type="button" :class="toolClass(is('link'))" aria-label="链接" title="链接">
            <Link2 class="size-4" />
          </button>
        </PopoverTrigger>
        <PopoverContent class="w-80" align="start">
          <form class="space-y-2" @submit.prevent="applyLink">
            <Input v-model="linkHref" placeholder="https://" aria-label="链接地址" autofocus />
            <p v-if="linkError" class="text-xs text-destructive" role="alert">{{ linkError }}</p>
            <div class="flex justify-end gap-2">
              <Button v-if="is('link')" type="button" variant="ghost" size="sm" @click="removeLink">
                移除链接
              </Button>
              <Button type="submit" size="sm">确定</Button>
            </div>
          </form>
        </PopoverContent>
      </Popover>
      <span class="mx-1 h-5 w-px bg-border" aria-hidden="true" />
      <button
        v-for="tool in blockTools"
        :key="tool.label"
        type="button"
        :class="toolClass(tool.active?.())"
        :aria-label="tool.label"
        :title="tool.label"
        :aria-pressed="tool.active?.()"
        @click="tool.run()"
      >
        <component :is="tool.icon" class="size-4" />
      </button>
      <button
        type="button"
        :class="toolClass()"
        :disabled="uploading > 0"
        aria-label="插入图片"
        title="插入图片"
        @click="imageInput?.click()"
      >
        <Loader2 v-if="uploading > 0" class="size-4 animate-spin" />
        <ImagePlus v-else class="size-4" />
      </button>
      <input
        ref="imageInput"
        type="file"
        :accept="IMAGE_ACCEPT"
        multiple
        class="hidden"
        @change="onImageFiles"
      />
      <div class="ml-auto flex items-center gap-1.5">
        <slot name="actions" />
      </div>
      <div
        v-if="inTable"
        class="mt-1 flex w-full flex-wrap items-center gap-0.5 border-t pt-1"
        role="group"
        aria-label="表格"
      >
        <button
          v-for="tool in tableTools"
          :key="tool.label"
          type="button"
          :class="toolClass()"
          @click="tool.run()"
        >
          {{ tool.label }}
        </button>
      </div>
    </div>

    <div :class="fill ? 'min-h-0 flex-1 overflow-y-auto' : ''">
      <div class="px-5 py-4" :class="fill ? 'mx-auto w-full max-w-4xl' : ''">
        <slot name="header" />
        <EditorContent :editor="editor" />
      </div>
    </div>
  </div>
</template>

<style>
@reference "@/style.css";

/* 排版与阅读模式（src/utils/answerMarkdown.ts）保持一致。 */
.rich-text {
  @apply min-h-[420px] text-sm leading-7 break-words text-foreground outline-none;
}
.rich-text > :first-child {
  @apply mt-0;
}
.rich-text p {
  @apply my-2;
}
.rich-text h1 {
  @apply mt-5 mb-2 text-xl font-semibold;
}
.rich-text h2 {
  @apply mt-4 mb-2 text-base font-semibold;
}
.rich-text h3 {
  @apply mt-3 mb-1.5 text-base font-semibold;
}
.rich-text :is(h4, h5, h6) {
  @apply mt-3 mb-1 text-sm font-semibold;
}
.rich-text :is(ul, ol) {
  @apply my-2 space-y-1 pl-6;
}
.rich-text ul {
  @apply list-disc;
}
.rich-text ol {
  @apply list-decimal;
}
.rich-text :is(li, th, td) > p {
  @apply my-0;
}
.rich-text a {
  @apply break-all text-primary underline underline-offset-2;
}
.rich-text strong {
  @apply font-semibold;
}
.rich-text blockquote {
  @apply my-2 border-l-2 border-border pl-3 text-muted-foreground;
}
.rich-text code {
  @apply rounded-sm bg-muted px-1 py-0.5;
}
.rich-text pre {
  @apply my-3 overflow-x-auto rounded-md bg-muted p-3 text-xs leading-5;
}
.rich-text pre code {
  @apply bg-transparent p-0;
}
.rich-text .tableWrapper {
  @apply my-3 overflow-x-auto rounded-md border border-border;
}
.rich-text table {
  @apply w-full border-collapse text-sm;
}
.rich-text :is(th, td) {
  @apply relative border-b border-border px-3 py-2 text-left align-top;
}
.rich-text th {
  @apply bg-muted/60 font-medium;
}
.rich-text :is(th, td) + :is(th, td) {
  @apply border-l;
}
.rich-text .selectedCell {
  @apply bg-primary-soft;
}
.rich-text hr {
  @apply my-4 border-border;
}
.rich-text img {
  @apply my-1 inline-block h-auto max-w-full rounded-md border;
}
.rich-text :is(img, hr).ProseMirror-selectednode {
  @apply ring-2 ring-primary/40;
}
.rich-text p.is-editor-empty:first-child::before {
  content: attr(data-placeholder);
  @apply pointer-events-none float-left h-0 text-muted-foreground;
}
</style>
