import type { Schema } from '@/types'
import { API_BASE_URL, ApiError, errorMessage } from '@/utils/request'

const unclassified = {
  value: 'unclassified',
  label: '未分类',
  short: '未分类',
  color: '#B4B9C2',
} as const

// Website type is independent of ownership. Keep unknown distinct from other.
// 固定顺序的类别色（已用 dataviz 校验：亮度带、色度、相邻色觉区分、对比度）；灰色仅给兜底类别。
export const websiteCategories = [
  { value: 'corporate', label: '企业/品牌官网', short: '品牌', color: '#C9277A' },
  { value: 'government_nonprofit', label: '政府/非营利组织', short: '政府/NGO', color: '#4F46E5' },
  { value: 'news_media', label: '新闻/媒体', short: '新闻/媒体', color: '#15803D' },
  { value: 'blog_personal', label: '博客/个人站点', short: '博客', color: '#D97706' },
  { value: 'community_forum', label: '社区/论坛', short: '社区', color: '#7C3AED' },
  { value: 'reference', label: '百科/参考', short: '百科', color: '#B91C1C' },
  { value: 'education', label: '教育', short: '教育', color: '#0891B2' },
  { value: 'video', label: '视频', short: '视频', color: '#A16207' },
  { value: 'social_media', label: '社交媒体', short: '社交媒体', color: '#2563EB' },
  { value: 'ecommerce', label: '电商/B2B 平台', short: '电商', color: '#C2410C' },
  { value: 'other', label: '其他', short: '其他', color: '#6B7280' },
  unclassified,
] as const
export type WebsiteCategory = (typeof websiteCategories)[number]['value']
export type CitationOwnership = 'owned' | 'non_owned' | 'unknown'
export { createCitationWindow } from './window'
export type { CitationWindow } from './window'

export function websiteCategory(value: string) {
  return websiteCategories.find((item) => item.value === value) ?? unclassified
}
export function websiteCategoryLabel(value: string): string {
  return websiteCategory(value).label
}
export function websiteCategoryColor(value: string): string {
  return websiteCategory(value).color
}

export function citationPercentage(ratio: Schema<'MetricRatio'> | undefined | null): string {
  if (!ratio || ratio.value == null || Number(ratio.denominator) <= 0) return '—'
  const value = Number(ratio.value)
  if (!Number.isFinite(value) || value < 0 || value > 1) return '—'
  if (value > 0 && value < 0.001) return '<0.1%'
  return `${(value * 100).toFixed(1)}%`
}

export function citationFailure(failure: unknown): string {
  if (failure instanceof ApiError) {
    if (failure.status === 401 || failure.status === 403)
      return '当前账号无法访问引用域名汇总，请确认登录状态和团队权限。'
    if (failure.code === 'ANALYSIS_VERSION_NOT_READY')
      return '引用分析尚未就绪，请等待分析发布后刷新。'
    if (failure.code === 'SNAPSHOT_EXPIRED') return '来源快照已过期，请整体刷新引用域名汇总。'
    if (['SNAPSHOT_REFRESH_REQUIRED', 'PROJECTION_VERSION_UNSUPPORTED'].includes(failure.code))
      return '分析或规则版本已变化，请整体刷新引用域名汇总。'
    if (failure.status === 404)
      return '引用域名汇总暂不可用：当前品牌不可访问，或服务尚未提供此能力。'
  }
  return errorMessage(failure)
}

export function citationNeedsRefresh(failure: unknown): boolean {
  return (
    failure instanceof ApiError &&
    [
      'SNAPSHOT_EXPIRED',
      'SNAPSHOT_REFRESH_REQUIRED',
      'SNAPSHOT_INVALID',
      'SNAPSHOT_REQUIRED',
      'PROJECTION_VERSION_UNSUPPORTED',
      'INVALID_CURSOR',
    ].includes(failure.code)
  )
}

const PLAIN_HOST = /^[a-z0-9.-]+$/i
const CANONICAL_HOST = /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/
/**
 * 来自 URL query 的被引域名：去空白、转小写后必须是规范化 ASCII 主机（与域名榜 domain 相同形态），
 * 否则返回空串（视为没有筛选），避免把任意文本发给后端。
 */
export function canonicalHostInput(value: unknown): string {
  const raw = Array.isArray(value) ? value[0] : value
  if (typeof raw !== 'string') return ''
  const host = raw.trim().toLowerCase()
  return host.length <= 253 && CANONICAL_HOST.test(host) ? host : ''
}
/** 规范化 ASCII 主机才拼接站点地址；其他值（含异常输入）不生成链接。 */
export function citationSiteUrl(domain: string): string | null {
  return PLAIN_HOST.test(domain) ? `https://${domain}/` : null
}
/**
 * 站点图标地址：走本站 `GET /site-icons/{domain}`（后端抓取并缓存，同源带会话 Cookie），
 * 浏览器不直连第三方站点。不可拼接时返回 null，由调用方回退为首字母。
 */
export function citationFaviconUrl(domain: string): string | null {
  // 纯点号（`.` / `..`）会被浏览器当作路径段解析到其他接口，直接回退首字母。
  if (!PLAIN_HOST.test(domain) || /^\.+$/.test(domain)) return null
  const base = API_BASE_URL.replace(/\/+$/, '')
  return `${base}/site-icons/${encodeURIComponent(domain.toLowerCase())}`
}

/** 站点首字母：去掉 `www.` 后的第一个字母或数字，没有则为 `#`。 */
export function siteInitial(domain: string): string {
  const first = domain.replace(/^www\./i, '').match(/[a-z0-9]/i)?.[0]
  return first ? first.toUpperCase() : '#'
}

/**
 * 首字母兜底的固定 8 色调色板（背景 + 文字，亮/暗主题各一组）。
 * 类名必须完整写出，Tailwind 才能扫描到。
 */
export const SITE_INITIAL_PALETTE = [
  'bg-lime-100 text-lime-800 dark:bg-lime-500/20 dark:text-lime-300',
  'bg-sky-100 text-sky-700 dark:bg-sky-500/20 dark:text-sky-300',
  'bg-emerald-100 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300',
  'bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300',
  'bg-rose-100 text-rose-700 dark:bg-rose-500/20 dark:text-rose-300',
  'bg-stone-200 text-stone-700 dark:bg-stone-500/20 dark:text-stone-300',
  'bg-teal-100 text-teal-700 dark:bg-teal-500/20 dark:text-teal-300',
  'bg-orange-100 text-orange-700 dark:bg-orange-500/20 dark:text-orange-300',
] as const

/** 按小写域名的 FNV-1a 哈希稳定选色：同一域名在各页面颜色一致。 */
export function siteInitialColor(domain: string): (typeof SITE_INITIAL_PALETTE)[number] {
  let hash = 0x811c9dc5
  for (const char of domain.trim().toLowerCase()) {
    hash ^= char.codePointAt(0) ?? 0
    hash = Math.imul(hash, 0x01000193)
  }
  return SITE_INITIAL_PALETTE[(hash >>> 0) % SITE_INITIAL_PALETTE.length]
}
/** 引用原文链接只允许 http(s)，避免把 javascript: 等协议渲染为可点击链接。 */
export function citationExternalUrl(url: string): string | null {
  return /^https?:\/\//i.test(url) ? url : null
}
