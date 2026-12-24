import type { AnyExtension } from '@tiptap/core'
import Image from '@tiptap/extension-image'
import { Table, TableRow } from '@tiptap/extension-table'
import { Placeholder } from '@tiptap/extensions'
import StarterKit from '@tiptap/starter-kit'
import { safeHttpUrl } from '@/utils/answer'
import { isContentImageUrl } from '@/utils/answerMarkdown'
import { AlignedCell, AlignedHeader } from '@/views/Admin/Articles/editor/table'
import { safeBlogLink } from '@/views/Admin/Articles/editor/markdown'

/** 与后端 ArticleEditorLimits.ImageMaxBytes 一致。 */
export const IMAGE_MAX_BYTES = 5 * 1024 * 1024
export const IMAGE_ACCEPT = 'image/png,image/jpeg,image/webp,image/gif'

/** 上传前检查图片类型与大小；通过时返回 null。 */
export function imageFileError(file: Pick<File, 'type' | 'size'>): string | null {
  if (!IMAGE_ACCEPT.split(',').includes(file.type)) return '只支持 PNG、JPEG、WebP 或 GIF 图片'
  return file.size > IMAGE_MAX_BYTES ? '图片不能超过 5 MB' : null
}

/** 链接输入：省略协议时按 https 补全；不是可打开的 http(s) 地址或邮箱链接时返回 null。 */
export function normalizeLinkInput(value: string): string | null {
  const input = value.trim()
  if (/^mailto:[^\s@]+@[^\s@]+$/i.test(input)) return input
  const url = /^[a-z][a-z\d+.-]*:/i.test(input) ? input : `https://${input}`
  return safeHttpUrl(url) && /^https?:\/\/[^/?#]*[^/?#.]\.[^/?#.]/i.test(url) ? url : null
}

/** 图片留在段落里；粘贴进来的图片只接受后端允许保存的地址（平台图片或 https）。 */
const ArticleImage = Image.extend({
  parseHTML() {
    return [
      {
        tag: 'img[src]',
        getAttrs: (element) => {
          const src = (element as HTMLElement).getAttribute('src') ?? ''
          return isContentImageUrl(src) || safeHttpUrl(src)?.startsWith('https://') ? null : false
        },
      },
    ]
  },
  addInputRules() {
    return []
  },
}).configure({ inline: true })

/** 文章富文本结构：只启用 Markdown 能保存的格式（下划线等不启用）。 */
export function richTextExtensions(): AnyExtension[] {
  return [
    StarterKit.configure({
      underline: false,
      link: {
        openOnClick: false,
        autolink: true,
        defaultProtocol: 'https',
        isAllowedUri: (url) => safeBlogLink(url) !== null,
        HTMLAttributes: { rel: 'noopener noreferrer', target: null },
      },
    }),
    ArticleImage,
    Table.configure({ resizable: false }),
    TableRow,
    AlignedHeader,
    AlignedCell,
    Placeholder.configure({ placeholder: '从这里开始写正文', includeChildren: false }),
  ]
}
