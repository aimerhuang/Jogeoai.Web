import request from '@/utils/request'
import type { CursorPage, CursorParams, Schema } from '@/types'

export type BlogArticleStatus = Schema<'BlogArticleStatus'>
export type BlogArticleListItem = Schema<'BlogArticleListItem'>
export type BlogArticle = Schema<'BlogArticleView'>
export type BlogArticleSaveRequest = Schema<'BlogArticleSaveRequest'>
export type BlogImageUpload = Schema<'BlogImageUploadResult'>
export type BlogVideoUpload = Schema<'BlogVideoUploadResult'>
export type BlogCategory = Schema<'BlogCategoryView'>
export type BlogCategorySaveRequest = Schema<'BlogCategorySaveRequest'>
export type BlogPublicArticle = Schema<'BlogPublicArticle'>
export type BlogPublicArticleList = Schema<'BlogPublicArticleList'>

export interface BlogArticleListParams extends CursorParams {
  status?: BlogArticleStatus
}

const basePath = '/admin/blog-articles'

/**
 * 官网文章管理（系统管理员）：非管理员 401 / 403（ADMIN_REQUIRED），未执行迁移 061 时 503 BLOG_SCHEMA_NOT_MIGRATED。
 * 已发布文章保存后即对外生效（/blog 页面缓存最长 5 分钟）。
 */
export const blogArticlesApi = {
  list: (params: BlogArticleListParams = {}, signal?: AbortSignal) =>
    request.get<CursorPage<BlogArticleListItem>>(basePath, { params, signal }),
  get: (id: string, signal?: AbortSignal) =>
    request.get<BlogArticle>(`${basePath}/${encodeURIComponent(id)}`, { signal }),
  /** 新建草稿；slug 已被使用时 409 BLOG_SLUG_TAKEN。 */
  create: (body: BlogArticleSaveRequest) => request.post<BlogArticle>(basePath, body),
  /** 保存（不改变状态）；发布过的文章改 slug 返回 400 BLOG_SLUG_LOCKED，版本过期 409 BLOG_ARTICLE_CONFLICT。 */
  update: (id: string, body: BlogArticleSaveRequest) =>
    request.put<BlogArticle>(`${basePath}/${encodeURIComponent(id)}`, body),
  publish: (id: string, expectedUpdatedAt?: string) =>
    request.post<BlogArticle>(`${basePath}/${encodeURIComponent(id)}/publish`, {
      expectedUpdatedAt,
    }),
  unpublish: (id: string, expectedUpdatedAt?: string) =>
    request.post<BlogArticle>(`${basePath}/${encodeURIComponent(id)}/unpublish`, {
      expectedUpdatedAt,
    }),
  /** 仅草稿可删；其他状态 409 BLOG_ARTICLE_INVALID_STATE。 */
  remove: (id: string) => request.delete<void>(`${basePath}/${encodeURIComponent(id)}`),
  /** 上传正文图片或封面（PNG / JPEG / WebP ≤ 5 MB，GIF ≤ 10 MB），返回 /blog/images/… 地址。 */
  uploadImage: (file: File) => {
    const form = new FormData()
    form.append('file', file)
    return request.post<BlogImageUpload>(`${basePath}/images`, form, { skipTenant: true })
  },
  /** 上传正文视频（MP4 / WebM ≤ 100 MB），宽高和时长可选；返回 /blog/videos/… 地址。大文件不设超时。 */
  uploadVideo: (
    file: File,
    meta: { width?: number; height?: number; durationSeconds?: number } = {},
  ) => {
    const form = new FormData()
    form.append('file', file)
    for (const [key, value] of Object.entries(meta)) if (value) form.append(key, String(value))
    return request.post<BlogVideoUpload>(`${basePath}/videos`, form, {
      skipTenant: true,
      timeout: 0,
    })
  },
}

/**
 * 文章分类（系统管理员，迁移 065）：列表包含隐藏分类与各分类的文章数。
 * slug、名称分别唯一（409 BLOG_CATEGORY_SLUG_TAKEN / BLOG_CATEGORY_NAME_TAKEN）；
 * 分类内有已发布文章时不能改 slug（409 BLOG_CATEGORY_SLUG_LOCKED）；有文章引用时不能删除（409 BLOG_CATEGORY_IN_USE）。
 */
const categoryPath = '/admin/blog-categories'
export const blogCategoriesApi = {
  list: (signal?: AbortSignal) => request.get<BlogCategory[]>(categoryPath, { signal }),
  create: (body: BlogCategorySaveRequest) => request.post<BlogCategory>(categoryPath, body),
  /** 完整替换；版本过期 409 BLOG_CATEGORY_CONFLICT。 */
  update: (id: string, body: BlogCategorySaveRequest) =>
    request.put<BlogCategory>(`${categoryPath}/${encodeURIComponent(id)}`, body),
  remove: (id: string) => request.delete<void>(`${categoryPath}/${encodeURIComponent(id)}`),
}

/** 首页「最新文章」：匿名接口，只返回已发布文章；没有文章或未迁移时为空列表。 */
export const publicBlogApi = {
  latest: (limit = 3, signal?: AbortSignal) =>
    request.get<BlogPublicArticleList>('/public/blog-articles', {
      params: { limit },
      signal,
      skipTenant: true,
      handleUnauthorized: false,
    }),
}
