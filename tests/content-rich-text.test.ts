import { readFileSync } from 'node:fs'
import { getSchema, type JSONContent } from '@tiptap/core'
import { Node } from '@tiptap/pm/model'
import { describe, expect, it } from 'vitest'
import { isContentImageUrl } from '@/utils/answerMarkdown'
import { docToMarkdown, markdownToDoc } from '@/views/Admin/Articles/editor/markdown'
import {
  IMAGE_MAX_BYTES,
  imageFileError,
  normalizeLinkInput,
  richTextExtensions,
} from '@/views/Content/detail/richText'

const IMAGE = '/api/v1/content/images/0f8fad5b-d9cb-469f-a165-70867728950e'
const schema = getSchema(richTextExtensions())
/** 与编辑器一致：Markdown → 编辑器文档（校验结构）→ Markdown。 */
const load = (source: string): JSONContent => {
  const node = Node.fromJSON(schema, markdownToDoc(source, 'article'))
  node.check()
  return node.toJSON() as JSONContent
}
const roundTrip = (source: string) => docToMarkdown(load(source), 'article')
const paragraph = (...content: JSONContent[]): JSONContent => ({
  type: 'doc',
  content: [{ type: 'paragraph', content }],
})
const bold = (text: string): JSONContent => ({ type: 'text', text, marks: [{ type: 'bold' }] })
const text = (value: string): JSONContent => ({ type: 'text', text: value })

describe('客户文章富文本：Markdown 往返', () => {
  it('生成文章的常见结构不变：引用标记、来源列表、表格、一级标题', () => {
    const source = [
      '# 一级标题',
      '## 核心差异：哪些品牌列有计米功能？',
      '- **4 个品牌、6 款型号**：优联科技 5D3PRO。[S1][S3][S4]\n- **2 种方式**：以现场复测为准。[S1]',
      '| 品牌与型号 | 摄像头 |\n| --- | :---: |\n| 优联科技 5D3PRO [S1] | 1920×1080 |\n| 3388EH [S1][S2] | `a\\|b` |',
      '1. 甲\n2. 乙\n   - 子项',
      '> 引用',
      '---',
      '- [S1] [优联科技：1080P、计米](https://www.ulinktek.com/a)；厂商页面\n- [S2][微视科技](https://example.com/b "标题")',
    ].join('\n\n')
    expect(roundTrip(source)).toBe(source)
  })

  it('图片留在原位：段落中、表格里、带链接的图片和外链图片都不丢', () => {
    const source = [
      `前文 ![现场图](${IMAGE}) 后文`,
      '| 图 | 说明 |\n| --- | --- |\n| ![a](https://img.example.com/1.png) | 甲 |',
      '[![封面](https://img.example.com/2.png)](https://example.com/)',
    ].join('\n\n')
    expect(roundTrip(source)).toBe(source)
  })

  it('官网专用语法按普通文字保留，不产生编辑器不认识的节点', () => {
    const source = ':::tip\n提示\n:::\n\n::video{src="/blog/videos/x.mp4"}'
    const once = roundTrip(source)
    expect(once).toContain('提示')
    expect(once).toContain('::video{src="/blog/videos/x.mp4"}')
    expect(roundTrip(once)).toBe(once)
  })

  it('列表项以代码块、标题或子列表开头时结构仍有效', () => {
    for (const source of ['- ```\n  code\n  ```', '- ## 标题', '- - 子项', '-'])
      expect(() => load(source), source).not.toThrow()
    expect(roundTrip('- - 子项')).toBe('- - 子项')
  })

  it('裸网址在中文标点处截断，后面的文字不进链接', () => {
    expect(roundTrip('见 https://a.com/x，核验日期 2026 年')).toBe(
      '见 [https://a.com/x](https://a.com/x)，核验日期 2026 年',
    )
  })

  it('加粗到标点为止时把标点移出标记，保存后仍显示为粗体', () => {
    const colon = docToMarkdown(paragraph(bold('重点：'), text('后文')), 'article')
    expect(colon).toBe('**重点**：后文')
    expect(docToMarkdown(paragraph(text('前文'), bold('（重点）'), text('后文')), 'article')).toBe(
      '前文（**重点**）后文',
    )
    expect(docToMarkdown(paragraph(bold('重点：')), 'article')).toBe('**重点：**')
    expect(load(colon).content?.[0]?.content?.[0]).toMatchObject(bold('重点'))
  })

  it('手工输入的文字不会变成链接、引用定义或标题', () => {
    for (const value of [
      '[甲](/content)',
      '[甲]: /content',
      '![图](x)',
      '# 号开头',
      '1. 序号',
      '[S1] 与 [ 未闭合',
      '*星号* a|b <br>',
    ]) {
      const doc = paragraph(text(value))
      expect(load(docToMarkdown(doc, 'article')), value).toEqual(
        Node.fromJSON(schema, doc).toJSON(),
      )
    }
  })
})

describe('客户文章富文本：链接与图片校验', () => {
  it('链接补全协议并拒绝不安全地址', () => {
    expect(normalizeLinkInput(' www.a.com/x ')).toBe('https://www.a.com/x')
    expect(normalizeLinkInput('http://a.com')).toBe('http://a.com')
    expect(normalizeLinkInput('mailto:a@b.com')).toBe('mailto:a@b.com')
    for (const value of [
      'javascript:alert(1)',
      'data:text/html,x',
      '随便写',
      '/content',
      'https://',
    ])
      expect(normalizeLinkInput(value), value).toBeNull()
  })
  it('图片类型、大小与平台地址', () => {
    expect(imageFileError({ type: 'image/png', size: 1 })).toBeNull()
    expect(imageFileError({ type: 'image/svg+xml', size: 1 })).toContain('只支持')
    expect(imageFileError({ type: 'image/gif', size: IMAGE_MAX_BYTES + 1 })).toContain('5 MB')
    expect(isContentImageUrl(IMAGE)).toBe(true)
    expect(isContentImageUrl(`https://evil.example${IMAGE}`)).toBe(false)
    expect(isContentImageUrl('/api/v1/content/images/../../x')).toBe(false)
  })
})

describe('编辑界面', () => {
  it('正文用富文本编辑器，没有 Markdown 文本框与多余提示', () => {
    const editor = readFileSync('src/views/Content/detail/components/ArticleEditor.vue', 'utf8')
    expect(editor).toContain('<RichTextEditor')
    expect(editor).not.toMatch(/文章正文（Markdown）|暂无修改|保存后生成新版本|该文章语言未知/)
  })
  it('创作页「发布」带 edit=1，详情页据此直接进入编辑', () => {
    const pane = readFileSync('src/views/Content/studio/components/StudioPreviewPane.vue', 'utf8')
    expect(pane).toContain("query: { edit: '1' }")
    const page = readFileSync('src/views/Content/detail/index.vue', 'utf8')
    expect(page).toMatch(/route\.query\.edit !== '1'\) return\s+state\.startEdit\(\)/)
  })
})
