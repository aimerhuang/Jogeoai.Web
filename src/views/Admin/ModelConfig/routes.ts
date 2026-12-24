import type {
  CitationCheck,
  CitationChecksQuery,
  CitationVerdict,
  PlatformRoute,
  PlatformRouteMetrics,
  PlatformRouteMetricsView,
  PlatformRouteSettings,
  PlatformRouteSettingsUpdate,
  PlatformRouteUpdate,
  RouteChannel,
  RouteChannelMetrics,
  RouteChannelState,
} from '@/api/platformRoutes'
import type { TagTone } from '@/components/common/tag'
import { formatDate, formatNumber, formatRatioPercent } from '@/utils/format'
import { resolveModelName } from '@/utils/modelName'
import { rangeToQuery } from '@/views/Admin/AuditLogs/logic'
import type { RangeSelection } from '@/views/Insights/logic'

// 国内平台「采集方式」（主备渠道、切换时刻、观察指标、引用判定明细）的纯逻辑与文案。
// 指标只供参考：任何指标都不限制能否保存。

export const ROUTE_CHANNELS = ['app', 'web'] as const satisfies readonly RouteChannel[]
const CHANNEL_LABELS: Readonly<Record<string, string>> = {
  app: 'App',
  web: '网页端',
  // 主备设置里没有 api；任务监控用它标记国外平台与历史官方接口的检测。
  api: 'API',
}
export const routeChannelLabel = (channel: string) => CHANNEL_LABELS[channel] ?? channel

const number = (value: unknown) => {
  const parsed = Number(value ?? 0)
  return Number.isFinite(parsed) ? parsed : 0
}
export const routeName = (route: Pick<PlatformRoute, 'platformKey' | 'displayName'>) =>
  route.displayName?.trim() || resolveModelName(route.platformKey)

// ---------- 渠道状态 ----------

const UNAVAILABLE_LABELS: Readonly<Record<string, string>> = {
  entry_disabled: '入口已停用',
  switch_off: '开关已关闭',
  paused: '已暂停',
  no_account: '没有可用账号',
}
const DETAIL_LABELS: Readonly<Record<string, string>> = {
  APP_CONTENT_UNREADABLE: '读取不到回答内容',
}
/** 渠道不可用的说明；可用时为空串。 */
export function unavailableText(state: RouteChannelState | null | undefined): string {
  if (!state || state.available) return ''
  const label = UNAVAILABLE_LABELS[state.unavailableReason ?? ''] ?? '不可用'
  const detail = state.unavailableDetail?.trim()
  return detail ? `${label}（${DETAIL_LABELS[detail] ?? detail}）` : label
}
export function channelState(
  route: Pick<PlatformRoute, 'channels'>,
  channel: RouteChannel | null,
): RouteChannelState | null {
  return (channel && route.channels.find((item) => item.channel === channel)) || null
}
const usable = (route: PlatformRoute, channel: RouteChannel | null) =>
  channelState(route, channel)?.available === true

/** 按主备设置，新任务此刻会用哪个渠道；都不可用时为 null。 */
export function activeChannel(
  route: PlatformRoute,
  closing: RouteChannel | null = null,
): RouteChannel | null {
  return (
    [route.primaryChannel, route.backupChannel].find(
      (channel): channel is RouteChannel => channel !== closing && usable(route, channel),
    ) ?? null
  )
}
/** 一行摘要，如「主：网页端 · 备：App」；没有备用写「备：无」。 */
export function routeSummary(
  route: Pick<PlatformRoute, 'primaryChannel' | 'backupChannel'>,
): string {
  const backup = route.backupChannel ? routeChannelLabel(route.backupChannel) : '无'
  return `主：${routeChannelLabel(route.primaryChannel)} · 备：${backup}`
}
/**
 * 关闭某个渠道后，受影响的平台：正在用它采集的分为改用备用与停止采集；此刻由主渠道采集、以它为可用备用的
 * 会失去备用。备用本来就不可用的平台没有变化，不列。
 */
export function channelClosingImpact(routes: readonly PlatformRoute[], channel: RouteChannel) {
  const affected = routes.filter((route) => activeChannel(route) === channel)
  return {
    switched: affected.filter((route) => activeChannel(route, channel)).map(routeName),
    stopped: affected.filter((route) => !activeChannel(route, channel)).map(routeName),
    unbacked: routes
      .filter(
        (route) =>
          route.backupChannel === channel &&
          usable(route, channel) &&
          usable(route, route.primaryChannel),
      )
      .map(routeName),
  }
}

/** 最后修改人与时间；系统初始设置没有修改人。 */
export function routeModified(value: Pick<PlatformRoute, 'changedAt' | 'changedBy'>): string {
  if (!value.changedBy) return '尚未修改（系统初始设置）'
  const name = value.changedBy.name?.trim()
  return `最后修改：${name ? `${name} · ` : ''}${formatDate(value.changedAt)}`
}

// ---------- 修改主备 ----------

export interface RouteDraft {
  primaryChannel: RouteChannel
  backupChannel: RouteChannel | null
  trial: boolean
}
export function routeDraft(route: PlatformRoute): RouteDraft {
  return {
    primaryChannel: route.primaryChannel,
    backupChannel: route.backupChannel,
    trial: route.trial,
  }
}
export interface RouteOption {
  channel: RouteChannel
  label: string
  disabled: boolean
  /** 置灰原因，或仍可选但需要留意的状态。 */
  note: string
}
/** 入口停用或开关关闭时不能新选；这一项原来就在用的可以原样保存。没有账号、已暂停只提示。 */
function selectable(route: PlatformRoute, channel: RouteChannel, current: RouteChannel | null) {
  const reason = channelState(route, channel)?.unavailableReason
  return channel === current || (reason !== 'entry_disabled' && reason !== 'switch_off')
}
export function routeOptions(
  route: PlatformRoute,
  draft: RouteDraft,
  role: 'primary' | 'backup',
): RouteOption[] {
  const current = role === 'primary' ? route.primaryChannel : route.backupChannel
  return ROUTE_CHANNELS.map((channel) => {
    const taken = role === 'backup' && channel === draft.primaryChannel
    return {
      channel,
      label: routeChannelLabel(channel),
      disabled: taken || !selectable(route, channel, current),
      note: taken ? '已是主渠道' : unavailableText(channelState(route, channel)),
    }
  })
}
/** 下拉框收起时的文字：按当前草稿显示渠道名，不带选项备注（备注说的是能不能选，对调主备后会与实际相反）。 */
export function routeSelectionLabel(channel: RouteChannel | null): string {
  return channel ? routeChannelLabel(channel) : '不设置'
}
/** 换主渠道；新主渠道原来是备用时，备用换成原来的主渠道，不能选则不设置。 */
export function withPrimary(
  route: PlatformRoute,
  draft: RouteDraft,
  primaryChannel: RouteChannel,
): RouteDraft {
  if (draft.backupChannel !== primaryChannel) return { ...draft, primaryChannel }
  const previous = draft.primaryChannel
  const swapped =
    previous !== primaryChannel && selectable(route, previous, route.backupChannel)
      ? previous
      : null
  return { ...draft, primaryChannel, backupChannel: swapped }
}
export function buildRouteBody(route: PlatformRoute, draft: RouteDraft): PlatformRouteUpdate {
  return {
    expectedVersion: number(route.version),
    primaryChannel: draft.primaryChannel,
    backupChannel: draft.backupChannel,
    trial: draft.trial,
  }
}

// ---------- 切换时刻 ----------

export const SWITCH_HOURS_ERROR = '切换时刻须为 1–12 之间的整数小时。'
/** 通过返回小时数，否则返回 null。 */
export function parseSwitchHours(value: number | string): number | null {
  const text = String(value ?? '').trim()
  const hours = /^\d{1,2}$/.test(text) ? Number(text) : 0
  return hours >= 1 && hours <= 12 ? hours : null
}
export function buildSettingsBody(
  settings: PlatformRouteSettings,
  switchAfterHours: number,
): PlatformRouteSettingsUpdate {
  return { expectedVersion: number(settings.version), switchAfterHours }
}

export interface CapacityGap {
  name: string
  capacity: number
  tasks: number
}
/** 调小切换时刻后，主渠道预计做不完一轮的平台（按小时数等比估算）；没有备用的平台不受切换时刻影响。 */
export function capacityGapsAfter(
  routes: readonly PlatformRoute[],
  metrics: PlatformRouteMetricsView | null | undefined,
  oldHours: number,
  newHours: number,
): CapacityGap[] {
  if (!metrics || newHours >= oldHours) return []
  return routes.flatMap((route) => {
    const row = platformMetrics(metrics, route.platformKey)
    if (!route.backupChannel || !row || row.capacityBeforeSwitch == null) return []
    const capacity = Math.floor((number(row.capacityBeforeSwitch) * newHours) / oldHours)
    const tasks = number(row.maxRoundTasks)
    return capacity < tasks ? [{ name: routeName(route), capacity, tasks }] : []
  })
}

// ---------- 指标 ----------

export const NO_SAMPLE = '暂无样本'
export function platformMetrics(
  metrics: PlatformRouteMetricsView | null | undefined,
  platformKey: string,
): PlatformRouteMetrics | null {
  return metrics?.platforms.find((item) => item.platformKey === platformKey) ?? null
}
/** 比率；没有样本时不显示 0%。 */
export const rateText = (value: unknown) => {
  const text = formatRatioPercent(value)
  return text === '—' ? NO_SAMPLE : text
}
export interface ChannelStats {
  success: string
  citation: string
  lowCitation: boolean
  /** 有引用判定时才有，如「无引用 90 · 不足 80% 35」。 */
  citationDetail: string
  /** 有条目没有上报展示总数或来源条数时的提示。 */
  totalsNote: string
  duplicates: string
}
export function channelStats(row: PlatformRouteMetrics | null, channel: RouteChannel) {
  const item: RouteChannelMetrics | undefined = row?.channels.find(
    (entry) => entry.channel === channel,
  )
  const attempts = number(item?.attempts)
  const success = rateText(item?.successRate)
  return {
    success: item?.successRate == null ? success : `${success}（${formatNumber(attempts)} 次）`,
    citation: rateText(item?.citationRate),
    lowCitation: item?.lowCitationAlert === true,
    citationDetail: number(item?.citationJudged)
      ? `无引用 ${formatNumber(item!.noCitations)} · 不足 80% ${formatNumber(item!.belowMinimum)}`
      : '',
    totalsNote: number(item?.totalsNotReported)
      ? `${formatNumber(item!.totalsNotReported)} 条未上报条数，合格率可能不准`
      : '',
    duplicates: item ? formatNumber(number(item.duplicateSends)) : NO_SAMPLE,
  } satisfies ChannelStats
}

const BACKUP_REASON_LABELS: Readonly<Record<string, string>> = {
  primary_unavailable: '主渠道不可用',
  terminal_failure: '主渠道明确失败',
  citation_unqualified: '引用不合格',
  retry_paused: '重试次数用尽',
  switch_due: '到切换时刻',
  lease_lost: '采集中断',
}
/** 备用补采占比与触发原因，如「52% · 引用不合格 125、到切换时刻 18」。 */
export function backupText(row: PlatformRouteMetrics | null): string {
  if (row?.backup.share == null) return NO_SAMPLE
  const counts = new Map<string, number>()
  for (const { reason, count } of row.backup.reasons) {
    const label = BACKUP_REASON_LABELS[reason] ?? '其他'
    if (number(count)) counts.set(label, (counts.get(label) ?? 0) + number(count))
  }
  const reasons = [...counts]
    .sort((a, b) => b[1] - a[1])
    .map(([label, count]) => `${label} ${formatNumber(count)}`)
  return [rateText(row.backup.share), reasons.join('、')].filter(Boolean).join(' · ')
}
/** 产能不足的提示；足够或没有数据时为空串。只提示，不影响保存。 */
export function capacityWarning(route: PlatformRoute, row: PlatformRouteMetrics | null): string {
  if (row?.capacityBeforeSwitch == null || row.maxRoundTasks == null) return ''
  const capacity = number(row.capacityBeforeSwitch)
  const tasks = number(row.maxRoundTasks)
  if (capacity >= tasks) return ''
  const rest = route.backupChannel ? '其余会转到备用渠道' : '没有备用渠道，其余由主渠道继续采到截止'
  return `主渠道切换前约可完成 ${formatNumber(capacity)} 条，单轮最多 ${formatNumber(tasks)} 条，${rest}`
}

// ---------- 引用判定明细 ----------

/** 明细接口的时间跨度上限。 */
export const CITATION_CHECKS_MAX_DAYS = 31
export const CITATION_CHECKS_PAGE_SIZE = 20

export interface CitationCheckFilters {
  /** null = 两个渠道。 */
  channel: RouteChannel | null
  /** null = 全部不合格（接口默认）。 */
  verdict: CitationVerdict | null
  range: RangeSelection
}
/** 默认：不合格的、近 7 天，带入点开的渠道。 */
export function defaultCheckFilters(channel: RouteChannel | null): CitationCheckFilters {
  return { channel, verdict: null, range: { preset: '7d' } }
}
export function citationChecksQuery(
  platformKey: string,
  filters: CitationCheckFilters,
  now = new Date(),
): CitationChecksQuery {
  return {
    platformKey,
    ...(filters.channel ? { channel: filters.channel } : {}),
    ...(filters.verdict ? { verdict: filters.verdict } : {}),
    ...rangeToQuery(filters.range, now),
  }
}
export const VERDICT_OPTIONS: readonly { value: CitationVerdict; label: string }[] = [
  { value: 'none', label: '无引用' },
  { value: 'below_minimum', label: '不足 80%' },
  { value: 'qualified', label: '合格' },
]
/** 旧采集端自行判为不合格、又没有给出条数：分不清是无引用还是不足 80%。 */
const uncounted = (item: Pick<CitationCheck, 'verdict' | 'basis' | 'citationsDisplayed'>) =>
  item.verdict === 'below_minimum' && item.basis === 'collector' && item.citationsDisplayed == null
export function checkVerdictTag(
  item: Pick<CitationCheck, 'verdict' | 'basis' | 'citationsDisplayed'>,
): { label: string; tone: TagTone } {
  return uncounted(item) ? { label: '未上报条数', tone: 'warn' } : verdictTag(item.verdict)
}
export function verdictTag(verdict: string): { label: string; tone: TagTone } {
  return {
    label: VERDICT_OPTIONS.find((item) => item.value === verdict)?.label ?? verdict,
    tone: verdict === 'qualified' ? 'good' : 'warn',
  }
}
export function displayedText(item: Pick<CitationCheck, 'citationsDisplayed'>): string {
  return item.citationsDisplayed == null ? '未上报' : formatNumber(item.citationsDisplayed)
}
/** 旧采集端只提交了部分来源、没有上报总数：此时的展示条数是提交条数。 */
export const totalsMissing = (item: Pick<CitationCheck, 'basis'>) =>
  item.basis === 'submitted_partial'
export function emptyChecksText(filters: CitationCheckFilters): string {
  return filters.verdict === null ? '没有不合格的回答' : '没有符合条件的回答'
}
