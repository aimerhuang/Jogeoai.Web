import { mergeAttributes, Node, type AnyExtension } from '@tiptap/core'
import { VueNodeViewRenderer } from '@tiptap/vue-3'
import StarterKit from '@tiptap/starter-kit'
import Document from '@tiptap/extension-document'
import Image from '@tiptap/extension-image'
import { Table, TableCell, TableHeader, TableRow } from '@tiptap/extension-table'
import { Placeholder } from '@tiptap/extensions'
import CalloutView from './CalloutView.vue'
import ImageView from './ImageView.vue'
import VideoView from './VideoView.vue'
import { isBlogImageUrl, safeBlogLink } from './markdown'

/**
 * 编辑器结构只包含后端 Markdown 能表达的内容：H2–H6、粗体、斜体、删除线、行内代码、链接、列表、引用、
 * 代码块、表格、分隔线、图片（块级，alt + 图注）、提示框与视频块。下划线等无法保存的格式不启用。
 */

/** 块级图片：只接受本站上传地址；粘贴进来的外站图片会被丢弃（后端不允许外链图片）。 */
const BlogImage = Image.extend({
  draggable: true,
  addAttributes() {
    return {
      src: { default: null },
      alt: { default: '' },
      title: { default: null },
    }
  },
  parseHTML() {
    return [
      {
        tag: 'img[src]',
        getAttrs: (element) =>
          isBlogImageUrl((element as HTMLElement).getAttribute('src') ?? '') ? null : false,
      },
    ]
  },
  addNodeView() {
    return VueNodeViewRenderer(ImageView)
  },
}).configure({ inline: false })

const CALLOUT_CONTENT =
  '(paragraph | heading | bulletList | orderedList | blockquote | codeBlock | image | horizontalRule | table)+'

/** 提示框：保存为 :::tip / :::note / :::warning。不能嵌套提示框或视频。 */
export const Callout = Node.create({
  name: 'callout',
  group: 'block',
  content: CALLOUT_CONTENT,
  defining: true,
  addAttributes() {
    return {
      kind: {
        default: 'tip',
        parseHTML: (element) => element.getAttribute('data-kind') ?? 'tip',
        renderHTML: (attributes) => ({ 'data-kind': attributes.kind }),
      },
    }
  },
  parseHTML() {
    return [{ tag: 'aside[data-callout]' }]
  },
  renderHTML({ HTMLAttributes }) {
    return ['aside', mergeAttributes(HTMLAttributes, { 'data-callout': '' }), 0]
  },
  addNodeView() {
    return VueNodeViewRenderer(CalloutView)
  },
})

/** 文档顶层还允许视频块；列表、引用、提示框里不能放视频（后端不渲染嵌套的视频块）。 */
const ArticleDocument = Document.extend({ content: '(block | topBlock)+' })

/** 视频块：保存为 ::video{…}，播放器由后端按白名单生成。只能出现在文档顶层。 */
export const Video = Node.create({
  name: 'video',
  group: 'topBlock',
  atom: true,
  draggable: true,
  addAttributes() {
    return {
      src: { default: null },
      provider: { default: null },
      videoId: { default: null },
      title: { default: null },
      poster: { default: null },
      raw: { default: null },
    }
  },
  parseHTML() {
    return [{ tag: 'div[data-video]' }]
  },
  renderHTML({ HTMLAttributes }) {
    return ['div', mergeAttributes(HTMLAttributes, { 'data-video': '' })]
  },
  addNodeView() {
    return VueNodeViewRenderer(VideoView)
  },
})

const alignAttribute = {
  align: {
    default: null,
    parseHTML: (element: HTMLElement) => element.style.textAlign || null,
    renderHTML: (attributes: Record<string, unknown>) =>
      attributes.align ? { style: `text-align: ${attributes.align}` } : {},
  },
}

const AlignedCell = TableCell.extend({
  addAttributes() {
    return { ...this.parent?.(), ...alignAttribute }
  },
})
const AlignedHeader = TableHeader.extend({
  addAttributes() {
    return { ...this.parent?.(), ...alignAttribute }
  },
})

export function articleExtensions(placeholder: string): AnyExtension[] {
  return [
    ArticleDocument,
    StarterKit.configure({
      document: false,
      heading: { levels: [2, 3, 4, 5, 6] },
      underline: false,
      link: {
        openOnClick: false,
        autolink: true,
        defaultProtocol: 'https',
        isAllowedUri: (url) => safeBlogLink(url) !== null,
        HTMLAttributes: { rel: 'noopener noreferrer', target: null },
      },
    }),
    BlogImage,
    Callout,
    Video,
    Table.configure({ resizable: false }),
    TableRow,
    AlignedHeader,
    AlignedCell,
    Placeholder.configure({
      placeholder: ({ node }) => (node.type.name === 'heading' ? '小标题' : placeholder),
      includeChildren: false,
    }),
  ]
}
