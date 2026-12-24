// 官网文章（/admin/blog-articles 与 /public/blog-articles）的进程内夹具，供本地冒烟预览；BLOG_FIXTURE=1 时启用。
// 规则按后端 BlogStore 简化：已发布文章的 slug 锁定、只有草稿可删、发布后才出现在公开接口。不连接业务库。
import { randomUUID } from 'node:crypto'

const admin = '/admin/blog-articles'
const articles = new Map()
const result = (status, body) => ({ status, body })
const error = (status, code, message) => result(status, { error: { code, message } })
const now = () => new Date().toISOString()
const view = (article) => ({ ...article, slugLocked: article.publishedAt !== null })
const listItem = ({
  bodyMarkdown,
  seoTitle,
  seoDescription,
  createdAt,
  keywords,
  coverAlt,
  authorName,
  ...item
}) => item
const categories = [
  {
    id: '11111111-1111-4111-8111-111111111111',
    slug: 'geo-basics',
    name: 'GEO 入门',
    isVisible: true,
  },
  {
    id: '22222222-2222-4222-8222-222222222222',
    slug: 'case-studies',
    name: '案例',
    isVisible: false,
  },
].map((item, index) => ({
  ...item,
  description: '',
  seoTitle: null,
  slugLocked: false,
  sortOrder: index,
  articleCount: 0,
  publishedCount: 0,
  createdAt: now(),
  updatedAt: now(),
}))
// 上传的图片只存在进程内存里，/blog/images/{id}.{ext} 原样返回。
const images = new Map()
export const IMAGE_TYPES = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
  'image/gif': 'gif',
}

/** 取 multipart 里 name="file" 的部分；只处理单个文件。 */
export function filePart(body) {
  const boundary = /boundary=(?:"([^"]+)"|([^;]+))/.exec(body.contentType ?? '')
  if (!body.multipart || !boundary) return null
  const delimiter = Buffer.from(`--${boundary[1] ?? boundary[2]}`)
  const buffer = body.multipart
  let start = buffer.indexOf(delimiter)
  while (start !== -1) {
    const next = buffer.indexOf(delimiter, start + delimiter.length)
    if (next === -1) break
    const part = buffer.subarray(start + delimiter.length + 2, next - 2)
    const split = part.indexOf('\r\n\r\n')
    const head = part.subarray(0, split).toString()
    if (/name="file"/.test(head))
      return {
        data: part.subarray(split + 4),
        type: /content-type:\s*([^\r\n]+)/i.exec(head)?.[1]?.trim() ?? '',
      }
    start = next
  }
  return null
}

function seed(slug, title, status, daysAgo, category = null) {
  const at = new Date(Date.now() - daysAgo * 86400000).toISOString()
  const id = randomUUID()
  articles.set(id, {
    id,
    slug,
    title,
    summary: `${title}：本地预览用的摘要。`,
    seoTitle: null,
    seoDescription: null,
    coverImageUrl: null,
    bodyMarkdown: `## ${title}\n\n本地预览用的正文。\n\n- 第一点\n- 第二点\n\n| 项 | 说明 |\n| - | - |\n| GEO | 生成式引擎优化 |`,
    status,
    categoryId: category?.id ?? null,
    categoryName: category?.name ?? null,
    publishedAt: status === 'draft' ? null : at,
    createdAt: at,
    updatedAt: at,
  })
}
seed('what-is-geo', '什么是 GEO：让品牌出现在 AI 回答里', 'published', 3, categories[0])
seed('geo-vs-seo', 'GEO 与 SEO 有什么不同', 'published', 6)
seed('draft-only', '写到一半的草稿', 'draft', 1, categories[1])
seed('offline-post', '已下线的旧文章', 'unpublished', 20)

function save(article, body) {
  if (body.expectedUpdatedAt && body.expectedUpdatedAt !== article.updatedAt)
    return error(409, 'BLOG_ARTICLE_CONFLICT', '文章已被其他人修改，请刷新后再保存。')
  if (article.publishedAt && body.slug !== article.slug)
    return error(409, 'BLOG_SLUG_LOCKED', '文章发布后 slug 不能修改。')
  if ([...articles.values()].some((item) => item.id !== article.id && item.slug === body.slug))
    return error(409, 'BLOG_SLUG_TAKEN', '这个 slug 已被其他文章使用。')
  Object.assign(article, {
    slug: body.slug,
    title: body.title,
    summary: body.summary ?? '',
    seoTitle: body.seoTitle ?? null,
    seoDescription: body.seoDescription ?? null,
    coverImageUrl: body.coverImageUrl ?? null,
    coverAlt: body.coverImageUrl ? (body.coverAlt ?? null) : null,
    bodyMarkdown: body.bodyMarkdown ?? '',
    keywords: body.keywords ?? [],
    categoryId: body.categoryId ?? null,
    categoryName: categories.find((item) => item.id === body.categoryId)?.name ?? null,
    authorName: body.authorName ?? null,
    updatedAt: now(),
  })
  return result(200, view(article))
}

const categoryAdmin = '/admin/blog-categories'
const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
const RESERVED = new Set(['images', 'page', 'category', 'videos'])

/** 分类视图：文章数按当前文章实时统计（与后端一致），有已发布文章时 slug 锁定。 */
function categoryView(category) {
  const used = [...articles.values()].filter((item) => item.categoryId === category.id)
  const publishedCount = used.filter((item) => item.status === 'published').length
  return { ...category, articleCount: used.length, publishedCount, slugLocked: publishedCount > 0 }
}

function sortedCategories() {
  return categories
    .map(categoryView)
    .sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name, 'zh-CN'))
}

function saveCategory(category, body) {
  const slug = String(body.slug ?? '').trim()
  const name = String(body.name ?? '').trim()
  const description = String(body.description ?? '').trim()
  const seoTitle = String(body.seoTitle ?? '').trim() || null
  if (slug.length < 3 || slug.length > 80 || !SLUG.test(slug) || RESERVED.has(slug))
    return error(400, 'BLOG_ARTICLE_INVALID', '分类 slug 格式或长度不合法，或使用了保留词。')
  if (!name || name.length > 30)
    return error(400, 'BLOG_ARTICLE_INVALID', '分类名称不能为空且不能超过 30 字。')
  if (description.length > 160)
    return error(400, 'BLOG_ARTICLE_INVALID', '分类简介不能超过 160 字。')
  if (seoTitle && seoTitle.length > 80)
    return error(400, 'BLOG_ARTICLE_INVALID', '分类 SEO 标题不能超过 80 字。')
  if (category.id) {
    const current = categoryView(category)
    if (body.expectedUpdatedAt && body.expectedUpdatedAt !== category.updatedAt)
      return error(409, 'BLOG_CATEGORY_CONFLICT', '分类已被修改，请刷新后重试。')
    if (current.slugLocked && slug !== category.slug)
      return error(409, 'BLOG_CATEGORY_SLUG_LOCKED', '分类内已有已发布文章，不能修改 slug。')
  }
  const others = categories.filter((item) => item.id !== category.id)
  if (others.some((item) => item.name === name))
    return error(409, 'BLOG_CATEGORY_NAME_TAKEN', '分类名称已被使用。')
  if (others.some((item) => item.slug === slug))
    return error(409, 'BLOG_CATEGORY_SLUG_TAKEN', '分类 slug 已被使用。')
  Object.assign(category, {
    slug,
    name,
    description,
    seoTitle,
    sortOrder: Number(body.sortOrder) || 0,
    isVisible: body.isVisible !== false,
    updatedAt: now(),
  })
  for (const article of articles.values())
    if (article.categoryId === category.id) article.categoryName = name
  return null
}

function handleCategory(method, rest, body) {
  if (rest === '' && method === 'GET') return result(200, sortedCategories())
  if (rest === '' && method === 'POST') {
    const category = { createdAt: now() }
    const failed = saveCategory(category, body)
    if (failed) return failed
    category.id = randomUUID()
    categories.push(category)
    return result(201, categoryView(category))
  }
  const category = categories.find((item) => item.id === rest.slice(1))
  if (!category) return error(404, 'BLOG_CATEGORY_NOT_FOUND', '分类不存在。')
  if (method === 'PUT') return saveCategory(category, body) ?? result(200, categoryView(category))
  if (method === 'DELETE') {
    if (categoryView(category).articleCount)
      return error(409, 'BLOG_CATEGORY_IN_USE', '分类已有文章引用，可隐藏该分类。')
    categories.splice(categories.indexOf(category), 1)
    return result(204, null)
  }
  return null
}

/** 返回 null 表示不归本夹具处理。authed 为已登录且是系统管理员。 */
export function handleBlog(method, path, url, body, authed) {
  if (method === 'GET' && path === '/public/blog-articles') {
    const limit = Math.min(Math.max(Number(url.searchParams.get('limit')) || 3, 1), 12)
    const items = [...articles.values()]
      .filter((item) => item.status === 'published')
      .sort((a, b) => b.publishedAt.localeCompare(a.publishedAt))
      .slice(0, limit)
      .map(({ slug, title, summary, coverImageUrl, publishedAt }) => ({
        slug,
        title,
        summary,
        coverImageUrl,
        publishedAt,
      }))
    return result(200, { items })
  }
  const image = /^\/blog\/images\/([0-9a-f]{32})\.\w+$/.exec(path)
  if (image && method === 'GET') {
    const stored = images.get(image[1])
    return stored
      ? { status: 200, body: stored.data, headers: { 'Content-Type': stored.type }, raw: true }
      : { status: 404, body: '', headers: { 'Content-Type': 'text/plain' }, raw: true }
  }
  if (path.startsWith(categoryAdmin)) {
    if (!authed) return error(403, 'SYSTEM_ADMIN_REQUIRED', '需要系统管理员权限。')
    return handleCategory(method, path.slice(categoryAdmin.length), body)
  }
  if (!path.startsWith(admin)) return null
  if (!authed) return error(403, 'SYSTEM_ADMIN_REQUIRED', '需要系统管理员权限。')
  const rest = path.slice(admin.length)
  if (rest === '' && method === 'GET') {
    const status = url.searchParams.get('status')
    const items = [...articles.values()]
      .filter((item) => !status || item.status === status)
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      .map(listItem)
    return result(200, { items, nextCursor: null })
  }
  if (rest === '' && method === 'POST') {
    const id = randomUUID()
    const article = { id, status: 'draft', publishedAt: null, createdAt: now(), updatedAt: now() }
    const saved = save(article, body)
    if (saved.status === 200) articles.set(id, article)
    return saved.status === 200 ? result(201, view(article)) : saved
  }
  if (rest === '/images' && method === 'POST') {
    const file = filePart(body)
    const extension = file && IMAGE_TYPES[file.type]
    if (!extension)
      return error(415, 'BLOG_IMAGE_TYPE_UNSUPPORTED', '只支持 PNG、JPEG、WebP 或 GIF。')
    const imageId = randomUUID().replaceAll('-', '')
    images.set(imageId, file)
    const url = `/blog/images/${imageId}.${extension}`
    return result(201, {
      imageId,
      url,
      contentType: file.type,
      byteSize: file.data.length,
      width: null,
      height: null,
    })
  }
  if (rest === '/videos') return error(503, 'BLOG_FIXTURE_NO_UPLOAD', '本地夹具不支持上传视频。')
  const match = /^\/([0-9a-f-]{36})(\/publish|\/unpublish)?$/.exec(rest)
  const article = match && articles.get(match[1])
  if (!article) return error(404, 'BLOG_ARTICLE_NOT_FOUND', '文章不存在。')
  if (!match[2] && method === 'GET') return result(200, view(article))
  if (!match[2] && method === 'PUT') return save(article, body)
  if (!match[2] && method === 'DELETE') {
    if (article.status !== 'draft')
      return error(409, 'BLOG_ARTICLE_INVALID_STATE', '只有草稿可以删除。')
    articles.delete(article.id)
    return result(204, null)
  }
  if (match[2] === '/publish' && method === 'POST') {
    article.status = 'published'
    article.publishedAt ??= now()
    article.updatedAt = now()
    return result(200, view(article))
  }
  if (match[2] === '/unpublish' && method === 'POST') {
    if (article.status === 'draft')
      return error(409, 'BLOG_ARTICLE_INVALID_STATE', '草稿不能下线。')
    article.status = 'unpublished'
    article.updatedAt = now()
    return result(200, view(article))
  }
  return null
}
