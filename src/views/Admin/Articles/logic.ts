import type { BlogArticle, BlogArticleSaveRequest, BlogArticleStatus } from '@/api/blogArticles'
import type { TagTone } from '@/components/common/tag'
import type { VideoProvider } from './editor/markdown'

/** 与后端 BlogArticleRules 保持一致。 */
export const SLUG_MIN = 3
export const SLUG_MAX = 80
export const TITLE_MAX = 80
export const SUMMARY_MAX = 160
export const SEO_TITLE_MAX = 80
export const SEO_DESCRIPTION_MAX = 160
export const BODY_MAX = 100_000
export const COVER_ALT_MAX = 120
export const AUTHOR_MAX = 40
export const KEYWORDS_MAX = 10
export const KEYWORD_MAX = 20
/** 正文图片的 alt 与图注：后端不限长度，这里按搜索引擎建议收紧。 */
export const IMAGE_ALT_MAX = 125
export const IMAGE_CAPTION_MAX = 120
export const VIDEO_TITLE_MAX = 80
export const IMAGE_MAX_BYTES = 5 * 1024 * 1024
export const GIF_MAX_BYTES = 10 * 1024 * 1024
export const VIDEO_MAX_BYTES = 100 * 1024 * 1024
export const IMAGE_ACCEPT = 'image/png,image/jpeg,image/webp,image/gif'
export const VIDEO_ACCEPT = 'video/mp4,video/webm'
export const PAGE_SIZE = 20
const RESERVED_SLUGS = new Set(['images', 'page', 'category', 'videos'])

export const VIDEO_PROVIDER_LABEL: Readonly<Record<VideoProvider, string>> = {
  bilibili: '哔哩哔哩',
  youtube: 'YouTube',
  tencent: '腾讯视频',
}

/** 上传前的大小检查（与后端一致：GIF ≤ 10 MB，其余图片 ≤ 5 MB）；通过时返回 null。 */
export function imageSizeError(file: File): string | null {
  const gif = file.type === 'image/gif'
  const limit = gif ? GIF_MAX_BYTES : IMAGE_MAX_BYTES
  return file.size > limit ? (gif ? 'GIF 不能超过 10 MB' : '图片不能超过 5 MB') : null
}
const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/

export const STATUS_OPTIONS: readonly { value: BlogArticleStatus; label: string }[] = [
  { value: 'draft', label: '草稿' },
  { value: 'published', label: '已发布' },
  { value: 'unpublished', label: '已下线' },
]

export function statusLabel(status: BlogArticleStatus): string {
  return STATUS_OPTIONS.find((item) => item.value === status)?.label ?? status
}

/** 状态标签：已发布用主色，其余用中性色（设计 §6.6）。 */
export function statusTone(status: BlogArticleStatus): TagTone {
  return status === 'published' ? 'primary' : 'neutral'
}

export interface ArticleForm {
  slug: string
  title: string
  summary: string
  seoTitle: string
  seoDescription: string
  coverImageUrl: string
  coverAlt: string
  bodyMarkdown: string
  /** 分类标识；空串表示未分类。 */
  categoryId: string
  authorName: string
  keywords: string[]
}

export const EMPTY_FORM: Readonly<ArticleForm> = {
  slug: '',
  title: '',
  summary: '',
  seoTitle: '',
  seoDescription: '',
  coverImageUrl: '',
  coverAlt: '',
  bodyMarkdown: '',
  categoryId: '',
  authorName: '',
  keywords: [],
}

export function formFromArticle(article: BlogArticle): ArticleForm {
  return {
    slug: article.slug,
    title: article.title,
    summary: article.summary,
    seoTitle: article.seoTitle ?? '',
    seoDescription: article.seoDescription ?? '',
    coverImageUrl: article.coverImageUrl ?? '',
    coverAlt: article.coverAlt ?? '',
    bodyMarkdown: article.bodyMarkdown,
    categoryId: article.categoryId ?? '',
    authorName: article.authorName ?? '',
    keywords: [...(article.keywords ?? [])],
  }
}

export function sameForm(a: ArticleForm, b: ArticleForm): boolean {
  return (Object.keys(EMPTY_FORM) as (keyof ArticleForm)[]).every((key) => {
    const left = a[key]
    const right = b[key]
    return Array.isArray(left) && Array.isArray(right)
      ? left.length === right.length && left.every((value, index) => value === right[index])
      : left === right
  })
}

/**
 * 解析输入框里的关键词（逗号、顿号、分号或换行分隔），与已有关键词合并：
 * 去空白、不区分大小写去重，超长的截断到上限。返回合并后的列表。
 */
export function addKeywords(current: readonly string[], input: string): string[] {
  const result = [...current]
  for (const raw of input.split(/[,，、;；\n]/)) {
    const word = raw
      .replace(/\p{Cc}/gu, '')
      .trim()
      .slice(0, KEYWORD_MAX)
    if (!word || result.some((item) => item.toLowerCase() === word.toLowerCase())) continue
    if (result.length >= KEYWORDS_MAX) break
    result.push(word)
  }
  return result
}

export function isValidSlug(slug: string): boolean {
  return (
    slug.length >= SLUG_MIN &&
    slug.length <= SLUG_MAX &&
    SLUG_PATTERN.test(slug) &&
    !RESERVED_SLUGS.has(slug)
  )
}

export type FormErrors = Partial<Record<keyof ArticleForm, string>>

/** 保存前校验；publishing 为真（或文章已发布）时摘要和正文也必填。 */
export function validateForm(form: ArticleForm, publishing = false): FormErrors {
  const errors: FormErrors = {}
  const slug = form.slug.trim()
  if (!slug) errors.slug = '请填写 slug'
  else if (!isValidSlug(slug))
    errors.slug = `只能用小写字母、数字和单个连字符，${SLUG_MIN}–${SLUG_MAX} 个字符，且不能是 images、page、category、videos`
  const title = form.title.trim()
  if (!title) errors.title = '请填写标题'
  else if (title.length > TITLE_MAX) errors.title = `标题不能超过 ${TITLE_MAX} 字`
  const summary = form.summary.trim()
  if (summary.length > SUMMARY_MAX) errors.summary = `摘要不能超过 ${SUMMARY_MAX} 字`
  else if (publishing && !summary) errors.summary = '发布前请填写摘要'
  if (form.seoTitle.trim().length > SEO_TITLE_MAX)
    errors.seoTitle = `SEO 标题不能超过 ${SEO_TITLE_MAX} 字`
  if (form.seoDescription.trim().length > SEO_DESCRIPTION_MAX)
    errors.seoDescription = `SEO 描述不能超过 ${SEO_DESCRIPTION_MAX} 字`
  if (form.bodyMarkdown.length > BODY_MAX) errors.bodyMarkdown = `正文不能超过 ${BODY_MAX} 字符`
  else if (publishing && !form.bodyMarkdown.trim()) errors.bodyMarkdown = '发布前请填写正文'
  if (form.coverAlt.trim().length > COVER_ALT_MAX)
    errors.coverAlt = `封面替代文字不能超过 ${COVER_ALT_MAX} 字`
  if (form.authorName.trim().length > AUTHOR_MAX)
    errors.authorName = `作者署名不能超过 ${AUTHOR_MAX} 字`
  if (
    form.keywords.length > KEYWORDS_MAX ||
    form.keywords.some((word) => word.length > KEYWORD_MAX)
  )
    errors.keywords = `关键词最多 ${KEYWORDS_MAX} 个，每个不超过 ${KEYWORD_MAX} 字`
  return errors
}

export function toRequest(form: ArticleForm, expectedUpdatedAt?: string): BlogArticleSaveRequest {
  const optional = (value: string) => value.trim() || null
  return {
    slug: form.slug.trim(),
    title: form.title.trim(),
    summary: form.summary.trim(),
    seoTitle: optional(form.seoTitle),
    seoDescription: optional(form.seoDescription),
    coverImageUrl: optional(form.coverImageUrl),
    // 没有封面时替代文字没有意义，一并清空。
    coverAlt: form.coverImageUrl.trim() ? optional(form.coverAlt) : null,
    bodyMarkdown: form.bodyMarkdown,
    expectedUpdatedAt: expectedUpdatedAt ?? null,
    keywords: form.keywords.map((word) => word.trim()).filter(Boolean),
    categoryId: form.categoryId || null,
    authorName: optional(form.authorName),
  }
}

/** 后端错误码 → 对应表单字段，便于就地显示。 */
export function fieldForError(code: string, message: string): keyof ArticleForm | null {
  if (code === 'BLOG_SLUG_TAKEN' || code === 'BLOG_SLUG_LOCKED') return 'slug'
  if (code === 'BLOG_CONTENT_UNSAFE' || code === 'BLOG_VIDEO_INVALID') return 'bodyMarkdown'
  if (code === 'BLOG_IMAGE_SOURCE_INVALID')
    return message.includes('封面') ? 'coverImageUrl' : 'bodyMarkdown'
  if (code === 'BLOG_CATEGORY_NOT_FOUND') return 'categoryId'
  if (code === 'BLOG_ARTICLE_INVALID') {
    if (message.includes('slug')) return 'slug'
    if (message.includes('封面替代')) return 'coverAlt'
    if (message.includes('作者')) return 'authorName'
    if (message.includes('关键词')) return 'keywords'
    if (message.includes('SEO 标题')) return 'seoTitle'
    if (message.includes('SEO 描述')) return 'seoDescription'
    if (message.includes('标题')) return 'title'
    if (message.includes('摘要')) return 'summary'
    if (message.includes('正文')) return 'bodyMarkdown'
  }
  return null
}

/** 从平台链接或编号识别视频（规则与后端 BlogVideoBlock 一致）；无法识别时返回 null。 */
export function parseVideoInput(
  input: string,
): { provider: VideoProvider; id: string; label: string } | null {
  const value = input.trim()
  const found = (provider: VideoProvider, id: string) => ({
    provider,
    id,
    label: VIDEO_PROVIDER_LABEL[provider],
  })
  const bilibili = /(?:^|\/video\/)(BV[A-Za-z0-9]{10})(?:[/?#]|$)/.exec(value)
  if (bilibili) return found('bilibili', bilibili[1]!)
  const youtube =
    /(?:youtube\.com\/(?:watch\?(?:.*&)?v=|embed\/|shorts\/|live\/)|youtu\.be\/)([A-Za-z0-9_-]{11})(?:[&?#/]|$)/.exec(
      value,
    )
  if (youtube) return found('youtube', youtube[1]!)
  const tencent =
    /v\.qq\.com\/(?:x\/page\/|x\/cover\/[^/]+\/)([a-z0-9]{11})\.html/.exec(value) ??
    /[?&]vid=([a-z0-9]{11})(?:&|$)/.exec(value)
  if (tencent) return found('tencent', tencent[1]!)
  // 纯编号：全小写字母数字的 11 位视作腾讯视频，含大写或 - _ 的视作 YouTube。
  if (/^[a-z0-9]{11}$/.test(value)) return found('tencent', value)
  if (/^[A-Za-z0-9_-]{11}$/.test(value)) return found('youtube', value)
  return null
}
