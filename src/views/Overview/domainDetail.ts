import { snapshotScope } from '@/api/citationDomains'
import type { LocationQuery, LocationQueryRaw } from 'vue-router'
import type {
  CitationDomainEngine,
  CitationDomainTrendPoint,
  CitationMeta,
} from '@/api/citationDomains'
import { canonicalHostInput } from '@/utils/citationDomains'
import { localDay } from '@/views/Insights/logic'

/** 域名详情抽屉的文章排行每页条数。 */
export const DOMAIN_URL_PAGE_SIZE = 10
/** 首页与引用来源页打开抽屉的 query 键（分享链接）。 */
export const DOMAIN_QUERY_KEY = 'domain'

/** query 中的 domain：只接受规范化 ASCII 主机（小写），其他值视为没有。 */
export function queryDomain(query: LocationQuery | Record<string, unknown>): string {
  return canonicalHostInput(query[DOMAIN_QUERY_KEY])
}
/**
 * 页面自身的 query 同步（筛选 / 页签）会整体 replace；用它把当前路由里的 domain 带上，
 * 避免抽屉打开时被同步逻辑删掉。
 */
export function withDomainQuery<T extends Record<string, unknown>>(
  query: T,
  current: LocationQuery | Record<string, unknown>,
): T & { domain?: string } {
  const domain = queryDomain(current)
  return domain ? { ...query, [DOMAIN_QUERY_KEY]: domain } : query
}
/** 设置或移除 domain，其余 query 原样保留。 */
export function setDomainQuery(
  current: LocationQuery | Record<string, unknown>,
  domain: string,
): LocationQueryRaw {
  const next: LocationQueryRaw = { ...(current as LocationQueryRaw) }
  delete next[DOMAIN_QUERY_KEY]
  if (domain) next[DOMAIN_QUERY_KEY] = domain
  return next
}

/**
 * 快照窗口的当地起止日期（含首尾）：起始为 from 当天，结束为 to − 1ms 当天，
 * 与后端逐日趋势和回答记录页自定义区间的口径一致。窗口无效时为 null。
 */
export function snapshotPeriod(
  meta: Pick<CitationMeta, 'filters'> | undefined,
): { from: string; to: string } | null {
  const from = Date.parse(meta?.filters?.from ?? '')
  const to = Date.parse(meta?.filters?.to ?? '')
  if (!Number.isFinite(from) || !Number.isFinite(to) || to <= from) return null
  const timeZone = meta?.filters?.timeZone || undefined
  try {
    return { from: localDay(new Date(from), timeZone), to: localDay(new Date(to - 1), timeZone) }
  } catch {
    return null
  }
}

/** 「查看回答记录」：按被引域名 + 快照窗口（+ 选中平台）筛选回答记录页。 */
export function answerRecordsLink(
  domain: string,
  period: { from: string; to: string } | null,
  engine = '',
  meta?: CitationMeta,
): { name: 'ModelAnswer'; query: Record<string, string> } {
  const query: Record<string, string> = { citedDomain: domain }
  if (period) {
    query.from = period.from
    query.to = period.to
  }
  const scope = snapshotScope(meta)
  if (scope && meta) {
    query.collectionScope = scope
    if (engine && (meta.filters.engines.length !== 1 || meta.filters.engines[0] !== engine))
      query.parentSnapshotToken = meta.snapshotToken
    else query.snapshotToken = meta.snapshotToken
  }
  if (engine) query.engine = engine
  return { name: 'ModelAnswer', query }
}

const count = (value: unknown) => {
  const number = Number(value)
  return Number.isFinite(number) && number > 0 ? number : 0
}

export interface PlatformRow {
  engine: string
  total: number
  mine: number
  /** 我的 / 全部；全部为 0 时为 null。 */
  share: number | null
}
/** 平台分布行（顺序沿用后端：引用次数降序、平台代码升序）。 */
export function platformRows(engines: readonly CitationDomainEngine[] | undefined): PlatformRow[] {
  return (engines ?? []).map((row) => {
    const total = count(row.citationEvents)
    const mine = count(row.myCitationEvents)
    return { engine: row.engine, total, mine, share: total > 0 ? mine / total : null }
  })
}
/** 页脚「你的文章在 N 个平台共被引用 M 次」：N 为我的次数 > 0 的平台数，M 为我的次数之和。 */
export function platformFooter(rows: readonly PlatformRow[]): { platforms: number; mine: number } {
  return {
    platforms: rows.filter((row) => row.mine > 0).length,
    mine: rows.reduce((sum, row) => sum + row.mine, 0),
  }
}
/** 占比文案：null 为「—」，其余保留到 0.1%。 */
export function shareLabel(share: number | null): string {
  if (share === null) return '—'
  if (share > 0 && share < 0.001) return '<0.1%'
  return `${(share * 100).toFixed(1).replace(/\.0$/, '')}%`
}

/** 引用趋势两条序列（全部 / 我的），日期为快照时区的当地日期。 */
export function trendSeries(trend: readonly CitationDomainTrendPoint[] | undefined): {
  dates: string[]
  all: number[]
  mine: number[]
} {
  const points = trend ?? []
  return {
    dates: points.map((point) => point.date),
    all: points.map((point) => count(point.citationEvents)),
    mine: points.map((point) => count(point.myCitationEvents)),
  }
}

/** 域名切换下拉：当前榜单已加载页中的域名（去重保序），当前域名不在其中时放在最前。 */
export function domainOptions(loaded: readonly string[], current: string): string[] {
  const list = [...new Set(loaded.filter(Boolean))]
  return current && !list.includes(current) ? [current, ...list] : list
}

/** 文章行的提问数标签：至少 2 个提问引用时显示。 */
export function promptCountLabel(value: unknown): string | null {
  const number = count(value)
  return number >= 2 ? `${number}个提问引用` : null
}

/** 文章排行行的自有标记文案：命中本品牌有效发布链接为「自有」，否则「非自有」。 */
export function ownedUrlLabel(isMine: boolean): '自有' | '非自有' {
  return isMine ? '自有' : '非自有'
}
/** 标记 / 移除成功提示（按操作后的 isMine）。 */
export function ownedUrlToast(isMine: boolean): string {
  return isMine ? '已标记为自有' : '已移除自有标记'
}

/** 数据详情的分组名称：后端 name 为空表示「未分组」。 */
export function promptGroupLabel(group: { name?: string | null }): string {
  return group.name?.trim() || '未分组'
}
/** 「N 个分组 · M 个监测问题」。 */
export function promptBreakdownSummary(breakdown: {
  groupCount: unknown
  promptCount: unknown
}): string {
  return `${count(breakdown.groupCount)} 个分组 · ${count(breakdown.promptCount)} 个监测问题`
}
/** 分组卡片副标题「k 个监测问题」。 */
export function groupPromptCountLabel(group: { prompts?: readonly unknown[] | null }): string {
  return `${group.prompts?.length ?? 0} 个监测问题`
}
/** 引用次数文案「x 次」（非法或负数按 0）。 */
export function citationTimesLabel(value: unknown): string {
  return `${count(value).toLocaleString('zh-CN')} 次`
}
