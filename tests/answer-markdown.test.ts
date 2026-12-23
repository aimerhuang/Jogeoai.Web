import { createSSRApp, defineComponent, h } from 'vue'
import { renderToString } from 'vue/server-renderer'
import { describe, expect, it, vi } from 'vitest'
import { renderAnswerMarkdown, splitHighlights } from '../src/utils/answerMarkdown'

// 只在源码含哨兵时让 Lexer 抛错，用来验证解析失败的纯文本回退。
vi.mock('marked', async (importOriginal) => {
  const actual = await importOriginal<typeof import('marked')>()
  class Lexer extends actual.Lexer {
    override lex(src: string) {
      if (src.includes('__LEXER_THROW__')) throw new Error('lexer failure')
      return super.lex(src)
    }
  }
  return { ...actual, Lexer }
})

// SSR 会给数组子节点加 <!--[--> / <!--]--> 片段标记，这里去掉以便断言相邻结构。
async function render(source: string, highlights?: string[]) {
  const result = renderAnswerMarkdown(source, { highlights })
  const app = createSSRApp(defineComponent({ render: () => h('div', result.nodes) }))
  const html = (await renderToString(app)).replace(/<!--\[-->|<!--\]-->/g, '')
  return { ...result, html }
}

describe('renderAnswerMarkdown', () => {
  it('裸网址在中文标点处截断，后面的文字仍是正文', async () => {
    const { html } = await render(
      '1. 官网，https://a.com/x.html，核验日期：优联 2026-12-23\n2. www.a.com/y。后文\n3. [说明，在这](https://a.com/z) 和 https://a.com/w',
      ['优联'],
    )
    expect(html).toContain('href="https://a.com/x.html"')
    expect(html).toContain('</a>，核验日期：<mark')
    expect(html).toContain('href="http://www.a.com/y"')
    expect(html).toContain('</a>。后文')
    expect(html).toContain('>说明，在这</a>')
    expect(html).toContain('href="https://a.com/w"')
  })

  it('raw HTML 以字面文本显示，不输出标签', async () => {
    const { html, failed } = await render(
      '前文 <script>alert(1)</script> 后文\n\n<div onclick="x()">块</div>',
    )
    expect(failed).toBe(false)
    expect(html).not.toContain('<script')
    expect(html).not.toContain('<div onclick')
    // 行内标签被 marked 拆成独立 token，逐个以字面文本转义输出。
    expect(html).toContain('&lt;script&gt;')
    expect(html).toContain('alert(1)')
    expect(html).toContain('&lt;/script&gt;')
    expect(html).toContain('&lt;div onclick=&quot;x()&quot;&gt;块&lt;/div&gt;')
  })

  it('javascript: 链接不生成 href，只显示文字和地址', async () => {
    const { html } = await render('[点我](javascript:alert(1))')
    expect(html).not.toContain('href')
    expect(html).toContain('点我')
    expect(html).toContain('（javascript:alert(1)）')
  })

  it('安全链接在新标签页打开并带 noopener', async () => {
    const { html } = await render('见 [官网](https://example.com/path?a=1)。')
    expect(html).toContain('href="https://example.com/path?a=1"')
    expect(html).toContain('target="_blank"')
    expect(html).toContain('rel="noopener noreferrer"')
  })

  it('https 图片渲染为不带 Referer 的懒加载 img，并链接到原图', async () => {
    const { html } = await render('![示意图](https://example.com/a.png)')
    expect(html).toMatch(
      /<a [^>]*href="https:\/\/example\.com\/a\.png"[^>]*rel="noopener noreferrer"[^>]*><img [^>]*>/,
    )
    expect(html).toContain('src="https://example.com/a.png"')
    expect(html).toContain('alt="示意图"')
    expect(html).toContain('referrerpolicy="no-referrer"')
    expect(html).toContain('loading="lazy"')
  })

  it('非 https 或不安全的图片地址不渲染为 img', async () => {
    for (const source of [
      '![示意图](http://example.com/a.png)',
      '![示意图](javascript:alert(1))',
      '![示意图](https://user@example.com/a.png)',
    ]) {
      const { html } = await render(source)
      expect(html).not.toContain('<img')
      expect(html).toContain('图片：示意图')
    }
  })

  it('命中文本渲染为 mark，链接文字同样高亮且仍是链接', async () => {
    const { html } = await render('推荐 Jogeo AI，见 [Jogeo AI 官网](https://example.com)。', [
      'Jogeo AI',
    ])
    expect(html).toContain(
      '<mark class="rounded bg-primary-soft px-1 text-primary">Jogeo AI</mark>',
    )
    expect(html).toMatch(
      /<a [^>]*href="https:\/\/example\.com\/"[^>]*><mark[^>]*>Jogeo AI<\/mark> 官网<\/a>/,
    )
  })

  it('没有高亮词时不输出 mark', async () => {
    const { html } = await render('普通段落', [])
    expect(html).not.toContain('<mark')
    expect(html).toContain('<p class="my-2 leading-7">普通段落</p>')
  })

  it('GFM 表格和有序列表正常输出', async () => {
    const { html } = await render(
      ['| 品牌 | 分数 |', '|:---|---:|', '| A | 90 |', '', '3. 第三', '4. 第四'].join('\n'),
    )
    expect(html).toContain('<table')
    expect(html).toContain('<th scope="col"')
    expect(html).toContain('text-right')
    expect(html).toContain('<td')
    expect(html).toMatch(/<ol\b[^>]*\bstart="3"/)
    expect(html).toContain('<li>第三</li>')
  })

  it('HTML 实体在文本里被解码', async () => {
    const { html } = await render('A &amp; B')
    expect(html).toContain('A &amp; B')
    expect(html).not.toContain('&amp;amp;')
  })

  it('解析失败时退回纯文本段落并标记 failed', async () => {
    const { html, failed } = await render('__LEXER_THROW__ 原文 <b>x</b>', ['原文'])
    expect(failed).toBe(true)
    expect(html).toContain('__LEXER_THROW__')
    expect(html).toContain('&lt;b&gt;x&lt;/b&gt;')
    expect(html).toContain('<mark')
  })
})

describe('splitHighlights', () => {
  it('最长优先且不重叠', () => {
    expect(splitHighlights('Jogeo AI 与 Jogeo', ['Jogeo', 'Jogeo AI'])).toEqual([
      { text: 'Jogeo AI', hit: true },
      { text: ' 与 ', hit: false },
      { text: 'Jogeo', hit: true },
    ])
    expect(splitHighlights('abcd', ['abc', 'bcd'])).toEqual([
      { text: 'abc', hit: true },
      { text: 'd', hit: false },
    ])
  })

  it('区分大小写、按字面匹配，不把高亮词当正则', () => {
    expect(splitHighlights('jogeo', ['Jogeo'])).toEqual([{ text: 'jogeo', hit: false }])
    expect(splitHighlights('a.b axb', ['a.b'])).toEqual([
      { text: 'a.b', hit: true },
      { text: ' axb', hit: false },
    ])
    expect(splitHighlights('(x)', ['(x)'])).toEqual([{ text: '(x)', hit: true }])
  })

  it('忽略空词和重复词，空文本返回空数组', () => {
    expect(splitHighlights('文本', ['', '文本', '文本'])).toEqual([{ text: '文本', hit: true }])
    expect(splitHighlights('文本', [])).toEqual([{ text: '文本', hit: false }])
    expect(splitHighlights('', ['x'])).toEqual([])
  })
})
