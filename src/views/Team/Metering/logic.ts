import { fromDate, getLocalTimeZone, parseDate, toCalendarDate } from '@internationalized/date'
import type { CreditUsage, CreditUsageLatest } from '@/api/credits'
import type { SubscriptionPlan, TenantSubscription } from '@/api/subscription'
import { CHART_BRAND, CHART_NEUTRAL, CHART_SERIES } from '@/components/charts/theme'
import type { Schema } from '@/types'
import { formatNumber } from '@/utils/format'
import { resolveModelName } from '@/utils/modelName'
import {
  FREE_TRIAL,
  periodProgress,
  toCount,
  type PeriodProgress,
} from '@/views/Subscription/logic'

export type CreditUsageType = Schema<'CreditUsageType'>
export type TypeFilter = 'all' | CreditUsageType
export type PeriodPreset = 'period' | 'last30'

export const DEFAULT_TIME_ZONE = 'Asia/Shanghai'

// ---------- 日期 ----------

function resolveZone(timeZone?: string): string {
  const zone = timeZone?.trim()
  if (!zone) return getLocalTimeZone() || DEFAULT_TIME_ZONE
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: zone })
    return zone
  } catch {
    return getLocalTimeZone() || DEFAULT_TIME_ZONE
  }
}

/** 某一时刻在指定时区的当地日期（YYYY-MM-DD）；时区无效时退回浏览器时区。 */
export function localDay(instant: Date | string, timeZone?: string): string {
  return toCalendarDate(fromDate(new Date(instant), resolveZone(timeZone))).toString()
}

/** `yyyy-MM-dd HH:mm:ss`（指定时区）；无效值显示「—」。 */
export function formatDateTime(value: unknown, timeZone?: string): string {
  if (typeof value !== 'string' || !value) return '—'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return '—'
  const parts = new Intl.DateTimeFormat('sv-SE', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
    timeZone: resolveZone(timeZone),
  }).format(date)
  // sv-SE 的分隔已是 `-` 与 `:`，小时 24 在部分引擎会输出为 "24"，统一规范化。
  return parts.replace(' 24:', ' 00:')
}

/** 当地日期列表（含首尾）；跨度超过 400 天或起止颠倒时只返回起点。 */
export function dayRange(from: string, to: string): string[] {
  let start: ReturnType<typeof parseDate>
  let end: ReturnType<typeof parseDate>
  try {
    start = parseDate(from)
    end = parseDate(to)
  } catch {
    return []
  }
  if (end.compare(start) < 0 || end.compare(start) > 400) return [from]
  const dates: string[] = []
  for (let day = start; day.compare(end) <= 0; day = day.add({ days: 1 }))
    dates.push(day.toString())
  return dates
}

// ---------- 套餐状态 ----------

export type PlanTone = 'active' | 'expired' | 'trial'
export interface PlanStatus {
  label: '生效中' | '订阅已到期' | '免费体验'
  tone: PlanTone
}

/** PRD §8：free_trial → 免费体验；expiresAt 早于当前 → 订阅已到期；否则生效中。 */
export function planStatus(subscription: TenantSubscription, now: Date = new Date()): PlanStatus {
  if (subscription.plan.code === FREE_TRIAL) return { label: '免费体验', tone: 'trial' }
  const expires = subscription.expiresAt ? new Date(subscription.expiresAt) : null
  if (expires && !Number.isNaN(expires.getTime()) && expires.getTime() < now.getTime())
    return { label: '订阅已到期', tone: 'expired' }
  return { label: '生效中', tone: 'active' }
}

// ---------- 周期窗口 ----------

export interface PeriodWindow {
  /** 当地自然日 yyyy-MM-dd（含）。 */
  from: string
  /** 当地自然日 yyyy-MM-dd（含），不晚于今天。 */
  to: string
  label: '当前周期' | '近30天'
  preset: PeriodPreset
}

/**
 * 当前周期 = `period.startedAt`–`period.endsAt` 在团队时区的当地日期（结束时刻为开区间，故减 1 毫秒），
 * 并把终点截到今天；无周期（免费体验）或选择「近 30 天」时取今天起往前 30 个当地自然日。
 */
export function periodWindow(
  subscription: TenantSubscription | null,
  now: Date = new Date(),
  timeZone?: string,
  preset: PeriodPreset = 'period',
): PeriodWindow {
  const zone = resolveZone(timeZone)
  const today = localDay(now, zone)
  const period = subscription?.period
  if (preset === 'period' && period) {
    const started = new Date(period.startedAt)
    const ends = new Date(period.endsAt)
    if (!Number.isNaN(started.getTime()) && !Number.isNaN(ends.getTime())) {
      const from = localDay(started, zone)
      const lastDay = localDay(new Date(ends.getTime() - 1), zone)
      let to = lastDay < today ? lastDay : today
      if (to < from) to = from
      return { from, to, label: '当前周期', preset: 'period' }
    }
  }
  return {
    from: parseDate(today).subtract({ days: 29 }).toString(),
    to: today,
    label: '近30天',
    preset: 'last30',
  }
}

// ---------- 下一档套餐 ----------

/** 目录按 sortOrder 升序；当前为最高档、未知编码或后续均已停用时为 null。 */
export function nextPlan(
  plans: SubscriptionPlan[],
  currentCode: string | null,
): SubscriptionPlan | null {
  if (!currentCode) return null
  const ordered = [...plans].sort((a, b) => Number(a.sortOrder) - Number(b.sortOrder))
  const index = ordered.findIndex((plan) => plan.code === currentCode)
  if (index < 0) return null
  return ordered.slice(index + 1).find((plan) => plan.enabled !== false) ?? null
}

/** 升级可解锁的引擎数 = 下一档 engineCount − 当前 engineCount，最小 0。 */
export function unlockEngines(
  current: SubscriptionPlan | null,
  next: SubscriptionPlan | null,
): number {
  if (!current || !next) return 0
  return Math.max(0, (toCount(next.engineCount) ?? 0) - (toCount(current.engineCount) ?? 0))
}

// ---------- 配额卡 ----------

export type QuotaTone = 'normal' | 'warn' | 'full'
export type QuotaKey = 'brands' | 'members' | 'prompts' | 'competitors'
export interface QuotaCardView {
  key: QuotaKey
  label: string
  current: number
  /** null 表示不限。 */
  limit: number | null
  unit: string
  /** 0–1；不限或上限为 0 时为 0。 */
  ratio: number
  tone: QuotaTone
  to: string
}

export function quotaTone(current: number, limit: number | null): QuotaTone {
  if (limit === null || limit <= 0) return 'normal'
  const ratio = current / limit
  if (ratio >= 1) return 'full'
  if (ratio >= 0.8) return 'warn'
  return 'normal'
}

function quotaCard(
  key: QuotaKey,
  label: string,
  unit: string,
  to: string,
  current: number,
  limit: number | null,
): QuotaCardView {
  const ratio = limit === null || limit <= 0 ? 0 : Math.min(1, current / limit)
  return { key, label, current, limit, unit, ratio, tone: quotaTone(current, limit), to }
}

/** 四配额卡；竞品追踪为团队合计：current 求和，任一品牌不限则整体不限。 */
export function quotaCards(usage: TenantSubscription['usage'] | null | undefined): QuotaCardView[] {
  if (!usage) return []
  const competitorCurrent = usage.competitors.reduce(
    (sum, item) => sum + (toCount(item.current) ?? 0),
    0,
  )
  const competitorLimit = usage.competitors.some((item) => toCount(item.limit) === null)
    ? null
    : usage.competitors.reduce((sum, item) => sum + (toCount(item.limit) ?? 0), 0)
  return [
    quotaCard(
      'brands',
      '监控品牌',
      '个',
      '/team/brands',
      toCount(usage.brands.current) ?? 0,
      toCount(usage.brands.limit),
    ),
    quotaCard(
      'members',
      '团队成员',
      '位',
      '/team/members',
      toCount(usage.members.current) ?? 0,
      toCount(usage.members.limit),
    ),
    quotaCard(
      'prompts',
      '用户提问',
      '条',
      '/prompts',
      toCount(usage.prompts.current) ?? 0,
      toCount(usage.prompts.limit),
    ),
    quotaCard(
      'competitors',
      '竞品追踪',
      '个',
      '/team/brands',
      competitorCurrent,
      usage.competitors.length ? competitorLimit : null,
    ),
  ]
}

// ---------- 用量类型 ----------

export interface UsageTypeMeta {
  label: string
  /** 量词：篇 / 条。 */
  unit: string
  color: string
}
export const USAGE_TYPES: Record<CreditUsageType, UsageTypeMeta> = {
  article_generation: { label: 'AI 文章生成', unit: '篇', color: CHART_BRAND },
  prompt_monitoring: { label: 'AI 回答采集', unit: '条', color: CHART_SERIES[0] },
  article_monitoring: { label: '文章监控', unit: '轮', color: CHART_SERIES[1] },
  // 子任务 B 新增的计费类型（智能微调 40 积分/次）；堆叠顺序与筛选芯片由编辑器前端（子任务 D）接入。
  article_refine: { label: '智能微调', unit: '次', color: CHART_SERIES[2] },
  other: { label: '其他', unit: '条', color: CHART_NEUTRAL },
}
/** 堆叠顺序固定，避免切换区间时颜色/层次跳动。 */
export const USAGE_ORDER: CreditUsageType[] = [
  'article_generation',
  'prompt_monitoring',
  'article_monitoring',
  'other',
]

export function usageTypeMeta(type: string): UsageTypeMeta {
  return USAGE_TYPES[type as CreditUsageType] ?? USAGE_TYPES.other
}

/** 积分数：整数不带小数，非整数最多两位。 */
export function formatUsage(value: unknown): string {
  return formatNumber(value, 2)
}

export interface TypeChip {
  value: TypeFilter
  label: string
}
/** 「全部」始终存在；其余只列区间内有消耗（credits > 0）的类型，按固定顺序。 */
export function typeChips(view: CreditUsage | null | undefined): TypeChip[] {
  const chips: TypeChip[] = [{ value: 'all', label: '全部' }]
  if (!view) return chips
  const present = new Set(
    view.totals.filter((item) => (toCount(item.credits) ?? 0) > 0).map((item) => item.type),
  )
  for (const type of USAGE_ORDER)
    if (present.has(type)) chips.push({ value: type, label: USAGE_TYPES[type].label })
  return chips
}

export interface UsageSeriesItem {
  type: CreditUsageType
  label: string
  color: string
  values: number[]
}
export interface UsageSeries {
  dates: string[]
  series: UsageSeriesItem[]
}
/** 堆叠柱数据：X 轴为区间内全部当地自然日（无消耗日补 0）；类型切片非「全部」时只含该类型。 */
export function usageSeries(
  view: CreditUsage | null | undefined,
  typeFilter: TypeFilter,
): UsageSeries {
  if (!view) return { dates: [], series: [] }
  const dates = dayRange(view.from, view.to)
  const byDate = new Map(view.days.map((day) => [day.date, day] as const))
  for (const day of view.days) if (!byDate.has(day.date)) byDate.set(day.date, day)
  const present = new Set<CreditUsageType>()
  for (const day of view.days)
    for (const item of day.items) if ((toCount(item.credits) ?? 0) > 0) present.add(item.type)
  const types = USAGE_ORDER.filter((type) =>
    typeFilter === 'all' ? present.has(type) : type === typeFilter,
  )
  const axis = dates.length ? dates : view.days.map((day) => day.date)
  const series = types.map((type) => ({
    type,
    label: USAGE_TYPES[type].label,
    color: USAGE_TYPES[type].color,
    values: axis.map((date) => {
      const day = byDate.get(date)
      if (!day) return 0
      return day.items
        .filter((item) => item.type === type)
        .reduce((sum, item) => sum + (toCount(item.credits) ?? 0), 0)
    }),
  }))
  return { dates: axis, series }
}

export interface UsageStats {
  total: number
  activeDays: number
  /** 总和 ÷ 活跃日数；无活跃日为 null。 */
  average: number | null
}
/** 「全部」直接取后端合计（AC08 对账）；单一类型按日重算。 */
export function usageStats(
  view: CreditUsage | null | undefined,
  typeFilter: TypeFilter,
): UsageStats {
  if (!view) return { total: 0, activeDays: 0, average: null }
  let total: number
  let activeDays: number
  if (typeFilter === 'all') {
    total = toCount(view.totalCredits) ?? 0
    activeDays = toCount(view.activeDays) ?? 0
  } else {
    total = 0
    activeDays = 0
    for (const day of view.days) {
      const credits = day.items
        .filter((item) => item.type === typeFilter)
        .reduce((sum, item) => sum + (toCount(item.credits) ?? 0), 0)
      if (credits > 0) {
        total += credits
        activeDays++
      }
    }
  }
  return { total, activeDays, average: activeDays > 0 ? total / activeDays : null }
}

/** 「AI 回答采集」展开后的一个平台。 */
export interface BreakdownPlatform {
  /** 取不到平台的历史消耗为空串，显示「其他」。 */
  platformKey: string
  label: string
  credits: number
  count: number
  /** 「n 条」。 */
  detail: string
}
export interface BreakdownRow {
  type: CreditUsageType
  label: string
  color: string
  credits: number
  count: number
  /** 占比 0–100（未取整）。 */
  share: number
  unit: string
  /** 每单位均价；count 为 0 时 null。 */
  perUnit: number | null
  /** 「n 篇 · 约 x 积分/篇」。 */
  detail: string
  /** 按平台的明细，积分降序、「其他」在最后；没有平台信息的类型为空数组。 */
  platforms: BreakdownPlatform[]
}
/**
 * 右栏明细：后端按「类型 + 平台」分条，这里先按类型合计，每个类型一行，按积分降序；
 * 占比以后端 totalCredits 为分母（为 0 时按各类型之和）。
 */
export function breakdownRows(view: CreditUsage | null | undefined): BreakdownRow[] {
  if (!view) return []
  const byType = new Map<
    CreditUsageType,
    { credits: number; count: number; platforms: Map<string, { credits: number; count: number }> }
  >()
  for (const item of view.totals) {
    const credits = toCount(item.credits) ?? 0
    if (credits <= 0) continue
    const count = toCount(item.count) ?? 0
    const entry = byType.get(item.type) ?? { credits: 0, count: 0, platforms: new Map() }
    entry.credits += credits
    entry.count += count
    const key = item.platformKey ?? ''
    const platform = entry.platforms.get(key) ?? { credits: 0, count: 0 }
    entry.platforms.set(key, {
      credits: platform.credits + credits,
      count: platform.count + count,
    })
    byType.set(item.type, entry)
  }
  const sum = [...byType.values()].reduce((acc, entry) => acc + entry.credits, 0)
  const denominator =
    (toCount(view.totalCredits) ?? 0) > 0 ? (toCount(view.totalCredits) ?? 0) : sum
  return [...byType.entries()]
    .sort(([, a], [, b]) => b.credits - a.credits)
    .map(([type, { credits, count, platforms }]) => {
      const meta = usageTypeMeta(type)
      const perUnit = count > 0 ? credits / count : null
      const quantity = `${formatUsage(count)} ${meta.unit}`
      return {
        type,
        label: meta.label,
        color: meta.color,
        credits,
        count,
        share: denominator > 0 ? (credits / denominator) * 100 : 0,
        unit: meta.unit,
        perUnit,
        detail:
          perUnit === null
            ? quantity
            : `${quantity} · 约 ${formatUsage(perUnit)} 积分/${meta.unit}`,
        platforms: [...platforms.keys()].some(Boolean)
          ? [...platforms.entries()]
              .sort(([a, x], [b, y]) => Number(!a) - Number(!b) || y.credits - x.credits)
              .map(([platformKey, item]) => ({
                platformKey,
                label: platformKey ? resolveModelName(platformKey) : '其他',
                ...item,
                detail: `${formatUsage(item.count)} ${meta.unit}`,
              }))
          : [],
      }
    })
}

// ---------- 最新消耗 ----------

/** 相对时间：刚刚 / n 分钟前 / n 小时前 / n 天前；未来时间按「刚刚」处理。 */
export function relativeTime(instant: string, now: Date = new Date()): string {
  const date = new Date(instant)
  if (Number.isNaN(date.getTime())) return '—'
  const seconds = Math.max(0, Math.floor((now.getTime() - date.getTime()) / 1000))
  if (seconds < 60) return '刚刚'
  const minutes = Math.floor(seconds / 60)
  if (minutes < 60) return `${minutes} 分钟前`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `${hours} 小时前`
  return `${Math.floor(hours / 24)} 天前`
}

export interface LatestText {
  /** 「-100」形式的金额。 */
  amount: string
  /** 「AI 文章生成 · 11 天前」。 */
  caption: string
}
export function latestText(
  latest: CreditUsageLatest | null | undefined,
  now: Date = new Date(),
): LatestText | null {
  if (!latest) return null
  const credits = toCount(latest.credits) ?? 0
  return {
    amount: `-${formatUsage(Math.abs(credits))}`,
    caption: `${usageTypeMeta(latest.type).label} · ${relativeTime(latest.occurredAt, now)}`,
  }
}

// ---------- 积分进度 ----------

export interface CreditProgress extends PeriodProgress {
  /** 可用积分（订阅 usage.availableCredits）。 */
  available: number
  /** 重置时刻（period.endsAt）；无周期为 null。 */
  resetAt: string | null
  /** 「周期发放 X · 已用 Y%」或「一次性赠送 X · 已用 Y%」。 */
  caption: string
}
export function creditProgress(subscription: TenantSubscription | null): CreditProgress | null {
  const progress = periodProgress(subscription)
  if (!subscription || !progress) return null
  const percent = formatNumber(progress.ratio * 100, 2)
  return {
    ...progress,
    available: toCount(subscription.usage.availableCredits) ?? 0,
    resetAt: subscription.period?.endsAt ?? null,
    caption: `${progress.oneTime ? '一次性赠送' : '周期发放'} ${formatUsage(progress.quota)} · 已用 ${percent}%`,
  }
}

/** PRD §8：可用积分 / 发放额度 < 10% 时余额偏低；额度为 0 时不提示。 */
export function lowBalance(subscription: TenantSubscription | null): boolean {
  const progress = periodProgress(subscription)
  if (!subscription || !progress || progress.quota <= 0) return false
  const available = toCount(subscription.usage.availableCredits) ?? 0
  return available / progress.quota < 0.1
}
