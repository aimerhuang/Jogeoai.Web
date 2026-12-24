import type { JSONContent } from '@tiptap/core'
import { Marked, type MarkedToken, type Token, type TokenizerExtension } from 'marked'
import { decodeHTMLStrict } from 'entities'

/**
 * 文章正文 Markdown ↔ 编辑器文档（Tiptap JSON）。
 * 后端用 Markdig 解析并禁用 HTML，支持管道表格、删除线、:::tip/note/warning 提示框与 ::video{…} 视频块；
 * 这里只产出后端认可的语法。转换是纯函数，便于在 Node 环境测试。
 *
 * 规范化（保存后与原文可能不同，但渲染结果一致）：一级标题降为二级（H1 留给文章标题）；
 * 段内软换行改为空格；与文字混排的图片拆成独立段落；原始 HTML 作为文字保留。
 *
 * 客户文章（内容管理）复用同一套转换，用 'article' 方言：不解析提示框与视频指令，保留一级标题，图片留在原位
 * （含表格与列表里），[S1] 这类引用标记不加反斜杠。
 */

export type MarkdownDialect = 'blog' | 'article'

export type CalloutKind = 'tip' | 'note' | 'warning'
export const CALLOUT_KINDS: readonly CalloutKind[] = ['tip', 'note', 'warning']
export const CALLOUT_OPTIONS: readonly { value: CalloutKind; label: string }[] = [
  { value: 'tip', label: '提示' },
  { value: 'note', label: '说明' },
  { value: 'warning', label: '注意' },
]

export type VideoProvider = 'bilibili' | 'youtube' | 'tencent'
export interface VideoAttrs {
  src: string | null
  provider: VideoProvider | null
  videoId: string | null
  title: string | null
  poster: string | null
  /** 无法识别的视频指令原文，原样写回。 */
  raw: string | null
}

const IMAGE_PATTERN = /^\/blog\/images\/[0-9a-f]{32}\.(?:png|jpg|webp|gif)$/

/** 正文与封面只允许本站上传的 /blog/images/… 地址。 */
export function isBlogImageUrl(url: string): boolean {
  return IMAGE_PATTERN.test(url.trim())
}

/** 链接白名单与后端 BlogMarkdown.IsAllowedLink 一致；不允许时返回 null。 */
export function safeBlogLink(value: string): string | null {
  const url = value.trim()
  if (!url || url.startsWith('#')) return url || null
  if (url.startsWith('/')) return url.startsWith('//') || url.startsWith('/\\') ? null : url
  try {
    const parsed = new URL(url)
    if (parsed.protocol === 'mailto:') return url
    if ((parsed.protocol === 'http:' || parsed.protocol === 'https:') && parsed.hostname) return url
  } catch {
    return null
  }
  return null
}

// ---------------------------------------------------------------------------
// 解析
// ---------------------------------------------------------------------------

interface CalloutToken {
  type: 'callout'
  raw: string
  kind: CalloutKind
  tokens: Token[]
}
interface VideoToken {
  type: 'video'
  raw: string
  attrs: VideoAttrs
}

const FENCE = /^ {0,3}(`{3,}|~{3,})/

const calloutExtension: TokenizerExtension = {
  name: 'callout',
  level: 'block',
  start: (src) => /^:::(?:tip|note|warning)[ \t]*$/m.exec(src)?.index,
  tokenizer(src) {
    const open = /^:::(tip|note|warning)[ \t]*(?:\n|$)/.exec(src)
    if (!open) return undefined
    // 逐行找单独的 ::: 结束行；围栏代码里的 ::: 属于代码（与后端 BlogCalloutParser 一致）。
    let offset = open[0].length
    let fence: string | null = null
    const lines: string[] = []
    while (offset < src.length) {
      const end = src.indexOf('\n', offset)
      const line = src.slice(offset, end === -1 ? src.length : end)
      const next = end === -1 ? src.length : end + 1
      const marker = FENCE.exec(line)?.[1]
      if (fence) {
        if (
          marker &&
          marker[0] === fence[0] &&
          marker.length >= fence.length &&
          !line.trim().slice(marker.length)
        )
          fence = null
      } else if (marker) {
        fence = marker
      } else if (/^:::[ \t]*$/.test(line)) {
        const token: CalloutToken = {
          type: 'callout',
          raw: src.slice(0, next),
          kind: open[1] as CalloutKind,
          tokens: this.lexer.blockTokens(lines.join('\n'), []),
        }
        return token as unknown as ReturnType<NonNullable<TokenizerExtension['tokenizer']>>
      }
      lines.push(line)
      offset = next
    }
    return undefined
  },
}

const VIDEO_ATTR = /([a-z]+)="([^"\r\n]*)"(?:[ \t]+|$)/y
const BILIBILI = /^BV[A-Za-z0-9]{10}$/
const YOUTUBE = /^[A-Za-z0-9_-]{11}$/
const TENCENT = /^[a-z0-9]{11}$/

/** 解析 ::video{…} 指令；规则与后端 BlogVideoBlock.ReadLink 一致，无法识别时返回 raw。 */
export function parseVideoDirective(line: string): VideoAttrs {
  const text = line.trimEnd()
  const invalid: VideoAttrs = {
    src: null,
    provider: null,
    videoId: null,
    title: null,
    poster: null,
    raw: text,
  }
  if (!text.startsWith('::video{') || !text.endsWith('}')) return invalid
  const content = text.slice(8, -1).trim()
  const attributes = new Map<string, string>()
  VIDEO_ATTR.lastIndex = 0
  while (VIDEO_ATTR.lastIndex < content.length) {
    const match = VIDEO_ATTR.exec(content)
    if (!match) return invalid
    const [, key, value] = match
    if (!['src', 'provider', 'id', 'title', 'poster'].includes(key!) || attributes.has(key!))
      return invalid
    attributes.set(key!, value!)
  }
  const title = attributes.get('title')?.trim() || null
  const poster = attributes.get('poster') ?? null
  if (poster !== null && !isBlogImageUrl(poster)) return invalid
  const src = attributes.get('src')
  if (src !== undefined) {
    if (attributes.has('provider') || attributes.has('id')) return invalid
    return { src, provider: null, videoId: null, title, poster, raw: null }
  }
  const provider = attributes.get('provider')
  const id = attributes.get('id') ?? ''
  const valid =
    (provider === 'bilibili' && BILIBILI.test(id)) ||
    (provider === 'youtube' && YOUTUBE.test(id)) ||
    (provider === 'tencent' && TENCENT.test(id))
  return valid
    ? { src: null, provider: provider as VideoProvider, videoId: id, title, poster, raw: null }
    : invalid
}

const videoExtension: TokenizerExtension = {
  name: 'video',
  level: 'block',
  start: (src) => /^ {0,3}::video/m.exec(src)?.index,
  tokenizer(src) {
    const match = /^ {0,3}(::video[^\n]*)(?:\n|$)/.exec(src)
    if (!match) return undefined
    const token: VideoToken = {
      type: 'video',
      raw: match[0],
      attrs: parseVideoDirective(match[1]!),
    }
    return token as unknown as ReturnType<NonNullable<TokenizerExtension['tokenizer']>>
  },
}

const markdown = new Marked({
  gfm: true,
  breaks: false,
  pedantic: false,
  extensions: [calloutExtension, videoExtension],
})
const articleMarkdown = new Marked({ gfm: true, breaks: false, pedantic: false })

type Mark = NonNullable<JSONContent['marks']>[number]
type Inline = JSONContent
const decode = (value: string) => decodeHTMLStrict(value)

/** 裸网址后面紧跟中文标点时，解析器会把后面的文字也算进网址，在标点处截断（与 answerMarkdown 的阅读渲染一致）。 */
function bareUrlCut(raw: string, text: string): number {
  return raw === text && /^(?:https?:\/\/|www\.)/i.test(raw)
    ? raw.search(/[，。；：、！？（）《》「」【】“”]/)
    : -1
}

function inlineNodes(
  tokens: readonly Token[] | undefined,
  dialect: MarkdownDialect,
  marks: Mark[] = [],
): Inline[] {
  const out: Inline[] = []
  const text = (value: string, extra: Mark[] = marks) => {
    if (value)
      out.push(
        extra.length ? { type: 'text', text: value, marks: extra } : { type: 'text', text: value },
      )
  }
  for (const value of tokens ?? []) {
    const token = value as MarkedToken
    switch (token.type) {
      case 'text':
        if ('tokens' in token && token.tokens?.length)
          out.push(...inlineNodes(token.tokens, dialect, marks))
        else text(decode(token.text).replace(/\s*\n\s*/g, ' '))
        break
      case 'escape':
        text(decode(token.text))
        break
      case 'strong':
        out.push(...inlineNodes(token.tokens, dialect, [...marks, { type: 'bold' }]))
        break
      case 'em':
        out.push(...inlineNodes(token.tokens, dialect, [...marks, { type: 'italic' }]))
        break
      case 'del':
        out.push(...inlineNodes(token.tokens, dialect, [...marks, { type: 'strike' }]))
        break
      case 'codespan':
        text(decode(token.text).replace(/\n/g, ' '), [...marks, { type: 'code' }])
        break
      case 'link': {
        const cut = dialect === 'article' ? bareUrlCut(token.raw, token.text) : -1
        if (cut > 0) {
          const address = token.raw.slice(0, cut)
          const href = /^www\./i.test(address) ? `http://${address}` : address
          text(address, [...marks, { type: 'link', attrs: { href, title: null } }])
          text(token.raw.slice(cut))
          break
        }
        const href = token.autolink ? token.href : decode(token.href)
        const link: Mark = {
          type: 'link',
          attrs: { href, title: token.title ? decode(token.title) : null },
        }
        out.push(...inlineNodes(token.tokens, dialect, [...marks, link]))
        break
      }
      case 'image':
        out.push({
          type: 'image',
          attrs: {
            src: decode(token.href).trim(),
            alt: decode(token.text),
            title: token.title ? decode(token.title) : null,
          },
          ...(dialect === 'article' && marks.length ? { marks } : {}),
        })
        break
      case 'br':
        out.push({ type: 'hardBreak' })
        break
      case 'checkbox':
        text(token.checked ? '[x] ' : '[ ] ')
        break
      case 'html':
        text(token.raw.replace(/\n/g, ' '))
        break
      default:
        if ('raw' in token && typeof token.raw === 'string') text(token.raw)
    }
  }
  return out
}

/** 段落内容：官网文章的图片拆成独立块，前后的文字各成一段；客户文章的图片留在段落里。 */
function paragraphBlocks(inline: Inline[], dialect: MarkdownDialect): JSONContent[] {
  const blocks: JSONContent[] = []
  let run: Inline[] = []
  const flush = () => {
    while (run.length && run[0]!.type === 'hardBreak') run.shift()
    while (run.length && run.at(-1)!.type === 'hardBreak') run.pop()
    const meaningful = run.some((node) => node.type !== 'text' || node.text!.trim())
    if (meaningful) blocks.push({ type: 'paragraph', content: trimEdges(run) })
    run = []
  }
  for (const node of inline) {
    if (node.type === 'image' && dialect === 'blog') {
      flush()
      blocks.push(node)
    } else run.push(node)
  }
  flush()
  return blocks
}

/** 合并相邻的同标记文字（转义字符会被 marked 拆成单独的 token），再去掉首尾空白。 */
function trimEdges(nodes: Inline[]): Inline[] {
  const result: Inline[] = []
  for (const node of nodes) {
    const last = result.at(-1)
    if (
      node.type === 'text' &&
      last?.type === 'text' &&
      sameMarks(last.marks ?? [], node.marks ?? [])
    )
      last.text += node.text!
    else result.push({ ...node })
  }
  const first = result[0]
  if (first?.type === 'text' && !hasMark(first, 'code')) first.text = first.text!.trimStart()
  const last = result.at(-1)
  if (last?.type === 'text' && !hasMark(last, 'code')) last.text = last.text!.trimEnd()
  return result.filter((node) => node.type !== 'text' || node.text)
}

const hasMark = (node: JSONContent, type: string) =>
  node.marks?.some((mark) => mark.type === type) ?? false

function blockNodes(tokens: readonly Token[], dialect: MarkdownDialect): JSONContent[] {
  const out: JSONContent[] = []
  // 官网文章的标题与表格不能放图片；客户文章原样保留。
  const flow = (items: Token[]) =>
    trimEdges(
      inlineNodes(items, dialect).filter((node) => dialect === 'article' || node.type !== 'image'),
    )
  for (const value of tokens) {
    const token = value as MarkedToken | CalloutToken | VideoToken
    switch (token.type) {
      case 'space':
      case 'def':
        break
      case 'paragraph':
        out.push(...paragraphBlocks(inlineNodes(token.tokens, dialect), dialect))
        break
      case 'text':
        out.push(...paragraphBlocks(inlineNodes(token.tokens ?? [token], dialect), dialect))
        break
      case 'heading': {
        const top = dialect === 'article' ? 1 : 2
        out.push({
          type: 'heading',
          attrs: { level: Math.min(Math.max(token.depth, top), 6) },
          content: flow(token.tokens),
        })
        break
      }
      case 'code':
        out.push({
          type: 'codeBlock',
          attrs: { language: token.lang?.trim().split(/\s/)[0] || null },
          ...(token.text ? { content: [{ type: 'text', text: token.text }] } : {}),
        })
        break
      case 'blockquote':
        out.push({ type: 'blockquote', content: nonEmpty(blockNodes(token.tokens, dialect)) })
        break
      case 'list':
        out.push({
          type: token.ordered ? 'orderedList' : 'bulletList',
          ...(token.ordered
            ? { attrs: { start: typeof token.start === 'number' ? token.start : 1 } }
            : {}),
          content: token.items.map((item) => {
            const tokens = item.task
              ? [
                  { type: 'text', raw: '', text: item.checked ? '[x] ' : '[ ] ' } as Token,
                  ...item.tokens,
                ]
              : item.tokens
            return { type: 'listItem', content: nonEmpty(listItemBlocks(tokens, dialect)) }
          }),
        })
        break
      case 'table': {
        const align = token.align
        const cell = (type: string, tokens: Token[], index: number): JSONContent => ({
          type,
          attrs: { align: align[index] ?? null },
          content: [
            {
              type: 'paragraph',
              content: flow(tokens),
            },
          ],
        })
        out.push({
          type: 'table',
          content: [
            {
              type: 'tableRow',
              content: token.header.map((item, index) => cell('tableHeader', item.tokens, index)),
            },
            ...token.rows.map((row) => ({
              type: 'tableRow',
              content: row.map((item, index) => cell('tableCell', item.tokens, index)),
            })),
          ],
        })
        break
      }
      case 'hr':
        out.push({ type: 'horizontalRule' })
        break
      case 'html':
        out.push(
          ...paragraphBlocks(
            [{ type: 'text', text: token.raw.trim().replace(/\s*\n\s*/g, ' ') }],
            dialect,
          ),
        )
        break
      case 'callout':
        out.push({
          type: 'callout',
          attrs: { kind: token.kind },
          content: nonEmpty(blockNodes(token.tokens, dialect)),
        })
        break
      case 'video':
        out.push({ type: 'video', attrs: { ...token.attrs } })
        break
      default:
        if ('raw' in token && typeof token.raw === 'string' && token.raw.trim())
          out.push({ type: 'paragraph', content: [{ type: 'text', text: token.raw.trim() }] })
    }
  }
  return out
}

/** 列表项里 marked 用 text 块表示紧凑段落，内含已解析的行内 token。 */
function listItemBlocks(tokens: readonly Token[], dialect: MarkdownDialect): JSONContent[] {
  const blocks = listItemContent(tokens, dialect)
  // 编辑器的列表项必须以段落开头：以代码块、标题或子列表开头时补一个空段落，保存时会被略去。
  return dialect === 'article' && blocks.length && blocks[0]!.type !== 'paragraph'
    ? [{ type: 'paragraph' }, ...blocks]
    : blocks
}

function listItemContent(tokens: readonly Token[], dialect: MarkdownDialect): JSONContent[] {
  // 任务项前缀单独作为 text token 出现时，需要并入后面的段落。
  const [first, second, ...rest] = tokens
  if (
    first?.type === 'text' &&
    !(first as { tokens?: Token[] }).tokens &&
    second &&
    (second.type === 'text' || second.type === 'paragraph')
  ) {
    const merged = {
      ...second,
      tokens: [first, ...((second as { tokens?: Token[] }).tokens ?? [])],
    } as Token
    return blockNodes([merged, ...rest], dialect)
  }
  return blockNodes(tokens, dialect)
}

const nonEmpty = (blocks: JSONContent[]): JSONContent[] =>
  blocks.length ? blocks : [{ type: 'paragraph' }]

/** 视频只能在顶层：嵌在列表、引用或提示框里的视频移到所在顶层块之后。 */
function hoistVideos(blocks: JSONContent[]): JSONContent[] {
  const out: JSONContent[] = []
  for (const block of blocks) {
    if (block.type === 'video') {
      out.push(block)
      continue
    }
    const videos: JSONContent[] = []
    const strip = (node: JSONContent): JSONContent => {
      if (!node.content) return node
      const content = node.content
        .filter((child) => (child.type === 'video' ? (videos.push(child), false) : true))
        .map(strip)
      return {
        ...node,
        content: content.length || node.type === 'paragraph' ? content : [{ type: 'paragraph' }],
      }
    }
    out.push(strip(block), ...videos)
  }
  return out
}

/** Markdown → 编辑器文档。 */
export function markdownToDoc(source: string, dialect: MarkdownDialect = 'blog'): JSONContent {
  const parser = dialect === 'article' ? articleMarkdown : markdown
  const tokens = parser.lexer(source.replace(/\r\n?/g, '\n'))
  return { type: 'doc', content: nonEmpty(hoistVideos(blockNodes(tokens, dialect))) }
}

// ---------------------------------------------------------------------------
// 序列化
// ---------------------------------------------------------------------------

const MARK_ORDER = ['link', 'bold', 'italic', 'strike', 'code'] as const
type MarkType = (typeof MARK_ORDER)[number]

interface Segment {
  text: string
  marks: Mark[]
  hardBreak?: boolean
  /** 行内图片的 Markdown，原样输出。 */
  raw?: string
}

function orderedMarks(node: JSONContent): Mark[] {
  return (node.marks ?? [])
    .filter((mark) => (MARK_ORDER as readonly string[]).includes(mark.type))
    .sort((a, b) => MARK_ORDER.indexOf(a.type as MarkType) - MARK_ORDER.indexOf(b.type as MarkType))
}

const sameMark = (a: Mark, b: Mark) =>
  a.type === b.type &&
  (a.type !== 'link' ||
    (a.attrs?.href === b.attrs?.href && (a.attrs?.title ?? null) === (b.attrs?.title ?? null)))
const sameMarks = (a: Mark[], b: Mark[]) =>
  a.length === b.length && a.every((mark, index) => sameMark(mark, b[index]!))
const intersect = (a: Mark[], b: Mark[]) =>
  a.filter((mark) => b.some((other) => sameMark(mark, other)))

const PUNCT = /[\p{P}\p{S}]/u
const isWord = (char: string | undefined) => !!char && !/\s/.test(char) && !PUNCT.test(char)

/**
 * 拆出不能留在标记里的边缘：空白，以及紧贴外侧文字的标点。
 * `**重点：**后文` 在 CommonMark 里不会识别为粗体（中文写作很常见），把标点移到标记外：`**重点**：后文`。
 */
function splitEdges(
  segment: Segment,
  before: string | undefined,
  after: string | undefined,
): [string, string, string, string] {
  const match = /^(\s*)([\s\S]*?)(\s*)$/.exec(segment.text)!
  let [, lead, core, trail] = match as unknown as [string, string, string, string]
  if (segment.marks.some((mark) => mark.type !== 'link')) {
    if (!trail && isWord(after)) {
      const edge = /[\p{P}\p{S}]+$/u.exec(core)?.[0] ?? ''
      trail = edge
      core = core.slice(0, core.length - edge.length)
    }
    if (!lead && isWord(before)) {
      const edge = /^[\p{P}\p{S}]+/u.exec(core)?.[0] ?? ''
      lead = edge
      core = core.slice(edge.length)
    }
  }
  return [segment.text, lead, core, trail]
}

/** 行内节点 → 片段：合并同标记的相邻文字，把标记边缘的空白移出标记（`** 粗体**` 在 Markdown 里无效）。 */
function segments(nodes: readonly JSONContent[]): Segment[] {
  const raw: Segment[] = []
  for (const node of nodes) {
    if (node.type === 'hardBreak') raw.push({ text: '', marks: [], hardBreak: true })
    else if (node.type === 'image') {
      // 图片可能在表格里，「|」要转义。
      const image = imageToMarkdown(node.attrs).replace(/\|/g, '\\|')
      if (attrString(node.attrs?.src)) raw.push({ text: '', marks: orderedMarks(node), raw: image })
    } else if (node.type === 'text' && node.text) {
      const marks = orderedMarks(node)
      const code = marks.some((mark) => mark.type === 'code')
      raw.push({
        text: code ? node.text.replace(/\n/g, ' ') : node.text.replace(/\s*\n\s*/g, ' '),
        marks,
      })
    }
  }
  const merged: Segment[] = []
  for (const segment of raw) {
    const last = merged.at(-1)
    const plain = last && !last.hardBreak && !last.raw && !segment.hardBreak && !segment.raw
    if (plain && sameMarks(last.marks, segment.marks)) last.text += segment.text
    else merged.push({ ...segment })
  }
  const split: Segment[] = []
  merged.forEach((segment, index) => {
    if (
      segment.hardBreak ||
      segment.raw ||
      !segment.marks.length ||
      segment.marks.some((mark) => mark.type === 'code')
    ) {
      split.push(segment)
      return
    }
    const [, lead, core, trail] = splitEdges(
      segment,
      merged[index - 1]?.text.at(-1),
      merged[index + 1]?.text[0],
    )
    const prev = merged[index - 1]?.hardBreak ? [] : (merged[index - 1]?.marks ?? [])
    const next = merged[index + 1]?.hardBreak ? [] : (merged[index + 1]?.marks ?? [])
    if (lead) split.push({ text: lead, marks: intersect(segment.marks, prev) })
    if (core) split.push({ text: core!, marks: segment.marks })
    if (trail) split.push({ text: trail, marks: intersect(segment.marks, next) })
  })
  return split
}

const WORD = /[\p{L}\p{N}]/u

/**
 * 文字转义：只转义会被 Markdown 误读的字符。
 * looseBrackets：方括号只在会构成链接或引用定义时转义，[S1] 保持原样。
 */
export function escapeText(text: string, looseBrackets = false): string {
  let out = ''
  for (let index = 0; index < text.length; index++) {
    const char = text[index]!
    if (looseBrackets && (char === '[' || char === ']'))
      out += char === ']' && /[(:]/.test(text[index + 1] ?? '') ? '\\]' : char
    else if ('\\`*~[]<|'.includes(char)) out += '\\' + char
    else if (char === '_') {
      const prev = text[index - 1] ?? ''
      const next = text[index + 1] ?? ''
      out += WORD.test(prev) && WORD.test(next) ? '_' : '\\_'
    } else if (char === '&' && /^&#?[A-Za-z0-9]+;/.test(text.slice(index))) out += '\\&'
    else out += char
  }
  return out
}

function codeSpan(text: string): string {
  const longest = Math.max(0, ...(text.match(/`+/g) ?? []).map((run) => run.length))
  const fence = '`'.repeat(longest + 1)
  const pad =
    text.startsWith('`') ||
    text.endsWith('`') ||
    (text.startsWith(' ') && text.endsWith(' ') && text.trim())
      ? ' '
      : ''
  return fence + pad + text + pad + fence
}

function linkDestination(href: string): string {
  return href
    .trim()
    .replace(/ /g, '%20')
    .replace(/\(/g, '%28')
    .replace(/\)/g, '%29')
    .replace(/</g, '%3C')
    .replace(/>/g, '%3E')
    .replace(/\|/g, '%7C')
}

function linkTitle(title: unknown): string {
  return typeof title === 'string' && title.trim()
    ? ` "${title
        .trim()
        .replace(/\\/g, '\\\\')
        .replace(/"/g, '\\"')
        .replace(/[\r\n\t]+/g, ' ')}"`
    : ''
}

function openMark(mark: Mark, out: string): string {
  switch (mark.type) {
    case 'link':
      // 「!」紧跟「[」会变成图片语法。
      return (out.endsWith('!') && !out.endsWith('\\!') ? out.slice(0, -1) + '\\!' : out) + '['
    case 'bold':
      return out + '**'
    case 'italic':
      return out + '*'
    case 'strike':
      return out + '~~'
    default:
      return out
  }
}

function closeMark(mark: Mark): string {
  switch (mark.type) {
    case 'link':
      return `](${linkDestination(String(mark.attrs?.href ?? ''))}${linkTitle(mark.attrs?.title)})`
    case 'bold':
      return '**'
    case 'italic':
      return '*'
    case 'strike':
      return '~~'
    default:
      return ''
  }
}

/** 行内内容 → Markdown；hardBreak 输出为「\」加换行。 */
export function inlineToMarkdown(
  nodes: readonly JSONContent[] = [],
  options: { breaks?: 'hard' | 'space'; table?: boolean; dialect?: MarkdownDialect } = {},
): string {
  let out = ''
  let active: Mark[] = []
  const closeTo = (keep: number) => {
    while (active.length > keep) out += closeMark(active.pop()!)
  }
  for (const segment of segments(nodes)) {
    if (segment.hardBreak) {
      closeTo(0)
      out += options.breaks === 'space' ? ' ' : '\\\n'
      continue
    }
    const marks = segment.marks.filter((mark) => mark.type !== 'code')
    let keep = 0
    while (keep < active.length && keep < marks.length && sameMark(active[keep]!, marks[keep]!))
      keep++
    closeTo(keep)
    for (const mark of marks.slice(keep)) {
      out = openMark(mark, out)
      active.push(mark)
    }
    if (segment.raw) out += segment.raw
    else if (segment.marks.some((mark) => mark.type === 'code')) {
      // 表格里的「|」即使在行内代码中也会切分单元格。
      const code = codeSpan(segment.text)
      out += options.table ? code.replace(/\|/g, '\\|') : code
    } else {
      const inLink = marks.some((mark) => mark.type === 'link')
      out += escapeText(segment.text, options.dialect === 'article' && !inLink)
    }
  }
  closeTo(0)
  return out
}

/** 段落行首会被误读为块语法的字符加转义。 */
function escapeLineStarts(text: string): string {
  return text
    .split('\n')
    .map((line) => {
      const value = line.replace(/^[ \t]+/, '')
      if (/^#{1,6}(?:[ \t]|$)/.test(value) || /^[>:+]/.test(value)) return '\\' + value
      if (/^-(?:[ \t]|$)/.test(value) || /^[-=]+[ \t]*$/.test(value)) return '\\' + value
      return value.replace(/^(\d{1,9})([.)])(?=[ \t]|$)/, '$1\\$2')
    })
    .join('\n')
}

function attrString(value: unknown): string {
  return typeof value === 'string' ? value : ''
}

/** 图片：标题（title）在后端渲染为 figcaption。 */
export function imageToMarkdown(attrs: JSONContent['attrs']): string {
  const alt = attrString(attrs?.alt)
    .replace(/[\r\n\t]+/g, ' ')
    .trim()
    .replace(/([\\[\]])/g, '\\$1')
  return `![${alt}](${linkDestination(attrString(attrs?.src))}${linkTitle(attrs?.title)})`
}

const directiveValue = (value: string) => value.replace(/["\r\n]/g, '').trim()

/** 视频块 → ::video{…}。 */
export function videoToMarkdown(attrs: Partial<VideoAttrs> | undefined): string {
  if (attrs?.raw) return attrs.raw
  const parts: string[] = []
  if (attrs?.src) parts.push(`src="${directiveValue(attrs.src)}"`)
  else {
    parts.push(`provider="${directiveValue(attrs?.provider ?? '')}"`)
    parts.push(`id="${directiveValue(attrs?.videoId ?? '')}"`)
  }
  const title = attrs?.title ? directiveValue(attrs.title) : ''
  if (title) parts.push(`title="${title}"`)
  if (attrs?.poster) parts.push(`poster="${directiveValue(attrs.poster)}"`)
  return `::video{${parts.join(' ')}}`
}

const indent = (text: string, prefix: string) =>
  text
    .split('\n')
    .map((line) => (line ? prefix + line : line))
    .join('\n')

function isTightList(list: JSONContent): boolean {
  return (list.content ?? []).every((item) => {
    const [first, ...rest] = item.content ?? []
    return (
      (!first || first.type === 'paragraph') &&
      rest.length <= 1 &&
      rest.every((node) => node.type === 'bulletList' || node.type === 'orderedList')
    )
  })
}

function listToMarkdown(list: JSONContent, alternate: boolean, dialect: MarkdownDialect): string {
  const ordered = list.type === 'orderedList'
  const start = Number(list.attrs?.start ?? 1) || 1
  const tight = isTightList(list)
  return (list.content ?? [])
    .map((item, index) => {
      const marker = ordered ? `${start + index}${alternate ? ')' : '.'} ` : alternate ? '* ' : '- '
      const body = blocksToMarkdown(item.content ?? [], dialect, tight ? '\n' : '\n\n')
      const lines = indent(body, ' '.repeat(marker.length)).slice(marker.length)
      return marker + (body ? lines : '')
    })
    .join(tight ? '\n' : '\n\n')
}

function tableToMarkdown(table: JSONContent, dialect: MarkdownDialect): string {
  const rows = table.content ?? []
  const width = Math.max(
    1,
    ...rows.map((row) =>
      (row.content ?? []).reduce((sum, cell) => sum + (Number(cell.attrs?.colspan) || 1), 0),
    ),
  )
  const cellText = (cell: JSONContent) =>
    (cell.content ?? [])
      .map((block) =>
        inlineToMarkdown(block.content ?? [], { breaks: 'space', table: true, dialect }),
      )
      .filter(Boolean)
      .join(' ')
      .trim()
  const cells = rows.map((row) => {
    const values: string[] = []
    for (const cell of row.content ?? []) {
      values.push(cellText(cell))
      for (let extra = 1; extra < (Number(cell.attrs?.colspan) || 1); extra++) values.push('')
    }
    while (values.length < width) values.push('')
    return values
  })
  const header = rows[0]?.content ?? []
  const align: (string | null)[] = []
  for (const cell of header) {
    align.push((cell.attrs?.align as string | null) ?? null)
    for (let extra = 1; extra < (Number(cell.attrs?.colspan) || 1); extra++) align.push(null)
  }
  const line = (values: string[]) => `| ${values.join(' | ')} |`
  const divider = Array.from({ length: width }, (_, index) => {
    const value = align[index]
    return value === 'center'
      ? ':---:'
      : value === 'right'
        ? '---:'
        : value === 'left'
          ? ':---'
          : '---'
  })
  return [line(cells[0] ?? []), line(divider), ...cells.slice(1).map(line)].join('\n')
}

function blockToMarkdown(
  node: JSONContent,
  previous: JSONContent | undefined,
  dialect: MarkdownDialect,
): string {
  switch (node.type) {
    case 'paragraph':
      return escapeLineStarts(
        inlineToMarkdown(node.content, { dialect }).replace(/^(?:\\\n)+|(?:\\\n)+$/g, ''),
      )
    case 'heading': {
      const top = dialect === 'article' ? 1 : 2
      const level = Math.min(Math.max(Number(node.attrs?.level) || 2, top), 6)
      const text = inlineToMarkdown(node.content, { breaks: 'space', dialect })
        .replace(/^[ \t]+/, '')
        .replace(/(\s)(#+)\s*$/, '$1\\$2')
      return text ? `${'#'.repeat(level)} ${text}` : ''
    }
    case 'codeBlock': {
      const text = (node.content ?? []).map((child) => child.text ?? '').join('')
      const longest = Math.max(2, ...(text.match(/^`{3,}/gm) ?? []).map((run) => run.length))
      const fence = '`'.repeat(longest + 1)
      const language = attrString(node.attrs?.language).replace(/[`\s]/g, '')
      return `${fence}${language}\n${text}${text && !text.endsWith('\n') ? '\n' : ''}${fence}`
    }
    case 'blockquote': {
      const body = blocksToMarkdown(node.content ?? [], dialect)
      return body
        .split('\n')
        .map((line) => (line ? `> ${line}` : '>'))
        .join('\n')
    }
    case 'bulletList':
    case 'orderedList':
      return listToMarkdown(node, previous?.type === node.type, dialect)
    case 'listItem':
      return blocksToMarkdown(node.content ?? [], dialect)
    case 'table':
      return tableToMarkdown(node, dialect)
    case 'horizontalRule':
      return '---'
    case 'image':
      return attrString(node.attrs?.src) ? imageToMarkdown(node.attrs) : ''
    case 'callout': {
      const kind = CALLOUT_KINDS.includes(node.attrs?.kind as CalloutKind)
        ? (node.attrs!.kind as CalloutKind)
        : 'note'
      const inner = blocksToMarkdown(
        (node.content ?? []).filter((child) => child.type !== 'video' && child.type !== 'callout'),
        dialect,
      )
      return `:::${kind}\n${inner}\n:::`
    }
    case 'video':
      return videoToMarkdown(node.attrs as Partial<VideoAttrs>)
    default:
      return node.content ? blocksToMarkdown(node.content, dialect) : ''
  }
}

function blocksToMarkdown(
  nodes: readonly JSONContent[],
  dialect: MarkdownDialect,
  separator = '\n\n',
): string {
  const parts: string[] = []
  let previous: JSONContent | undefined
  for (const node of nodes) {
    const text = blockToMarkdown(node, previous, dialect)
    if (text.trim()) {
      parts.push(text)
      previous = node
    }
  }
  return parts.join(separator)
}

/** 编辑器文档 → Markdown（末尾不带换行）。 */
export function docToMarkdown(doc: JSONContent, dialect: MarkdownDialect = 'blog'): string {
  return blocksToMarkdown(doc.content ?? [], dialect)
}

/** 规范化：解析再序列化，用于加载文章时得到与编辑器一致的基准。 */
export function normalizeMarkdown(source: string): string {
  return source.trim() ? docToMarkdown(markdownToDoc(source)) : ''
}
