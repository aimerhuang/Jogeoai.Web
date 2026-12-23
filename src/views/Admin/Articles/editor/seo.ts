import type { JSONContent } from '@tiptap/core'
import type { ArticleForm } from '../logic'

/**
 * 文章 SEO / GEO 检查：只根据表单和正文结构给出建议，不阻止保存或发布。
 * 长度按显示宽度估算（汉字等全角字符计 2，其他计 1），与搜索结果按像素截断的效果接近：
 * 标题约 60（≈ 30 个汉字），描述约 160（≈ 80 个汉字）。
 */
export const TITLE_WIDTH = { min: 20, max: 60 }
export const DESCRIPTION_WIDTH = { min: 80, max: 160 }
const SLUG_WORDS_MAX = 6
const SLUG_LENGTH_MAX = 60
const BODY_CHARS_GOOD = 800
const ANSWER_CHARS_MIN = 40

export type CheckStatus = 'pass' | 'warn' | 'fail'
export type CheckGroup = 'seo' | 'content' | 'geo'

export interface ArticleCheck {
  id: string
  group: CheckGroup
  status: CheckStatus
  label: string
  detail: string
}

export interface OutlineItem {
  level: number
  text: string
  issue: string | null
}

export interface ArticleStats {
  /** 字数：汉字等按字计，英文按词计。 */
  words: number
  readingMinutes: number
  headings: number
  images: number
  imagesMissingAlt: number
  internalLinks: number
  externalLinks: number
}

export interface ArticleAnalysis {
  outline: OutlineItem[]
  checks: ArticleCheck[]
  stats: ArticleStats
  /** 0–100：通过计 1，建议计 0.5，问题计 0。 */
  score: number
}

const WIDE =
  /[\u1100-\u115F\u2E80-\uA4CF\uAC00-\uD7A3\uF900-\uFAFF\uFE30-\uFE4F\uFF00-\uFF60\uFFE0-\uFFE6]/u
const CJK = /[\u3400-\u9FFF\uF900-\uFAFF]/gu

/** 显示宽度：全角字符计 2。 */
export function displayWidth(text: string): number {
  let width = 0
  for (const char of text) width += WIDE.test(char) ? 2 : 1
  return width
}

/** 字数：汉字按字计，其余按空白分隔的词计。 */
export function countWords(text: string): number {
  const cjk = text.match(CJK)?.length ?? 0
  const words = text.replace(CJK, ' ').match(/[\p{L}\p{N}][\p{L}\p{N}'’_-]*/gu)?.length ?? 0
  return cjk + words
}

export function textOf(node: JSONContent): string {
  if (node.type === 'text') return node.text ?? ''
  if (node.type === 'hardBreak') return ' '
  return (node.content ?? [])
    .map(textOf)
    .join(node.type === 'doc' || node.type === 'listItem' ? '\n' : '')
}

const QUESTION =
  /[？?]\s*$|^(?:什么|如何|为什么|为何|怎么|怎样|哪些|哪个|是否|能否|多少|how|what|why|when|which|who|where|can|does|do|is|are|should)(?:\s|$|[^\p{L}])|(?:是什么|有哪些|怎么做|如何做|为什么|区别)/iu

export function isQuestion(text: string): boolean {
  return QUESTION.test(text.trim())
}

interface Collected {
  headings: { level: number; text: string }[]
  images: { alt: string }[]
  links: string[]
  lists: number
  tables: number
  firstBlock: JSONContent | null
  firstParagraph: string
}

function collect(doc: JSONContent): Collected {
  const result: Collected = {
    headings: [],
    images: [],
    links: [],
    lists: 0,
    tables: 0,
    firstBlock: null,
    firstParagraph: '',
  }
  const visit = (node: JSONContent) => {
    switch (node.type) {
      case 'heading':
        result.headings.push({ level: Number(node.attrs?.level) || 2, text: textOf(node).trim() })
        break
      case 'image':
        result.images.push({ alt: String(node.attrs?.alt ?? '').trim() })
        break
      case 'bulletList':
      case 'orderedList':
        result.lists++
        break
      case 'table':
        result.tables++
        break
      case 'paragraph':
        if (!result.firstParagraph) result.firstParagraph = textOf(node).trim()
        break
    }
    for (const mark of node.marks ?? [])
      if (mark.type === 'link' && mark.attrs?.href) result.links.push(String(mark.attrs.href))
    node.content?.forEach(visit)
  }
  result.firstBlock =
    doc.content?.find((node) => textOf(node).trim() || node.type === 'image') ?? null
  visit(doc)
  // 同一链接被拆成多个文字节点时只算一次（相邻重复）。
  result.links = result.links.filter((href, index, all) => href !== all[index - 1])
  return result
}

function isInternal(href: string, origin: string): boolean {
  if (href.startsWith('/') || href.startsWith('#')) return true
  try {
    return !!origin && new URL(href).origin === origin
  } catch {
    return false
  }
}

const includesKeyword = (text: string, keyword: string) =>
  text.toLowerCase().includes(keyword.toLowerCase())

/** 生成大纲：标题层级跳级（如 H2 直接到 H4，或正文第一个标题不是 H2）时标出。 */
export function buildOutline(headings: readonly { level: number; text: string }[]): OutlineItem[] {
  let previous = 1 // 文章标题是 H1
  return headings.map(({ level, text }) => {
    const issue = !text
      ? '标题为空'
      : level > previous + 1
        ? `从 H${previous} 跳到了 H${level}`
        : null
    previous = level
    return { level, text, issue }
  })
}

export function analyzeArticle(form: ArticleForm, doc: JSONContent, origin = ''): ArticleAnalysis {
  const data = collect(doc)
  const body = textOf(doc)
  const words = countWords(body)
  const outline = buildOutline(data.headings)
  const internalLinks = data.links.filter((href) => isInternal(href, origin)).length
  const externalLinks = data.links.filter(
    (href) => /^https?:\/\//i.test(href) && !isInternal(href, origin),
  ).length
  const imagesMissingAlt = data.images.filter((image) => !image.alt).length
  const keyword = form.keywords[0]?.trim() ?? ''
  const seoTitle = (form.seoTitle || form.title).trim()
  const description = (form.seoDescription || form.summary).trim()
  const slug = form.slug.trim()

  const checks: ArticleCheck[] = []
  const add = (id: string, group: CheckGroup, status: CheckStatus, label: string, detail: string) =>
    checks.push({ id, group, status, label, detail })

  // ---- 搜索结果 ----
  const titleWidth = displayWidth(seoTitle)
  if (!seoTitle) add('title', 'seo', 'fail', 'SEO 标题', '还没有标题')
  else if (titleWidth > TITLE_WIDTH.max)
    add('title', 'seo', 'warn', 'SEO 标题偏长', '搜索结果里可能被截断，建议不超过约 30 个汉字')
  else if (titleWidth < TITLE_WIDTH.min)
    add('title', 'seo', 'warn', 'SEO 标题偏短', '写清主题和核心关键词，建议 10–30 个汉字')
  else add('title', 'seo', 'pass', 'SEO 标题长度合适', `约 ${Math.ceil(titleWidth / 2)} 个汉字宽`)

  const descriptionWidth = displayWidth(description)
  if (!description) add('description', 'seo', 'fail', '描述', '填写摘要或 SEO 描述，发布前必填')
  else if (descriptionWidth > DESCRIPTION_WIDTH.max)
    add('description', 'seo', 'warn', '描述偏长', '搜索结果里会被截断，建议不超过约 80 个汉字')
  else if (descriptionWidth < DESCRIPTION_WIDTH.min)
    add('description', 'seo', 'warn', '描述偏短', '用 40–80 个汉字概括文章能解决的问题')
  else
    add(
      'description',
      'seo',
      'pass',
      '描述长度合适',
      `约 ${Math.ceil(descriptionWidth / 2)} 个汉字宽`,
    )

  if (!slug) add('slug', 'seo', 'fail', '文章地址', '还没有填写 slug')
  else if (slug.length > SLUG_LENGTH_MAX || slug.split('-').length > SLUG_WORDS_MAX)
    add('slug', 'seo', 'warn', '文章地址偏长', `保留 2–${SLUG_WORDS_MAX} 个核心英文单词或拼音`)
  else add('slug', 'seo', 'pass', '文章地址简洁', `/blog/${slug}`)

  if (!keyword) add('keywords', 'seo', 'warn', '关键词', '添加 1–5 个关键词，第一个作为主关键词')
  else {
    add('keywords', 'seo', 'pass', '已设置关键词', `主关键词：${keyword}`)
    const inTitle = includesKeyword(seoTitle, keyword)
    add(
      'keyword-title',
      'seo',
      inTitle ? 'pass' : 'warn',
      '主关键词出现在标题',
      inTitle ? '已包含' : `标题里没有「${keyword}」`,
    )
    const inIntro = includesKeyword(data.firstParagraph, keyword)
    add(
      'keyword-intro',
      'seo',
      inIntro ? 'pass' : 'warn',
      '主关键词出现在首段',
      inIntro ? '已包含' : '在第一段自然地提到主关键词',
    )
    const inHeading = data.headings.some((heading) => includesKeyword(heading.text, keyword))
    add(
      'keyword-heading',
      'seo',
      inHeading ? 'pass' : 'warn',
      '主关键词出现在小标题',
      inHeading ? '已包含' : '至少一个 H2 / H3 包含主关键词或近义词',
    )
  }

  if (!form.coverImageUrl)
    add('cover', 'seo', 'warn', '封面', '封面用于分享卡片、搜索结果配图和结构化数据')
  else if (!form.coverAlt.trim())
    add('cover', 'seo', 'warn', '封面缺少替代文字', '描述封面内容，图片搜索和读屏都会用到')
  else add('cover', 'seo', 'pass', '封面和替代文字已设置', form.coverAlt.trim())

  // ---- 内容结构 ----
  if (words < BODY_CHARS_GOOD)
    add(
      'length',
      'content',
      'warn',
      '正文偏短',
      `当前约 ${words} 字，深入的内容建议 ${BODY_CHARS_GOOD} 字以上`,
    )
  else add('length', 'content', 'pass', '正文篇幅充足', `约 ${words} 字`)

  const skipped = outline.filter((item) => item.issue)
  const h2 = data.headings.filter((heading) => heading.level === 2).length
  if (skipped.length)
    add('headings', 'content', 'warn', '标题层级', `${skipped.length} 处标题跳级或为空，见「大纲」`)
  else if (!h2 && words >= 300)
    add('headings', 'content', 'warn', '标题层级', '用 H2 把正文分成几个章节，H3 作为小节')
  else if (!h2) add('headings', 'content', 'warn', '标题层级', '还没有 H2 小标题')
  else
    add(
      'headings',
      'content',
      'pass',
      '标题层级清晰',
      `${h2} 个 H2，${data.headings.length - h2} 个下级标题`,
    )

  if (!data.images.length)
    add(
      'images',
      'content',
      'warn',
      '配图',
      '适当配图（流程图、截图、数据图）能提高停留和图片搜索流量',
    )
  else if (imagesMissingAlt)
    add('images', 'content', 'fail', '图片缺少替代文字', `${imagesMissingAlt} 张图片没有填写 alt`)
  else add('images', 'content', 'pass', '图片都有替代文字', `${data.images.length} 张图片`)

  add(
    'internal-links',
    'content',
    internalLinks ? 'pass' : 'warn',
    '站内链接',
    internalLinks
      ? `${internalLinks} 个站内链接`
      : '链接到相关文章或产品页（/ 开头的路径），帮助收录和转化',
  )

  if (!form.categoryId)
    add('category', 'content', 'warn', '分类', '选择分类，文章会出现在分类页和面包屑中')
  else add('category', 'content', 'pass', '已选择分类', '')

  // ---- GEO：便于 AI 理解和引用 ----
  const opening = data.firstBlock?.type === 'paragraph' ? textOf(data.firstBlock).trim() : ''
  add(
    'answer-first',
    'geo',
    countWords(opening) >= ANSWER_CHARS_MIN ? 'pass' : 'warn',
    '开头直接给出结论',
    countWords(opening) >= ANSWER_CHARS_MIN
      ? '第一段可被 AI 直接摘录'
      : '在第一个小标题前用 2–3 句话直接回答文章的核心问题',
  )
  const questions = data.headings.filter((heading) => isQuestion(heading.text)).length
  add(
    'questions',
    'geo',
    questions ? 'pass' : 'warn',
    '问答式小标题',
    questions
      ? `${questions} 个小标题是问题形式`
      : '把部分小标题写成读者会问的问题，例如「GEO 和 SEO 有什么区别？」',
  )
  const structured = data.lists + data.tables
  add(
    'structured',
    'geo',
    structured ? 'pass' : 'warn',
    '列表或表格',
    structured
      ? `${data.lists} 个列表，${data.tables} 个表格`
      : '用列表整理步骤、用表格对比数据，AI 更容易准确引用',
  )
  add(
    'sources',
    'geo',
    externalLinks ? 'pass' : 'warn',
    '引用来源',
    externalLinks
      ? `${externalLinks} 个外部链接`
      : '引用权威来源（研究、官方文档、数据），提升可信度',
  )
  add(
    'author',
    'geo',
    form.authorName.trim() ? 'pass' : 'warn',
    '作者署名',
    form.authorName.trim()
      ? form.authorName.trim()
      : '署名会写入结构化数据，增强内容的可信度（E-E-A-T）',
  )

  const points = checks.reduce(
    (sum, check) => sum + (check.status === 'pass' ? 1 : check.status === 'warn' ? 0.5 : 0),
    0,
  )
  return {
    outline,
    checks,
    stats: {
      words,
      readingMinutes: Math.max(1, Math.round(words / 400)),
      headings: data.headings.length,
      images: data.images.length,
      imagesMissingAlt,
      internalLinks,
      externalLinks,
    },
    score: checks.length ? Math.round((points / checks.length) * 100) : 0,
  }
}
