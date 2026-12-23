import type { BlogCategory, BlogCategorySaveRequest } from '@/api/blogArticles'
import { SEO_TITLE_MAX, SLUG_MAX, SLUG_MIN, isValidSlug } from './logic'

/** 与后端 BlogCategoryStore.Validate 保持一致。 */
export const CATEGORY_NAME_MAX = 30
export const CATEGORY_DESCRIPTION_MAX = 160
export const CATEGORY_SEO_TITLE_MAX = SEO_TITLE_MAX
/** 排序值写入 int 列；界面限制在常用范围内。 */
export const SORT_ORDER_MIN = -9999
export const SORT_ORDER_MAX = 9999

export interface CategoryForm {
  slug: string
  name: string
  description: string
  seoTitle: string
  /** 输入框的原文，提交时转成整数。 */
  sortOrder: string
  isVisible: boolean
}

export type CategoryErrors = Partial<Record<keyof CategoryForm, string>>

/** 新分类默认排在已有分类之后（最大排序值 + 10）。 */
export function emptyCategoryForm(existing: readonly BlogCategory[] = []): CategoryForm {
  const last = existing.reduce((max, item) => Math.max(max, Number(item.sortOrder) || 0), 0)
  return {
    slug: '',
    name: '',
    description: '',
    seoTitle: '',
    sortOrder: String(existing.length ? Math.min(last + 10, SORT_ORDER_MAX) : 0),
    isVisible: true,
  }
}

export function categoryFormFrom(category: BlogCategory): CategoryForm {
  return {
    slug: category.slug,
    name: category.name,
    description: category.description,
    seoTitle: category.seoTitle ?? '',
    sortOrder: String(category.sortOrder),
    isVisible: category.isVisible,
  }
}

export function validateCategory(form: CategoryForm): CategoryErrors {
  const errors: CategoryErrors = {}
  const name = form.name.trim()
  if (!name) errors.name = '请填写分类名称'
  else if (name.length > CATEGORY_NAME_MAX) errors.name = `名称不能超过 ${CATEGORY_NAME_MAX} 字`
  const slug = form.slug.trim()
  if (!slug) errors.slug = '请填写分类地址'
  else if (!isValidSlug(slug))
    errors.slug = `只能用小写字母、数字和单个连字符，${SLUG_MIN}–${SLUG_MAX} 个字符，且不能是 images、page、category、videos`
  if (form.description.trim().length > CATEGORY_DESCRIPTION_MAX)
    errors.description = `简介不能超过 ${CATEGORY_DESCRIPTION_MAX} 字`
  if (form.seoTitle.trim().length > CATEGORY_SEO_TITLE_MAX)
    errors.seoTitle = `SEO 标题不能超过 ${CATEGORY_SEO_TITLE_MAX} 字`
  const order = form.sortOrder.trim()
  if (!/^-?\d+$/.test(order) || Number(order) < SORT_ORDER_MIN || Number(order) > SORT_ORDER_MAX)
    errors.sortOrder = `请填写 ${SORT_ORDER_MIN} 到 ${SORT_ORDER_MAX} 之间的整数`
  return errors
}

export function toCategoryRequest(
  form: CategoryForm,
  expectedUpdatedAt?: string,
): BlogCategorySaveRequest {
  return {
    slug: form.slug.trim(),
    name: form.name.trim(),
    description: form.description.trim(),
    seoTitle: form.seoTitle.trim() || null,
    sortOrder: Number(form.sortOrder.trim()) || 0,
    isVisible: form.isVisible,
    expectedUpdatedAt: expectedUpdatedAt ?? null,
  }
}

/** 列表里切换显示状态时，按当前数据完整回传（PUT 是完整替换）。 */
export function visibilityRequest(
  category: BlogCategory,
  isVisible: boolean,
): BlogCategorySaveRequest {
  return { ...toCategoryRequest(categoryFormFrom(category), category.updatedAt), isVisible }
}

/** 后端错误码 → 表单字段。 */
export function categoryFieldForError(code: string, message: string): keyof CategoryForm | null {
  if (code === 'BLOG_CATEGORY_SLUG_TAKEN' || code === 'BLOG_CATEGORY_SLUG_LOCKED') return 'slug'
  if (code === 'BLOG_CATEGORY_NAME_TAKEN') return 'name'
  if (code === 'BLOG_ARTICLE_INVALID') {
    if (message.includes('slug')) return 'slug'
    if (message.includes('SEO')) return 'seoTitle'
    if (message.includes('简介')) return 'description'
    if (message.includes('名称')) return 'name'
  }
  return null
}

/** 分类页是否对外可见：只有「显示」且有已发布文章的分类有分类页和导航入口，其余返回 404。 */
export function publicState(category: BlogCategory): {
  label: string
  tone: 'primary' | 'neutral'
} {
  if (!category.isVisible) return { label: '隐藏', tone: 'neutral' }
  return Number(category.publishedCount) > 0
    ? { label: '公开', tone: 'primary' }
    : { label: '暂无已发布文章', tone: 'neutral' }
}
