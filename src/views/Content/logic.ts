import { collectionScope, type CollectionScope } from '@/utils/collectionScope'
// 文章列表页的纯函数：筛选 ↔ URL ↔ 请求参数、被引计数、轮询合并、引用表格展示文案、导入校验与错误文案。
// 阶段文案/样式、来源标签、相对时间等列表与详情共用的规则在 ./shared.ts。
import type { LocationQuery, LocationQueryRaw } from 'vue-router'
import type { Article, ArticleListPage, ArticleListParams } from '@/api/content'
import type { Option } from '@/composables/analyticsOptions'
import type { Schema } from '@/types'
import { safeHttpUrl } from '@/utils/answer'
import { formatDay, formatNumber } from '@/utils/format'
import { resolveModelName } from '@/utils/modelName'
import { ApiError, errorMessage } from '@/utils/request'
import { articleStage, isPlaceholderTitle, isQueuedTooLong } from './shared'

export const PAGE_SIZE = 20
/** 轮询时一次重取的最大行数（后端 limit 上限 100）。 */
export const POLL_LIMIT_MAX = 100
export const POLL_INTERVAL_MS = 10_000
export const SEARCH_MAX_LENGTH = 200
export const SEARCH_DEBOUNCE_MS = 400
export const IMPORT_URL_LIMIT = 20
export const IMPORT_TITLE_MAX_LENGTH = 200

// ---------- 筛选模型 ----------

/** 是否被引用分段；'' = 全部。 */
export type CitedFilter = '' | 'yes' | 'no'
/** 引用统计区间（天）。 */
export type CitationDays = 7 | 30 | 90
/** 域名归属；'' = 全部。 */
export type OwnershipFilter = '' | 'owned' | 'external'
/** 列表排序：默认引用次数倒序；表头可切换为最早 / 最近被引倒序。 */
export type ArticleSort = 'citation_desc' | 'first_cited_desc' | 'last_cited_desc'
/** 可点击排序的表头。 */
export type CitationSort = ArticleSort

export interface ArticleFilters {
  collectionScope?: CollectionScope
  /** 已去首尾空白、不超过 200 字；空串表示不搜索。 */
  q: string
  cited: CitedFilter
  /** 引用平台（引擎键，小写）；属于当前品牌已启用的采集目标，换品牌时丢弃。 */
  engine: string
  days: CitationDays
  ownership: OwnershipFilter
  sort: ArticleSort
  /** 文章标签（属于当前品牌，换品牌时丢弃）。 */
  tagId: string
}

export const DEFAULT_SORT: ArticleSort = 'citation_desc'
export const DEFAULT_CITATION_DAYS: CitationDays = 30
export const DEFAULT_FILTERS: Readonly<ArticleFilters> = Object.freeze({
  q: '',
  cited: '',
  engine: '',
  days: DEFAULT_CITATION_DAYS,
  ownership: '',
  sort: DEFAULT_SORT,
  tagId: '',
})

export const CITED_SEGMENTS: { value: CitedFilter; label: string; countKey: keyof CitedCounts }[] =
  [
    { value: '', label: '全部', countKey: 'all' },
    { value: 'yes', label: '已被引用', countKey: 'cited' },
    { value: 'no', label: '未被引用', countKey: 'uncited' },
  ]
export const DAYS_OPTIONS: { value: '7' | '30' | '90'; label: string }[] = [
  { value: '7', label: '近 7 天' },
  { value: '30', label: '近 30 天' },
  { value: '90', label: '近 90 天' },
]
export const OWNERSHIP_OPTIONS: { value: OwnershipFilter; label: string }[] = [
  { value: '', label: '全部域名' },
  { value: 'owned', label: '自有域名' },
  { value: 'external', label: '外部域名' },
]
/** 表头排序（只做倒序）；再次点击当前排序回到默认（创建时间）。 */
export const SORTABLE_COLUMNS: Record<CitationSort, string> = {
  citation_desc: '引用次数',
  first_cited_desc: '最早被引',
  last_cited_desc: '最近被引',
}

const SORT_VALUES = new Set<string>([DEFAULT_SORT, ...Object.keys(SORTABLE_COLUMNS)])
const DAYS_VALUES = new Set<number>([7, 30, 90])
/** 后端对引擎键去空白转小写、≤64 字符；URL 中只接受同形态的键。 */
const ENGINE_KEY = /^[a-z0-9][a-z0-9._-]{0,63}$/

/** 搜索词：去首尾空白并截断到 200 字。 */
export function normalizeSearch(value: unknown): string {
  return typeof value === 'string' ? value.trim().slice(0, SEARCH_MAX_LENGTH) : ''
}

/** 引擎键：去空白转小写；不合规返回空串（视为全部平台）。 */
export function normalizeEngine(value: unknown): string {
  if (typeof value !== 'string') return ''
  const key = value.trim().toLowerCase()
  return ENGINE_KEY.test(key) ? key : ''
}

function queryString(value: unknown): string {
  const raw = Array.isArray(value) ? value[0] : value
  return typeof raw === 'string' ? raw.trim() : ''
}

/** 路由 query：q、cited、engine、days、ownership、sort、tagId；默认值不写入。 */
export function filtersToQuery(filters: ArticleFilters): LocationQueryRaw {
  const query: LocationQueryRaw = {}
  if (filters.collectionScope) query.collectionScope = filters.collectionScope
  if (filters.q) query.q = filters.q
  if (filters.cited) query.cited = filters.cited
  if (filters.engine) query.engine = filters.engine
  if (filters.days !== DEFAULT_CITATION_DAYS) query.days = String(filters.days)
  if (filters.ownership) query.ownership = filters.ownership
  if (filters.sort !== DEFAULT_SORT) query.sort = filters.sort
  if (filters.tagId) query.tagId = filters.tagId
  return query
}

/** 无法识别的取值（含改版前的 stage/source/range/targetId/mine 等旧参数）回退为默认值。 */
export function filtersFromQuery(query: LocationQuery | Record<string, unknown>): ArticleFilters {
  const cited = queryString(query.cited)
  const days = Number(queryString(query.days))
  const ownership = queryString(query.ownership)
  const sort = queryString(query.sort)
  return {
    collectionScope: collectionScope(query.collectionScope),
    q: normalizeSearch(queryString(query.q)),
    cited: cited === 'yes' || cited === 'no' ? cited : '',
    engine: normalizeEngine(queryString(query.engine)),
    days: DAYS_VALUES.has(days) ? (days as CitationDays) : DEFAULT_CITATION_DAYS,
    ownership: ownership === 'owned' || ownership === 'external' ? ownership : '',
    sort: SORT_VALUES.has(sort) ? (sort as ArticleSort) : DEFAULT_SORT,
    tagId: queryString(query.tagId),
  }
}

export function sameQuery(a: LocationQueryRaw, b: LocationQueryRaw): boolean {
  return JSON.stringify(a) === JSON.stringify(b)
}

/** 换品牌后丢弃只属于原品牌的取值（引用平台、标签）；其他筛选保留。 */
export function dropBrandScopedIds(filters: ArticleFilters): ArticleFilters {
  return { ...filters, engine: '', tagId: '' }
}

/**
 * 是否有会减少行数的筛选（用于区分「还没有文章」与「筛选无结果」）。
 * 引用平台与统计区间只收窄统计口径、不删行，排序也不删行，均不计入。
 */
export function hasBaseFilters(filters: ArticleFilters): boolean {
  return Boolean(filters.q || filters.cited || filters.ownership || filters.tagId)
}

/** 点击可排序表头：切到该列倒序；已是当前排序时回到默认（引用次数）。 */
export function toggleSort(current: ArticleSort, column: CitationSort): ArticleSort {
  return current === column ? DEFAULT_SORT : column
}

// ---------- 追踪计费 ----------

/** 今日轮次状态文案与样式；none = 尚未开轮（Worker 未运行或当天没有可计费链接）。 */
export const BILLING_STATUS_META: Record<
  string,
  { label: string; className: string; hint: string }
> = {
  none: {
    label: '今日未开轮',
    className: 'bg-muted text-muted-foreground ring-1 ring-border',
    hint: '后台每日为追踪中的链接开轮；当天没有可计费链接时不开轮',
  },
  held: {
    label: '今日已预占',
    className: 'bg-muted text-foreground/80 ring-1 ring-border',
    hint: '次日 00:00 后结算为消耗',
  },
  captured: {
    label: '今日已结算',
    className: 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200',
    hint: '',
  },
  released: {
    label: '今日已释放',
    className: 'bg-muted text-muted-foreground ring-1 ring-border',
    hint: '',
  },
  skipped: {
    label: '今日已跳过',
    className: 'bg-amber-50 text-amber-700 ring-1 ring-amber-200',
    hint: '余额不足，今日未计费也不补收；次日余额充足时自动恢复',
  },
}
export function billingStatusMeta(status: string | null | undefined) {
  return BILLING_STATUS_META[status ?? 'none'] ?? BILLING_STATUS_META.none
}

/**
 * 列表请求参数：始终只看未归档（status=active）的平台生成文章（sourceKind=ai_generated；导入与自动发现的
 * 链接在「信源管理」查看）；统计区间始终显式发送。
 */
export function buildListParams(
  filters: ArticleFilters,
  page: { cursor?: string; limit?: number } = {},
): ArticleListParams {
  const params: ArticleListParams = {
    status: 'active',
    sourceKind: 'ai_generated',
    sort: filters.sort,
    citationDays: filters.days,
    limit: page.limit ?? PAGE_SIZE,
  }
  if (filters.collectionScope) params.collectionScope = filters.collectionScope
  if (filters.q) params.q = filters.q
  if (filters.cited) params.cited = filters.cited === 'yes'
  if (filters.engine) params.citationEngine = filters.engine
  if (filters.ownership) params.ownership = filters.ownership
  if (filters.tagId) params.tagId = filters.tagId
  if (page.cursor) params.cursor = page.cursor
  return params
}

// ---------- 计数 ----------

export type CitedCounts = { all: number; cited: number; uncited: number }

/** int64 字段可能以字符串返回；缺失或非法返回 null（不显示数字）。 */
export function toCount(value: unknown): number | null {
  if (value == null || value === '') return null
  const count = Number(value)
  return Number.isFinite(count) && count >= 0 ? count : null
}

/** 「全部 / 已被引用 / 未被引用」计数；旧 API 没有 citedCounts 时返回 null（不显示数字）。 */
export function citedCountsOf(
  page: Partial<Pick<ArticleListPage, 'citedCounts'>>,
): CitedCounts | null {
  const raw = page.citedCounts
  if (!raw || typeof raw !== 'object') return null
  return {
    all: toCount(raw.all) ?? 0,
    cited: toCount(raw.cited) ?? 0,
    uncited: toCount(raw.uncited) ?? 0,
  }
}

/** 被引计数忽略「是否被引用」与排序：只有这两项变化时可沿用上一页的计数，避免数字闪烁。 */
export function citedCountsKey(filters: ArticleFilters): string {
  const { cited: _cited, sort: _sort, ...rest } = filters
  return JSON.stringify(rest)
}

// ---------- 轮询 ----------

/** 按 articleId 用新数据原位替换已加载的行；不增删、不改顺序（保持滚动位置）。 */
export function mergeArticles(current: readonly Article[], fresh: readonly Article[]): Article[] {
  if (!fresh.length) return [...current]
  const byId = new Map(fresh.map((item) => [item.articleId, item]))
  return current.map((item) => byId.get(item.articleId) ?? item)
}

/** 已加载行中存在「生成中」且页面可见时需要轮询。 */
export function needsPolling(items: readonly Article[], visible: boolean): boolean {
  return visible && items.some((item) => item.stage === 'generating')
}

/** 旧 API 进程不返回 stage：阶段为估算值，页面顶部提示一次。 */
export function hasLegacyRows(items: readonly Article[]): boolean {
  return items.some((item) => !item.stage)
}

// ---------- 行展示 ----------

/** 引用次数：null = 区间内无引用（后端返回 null）。 */
export function citationCount(article: Pick<Article, 'citationSummary'>): number | null {
  return toCount(article.citationSummary?.citationCount)
}

/** 标题外链：主发布链接通过 http/https 校验时返回规范化地址，否则 null（标题为纯文本）。 */
export function primaryLinkHref(article: Pick<Article, 'primaryLink'>): string | null {
  return safeHttpUrl(article.primaryLink?.url)
}

/** 站点图标用的主机名（仅来自通过校验的主链接）；没有时用文档图标。 */
export function primaryLinkHost(article: Pick<Article, 'primaryLink'>): string {
  const href = primaryLinkHref(article)
  if (!href) return ''
  try {
    return new URL(href).hostname.toLowerCase()
  } catch {
    return ''
  }
}

export const ENGINE_BADGE_LIMIT = 4

/**
 * 表格各列的展示文本。规则：
 * - 无主发布链接（待发布 / 生成中 / 生成失败）：引用次数、平台均为「—」；
 * - 有链接：引用次数 null 按「0 次」；
 * - 最早 / 最近被引没有时为「—」；日期为本地 YYYY-MM-DD。
 */
export function citationCells(
  article: Pick<Article, 'primaryLink' | 'citationSummary'>,
  limit = ENGINE_BADGE_LIMIT,
): {
  hasLink: boolean
  count: string
  engines: string[]
  hiddenEngines: number
  firstCited: string
  lastCited: string
} {
  const link = article.primaryLink ?? null
  const summary = article.citationSummary
  const engines = link ? [...new Set(summary?.engines ?? [])] : []
  return {
    hasLink: !!link,
    count: link ? `${formatNumber(citationCount(article) ?? 0)} 次` : '—',
    engines: engines.slice(0, limit),
    hiddenEngines: Math.max(0, engines.length - limit),
    firstCited: formatDay(summary?.firstObservedAt ?? null),
    lastCited: formatDay(summary?.lastObservedAt ?? null),
  }
}

/**
 * 行与弹框中显示的标题。AI 引用发现的文章未读到页面标题时（标题仍是网址），显示网页地址：
 * 优先取通过校验的主发布链接，否则原样显示标题文本（只作文字，不作链接）。
 */
export function articleDisplayTitle(
  article: Pick<Article, 'sourceKind' | 'title' | 'primaryLink'>,
): string {
  if (isPlaceholderTitle(article)) return primaryLinkHref(article) ?? article.title.trim()
  return article.title || '未命名文章'
}

// ---------- 行「···」菜单 ----------

/**
 * 行操作键（顺序即菜单顺序）：打开文章 / 复制链接 / 管理（关联）发布链接 / 暂停（开启）追踪 / 编辑标签 /
 * 导出 Markdown / 编辑正文 / 重新生成 / 取消排队 / 归档。
 */
export type RowMenuAction =
  | 'open'
  | 'copy'
  | 'links'
  | 'monitor'
  | 'tags'
  | 'export'
  | 'edit'
  | 'regenerate'
  | 'cancel'
  | 'archive'

export interface RowMenuContext {
  /** 写入角色（owner/admin/member，shared.canWriteContent）：导出、重新生成、取消排队。 */
  canWrite: boolean
  /**
   * 可修改这篇文章（shared.canEditArticle：owner/admin 全部，member 仅自己创建的；后端
   * RequireArticleWriterAsync 同口径）：链接、追踪、标签、编辑正文、归档。缺省同 canWrite。
   */
  canEdit?: boolean
  now: number
}

/** 只读项：viewer 也可见，行忙碌时也不禁用。 */
export const READONLY_ROW_ACTIONS: ReadonlySet<RowMenuAction> = new Set(['open', 'copy'])

/** 有可读取的当前版本（currentVersionNo ≥ 1）：编辑标签、导出、编辑正文都依赖它。 */
export function hasCurrentVersion(article: Pick<Article, 'currentVersionNo'>): boolean {
  return (toCount(article.currentVersionNo) ?? 0) > 0
}

/**
 * 行菜单矩阵（纯函数，tests/content-row-actions.test.ts 覆盖）：
 * - 打开文章 / 复制链接：主链接通过 http/https 校验时，任何角色可见；
 * - 管理发布链接 + 暂停/开启追踪：有主链接、可修改、未归档；
 * - 关联发布链接：无主链接、可修改、未归档，且不是生成中 / 生成失败（与详情页 canManageLinks 同口径）；
 * - 编辑标签 / 编辑正文：可修改、未归档、有当前版本（标签保存走整篇 PATCH，没有版本不能保存）；
 * - 导出 Markdown：写入角色且有当前版本；
 * - 重新生成：写入角色、生成失败且有关联提问；取消排队：写入角色、排队超过 15 分钟；
 * - 归档：可修改、未归档且不在生成中（后端 ARTICLE_TASK_IN_PROGRESS）。
 * viewer 只剩打开文章与复制链接。
 */
export function rowMenuActions(article: Article, context: RowMenuContext): RowMenuAction[] {
  const canWrite = context.canWrite
  const canEdit = context.canEdit ?? canWrite
  const stage = articleStage(article).stage
  const archived = article.status === 'archived' || stage === 'archived'
  const hasLink = !!article.primaryLink
  const versioned = hasCurrentVersion(article)
  const editable = canEdit && !archived
  const actions: RowMenuAction[] = []
  if (primaryLinkHref(article)) actions.push('open', 'copy')
  if (editable) {
    if (hasLink) actions.push('links', 'monitor')
    else if (stage !== 'generating' && stage !== 'generation_failed') actions.push('links')
    if (versioned) actions.push('tags')
  }
  if (canWrite && versioned) actions.push('export')
  if (editable && versioned) actions.push('edit')
  if (canWrite && stage === 'generation_failed' && article.prompt?.promptId)
    actions.push('regenerate')
  if (canWrite && stage === 'generating' && isQueuedTooLong(article, context.now))
    actions.push('cancel')
  if (editable && stage !== 'generating') actions.push('archive')
  return actions
}

const ROW_MENU_GROUP: Record<RowMenuAction, number> = {
  open: 0,
  copy: 0,
  links: 1,
  monitor: 1,
  tags: 1,
  export: 2,
  edit: 2,
  regenerate: 3,
  cancel: 3,
  archive: 4,
}

/** 按「查看 / 链接与标签 / 正文 / 生成 / 归档」分组，组间画分隔线；空组不出现。 */
export function groupRowMenu(actions: readonly RowMenuAction[]): RowMenuAction[][] {
  const groups: RowMenuAction[][] = []
  let last = -1
  for (const action of actions) {
    const group = ROW_MENU_GROUP[action]
    if (group !== last) groups.push([])
    groups[groups.length - 1]!.push(action)
    last = group
  }
  return groups
}

/** 菜单文案：无链接时为「关联发布链接」；追踪中为「暂停追踪」，其余为「开启追踪」。 */
export function rowMenuLabel(
  action: RowMenuAction,
  article: Pick<Article, 'primaryLink' | 'monitorStatus'>,
): string {
  switch (action) {
    case 'open':
      return '打开文章'
    case 'copy':
      return '复制链接'
    case 'links':
      return article.primaryLink ? '管理发布链接' : '关联发布链接'
    case 'monitor':
      return article.monitorStatus === 'active' ? '暂停追踪' : '开启追踪'
    case 'tags':
      return '编辑标签'
    case 'export':
      return '导出 Markdown'
    case 'edit':
      return '编辑正文'
    case 'regenerate':
      return '重新生成'
    case 'cancel':
      return '取消排队'
    case 'archive':
      return '归档'
  }
}

/** 「暂停/开启追踪」要切换到的状态。 */
export function nextMonitorStatus(article: Pick<Article, 'monitorStatus'>): 'active' | 'paused' {
  return article.monitorStatus === 'active' ? 'paused' : 'active'
}

/** 有链接但未在追踪的行显示灰色徽标（「暂停/开启追踪」菜单项切换的就是它）；其余为 null。 */
export function trackingBadgeText(
  article: Pick<Article, 'primaryLink' | 'monitorStatus'>,
): string | null {
  if (!article.primaryLink || article.monitorStatus === 'active') return null
  return article.monitorStatus === 'paused' ? '追踪已暂停' : '尚未开启追踪'
}

// ---------- 单行刷新 ----------

type PublicationLink = Schema<'ArticlePublicationLinkView'>

/**
 * 由详情的发布链接推出主链接（与后端 LoadPrimaryLinksAsync 同口径）：有效链接中官网域名优先，
 * 其次发布时间（未填写取登记时间）最早，再按链接标识；没有有效链接为 null。
 */
export function primaryLinkFromLinks(
  links: readonly PublicationLink[],
): Schema<'ArticlePrimaryLinkView'> | null {
  const time = (link: PublicationLink) => Date.parse(link.publishedAt ?? link.createdAt) || 0
  const link = links
    .filter((item) => item.status === 'active')
    .sort(
      (a, b) =>
        Number(b.ownershipMatch === true) - Number(a.ownershipMatch === true) ||
        time(a) - time(b) ||
        (a.linkId < b.linkId ? -1 : a.linkId > b.linkId ? 1 : 0),
    )[0]
  return link
    ? {
        linkId: link.linkId,
        url: link.urlOriginal,
        publishedAt: link.publishedAt ?? null,
        ownershipMatch: link.ownershipMatch ?? null,
      }
    : null
}

/**
 * 用详情更新列表行的非统计字段（标题、标签、追踪、阶段、版本、链接数、主链接）；引用统计按列表的
 * 区间/平台口径计算，详情没有这一口径，保留原值。
 */
export function patchArticleRow(
  row: Article,
  detail: { article: Article; publicationLinks: readonly PublicationLink[] },
): Article {
  const fresh = detail.article
  return {
    ...row,
    title: fresh.title,
    tags: fresh.tags,
    status: fresh.status,
    stage: fresh.stage,
    monitorStatus: fresh.monitorStatus,
    currentVersionNo: fresh.currentVersionNo,
    publicationLinkCount: fresh.publicationLinkCount,
    ownedPublication: fresh.ownedPublication,
    generation: fresh.generation,
    updatedAt: fresh.updatedAt,
    archivedAt: fresh.archivedAt,
    primaryLink: primaryLinkFromLinks(detail.publicationLinks),
  }
}

export function failureReason(article: Pick<Article, 'generation'>): string {
  const generation = article.generation
  if (!generation) return '生成失败'
  if (generation.status === 'cancelled') return generation.errorMessage || '生成已取消'
  if (generation.status === 'stale') return generation.errorMessage || '生成超时'
  return generation.errorMessage || '生成失败，请重新生成'
}

export function creditsReleased(article: Pick<Article, 'generation'>): boolean {
  return article.generation?.reservationStatus === 'released'
}

/**
 * 「引用平台」选项：当前品牌已启用采集目标的引擎去重（同一引擎可有多个目标），名称经 resolveModelName；
 * URL 中的引擎不在选项里（目标已停用）时补一项，仍可显示为已筛选并切回全部。
 */
export function engineOptions(
  targets: readonly Schema<'CollectionTargetView'>[] | undefined,
  selected = '',
): Option[] {
  const seen = new Map<string, string>()
  for (const target of targets ?? []) {
    // 只取当前品牌已添加（targetId 非空）且启用的采集目标。
    if (!target.targetId || !target.enabled) continue
    const key = normalizeEngine(target.engine)
    if (key && !seen.has(key)) seen.set(key, resolveModelName(target.engine, target.displayName))
  }
  if (selected && !seen.has(selected)) seen.set(selected, resolveModelName(selected))
  return [...seen.entries()].map(([value, label]) => ({ value, label }))
}

// ---------- 域名排行 ----------

/** 名次文字色：前三名橙/琥珀强调，其余灰色。 */
export function rankClass(rank: number): string {
  if (rank === 1) return 'text-orange-500 font-bold'
  if (rank === 2) return 'text-orange-400 font-bold'
  if (rank === 3) return 'text-amber-500 font-bold'
  return 'text-muted-foreground font-medium'
}

// ---------- 导入已发布文章 ----------

export interface ParsedImportUrls {
  urls: string[]
  invalid: string[]
  error: string
}

/** 一行一个链接：去空行与重复，校验 http(s)，数量 1–20。 */
export function parseImportUrls(
  text: string,
  isSafe: (value: string) => boolean,
): ParsedImportUrls {
  const lines = [
    ...new Set(
      text
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter(Boolean),
    ),
  ]
  const invalid = lines.filter((line) => !isSafe(line))
  const urls = lines.filter((line) => isSafe(line))
  let error = ''
  if (!lines.length) error = '请输入至少 1 个链接'
  else if (invalid.length)
    error = `以下链接不是有效的 http/https 地址：${invalid.slice(0, 3).join('、')}`
  else if (urls.length > IMPORT_URL_LIMIT) error = `一次最多导入 ${IMPORT_URL_LIMIT} 个链接`
  return { urls, invalid, error }
}

export const IMPORT_STATUS_META: Record<string, { label: string; className: string }> = {
  ready: { label: '可读取', className: 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200' },
  blocked: { label: '网站拒绝读取', className: 'bg-amber-50 text-amber-700 ring-1 ring-amber-200' },
  unreadable: {
    label: '无法读取正文',
    className: 'bg-amber-50 text-amber-700 ring-1 ring-amber-200',
  },
  failed: { label: '读取失败', className: 'bg-rose-50 text-rose-700 ring-1 ring-rose-200' },
}

export function importStatusMeta(readStatus: string): { label: string; className: string } {
  return (
    IMPORT_STATUS_META[readStatus] ?? {
      label: readStatus || '未知',
      className: 'bg-muted text-muted-foreground ring-1 ring-border',
    }
  )
}

type ImportItem = Schema<'ArticleImportPreviewItem'>
const IMPORTABLE_STATUSES = new Set(['ready', 'blocked', 'unreadable'])

/** 后端确认时会导入的条目：未重复、已规范化且读取状态为 ready/blocked/unreadable。 */
export function isImportable(item: ImportItem): boolean {
  return (
    !item.duplicate &&
    !!item.urlNormalized &&
    !!item.urlHash &&
    IMPORTABLE_STATUSES.has(item.readStatus)
  )
}

/** 不可读且没有读到标题的条目，确认前必须手动填写标题（否则后端整批返回 IMPORT_TITLE_REQUIRED）。 */
export function needsManualTitle(item: ImportItem): boolean {
  return isImportable(item) && item.readStatus !== 'ready' && !item.title?.trim()
}

export function importTitleError(title: string | undefined): string {
  const value = (title ?? '').trim()
  if (!value) return '请填写标题'
  if (value.length > IMPORT_TITLE_MAX_LENGTH) return `标题不能超过 ${IMPORT_TITLE_MAX_LENGTH} 字`
  return ''
}

export type ImportErrorAction = 'repreview' | 'none'

/** 导入错误码 → 中文文案与建议动作。 */
export function importErrorText(failure: unknown): { message: string; action: ImportErrorAction } {
  if (failure instanceof ApiError) {
    switch (failure.code) {
      case 'ARTICLE_PREVIEW_EXPIRED':
        return { message: '预览已过期（15 分钟），请重新预览后再确认导入。', action: 'repreview' }
      case 'IMPORT_TITLE_REQUIRED':
        return { message: '无法读取正文的链接需要手动填写标题后才能导入。', action: 'none' }
      case 'INVALID_IMPORT_TITLE':
        return { message: '手动填写的标题无效（1–200 字）或重复。', action: 'none' }
      case 'IMPORT_LIMIT':
        return { message: `一次最多导入 ${IMPORT_URL_LIMIT} 个链接。`, action: 'none' }
      case 'IDEMPOTENCY_CONFLICT':
        return { message: '导入请求与之前的提交不一致，请重新预览后再确认。', action: 'repreview' }
      case 'IMPORT_ALREADY_CONFIRMED':
        return { message: '该预览已确认导入，请关闭弹窗刷新列表。', action: 'none' }
      case 'RESOURCE_NOT_FOUND':
        return { message: '导入预览不存在或已失效，请重新预览。', action: 'repreview' }
    }
  }
  return { message: errorMessage(failure), action: 'none' }
}
