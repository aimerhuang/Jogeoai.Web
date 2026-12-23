import { describe, expect, it } from 'vitest'
import {
  EMPTY_FORM,
  addKeywords,
  fieldForError,
  formFromArticle,
  isValidSlug,
  parseVideoInput,
  sameForm,
  statusLabel,
  statusTone,
  toRequest,
  validateForm,
  type ArticleForm,
} from '@/views/Admin/Articles/logic'
import type { BlogArticle, BlogCategory } from '@/api/blogArticles'
import {
  categoryFieldForError,
  categoryFormFrom,
  emptyCategoryForm,
  publicState,
  toCategoryRequest,
  validateCategory,
  visibilityRequest,
} from '@/views/Admin/Articles/categoryLogic'
import { markdownToDoc } from '@/views/Admin/Articles/editor/markdown'
import {
  analyzeArticle,
  buildOutline,
  countWords,
  displayWidth,
  isQuestion,
} from '@/views/Admin/Articles/editor/seo'

const IMAGE = '/blog/images/0123456789abcdef0123456789abcdef.png'
const form = (patch: Partial<ArticleForm> = {}): ArticleForm => ({
  ...EMPTY_FORM,
  keywords: [],
  ...patch,
})

describe('文章表单规则', () => {
  it('slug 规则与后端一致：小写字母数字和单个连字符，3–80 字符，保留词不可用', () => {
    expect(isValidSlug('what-is-geo')).toBe(true)
    expect(isValidSlug('geo2026')).toBe(true)
    for (const slug of [
      'ab',
      'What-Is',
      '-geo',
      'geo-',
      'geo--ai',
      'geo_ai',
      'images',
      'page',
      'category',
      'videos',
      'a'.repeat(81),
    ]) {
      expect(isValidSlug(slug), slug).toBe(false)
    }
  })

  it('保存草稿只要求 slug 和标题；发布时摘要和正文也必填', () => {
    expect(validateForm({ ...EMPTY_FORM })).toEqual({ slug: '请填写 slug', title: '请填写标题' })
    const draft = { ...EMPTY_FORM, slug: 'what-is-geo', title: '什么是 GEO' }
    expect(validateForm(draft)).toEqual({})
    expect(Object.keys(validateForm(draft, true)).sort()).toEqual(['bodyMarkdown', 'summary'])
    expect(validateForm({ ...draft, summary: '摘要', bodyMarkdown: '正文' }, true)).toEqual({})
    expect(validateForm({ ...draft, title: '标'.repeat(81) }).title).toContain('80')
    expect(validateForm({ ...draft, summary: '摘'.repeat(161) }).summary).toContain('160')
  })

  it('提交时修剪空白，可选字段空值转为 null，关键词、分类、作者和封面 alt 一并提交', () => {
    const request = toRequest(
      form({
        slug: ' what-is-geo ',
        title: ' 标题 ',
        seoTitle: '  ',
        bodyMarkdown: ' 正文 ',
        coverAlt: '无封面时丢弃',
      }),
      '2026-12-01T02:00:00.123456Z',
    )
    expect(request).toEqual({
      slug: 'what-is-geo',
      title: '标题',
      summary: '',
      seoTitle: null,
      seoDescription: null,
      coverImageUrl: null,
      coverAlt: null,
      bodyMarkdown: ' 正文 ',
      expectedUpdatedAt: '2026-12-01T02:00:00.123456Z',
      keywords: [],
      categoryId: null,
      authorName: null,
    })
    const full = toRequest(
      form({
        slug: 'a-b',
        title: 't',
        coverImageUrl: IMAGE,
        coverAlt: ' 封面 ',
        keywords: ['GEO', ' SEO '],
        categoryId: 'c1',
        authorName: ' 张三 ',
      }),
    )
    expect(full).toMatchObject({
      coverAlt: '封面',
      keywords: ['GEO', 'SEO'],
      categoryId: 'c1',
      authorName: '张三',
    })
  })

  it('读取文章时带出关键词等字段；关键词按内容比较是否修改', () => {
    const article = {
      id: 'a',
      slug: 'what-is-geo',
      title: 'T',
      summary: 'S',
      seoTitle: null,
      seoDescription: null,
      coverImageUrl: IMAGE,
      bodyMarkdown: '正文',
      status: 'draft',
      slugLocked: false,
      publishedAt: null,
      createdAt: '',
      updatedAt: '',
      keywords: ['GEO'],
      categoryId: 'c1',
      coverAlt: '封面',
      authorName: '作者',
    } as BlogArticle
    const loaded = formFromArticle(article)
    expect(loaded).toMatchObject({
      keywords: ['GEO'],
      categoryId: 'c1',
      coverAlt: '封面',
      authorName: '作者',
    })
    expect(sameForm(loaded, { ...loaded, keywords: ['GEO'] })).toBe(true)
    expect(sameForm(loaded, { ...loaded, keywords: ['GEO', 'AI'] })).toBe(false)
  })

  it('关键词按逗号、顿号或换行拆分，忽略大小写去重，最多 10 个、每个 20 字', () => {
    expect(addKeywords(['GEO'], 'geo，AI 搜索、 品牌曝光 ;')).toEqual([
      'GEO',
      'AI 搜索',
      '品牌曝光',
    ])
    expect(addKeywords([], '长'.repeat(25))).toEqual(['长'.repeat(20)])
    expect(addKeywords([], Array.from({ length: 12 }, (_, i) => `k${i}`).join(','))).toHaveLength(
      10,
    )
    expect(
      validateForm(
        form({ slug: 'abc', title: 't', keywords: Array.from({ length: 11 }, (_, i) => `k${i}`) }),
      ).keywords,
    ).toBeTruthy()
    expect(
      validateForm(form({ slug: 'abc', title: 't', authorName: '作'.repeat(41) })).authorName,
    ).toContain('40')
    expect(
      validateForm(form({ slug: 'abc', title: 't', coverAlt: '图'.repeat(121) })).coverAlt,
    ).toContain('120')
  })

  it('从平台链接或编号识别视频', () => {
    expect(parseVideoInput('https://www.bilibili.com/video/BV1xx411c7mD/?spm=1')).toMatchObject({
      provider: 'bilibili',
      id: 'BV1xx411c7mD',
    })
    expect(parseVideoInput('https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=1')).toMatchObject({
      provider: 'youtube',
      id: 'dQw4w9WgXcQ',
    })
    expect(parseVideoInput('https://youtu.be/dQw4w9WgXcQ')).toMatchObject({ provider: 'youtube' })
    expect(parseVideoInput('https://v.qq.com/x/page/a0123456789.html')).toMatchObject({
      provider: 'tencent',
      id: 'a0123456789',
    })
    expect(parseVideoInput('BV1xx411c7mD')).toMatchObject({ provider: 'bilibili' })
    expect(parseVideoInput('https://vimeo.com/1')).toBeNull()
  })

  it('后端错误码映射到对应字段，未知错误不挂在字段上', () => {
    expect(fieldForError('BLOG_SLUG_TAKEN', '')).toBe('slug')
    expect(fieldForError('BLOG_SLUG_LOCKED', '')).toBe('slug')
    expect(fieldForError('BLOG_CONTENT_UNSAFE', '')).toBe('bodyMarkdown')
    expect(fieldForError('BLOG_IMAGE_SOURCE_INVALID', '封面图片只能使用上传得到的地址')).toBe(
      'coverImageUrl',
    )
    expect(fieldForError('BLOG_IMAGE_SOURCE_INVALID', '正文图片只能使用上传得到的地址')).toBe(
      'bodyMarkdown',
    )
    expect(fieldForError('BLOG_ARTICLE_INVALID', 'SEO 标题不能超过 80 字')).toBe('seoTitle')
    expect(fieldForError('BLOG_ARTICLE_INVALID', '标题不能为空')).toBe('title')
    expect(fieldForError('BLOG_ARTICLE_INVALID', '封面替代文字不能超过 120 字。')).toBe('coverAlt')
    expect(fieldForError('BLOG_ARTICLE_INVALID', '关键词最多 10 个，每个不能超过 20 字。')).toBe(
      'keywords',
    )
    expect(fieldForError('BLOG_CATEGORY_NOT_FOUND', '')).toBe('categoryId')
    expect(fieldForError('BLOG_VIDEO_INVALID', '')).toBe('bodyMarkdown')
    expect(fieldForError('BLOG_ARTICLE_CONFLICT', '文章已被修改')).toBeNull()
  })

  it('只有已发布用主色标签，其余状态用中性色', () => {
    expect(statusTone('published')).toBe('primary')
    expect(statusTone('draft')).toBe('neutral')
    expect(statusTone('unpublished')).toBe('neutral')
    expect(statusLabel('unpublished')).toBe('已下线')
  })
})

describe('SEO / GEO 检查', () => {
  it('显示宽度、字数与问句识别', () => {
    expect(displayWidth('GEO 优化')).toBe(8)
    expect(countWords('什么是 GEO optimization？')).toBe(5)
    expect(isQuestion('GEO 和 SEO 有什么区别？')).toBe(true)
    expect(isQuestion('How GEO works')).toBe(true)
    expect(isQuestion('总结')).toBe(false)
  })

  it('大纲标出跳级和空标题（文章标题是 H1）', () => {
    expect(
      buildOutline([
        { level: 3, text: 'a' },
        { level: 2, text: 'b' },
        { level: 4, text: 'c' },
        { level: 3, text: '' },
      ]),
    ).toEqual([
      { level: 3, text: 'a', issue: '从 H1 跳到了 H3' },
      { level: 2, text: 'b', issue: null },
      { level: 4, text: 'c', issue: '从 H2 跳到了 H4' },
      { level: 3, text: '', issue: '标题为空' },
    ])
  })

  it('按表单和正文结构给出检查结果', () => {
    const body = [
      'GEO（生成式引擎优化）是让 ChatGPT、豆包等 AI 回答引用你的品牌内容的方法，本文介绍它的原理、做法和衡量方式，帮助你快速上手。',
      '## GEO 和 SEO 有什么区别？',
      '- 目标不同\n- 衡量方式不同',
      `![](${IMAGE})`,
      '参考 [研究](https://arxiv.org/abs/2311.09735) 与 [免费检测](/free-check)。',
    ].join('\n\n')
    const result = analyzeArticle(
      form({
        title: 'GEO 是什么？一文看懂生成式引擎优化',
        slug: 'what-is-geo',
        summary: '摘要'.repeat(25),
        keywords: ['GEO'],
        bodyMarkdown: body,
      }),
      markdownToDoc(body),
      'https://jogeoai.com',
    )
    const status = Object.fromEntries(result.checks.map((check) => [check.id, check.status]))
    expect(status).toMatchObject({
      title: 'pass',
      description: 'pass',
      'keyword-title': 'pass',
      'keyword-intro': 'pass',
      'keyword-heading': 'pass',
      images: 'fail',
      'internal-links': 'pass',
      'answer-first': 'pass',
      questions: 'pass',
      structured: 'pass',
      sources: 'pass',
      author: 'warn',
      cover: 'warn',
    })
    expect(result.stats).toMatchObject({
      images: 1,
      imagesMissingAlt: 1,
      internalLinks: 1,
      externalLinks: 1,
      headings: 1,
    })
    expect(result.score).toBeGreaterThan(0)
    expect(result.score).toBeLessThan(100)
    const empty = analyzeArticle(form(), markdownToDoc(''))
    expect(empty.checks.find((check) => check.id === 'title')?.status).toBe('fail')
    expect(empty.checks.find((check) => check.id === 'description')?.status).toBe('fail')
  })
})

describe('文章分类', () => {
  const category = (patch: Partial<BlogCategory> = {}): BlogCategory => ({
    id: 'c1',
    slug: 'geo-basics',
    name: 'GEO 入门',
    description: '简介',
    seoTitle: null,
    sortOrder: 10,
    isVisible: true,
    articleCount: 3,
    publishedCount: 2,
    slugLocked: true,
    createdAt: '2026-12-01T00:00:00Z',
    updatedAt: '2026-12-02T00:00:00Z',
    ...patch,
  })

  it('新分类默认显示，排序值排在已有分类之后', () => {
    expect(emptyCategoryForm()).toMatchObject({
      sortOrder: '0',
      isVisible: true,
      name: '',
      slug: '',
    })
    expect(
      emptyCategoryForm([category({ sortOrder: 10 }), category({ sortOrder: 30 })]).sortOrder,
    ).toBe('40')
  })

  it('校验规则与后端一致', () => {
    const valid = { ...emptyCategoryForm(), name: 'GEO 入门', slug: 'geo-basics' }
    expect(validateCategory(valid)).toEqual({})
    expect(Object.keys(validateCategory(emptyCategoryForm())).sort()).toEqual(['name', 'slug'])
    expect(validateCategory({ ...valid, name: '名'.repeat(31) }).name).toContain('30')
    expect(validateCategory({ ...valid, slug: 'category' }).slug).toBeTruthy()
    expect(validateCategory({ ...valid, description: '简'.repeat(161) }).description).toContain(
      '160',
    )
    expect(validateCategory({ ...valid, seoTitle: 'S'.repeat(81) }).seoTitle).toContain('80')
    for (const order of ['1.5', 'abc', '', '10000'])
      expect(validateCategory({ ...valid, sortOrder: order }).sortOrder, order).toBeTruthy()
    expect(validateCategory({ ...valid, sortOrder: '-20' })).toEqual({})
  })

  it('提交时修剪空白；切换显示状态时完整回传其余字段和并发版本', () => {
    expect(
      toCategoryRequest({
        ...emptyCategoryForm(),
        name: ' 案例 ',
        slug: ' cases ',
        seoTitle: ' ',
        sortOrder: ' 5 ',
      }),
    ).toEqual({
      slug: 'cases',
      name: '案例',
      description: '',
      seoTitle: null,
      sortOrder: 5,
      isVisible: true,
      expectedUpdatedAt: null,
    })
    expect(visibilityRequest(category({ seoTitle: 'SEO' }), false)).toEqual({
      slug: 'geo-basics',
      name: 'GEO 入门',
      description: '简介',
      seoTitle: 'SEO',
      sortOrder: 10,
      isVisible: false,
      expectedUpdatedAt: '2026-12-02T00:00:00Z',
    })
    expect(categoryFormFrom(category()).sortOrder).toBe('10')
  })

  it('错误码映射到字段；官网状态区分公开、无已发布文章和隐藏', () => {
    expect(categoryFieldForError('BLOG_CATEGORY_SLUG_TAKEN', '')).toBe('slug')
    expect(categoryFieldForError('BLOG_CATEGORY_SLUG_LOCKED', '')).toBe('slug')
    expect(categoryFieldForError('BLOG_CATEGORY_NAME_TAKEN', '')).toBe('name')
    expect(categoryFieldForError('BLOG_ARTICLE_INVALID', '分类简介不能超过 160 字。')).toBe(
      'description',
    )
    expect(categoryFieldForError('BLOG_CATEGORY_IN_USE', '')).toBeNull()
    expect(publicState(category()).label).toBe('公开')
    expect(publicState(category({ publishedCount: 0 })).label).toBe('暂无已发布文章')
    expect(publicState(category({ isVisible: false })).label).toBe('隐藏')
  })
})
