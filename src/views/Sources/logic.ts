// 信源清单的纯函数：标签页与筛选 ↔ URL ↔ 请求参数、排序切换、顶部统计、行展示与菜单、文本导入解析、预览状态与错误文案。
// 自有域名标签页的规则在 ./domainLogic.ts。
import type { LocationQuery, LocationQueryRaw } from 'vue-router'
import type {
  SourceImportConfirmResult,
  SourceImportPreview,
  SourceImportPreviewItem,
  SourceImportRow,
  SourceImportStatus,
  SourceItem,
  SourceListParams,
  SourceSort,
} from '@/api/sources'
import type { TagTone } from '@/components/common/tag'
import { safeHttpUrl } from '@/utils/answer'
import { formatDay, formatNumber } from '@/utils/format'
import { ApiError, errorMessage } from '@/utils/request'

export const PAGE_SIZE = 20
export const SEARCH_MAX_LENGTH = 200
export const SEARCH_DEBOUNCE_MS = 400
/** 单次导入上限（文本与 Excel 相同，design.md §6 Q3）。 */
export const IMPORT_ROW_LIMIT = 200
/** parse-excel 的文件大小上限（design.md §3.2）。 */
export const EXCEL_MAX_BYTES = 2 * 1024 * 1024

// ---------- 标签页 ----------

export type SourceTab = 'list' | 'domains'
export const DEFAULT_TAB: SourceTab = 'list'

export function tabFromQuery(query: LocationQuery | Record<string, unknown>): SourceTab {
  return queryString(query.tab) === 'domains' ? 'domains' : 'list'
}

// ---------- 筛选模型 ----------

/** 是否被引用分段；'' = 全部。 */
export type CitedFilter = '' | 'yes' | 'no'
/** 最近被引：0 = 不限日期。 */
export type LastCitedDays = 0 | 7 | 30 | 90
/** 域名归属；'' = 全部。 */
export type OwnershipFilter = '' | 'owned' | 'external'

export interface SourceFilters {
  /** 已去首尾空白、不超过 200 字；空串表示不搜索。 */
  q: string
  cited: CitedFilter
  /** 引用平台（引擎键，小写）；属于当前品牌的采集目标，换品牌时丢弃。 */
  engine: string
  lastCitedDays: LastCitedDays
  ownership: OwnershipFilter
  sort: SourceSort
}

export const DEFAULT_SORT: SourceSort = 'last_cited_desc'
export const DEFAULT_FILTERS: Readonly<SourceFilters> = Object.freeze({
  q: '',
  cited: '',
  engine: '',
  lastCitedDays: 0,
  ownership: '',
  sort: DEFAULT_SORT,
})

export type CountKey = 'all' | 'cited' | 'uncited'
export const CITED_SEGMENTS: { value: CitedFilter; label: string; countKey: CountKey }[] = [
  { value: '', label: '全部', countKey: 'all' },
  { value: 'yes', label: '已被引用', countKey: 'cited' },
  { value: 'no', label: '未被引用', countKey: 'uncited' },
]
export const LAST_CITED_OPTIONS: { value: '0' | '7' | '30' | '90'; label: string }[] = [
  { value: '0', label: '不限日期' },
  { value: '7', label: '近 7 天' },
  { value: '30', label: '近 30 天' },
  { value: '90', label: '近 90 天' },
]
export const OWNERSHIP_OPTIONS: { value: OwnershipFilter; label: string }[] = [
  { value: '', label: '全部域名' },
  { value: 'owned', label: '自有域名' },
  { value: 'external', label: '非自有域名' },
]

const SORT_VALUES = new Set<string>([
  'last_cited_desc',
  'last_cited_asc',
  'first_cited_desc',
  'first_cited_asc',
  'citation_desc',
  'citation_asc',
  'published_desc',
  'published_asc',
])
const DAYS_VALUES = new Set<number>([7, 30, 90])
/** 后端对引擎键去空白转小写、≤64 字符；URL 中只接受同形态的键。 */
const ENGINE_KEY = /^[a-z0-9][a-z0-9._-]{0,63}$/

function queryString(value: unknown): string {
  const raw = Array.isArray(value) ? value[0] : value
  return typeof raw === 'string' ? raw.trim() : ''
}

/** 搜索词：去首尾空白并截断到 200 字。 */
export function normalizeSearch(value: unknown): string {
  return typeof value === 'string' ? value.trim().slice(0, SEARCH_MAX_LENGTH) : ''
}

export function normalizeEngine(value: unknown): string {
  if (typeof value !== 'string') return ''
  const key = value.trim().toLowerCase()
  return ENGINE_KEY.test(key) ? key : ''
}

/** 无法识别的取值回退为默认值。 */
export function filtersFromQuery(query: LocationQuery | Record<string, unknown>): SourceFilters {
  const cited = queryString(query.cited)
  const days = Number(queryString(query.days))
  const ownership = queryString(query.ownership)
  const sort = queryString(query.sort)
  return {
    q: normalizeSearch(queryString(query.q)),
    cited: cited === 'yes' || cited === 'no' ? cited : '',
    engine: normalizeEngine(queryString(query.engine)),
    lastCitedDays: DAYS_VALUES.has(days) ? (days as LastCitedDays) : 0,
    ownership: ownership === 'owned' || ownership === 'external' ? ownership : '',
    sort: SORT_VALUES.has(sort) ? (sort as SourceSort) : DEFAULT_SORT,
  }
}

/**
 * 页面 query：tab（默认 list 不写）+ 信源清单筛选 q、cited、engine、days、ownership、sort（默认值不写）。
 * 切到「自有域名」时清单筛选仍保留在 URL，切回来不丢。
 */
export function pageQuery(tab: SourceTab, filters: SourceFilters): LocationQueryRaw {
  const query: LocationQueryRaw = {}
  if (tab !== DEFAULT_TAB) query.tab = tab
  if (filters.q) query.q = filters.q
  if (filters.cited) query.cited = filters.cited
  if (filters.engine) query.engine = filters.engine
  if (filters.lastCitedDays) query.days = String(filters.lastCitedDays)
  if (filters.ownership) query.ownership = filters.ownership
  if (filters.sort !== DEFAULT_SORT) query.sort = filters.sort
  return query
}

export function sameQuery(a: LocationQueryRaw, b: LocationQueryRaw): boolean {
  const keys = (value: LocationQueryRaw) =>
    Object.keys(value)
      .filter((key) => value[key] != null)
      .sort()
  const left = keys(a),
    right = keys(b)
  return (
    left.length === right.length &&
    left.every((key, index) => key === right[index] && queryString(a[key]) === queryString(b[key]))
  )
}

/** 换品牌后丢弃只属于原品牌的取值（引用平台）；其他筛选保留。 */
export function dropBrandScopedIds(filters: SourceFilters): SourceFilters {
  return { ...filters, engine: '' }
}

/** 是否有会减少行数的筛选（区分「还没有信源」与「筛选无结果」）；排序不删行。 */
export function hasRowFilters(filters: SourceFilters): boolean {
  return Boolean(
    filters.q || filters.cited || filters.engine || filters.lastCitedDays || filters.ownership,
  )
}

/** 请求参数：collectionScope 固定 all（reportParams 补上），默认值不发。 */
export function buildSourceParams(
  filters: SourceFilters,
  page: { cursor?: string; limit?: number } = {},
): SourceListParams {
  const params: SourceListParams = { sort: filters.sort, limit: page.limit ?? PAGE_SIZE }
  if (filters.q) params.q = filters.q
  if (filters.cited) params.cited = filters.cited === 'yes'
  if (filters.engine) params.engine = filters.engine
  if (filters.lastCitedDays) params.lastCitedDays = filters.lastCitedDays
  if (filters.ownership) params.ownership = filters.ownership
  if (page.cursor) params.cursor = page.cursor
  return params
}

/** 计数只与「是否被引用」以外的筛选有关：只有 cited / 排序变化时沿用旧计数，避免数字闪烁。 */
export function countsKey(filters: SourceFilters): string {
  const { cited: _cited, sort: _sort, ...rest } = filters
  return JSON.stringify(rest)
}

// ---------- 排序 ----------

export type SortColumn = 'citation' | 'published' | 'first_cited' | 'last_cited'
export const SORT_COLUMN_LABELS: Record<SortColumn, string> = {
  citation: '引用次数',
  published: '发布日期',
  first_cited: '最早被引',
  last_cited: '最近被引',
}

/** 当前排序在该列上的方向；不是该列为 null。 */
export function sortDirection(sort: SourceSort, column: SortColumn): 'asc' | 'desc' | null {
  if (sort === `${column}_desc`) return 'desc'
  if (sort === `${column}_asc`) return 'asc'
  return null
}

/** 点击表头：未排序的列先倒序，再点切换正序 / 倒序。 */
export function toggleSort(current: SourceSort, column: SortColumn): SourceSort {
  return sortDirection(current, column) === 'desc' ? `${column}_asc` : `${column}_desc`
}

// ---------- 顶部统计 ----------

/** 命中率 = 已被引用 / 总数；总数为 0 或未加载为「—」。 */
export function hitRateText(cited: number | null, total: number | null): string {
  if (cited == null || total == null || total <= 0) return '—'
  const percent = Math.round((cited / total) * 1000) / 10
  return `${formatNumber(percent, 1)}%`
}

/** int64 可能以字符串返回；缺失或非法为 null。 */
export function toCount(value: unknown): number | null {
  if (value == null || value === '') return null
  const count = Number(value)
  return Number.isFinite(count) && count >= 0 ? count : null
}

// ---------- 行展示 ----------

/** 链接只经 http(s) 校验后作为外链；否则 null（只显示文字）。 */
export function sourceHref(item: Pick<SourceItem, 'url'>): string | null {
  return safeHttpUrl(item.url)
}

/** 站点图标用的主机名（只取通过校验的链接）。 */
export function sourceHost(item: Pick<SourceItem, 'url'>): string {
  const href = sourceHref(item)
  if (!href) return ''
  try {
    return new URL(href).hostname.toLowerCase()
  } catch {
    return ''
  }
}

/** 标题为空或仍是链接本身（标题未读到）时，用去掉协议的链接作标题。 */
export function sourceTitle(item: Pick<SourceItem, 'title' | 'url'>): string {
  const title = (item.title ?? '').trim()
  if (title && !/^https?:\/\//i.test(title)) return title
  const text = (title || item.url || '').trim()
  return text.replace(/^https?:\/\//i, '').replace(/\/$/, '') || '未命名信源'
}

/** 发布日期：未填写显示「未设置」。 */
export function publishedText(value: string | null | undefined): string {
  return value ? formatDay(value) : '未设置'
}

export const ENGINE_BADGE_LIMIT = 4

/** 引用平台标签：最多 4 个，其余以 +N 表示。 */
export function engineBadges(item: Pick<SourceItem, 'engines'>, limit = ENGINE_BADGE_LIMIT) {
  const engines = (item.engines ?? []).filter((entry) => entry && entry.engine)
  return { visible: engines.slice(0, limit), hidden: Math.max(0, engines.length - limit) }
}

/** 来源类型标记：只有平台生成的文章显示「平台生成」；导入与自动发现在行内以说明文字区分。 */
export function sourceKindLabel(kind: SourceItem['sourceKind']): string {
  if (kind === 'ai_generated') return '平台生成'
  if (kind === 'citation_discovered') return 'AI 引用发现'
  return '手动导入'
}

// ---------- 行「···」菜单 ----------

export type SourceMenuAction = 'open' | 'copy' | 'article' | 'remove'

/**
 * 菜单矩阵：打开 / 复制链接（链接通过校验时，任何角色）；查看文章（仅平台生成）；
 * 移除信源（写入角色且该行可修改，且有 urlHash）。
 */
export function sourceMenuActions(
  item: Pick<SourceItem, 'url' | 'sourceKind' | 'canEdit' | 'urlHash'>,
  canWrite: boolean,
): SourceMenuAction[] {
  const actions: SourceMenuAction[] = []
  if (sourceHref(item)) actions.push('open', 'copy')
  if (item.sourceKind === 'ai_generated') actions.push('article')
  if (canRemove(item, canWrite)) actions.push('remove')
  return actions
}

export function canRemove(
  item: Pick<SourceItem, 'canEdit' | 'urlHash'>,
  canWrite: boolean,
): boolean {
  return canWrite && item.canEdit !== false && /^[0-9a-f]{64}$/i.test(item.urlHash ?? '')
}

/** 批量移除的 URL 摘要：只取已勾选且可移除的行，按摘要去重（同一链接只调用一次）。 */
export function removalHashes(
  items: readonly SourceItem[],
  selected: ReadonlySet<string>,
  canWrite: boolean,
): string[] {
  const hashes = items
    .filter((item) => selected.has(item.linkId) && canRemove(item, canWrite))
    .map((item) => item.urlHash.toLowerCase())
  return [...new Set(hashes)]
}

// ---------- 数据详情（引用证据） ----------

/**
 * 证据查询区间：从最早被引当天 00:00（本地）到现在。没有被引记录时为 null（不请求）。
 * 证据接口按文章返回，页面再按 linkId 只保留这条链接的回答。
 */
export function evidenceRange(
  item: Pick<SourceItem, 'firstCitedAt'>,
  now = Date.now(),
): { from: string; to: string } | null {
  const first = item.firstCitedAt ? Date.parse(item.firstCitedAt) : NaN
  if (!Number.isFinite(first)) return null
  const start = new Date(first)
  start.setHours(0, 0, 0, 0)
  return { from: start.toISOString(), to: new Date(Math.max(now, first + 1000)).toISOString() }
}

// ---------- 文本导入 ----------

export interface ImportLineError {
  /** 输入中的行号（从 1 开始，含空行）。 */
  line: number
  message: string
}

export interface ParsedImportText {
  rows: SourceImportRow[]
  /** 每条导入行对应的输入行号。 */
  lines: number[]
  errors: ImportLineError[]
  /** 整体错误（没有内容、超过上限）。 */
  error: string
}

/**
 * 每行一条信源：「链接」「链接 | 标题」「链接 | 标题 | 日期」或「链接 || 日期」。
 * 三段及以上时最后一段是日期，中间各段按原样以「|」拼回标题（标题里可以有竖线）。
 * 空行忽略；本地只检查链接为空。链接与日期是否有效由服务端预览逐行判定（invalid_url / invalid_date），
 * 日期接受 YYYY-MM-DD、YYYY/M/D、YYYY.M.D，不能晚于今天或早于 1990-01-01，规则只在后端维护一份。
 */
export function parseImportText(text: string): ParsedImportText {
  const rows: SourceImportRow[] = []
  const lines: number[] = []
  const errors: ImportLineError[] = []
  const source = text.split(/\r?\n/)
  source.forEach((raw, index) => {
    const lineText = raw.trim()
    if (!lineText) return
    const line = index + 1
    const parts = lineText.split('|').map((part) => part.trim())
    const url = parts[0] ?? ''
    let title = ''
    let date = ''
    if (parts.length === 2) title = parts[1]!
    else if (parts.length >= 3) {
      date = parts[parts.length - 1]!
      title = parts.slice(1, -1).join(' | ').trim()
    }
    if (!url) {
      errors.push({ line, message: '缺少链接' })
      return
    }
    const row: SourceImportRow = { url }
    if (title) row.title = title
    if (date) row.publishedDate = date
    rows.push(row)
    lines.push(line)
  })
  let error = ''
  if (!rows.length && !errors.length) error = '请输入至少 1 条信源'
  else if (rows.length + errors.length > IMPORT_ROW_LIMIT)
    error = `一次最多导入 ${IMPORT_ROW_LIMIT} 条，当前 ${rows.length + errors.length} 条`
  return { rows, lines, errors, error }
}

/** 本地错误的提示：最多列出前 5 行。 */
export function lineErrorsText(errors: readonly ImportLineError[], limit = 5): string {
  if (!errors.length) return ''
  const shown = errors.slice(0, limit).map((item) => `第 ${item.line} 行${item.message}`)
  const more = errors.length > limit ? `，另有 ${errors.length - limit} 行` : ''
  return `${shown.join('；')}${more}。请修改后再预览。`
}

/** Excel 文件本地检查：扩展名 .xlsx、大小不超过 2 MiB。 */
export function excelFileError(file: Pick<File, 'name' | 'size'> | null | undefined): string {
  if (!file) return '请选择 Excel 文件'
  if (!/\.xlsx$/i.test(file.name)) return '只支持 .xlsx 格式的 Excel 文件'
  if (file.size > EXCEL_MAX_BYTES) return 'Excel 文件不能超过 2 MB'
  return ''
}

// ---------- 导入预览 ----------

export const IMPORT_STATUS_META: Record<SourceImportStatus, { label: string; tone: TagTone }> = {
  ok: { label: '可导入', tone: 'good' },
  reactivate: { label: '恢复追踪', tone: 'good' },
  already_tracked: { label: '已在清单', tone: 'neutral' },
  duplicate_in_batch: { label: '本批重复', tone: 'warn' },
  invalid_url: { label: '链接无效', tone: 'bad' },
  invalid_date: { label: '日期无效', tone: 'bad' },
}

export function importStatusMeta(status: string): { label: string; tone: TagTone } {
  return (
    IMPORT_STATUS_META[status as SourceImportStatus] ?? { label: status || '未知', tone: 'neutral' }
  )
}

/** 确认时会写入的行。 */
export function isImportable(item: Pick<SourceImportPreviewItem, 'status'>): boolean {
  return item.status === 'ok' || item.status === 'reactivate'
}

/** 预览行号：后端 index 从 0 开始，界面从 1 开始。 */
export function importRowNumber(item: Pick<SourceImportPreviewItem, 'index'>): number {
  return (toCount(item.index) ?? 0) + 1
}

/** 预览行显示的链接：规范化链接优先，无效链接显示原文。 */
export function importRowUrl(item: Pick<SourceImportPreviewItem, 'urlNormalized' | 'urlOriginal'>) {
  return item.urlNormalized || item.urlOriginal
}

/**
 * 预览汇总：可导入 = ok + reactivate；跳过 = 已在清单 + 本批重复；无效 = 链接或日期无效。
 * 以后端返回的计数为准，缺失时按逐行状态计算。
 */
export function previewCounts(
  preview: Pick<
    SourceImportPreview,
    | 'items'
    | 'totalCount'
    | 'okCount'
    | 'reactivateCount'
    | 'alreadyTrackedCount'
    | 'duplicateCount'
    | 'invalidCount'
  > | null,
) {
  const items = preview?.items ?? []
  const byStatus = (...statuses: SourceImportStatus[]) =>
    items.filter((item) => statuses.includes(item.status)).length
  const count = (value: unknown, fallback: number) => toCount(value) ?? fallback
  const ok = count(preview?.okCount, byStatus('ok'))
  const reactivate = count(preview?.reactivateCount, byStatus('reactivate'))
  const tracked = count(preview?.alreadyTrackedCount, byStatus('already_tracked'))
  const duplicate = count(preview?.duplicateCount, byStatus('duplicate_in_batch'))
  const invalid = count(preview?.invalidCount, byStatus('invalid_url', 'invalid_date'))
  return {
    total: count(preview?.totalCount, items.length),
    importable: ok + reactivate,
    reactivate,
    skipped: tracked + duplicate,
    invalid,
  }
}

export type ImportErrorAction = 'repreview' | 'none'

/**
 * 预览 / 确认导入的错误 → 中文文案与建议动作。
 * 409 IMPORT_PREVIEW_STALE（行内容与预览不一致）与 IDEMPOTENCY_CONFLICT（幂等键已用于其他内容）要求重新预览。
 */
export function importErrorText(failure: unknown): { message: string; action: ImportErrorAction } {
  if (failure instanceof ApiError) {
    switch (failure.code) {
      case 'IMPORT_LIMIT':
        return { message: `每次导入 1–${IMPORT_ROW_LIMIT} 条。`, action: 'none' }
      case 'IMPORT_PREVIEW_STALE':
        return { message: '导入内容与预览不一致，请重新预览后再确认导入。', action: 'repreview' }
      case 'IDEMPOTENCY_CONFLICT':
        return {
          message: '这次确认与之前的导入请求冲突，请重新预览后再确认导入。',
          action: 'repreview',
        }
      case 'IDEMPOTENCY_KEY_REQUIRED':
      case 'INVALID_IDEMPOTENCY_KEY':
        return { message: '导入请求的幂等键无效，请再次点击确认导入。', action: 'none' }
    }
    if (failure.status === 409)
      return { message: '导入内容与预览不一致，请重新预览后再确认导入。', action: 'repreview' }
    if (failure.status === 403) return { message: '当前角色不能导入信源。', action: 'none' }
  }
  return { message: errorMessage(failure), action: 'none' }
}

/** 幂等键本身被拒绝（缺失或长度不符）：下一次确认要换新键。 */
export function isIdempotencyKeyRejected(failure: unknown): boolean {
  return (
    failure instanceof ApiError &&
    (failure.code === 'IDEMPOTENCY_KEY_REQUIRED' || failure.code === 'INVALID_IDEMPOTENCY_KEY')
  )
}

/** Excel 解析错误 → 中文文案（400 INVALID_EXCEL / IMPORT_LIMIT，413 IMPORT_FILE_TOO_LARGE）。 */
export function excelErrorText(failure: unknown): string {
  if (failure instanceof ApiError) {
    if (failure.code === 'IMPORT_FILE_TOO_LARGE' || failure.status === 413)
      return 'Excel 文件不能超过 2 MB。'
    if (failure.code === 'IMPORT_LIMIT')
      return `Excel 数据行超过 ${IMPORT_ROW_LIMIT} 行，请拆分后分批导入。`
    if (failure.code === 'INVALID_EXCEL')
      return `Excel 读取失败：${failure.message || '请上传按模板填写的 .xlsx 文件'}`
    if (failure.status === 403) return '当前角色不能导入信源。'
  }
  return `Excel 解析失败：${errorMessage(failure)}`
}

/** 确认导入后的提示文案。 */
export function importDoneText(
  result: Partial<
    Pick<SourceImportConfirmResult, 'createdCount' | 'reactivatedCount' | 'skippedCount'>
  >,
): string {
  const created = toCount(result.createdCount) ?? 0
  const reactivated = toCount(result.reactivatedCount) ?? 0
  const skipped = toCount(result.skippedCount) ?? 0
  const parts = [`已导入 ${formatNumber(created)} 条信源`]
  if (reactivated) parts.push(`恢复 ${formatNumber(reactivated)} 条`)
  if (skipped) parts.push(`跳过 ${formatNumber(skipped)} 条`)
  return created || reactivated ? `${parts.join('，')}，已开启追踪` : parts.join('，')
}

// ---------- 信源清单错误 ----------

/** 游标与筛选不匹配（筛选在翻页期间变化）：从第一页重新加载。 */
export function isInvalidCursor(failure: unknown): boolean {
  return failure instanceof ApiError && failure.code === 'INVALID_CURSOR'
}

/** 信源清单读取错误 → 中文文案。 */
export function sourceListErrorText(failure: unknown): string {
  if (failure instanceof ApiError) {
    if (failure.code === 'SOURCE_LIST_TOO_LARGE')
      return '这个品牌的有效信源超过 10,000 条，暂时无法在线列出，请联系我们协助处理。'
    if (failure.code === 'INVALID_FILTER') return '筛选条件无效，请清除筛选后重试。'
    if (failure.code === 'INVALID_CURSOR') return '列表已变化，请重新加载。'
  }
  return errorMessage(failure)
}
