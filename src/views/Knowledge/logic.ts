// 品牌知识库（维度列表）的纯函数：列表规范化与计数、?dimension= 解析、剩余额度、
// 表单校验与脏检查、权限、来源标记、错误码文案。组件与 composable 只做编排。
import type { LocationQuery, LocationQueryRaw } from 'vue-router'
import type {
  BrandKnowledgeDimension,
  BrandKnowledgeItem,
  BrandKnowledgeItemList,
  BrandKnowledgeItemWrite,
} from '@/api/knowledgeItems'
import { safeHttpUrl } from '@/utils/answer'
import { ApiError, errorMessage } from '@/utils/request'
import { DIMENSION_KEYS, dimensionMeta, isDimension } from './dimensions'

// ---------- 限额 ----------

/** 与后端 BrandKnowledgeRules 一致；列表响应的 `limit` 优先，缺失时才用这里的默认值。 */
export const ITEM_LIMIT_DEFAULT = 50
export const TITLE_MAX_LENGTH = 100
export const CONTENT_MAX_LENGTH = 2000
/** 「从品牌资料导入」预填的标题（PRD D11）。 */
export const BRAND_INTRO_IMPORT_TITLE = '品牌定位与介绍'

// ---------- 列表 ----------

export type DimensionCounts = Record<BrandKnowledgeDimension, number>

export interface KnowledgeBoardData {
  items: BrandKnowledgeItem[]
  counts: DimensionCounts
  total: number
  limit: number
}

/** int32 可能以字符串到达（OpenAPI 的 number | string）；无效值视为 0。 */
export function toInt(value: unknown, fallback = 0): number {
  const number = typeof value === 'string' && value.trim() ? Number(value) : value
  return typeof number === 'number' && Number.isFinite(number) ? Math.trunc(number) : fallback
}

export function emptyCounts(): DimensionCounts {
  return Object.fromEntries(DIMENSION_KEYS.map((key) => [key, 0])) as DimensionCounts
}

/** 维度固定顺序，同维度按创建时间正序（与后端 ListAsync 一致）。 */
export function compareItems(a: BrandKnowledgeItem, b: BrandKnowledgeItem): number {
  const order = dimensionMeta(a.dimension).order - dimensionMeta(b.dimension).order
  if (order) return order
  return a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : 0
}

/** 规范化列表响应：计数补齐 6 个维度、数字统一为 number、条目按固定顺序。 */
export function normalizeBoard(list: BrandKnowledgeItemList): KnowledgeBoardData {
  const counts = emptyCounts()
  for (const key of DIMENSION_KEYS) counts[key] = Math.max(0, toInt(list.counts?.[key]))
  return {
    items: [...(list.items ?? [])].sort(compareItems),
    counts,
    total: Math.max(0, toInt(list.total)),
    limit: Math.max(0, toInt(list.limit, ITEM_LIMIT_DEFAULT)),
  }
}

/**
 * 本地增删改后重算计数：页面一次取回全部条目（≤ 上限，不分页），计数可由条目推出；
 * 随后的静默刷新再以服务端为准。
 */
export function withItems(
  board: KnowledgeBoardData,
  items: BrandKnowledgeItem[],
): KnowledgeBoardData {
  const counts = emptyCounts()
  for (const item of items) if (isDimension(item.dimension)) counts[item.dimension] += 1
  return { ...board, items: [...items].sort(compareItems), counts, total: items.length }
}

export function upsertItem(
  board: KnowledgeBoardData,
  item: BrandKnowledgeItem,
): KnowledgeBoardData {
  const rest = board.items.filter((entry) => entry.itemId !== item.itemId)
  return withItems(board, [...rest, item])
}

export function removeItem(board: KnowledgeBoardData, itemId: string): KnowledgeBoardData {
  return withItems(
    board,
    board.items.filter((entry) => entry.itemId !== itemId),
  )
}

export function filterItems(
  items: readonly BrandKnowledgeItem[],
  dimension: BrandKnowledgeDimension | '',
): BrandKnowledgeItem[] {
  return dimension ? items.filter((item) => item.dimension === dimension) : [...items]
}

// ---------- ?dimension= ----------

export function dimensionFromQuery(
  query: LocationQuery | Record<string, unknown>,
): BrandKnowledgeDimension | '' {
  const raw = Array.isArray(query.dimension) ? query.dimension[0] : query.dimension
  const value = typeof raw === 'string' ? raw.trim() : ''
  return isDimension(value) ? value : ''
}

/** 写回筛选：「全部」删除该键；其他查询键原样保留。 */
export function dimensionToQuery(
  dimension: BrandKnowledgeDimension | '',
  query: LocationQuery,
): LocationQueryRaw {
  const next: LocationQueryRaw = { ...query }
  if (dimension) next.dimension = dimension
  else delete next.dimension
  return next
}

// ---------- 额度 ----------

export function remainingQuota(total: number, limit: number): number {
  return Math.max(0, limit - total)
}

export function quotaReached(total: number, limit: number): boolean {
  return remainingQuota(total, limit) <= 0
}

export function quotaHint(limit: number): string {
  return `每个品牌最多 ${limit} 条知识，已达上限；请删除或合并后再添加。`
}

// ---------- 权限 ----------

/** 写操作（新增、识别）：owner / admin / member 可，viewer 只读。 */
export function canWriteKnowledge(role: string | null | undefined): boolean {
  return role === 'owner' || role === 'admin' || role === 'member'
}

/** 编辑 / 删除某条知识：owner、admin 不限，member 仅自己创建的。 */
export function canManageItem(
  role: string | null | undefined,
  createdBy: string | null | undefined,
  userId: string | null | undefined,
): boolean {
  if (role === 'owner' || role === 'admin') return true
  return role === 'member' && !!userId && !!createdBy && createdBy === userId
}

// ---------- 表单 ----------

export interface KnowledgeItemForm {
  dimension: BrandKnowledgeDimension | ''
  title: string
  content: string
}

export interface KnowledgeItemFormErrors {
  dimension: string
  title: string
  content: string
}

/** 按 Unicode 码点计数，与后端 `EnumerateRunes().Count()` 一致（emoji 记 1 字）。 */
export function characterCount(text: string | null | undefined): number {
  return text ? Array.from(text).length : 0
}

/** 与后端 NormalizeTitle 一致：Trim 并折叠连续空白。 */
export function normalizeTitle(title: string): string {
  return title.replace(/\s+/g, ' ').trim()
}

/** 与后端 NormalizeContent 一致：统一换行并 Trim。 */
export function normalizeContent(content: string): string {
  return content.replace(/\r\n?/g, '\n').trim()
}

export function emptyItemForm(dimension: BrandKnowledgeDimension | '' = ''): KnowledgeItemForm {
  return { dimension, title: '', content: '' }
}

export function itemFormFrom(item: BrandKnowledgeItem): KnowledgeItemForm {
  return {
    dimension: isDimension(item.dimension) ? item.dimension : '',
    title: item.title,
    content: item.content,
  }
}

export function validateItemForm(form: KnowledgeItemForm): KnowledgeItemFormErrors {
  const title = characterCount(normalizeTitle(form.title))
  const content = characterCount(normalizeContent(form.content))
  return {
    dimension: isDimension(form.dimension) ? '' : '请选择维度',
    title: !title
      ? '请填写标题'
      : title > TITLE_MAX_LENGTH
        ? `标题最多 ${TITLE_MAX_LENGTH} 字`
        : '',
    content: !content
      ? '请填写内容'
      : content > CONTENT_MAX_LENGTH
        ? `内容最多 ${CONTENT_MAX_LENGTH} 字`
        : '',
  }
}

export function itemFormValid(form: KnowledgeItemForm): boolean {
  const errors = validateItemForm(form)
  return !errors.dimension && !errors.title && !errors.content
}

/** 脏检查按规范化后的值比较：只改首尾空白不算修改（后端也不会升版本）。 */
export function sameItemForm(a: KnowledgeItemForm, b: KnowledgeItemForm): boolean {
  return (
    a.dimension === b.dimension &&
    normalizeTitle(a.title) === normalizeTitle(b.title) &&
    normalizeContent(a.content) === normalizeContent(b.content)
  )
}

/** 调用方须先确认 itemFormValid。 */
export function toItemWrite(form: KnowledgeItemForm): BrandKnowledgeItemWrite {
  return {
    dimension: form.dimension as BrandKnowledgeDimension,
    title: normalizeTitle(form.title),
    content: normalizeContent(form.content),
  }
}

/** 「从品牌资料导入」：品牌介绍维度 + 固定标题 + 当前品牌描述（截到内容上限）。 */
export function brandIntroImportForm(description: string | null | undefined): KnowledgeItemForm {
  const text = normalizeContent(description ?? '')
  return {
    dimension: 'brand_intro',
    title: BRAND_INTRO_IMPORT_TITLE,
    content: Array.from(text).slice(0, CONTENT_MAX_LENGTH).join(''),
  }
}

// ---------- 来源与同步状态 ----------

export interface ItemSourceMarker {
  label: string
  /** 仅放行 http(s) 地址；无网址或不安全时为 null。 */
  url: string | null
}

/** 手动填写不显示标记；网址识别与产品迁移显示标记，悬停可见网址。 */
export function itemSourceMarker(
  item: Pick<BrandKnowledgeItem, 'sourceKind' | 'sourceUrl'>,
): ItemSourceMarker | null {
  if (item.sourceKind === 'url') return { label: '网址识别', url: safeHttpUrl(item.sourceUrl) }
  if (item.sourceKind === 'migrated')
    return { label: '由产品信息迁移', url: safeHttpUrl(item.sourceUrl) }
  return null
}

/** 同步失败 5 次后不再自动重试，编辑或删除会重置（阶段 B）。 */
export function itemSyncFailed(item: Pick<BrandKnowledgeItem, 'syncStatus'>): boolean {
  return item.syncStatus === 'failed'
}

export const SYNC_FAILED_TEXT = '未能进入知识库，编辑后会重试'

// ---------- 错误码 ----------

export const KNOWLEDGE_ITEM_ERROR_TEXT: Readonly<Record<string, string>> = Object.freeze({
  KNOWLEDGE_ITEM_NOT_FOUND: '该知识不存在或已被删除，列表已刷新',
  KNOWLEDGE_ITEM_VALIDATION: '请检查维度、标题（1–100 字）和内容（1–2000 字）后再保存',
  KNOWLEDGE_ITEM_TITLE_CONFLICT: '同一维度下已存在同名知识，请修改标题后再保存',
  KNOWLEDGE_ITEM_LIMIT: '已达到每个品牌的知识条数上限，请删除或合并后再添加',
  KNOWLEDGE_ITEM_STALE: '该知识已被他人修改，已刷新为最新内容，请重新编辑',
  KNOWLEDGE_ITEM_SYNC_FAILED: '知识库同步暂时失败，将自动重试',
  KNOWLEDGE_EXTRACT_NOT_FOUND: '识别任务不存在或已结束，请重新识别',
  KNOWLEDGE_EXTRACT_IN_PROGRESS: '当前品牌已有网址识别任务在进行，请先处理完再发起',
  KNOWLEDGE_EXTRACT_NOT_READY: '识别任务尚未完成或结果已处理，请刷新后重试',
  KNOWLEDGE_EXTRACT_EXPIRED: '识别结果已超过 24 小时，已失效，请重新识别',
  KNOWLEDGE_EXTRACT_STATE_CONFLICT: '识别任务当前状态不允许该操作，请刷新后重试',
  KNOWLEDGE_EXTRACT_RATE_LIMITED:
    '今日网址识别次数已用完（每个团队每天 50 次，与产品识别共用），请明天再试',
  KNOWLEDGE_EXTRACT_NOT_CONFIGURED: '识别服务未配置或暂不可用，请联系管理员',
  KNOWLEDGE_LINK_UNREADABLE: '网址无法读取或被拦截，请确认是可公开访问的 http(s) 网页',
  KNOWLEDGE_EXTRACT_SOURCE_TOO_SHORT: '网页正文过少，无法识别出知识，请换一个内容更完整的页面',
  KNOWLEDGE_EXTRACT_INVALID_OUTPUT: '模型返回的结果无效，请重试',
  KNOWLEDGE_EXTRACT_RETRYABLE: '识别服务暂时不可用，请稍后重试',
  KNOWLEDGE_EXTRACT_TIMEOUT: '识别超时，请稍后重试',
  KNOWLEDGE_EXTRACT_FAILED: '识别失败，请稍后重试或手动添加',
  CONTENT_FORBIDDEN: '当前角色没有权限执行该操作；成员只能编辑或删除自己创建的知识',
})

/** 后端消息比通用文案更具体（含冲突的维度与标题、具体的长度限制），存在时优先使用。 */
const PREFER_SERVER_MESSAGE = new Set([
  'KNOWLEDGE_ITEM_TITLE_CONFLICT',
  'KNOWLEDGE_ITEM_VALIDATION',
])

export function errorCodeOf(error: unknown): string {
  return error instanceof ApiError ? error.code : ''
}

/** 错误（或错误码字符串）→ 中文文案；未映射的码使用后端消息。 */
export function knowledgeItemErrorText(error: unknown): string {
  if (typeof error === 'string') return KNOWLEDGE_ITEM_ERROR_TEXT[error] ?? error
  const code = errorCodeOf(error)
  if (code && PREFER_SERVER_MESSAGE.has(code) && error instanceof ApiError && error.message)
    return error.message
  return (code && KNOWLEDGE_ITEM_ERROR_TEXT[code]) || errorMessage(error)
}

/** 这些错误说明本地列表已过时：提示后刷新列表。 */
export function needsBoardRefresh(error: unknown): boolean {
  const code = errorCodeOf(error)
  return (
    code === 'KNOWLEDGE_ITEM_STALE' ||
    code === 'KNOWLEDGE_ITEM_NOT_FOUND' ||
    code === 'KNOWLEDGE_ITEM_LIMIT'
  )
}
