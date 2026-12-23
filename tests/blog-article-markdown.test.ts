import { describe, expect, it } from 'vitest'
import {
  docToMarkdown,
  escapeText,
  isBlogImageUrl,
  markdownToDoc,
  normalizeMarkdown,
  parseVideoDirective,
  safeBlogLink,
} from '@/views/Admin/Articles/editor/markdown'

const IMAGE = '/blog/images/0123456789abcdef0123456789abcdef.png'
const roundTrip = (source: string) => docToMarkdown(markdownToDoc(source))

describe('文章正文 Markdown 转换', () => {
  it('常用块结构往返不变', () => {
    const source = [
      '## 什么是 GEO',
      'GEO 是**生成式引擎优化**，让 *AI 回答* 引用你的 ~~旧~~ 内容，参见 [官网](https://jogeoai.com "Jogeo") 与 `code`。',
      '### 三个步骤',
      '- 第一步\n- 第二步\n  - 子项\n- 第三步',
      '1. 甲\n2. 乙',
      '> 引用一段话',
      '```ts\nconst a = 1\n```',
      '| 指标 | 数值 |\n| :--- | ---: |\n| 曝光 | 1 |',
      '---',
      `![流程图](${IMAGE} "图 1：GEO 流程")`,
      ':::tip\n提示内容\n\n- 列表\n:::',
      `::video{provider="bilibili" id="BV1xx411c7mD" title="演示" poster="${IMAGE}"}`,
    ].join('\n\n')
    expect(roundTrip(source)).toBe(source)
    expect(normalizeMarkdown(source)).toBe(source)
  })

  it('一级标题降为二级，与文字混排的图片独立成段，软换行变空格', () => {
    expect(roundTrip('# 标题')).toBe('## 标题')
    expect(roundTrip(`前文 ![图](${IMAGE}) 后文`)).toBe(`前文\n\n![图](${IMAGE})\n\n后文`)
    expect(roundTrip('第一行\n第二行')).toBe('第一行 第二行')
  })

  it('图片 alt 与图注（title）保留', () => {
    const doc = markdownToDoc(`![GEO 流程](${IMAGE} "图注")`)
    expect(doc.content?.[0]).toEqual({
      type: 'image',
      attrs: { src: IMAGE, alt: 'GEO 流程', title: '图注' },
    })
    const edited = {
      type: 'doc',
      content: [{ type: 'image', attrs: { src: IMAGE, alt: 'a [b]', title: '说 "明"' } }],
    }
    expect(docToMarkdown(edited)).toBe(`![a \\[b\\]](${IMAGE} "说 \\"明\\"")`)
    expect(markdownToDoc(docToMarkdown(edited)).content?.[0]?.attrs).toEqual({
      src: IMAGE,
      alt: 'a [b]',
      title: '说 "明"',
    })
    expect(roundTrip(`![图](${IMAGE} "图 1　全角空格")`)).toBe(`![图](${IMAGE} "图 1　全角空格")`)
  })

  it('文字里的 Markdown 字符被转义，往返后文字不变', () => {
    const text = '1. 不是列表 *星号* _下划线_ snake_case [括号] <tag> a|b &copy; # 号'
    const doc = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] }
    const markdown = docToMarkdown(doc)
    expect(markdown).toContain('snake_case')
    expect(markdown).toContain('1\\. 不是列表')
    expect(markdownToDoc(markdown)).toEqual(doc)
    for (const start of ['# 标题', '> 引用', '- 列表', ':::tip', '---']) {
      const line = {
        type: 'doc',
        content: [{ type: 'paragraph', content: [{ type: 'text', text: start }] }],
      }
      expect(markdownToDoc(docToMarkdown(line)), start).toEqual(line)
    }
    expect(escapeText('a_b _c_')).toBe('a_b \\_c\\_')
  })

  it('标记边缘的空白移出标记，相邻同类列表不会合并', () => {
    const doc = {
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          content: [
            { type: 'text', text: '前 ' },
            { type: 'text', text: ' 粗体 ', marks: [{ type: 'bold' }] },
            { type: 'text', text: '后' },
          ],
        },
        {
          type: 'bulletList',
          content: [
            {
              type: 'listItem',
              content: [{ type: 'paragraph', content: [{ type: 'text', text: '一' }] }],
            },
          ],
        },
        {
          type: 'bulletList',
          content: [
            {
              type: 'listItem',
              content: [{ type: 'paragraph', content: [{ type: 'text', text: '二' }] }],
            },
          ],
        },
      ],
    }
    expect(docToMarkdown(doc)).toBe('前  **粗体** 后\n\n- 一\n\n* 二')
    expect(
      markdownToDoc(docToMarkdown(doc)).content?.filter((node) => node.type === 'bulletList'),
    ).toHaveLength(2)
  })

  it('换行、原始 HTML 和提示框里的代码块', () => {
    expect(roundTrip('第一行\\\n第二行')).toBe('第一行\\\n第二行')
    expect(roundTrip('<b>粗</b>')).toBe('\\<b>粗\\</b>')
    const callout = ':::warning\n```\n:::\n```\n:::'
    expect(roundTrip(callout)).toBe(callout)
  })

  it('视频指令规则与后端一致，无法识别时原样写回', () => {
    expect(
      parseVideoDirective(
        '::video{src="/blog/videos/0123456789abcdef0123456789abcdef.mp4" title="演示"}',
      ),
    ).toMatchObject({
      src: '/blog/videos/0123456789abcdef0123456789abcdef.mp4',
      title: '演示',
      raw: null,
    })
    expect(parseVideoDirective('::video{provider="youtube" id="dQw4w9WgXcQ"}')).toMatchObject({
      provider: 'youtube',
      videoId: 'dQw4w9WgXcQ',
    })
    const nested = ':::tip\n- 一\n\n  ::video{provider="youtube" id="dQw4w9WgXcQ"}\n:::'
    expect(roundTrip(nested)).toBe(
      ':::tip\n- 一\n:::\n\n::video{provider="youtube" id="dQw4w9WgXcQ"}',
    )
    const bad = '::video{provider="vimeo" id="1"}'
    expect(parseVideoDirective(bad).raw).toBe(bad)
    expect(roundTrip(bad)).toBe(bad)
  })

  it('链接与图片地址的白名单与后端一致', () => {
    expect(isBlogImageUrl(IMAGE)).toBe(true)
    expect(isBlogImageUrl('https://example.com/a.png')).toBe(false)
    expect(isBlogImageUrl('/blog/images/../x.png')).toBe(false)
    expect(safeBlogLink('/free-check')).toBe('/free-check')
    expect(safeBlogLink('#faq')).toBe('#faq')
    expect(safeBlogLink('mailto:hi@example.com')).toBe('mailto:hi@example.com')
    for (const url of [
      'javascript:alert(1)',
      '//evil.example',
      '/\\evil.example',
      'data:text/html,x',
    ]) {
      expect(safeBlogLink(url), url).toBeNull()
    }
  })
})
