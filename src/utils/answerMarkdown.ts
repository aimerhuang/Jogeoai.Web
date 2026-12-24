import { h, type VNodeArrayChildren, type VNodeChild } from 'vue'
import { Lexer, type MarkedToken, type Token, type Tokens } from 'marked'
import { decodeHTMLStrict } from 'entities'
import { safeHttpUrl } from '@/utils/answer'

export interface HighlightSegment {
  text: string
  hit: boolean
}

/** 按最长优先、区分大小写的字面匹配切分文本；命中段互不重叠，不经过正则。 */
export function splitHighlights(text: string, highlights: readonly string[]): HighlightSegment[] {
  const terms = [...new Set(highlights.filter((term) => term.length > 0))].sort(
    (a, b) => b.length - a.length,
  )
  if (!text) return []
  if (!terms.length) return [{ text, hit: false }]
  const segments: HighlightSegment[] = []
  let cursor = 0
  while (cursor < text.length) {
    let index = -1
    let term = ''
    // terms 已按长度降序，同一位置只会保留最长的命中。
    for (const candidate of terms) {
      const found = text.indexOf(candidate, cursor)
      if (found !== -1 && (index === -1 || found < index)) {
        index = found
        term = candidate
      }
    }
    if (index === -1) break
    if (index > cursor) segments.push({ text: text.slice(cursor, index), hit: false })
    segments.push({ text: term, hit: true })
    cursor = index + term.length
  }
  if (cursor < text.length) segments.push({ text: text.slice(cursor), hit: false })
  return segments
}

/** 文章编辑器上传的平台图片地址（同源，登录成员可读）。 */
export function isContentImageUrl(url: string): boolean {
  return /^\/api\/v1\/content\/images\/[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(url)
}

const markClass = 'rounded bg-primary-soft px-1 text-primary'
const linkClass = 'break-all text-primary underline underline-offset-2 hover:opacity-80'
const literalClass = 'whitespace-pre-wrap'
const headingClass = [
  'mt-5 mb-2 text-xl font-semibold',
  'mt-4 mb-2 text-base font-semibold',
  'mt-3 mb-1.5 text-base font-semibold',
  'mt-3 mb-1 text-sm font-semibold',
  'mt-3 mb-1 text-sm font-semibold',
  'mt-3 mb-1 text-sm font-semibold',
] as const

function highlightText(text: string, highlights: readonly string[]): string | VNodeArrayChildren {
  const segments = splitHighlights(text, highlights)
  if (!segments.some((segment) => segment.hit)) return text
  return segments.map((segment) =>
    segment.hit ? h('mark', { class: markClass }, segment.text) : segment.text,
  )
}

// marked 本身不做 HTML 清洗。这里只用 Lexer，再把 token 映射成一组固定的 Vue 节点：
// 不经过 parser / HTML 输出，没有动态标签或透传属性；Lexer 为本文件私有，全局插件无法注入节点。
function tokensToNodes(tokens: readonly Token[], highlights: readonly string[]): VNodeChild[] {
  const render = (children: readonly Token[]) => tokensToNodes(children, highlights)
  return tokens.map((value): VNodeChild => {
    const token = value as MarkedToken
    switch (token.type) {
      case 'space':
        return token.raw
      case 'text':
        return token.tokens
          ? render(token.tokens)
          : highlightText(token.escaped ? token.text : decodeHTMLStrict(token.text), highlights)
      case 'escape':
        return highlightText(token.text, highlights)
      case 'paragraph':
        return h('p', { class: 'my-2 leading-7' }, render(token.tokens))
      case 'heading': {
        const tags = ['h1', 'h2', 'h3', 'h4', 'h5', 'h6'] as const
        const level = Math.min(Math.max(token.depth, 1), 6) - 1
        return h(tags[level] ?? 'h6', { class: headingClass[level] }, render(token.tokens))
      }
      case 'strong':
        return h('strong', { class: 'font-semibold' }, render(token.tokens))
      case 'em':
        return h('em', render(token.tokens))
      case 'del':
        return h('del', render(token.tokens))
      case 'blockquote':
        return h(
          'blockquote',
          { class: 'my-2 border-l-2 border-border pl-3 text-muted-foreground' },
          render(token.tokens),
        )
      case 'br':
        return h('br')
      case 'hr':
        return h('hr', { class: 'my-4 border-border' })
      case 'code':
        return h(
          'pre',
          {
            class: 'my-3 overflow-x-auto rounded-md bg-muted p-3 text-xs leading-5',
            tabindex: 0,
            'aria-label': '代码块，可横向滚动',
          },
          [h('code', token.text)],
        )
      case 'codespan':
        return h('code', { class: 'rounded bg-muted px-1 py-0.5 text-[0.9em]' }, token.text)
      case 'list':
        return h(
          token.ordered ? 'ol' : 'ul',
          {
            class: token.ordered
              ? 'my-2 list-decimal space-y-1 pl-6'
              : 'my-2 list-disc space-y-1 pl-6',
            ...(token.ordered && typeof token.start === 'number' ? { start: token.start } : {}),
          },
          token.items.map((item) => h('li', render(item.tokens))),
        )
      case 'checkbox':
        return token.checked ? '☑ ' : '☐ '
      case 'link': {
        // 裸网址后面紧跟中文标点时，解析器会把后面的文字也算进网址（如「https://a.com/x，核验日期」），在标点处截断。
        const bare = /^(?:https?:\/\/|www\.)/i.test(token.raw) && token.raw === token.text
        const cut = bare ? token.raw.search(/[，。；：、！？（）《》「」【】“”]/) : -1
        if (cut > 0) {
          const address = token.raw.slice(0, cut)
          const target = safeHttpUrl(/^www\./i.test(address) ? `http://${address}` : address)
          return [
            target
              ? h('a', { href: target, target: '_blank', rel: 'noopener noreferrer', class: linkClass }, address)
              : address,
            highlightText(token.raw.slice(cut), highlights),
          ]
        }
        const destination = token.autolink ? token.href : decodeHTMLStrict(token.href)
        const href = safeHttpUrl(destination)
        return href
          ? h(
              'a',
              { href, target: '_blank', rel: 'noopener noreferrer', class: linkClass },
              render(token.tokens),
            )
          : h('span', { class: 'text-muted-foreground' }, [
              ...render(token.tokens),
              `（${destination}）`,
            ])
      }
      case 'image': {
        // 仅 https 图片渲染为 img（如元宝回答下方的商品、视频卡片）：不带 Referer、懒加载、限制尺寸，
        // 点击在新窗口打开原图。其余图片只给出说明和可打开的安全链接。
        const source = decodeHTMLStrict(token.href)
        if (isContentImageUrl(source))
          return h('img', {
            src: source,
            alt: decodeHTMLStrict(token.text),
            loading: 'lazy',
            decoding: 'async',
            class: 'my-1 inline-block h-auto max-w-full rounded-md border',
          })
        const href = safeHttpUrl(source)
        const description = `图片：${decodeHTMLStrict(token.text) || '未提供说明'}`
        if (href?.startsWith('https://'))
          return h(
            'a',
            { href, target: '_blank', rel: 'noopener noreferrer', class: 'inline-block align-top' },
            h('img', {
              src: href,
              alt: decodeHTMLStrict(token.text),
              referrerpolicy: 'no-referrer',
              loading: 'lazy',
              decoding: 'async',
              class: 'my-1 max-h-40 max-w-full rounded-md border object-contain',
            }),
          )
        return h('span', { class: 'text-muted-foreground' }, [
          description,
          href
            ? h(
                'a',
                { href, target: '_blank', rel: 'noopener noreferrer', class: linkClass },
                '（打开图片链接）',
              )
            : `（${token.href}）`,
        ])
      }
      case 'table': {
        const cell = (item: Tokens.TableCell, index: number, header: boolean) => {
          const align = token.align[index]
          return h(
            header ? 'th' : 'td',
            {
              ...(header ? { scope: 'col' } : {}),
              class: [
                header
                  ? 'border-b border-border bg-muted/60 px-3 py-2 font-medium'
                  : 'border-b border-border px-3 py-2 align-top',
                align === 'center' ? 'text-center' : align === 'right' ? 'text-right' : 'text-left',
              ],
            },
            render(item.tokens),
          )
        }
        return h(
          'div',
          {
            class: 'my-3 overflow-x-auto rounded-md border border-border',
            tabindex: 0,
            'aria-label': '表格，可横向滚动',
          },
          [
            h('table', { class: 'w-full border-collapse text-sm' }, [
              h('thead', [
                h(
                  'tr',
                  token.header.map((item, index) => cell(item, index, true)),
                ),
              ]),
              h(
                'tbody',
                token.rows.map((row) =>
                  h(
                    'tr',
                    row.map((item, index) => cell(item, index, false)),
                  ),
                ),
              ),
            ]),
          ],
        )
      }
      // raw HTML、引用定义和未支持的 token 原样显示为文本；正文里的引用标记也是普通文字，不猜测链接。
      default:
        return h('span', { class: literalClass }, token.raw)
    }
  })
}

export interface RenderAnswerMarkdownOptions {
  /** 品牌命中文本；按字面匹配高亮，不按偏移定位（偏移对应原始文本而非渲染结果）。 */
  highlights?: readonly string[]
}

/** 把回答 Markdown 渲染为安全的 VNode 列表；解析异常时退回纯文本段落并标记 failed。 */
export function renderAnswerMarkdown(
  source: string,
  options: RenderAnswerMarkdownOptions = {},
): { nodes: VNodeChild[]; failed: boolean } {
  const highlights = options.highlights ?? []
  try {
    const lexer = new Lexer({ gfm: true, breaks: false, pedantic: false })
    return { nodes: tokensToNodes(lexer.lex(source), highlights), failed: false }
  } catch {
    return {
      nodes: [
        h('p', { class: `my-2 leading-7 ${literalClass}` }, highlightText(source, highlights)),
      ],
      failed: true,
    }
  }
}
