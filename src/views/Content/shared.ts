// 文章列表与详情共用的展示规则。阶段由后端派生（ArticleView.stage），这里只做文案与样式映射；
// fallbackStage 仅用于尚未返回 stage 的旧 API 进程，结果需配合「API 未更新」提示展示。
import type { Article, ArticleStage } from '@/api/content'

export const STAGE_ORDER: ArticleStage[] = [
  'generating',
  'pending_publish',
  'publishing',
  'tracking',
  'generation_failed',
  'archived',
]

export const STAGE_META: Record<ArticleStage, { label: string; badgeClass: string }> = {
  generating: { label: '生成中', badgeClass: 'bg-orange-500 text-white' },
  generation_failed: { label: '生成失败', badgeClass: 'bg-rose-50 text-rose-700 ring-1 ring-rose-200' },
  pending_publish: { label: '待发布', badgeClass: 'bg-muted text-foreground/80 ring-1 ring-border' },
  publishing: { label: '发布中', badgeClass: 'bg-amber-50 text-amber-700 ring-1 ring-amber-200' },
  tracking: { label: '已追踪', badgeClass: 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200' },
  archived: { label: '已归档', badgeClass: 'bg-muted text-muted-foreground ring-1 ring-border' },
}

export function stageLabel(stage: ArticleStage | null | undefined): string {
  return stage ? (STAGE_META[stage]?.label ?? stage) : '—'
}

/**
 * 来源徽标：平台生成 / AI 引用发现（大模型回答引用品牌域名链接后自动建文）/
 * 官网文章（已发布导入且链接属于品牌自有域名）/ 第三方文章。旧 API 没有新来源值时按导入处理。
 */
export function sourceLabel(article: Pick<Article, 'sourceKind' | 'ownedPublication'>): string {
  if (article.sourceKind === 'ai_generated') return '平台生成'
  if (article.sourceKind === 'citation_discovered') return 'AI 引用发现'
  return article.ownedPublication ? '官网文章' : '第三方文章'
}

/** 自动发现文章的来源说明：「由 {模型} 回答引用发现 · {日期}」；非发现文章或旧 API 返回空串。 */
export function discoveryLabel(
  article: Pick<Article, 'discovery'>,
  formatDate: (value: string) => string,
  modelName: (engine: string) => string,
): string {
  const discovery = article.discovery
  if (!discovery) return ''
  return `由 ${modelName(discovery.engine)} 回答引用发现 · ${formatDate(discovery.discoveredAt)}`
}

/** 发现文章标题仍是链接本身（页面标题未读到）时提示可在详情修改。 */
export function isPlaceholderTitle(article: Pick<Article, 'sourceKind' | 'title'>): boolean {
  return article.sourceKind === 'citation_discovered' && /^https?:\/\//i.test(article.title.trim())
}

/** 首期支持的文章语言（后端编辑、生成与列表筛选同口径）；列表筛选与详情共用这一张表。 */
export type ContentLanguage = 'zh-CN' | 'en-US'
const LANGUAGES: Record<ContentLanguage, string> = { 'zh-CN': '简体中文', 'en-US': 'English' }
export const LANGUAGE_OPTIONS: { value: ContentLanguage; label: string }[] = (
  Object.keys(LANGUAGES) as ContentLanguage[]
).map((value) => ({ value, label: LANGUAGES[value] }))
export function languageLabel(language: string | null | undefined): string {
  if (!language || language === 'und') return '未知语言'
  return LANGUAGES[language as ContentLanguage] ?? language
}

/** 相对时间：刚刚 / N 分钟前 / N 小时前 / N 天前（30 天内），更早显示日期。 */
export function relativeTime(value: string | null | undefined, now = Date.now()): string {
  if (!value) return '—'
  const time = Date.parse(value)
  if (!Number.isFinite(time)) return '—'
  const minutes = Math.floor(Math.max(0, now - time) / 60000)
  if (minutes < 1) return '刚刚'
  if (minutes < 60) return `${minutes} 分钟前`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `${hours} 小时前`
  const days = Math.floor(hours / 24)
  if (days <= 30) return `${days} 天前`
  return new Intl.DateTimeFormat('sv-SE').format(new Date(time))
}

/** 排队超过该时长仍未开始（通常是 Worker 未运行），列表显示「等待超时」并允许取消释放积分。 */
export const GENERATION_WAIT_LIMIT_MS = 15 * 60 * 1000

export function isQueuedTooLong(article: Pick<Article, 'generation'>, now = Date.now()): boolean {
  const generation = article.generation
  if (!generation || generation.status !== 'pending') return false
  const queuedAt = Date.parse(generation.queuedAt)
  return Number.isFinite(queuedAt) && now - queuedAt > GENERATION_WAIT_LIMIT_MS
}

/** 旧 API 进程没有 stage 字段时的近似阶段（无法识别生成中/失败，只区分有无链接与追踪）。 */
export function fallbackStage(
  article: Pick<Article, 'status' | 'currentVersionNo' | 'publicationLinkCount' | 'monitorStatus'>,
): ArticleStage {
  if (article.status === 'archived') return 'archived'
  if (!article.publicationLinkCount) return 'pending_publish'
  return article.monitorStatus === 'active' ? 'tracking' : 'publishing'
}

/** 后端返回的阶段；缺失时回退并由调用方标记 legacy。 */
export function articleStage(article: Article): { stage: ArticleStage; legacy: boolean } {
  return article.stage
    ? { stage: article.stage, legacy: false }
    : { stage: fallbackStage(article), legacy: true }
}

/** 每篇生成的固定积分（服务端常量）；只用于「已预占 / 已释放」说明，费用确认区只展示预览接口返回的值。 */
export const ARTICLE_UNIT_CREDITS = 100

/** 没有成员列表接口：本人显示「我」，其他人显示 ID 前 8 位（列表行与详情徽标同口径）。 */
export function creatorLabel(createdBy: string | null | undefined, userId?: string | null): string {
  if (!createdBy) return '—'
  if (userId && createdBy === userId) return '我'
  return createdBy.replace(/-/g, '').slice(0, 8)
}

/** 品牌标签名称上限：右栏标签管理与详情「添加标签」统一 1–30 字（后端允许 1–100）。 */
export const TAG_NAME_MAX_LENGTH = 30

/** 标签名校验：去首尾空白后 1–30 字；通过返回空串。 */
export function tagNameError(name: string): string {
  const value = name.trim()
  if (!value) return '请输入标签名称'
  if (value.length > TAG_NAME_MAX_LENGTH) return `标签名称不能超过 ${TAG_NAME_MAX_LENGTH} 字`
  return ''
}

/** 生成、导入、登记链接等写操作：viewer 不可（后端 RequireWriter 同口径）。 */
export function canWriteContent(role: string | null | undefined): boolean {
  return role === 'owner' || role === 'admin' || role === 'member'
}

/** 编辑某篇文章：owner/admin 全部，member 仅自己创建的。 */
export function canEditArticle(
  role: string | null | undefined,
  createdBy: string | null | undefined,
  userId: string | null | undefined,
): boolean {
  if (role === 'owner' || role === 'admin') return true
  return role === 'member' && !!userId && createdBy === userId
}

/** 共享标签改名、归档仅 owner/admin；member 只能新建和使用。 */
export function canManageTags(role: string | null | undefined): boolean {
  return role === 'owner' || role === 'admin'
}
