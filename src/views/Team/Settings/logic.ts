import type { SubscriptionPlan, TenantSubscription } from '@/api/subscription'
import type { TeamBrandTarget, TeamSummary } from '@/api/team'
import type { Schema } from '@/types'
import { formatDay } from '@/utils/format'
import { formatLimit, periodProgress, toCount } from '@/views/Subscription/logic'

export type TeamSummaryTotals = Schema<'TeamSummaryTotals'>
type Usage = TenantSubscription['usage']
type UsageItem = Usage['brands']

/** 配额条颜色：占用 ≥ 100% 红色，≥ 80% 橙色，其余品牌色（prd §8）。 */
export type Tone = 'primary' | 'amber' | 'rose'

/** 积分可用 / 周期发放低于 10% 时提示「余额偏低」（prd §8）。 */
export const LOW_BALANCE_THRESHOLD = 0.1
/** 计量中心卡进度条 ≥ 90% 转红（prd §5.4）。 */
export const METERING_ALERT_THRESHOLD = 0.9

export interface CardView {
  /** 主数值文案；数据未加载时为「—」。 */
  value: string
  /** 脚注文案；为空时不渲染。 */
  foot: string
  /** 进度条 0–1；缺省不渲染进度条。 */
  ratio?: number
  tone?: Tone
}

export function quotaTone(occupancy: number | null): Tone {
  if (occupancy === null) return 'primary'
  if (occupancy >= 1) return 'rose'
  if (occupancy >= 0.8) return 'amber'
  return 'primary'
}

export interface QuotaView {
  current: number
  /** null 表示不限。 */
  limit: number | null
  /** 0–1（已夹紧，供进度条使用）；不限或上限为 0 时为 0。 */
  ratio: number
  tone: Tone
}

/** 用量项 → 当前值、上限、进度与颜色；颜色按未夹紧的占用率判断。 */
export function quotaView(item: UsageItem | null | undefined): QuotaView {
  const current = Math.max(0, toCount(item?.current) ?? 0)
  const limit = toCount(item?.limit)
  const occupancy = limit !== null && limit > 0 ? current / limit : null
  return {
    current,
    limit,
    ratio: occupancy === null ? 0 : Math.min(1, occupancy),
    tone: quotaTone(occupancy),
  }
}

/** 品牌管理卡：「a / b 个品牌」+ 配额条 + 竞品合计（优先团队汇总，缺省回退到订阅用量按品牌求和）。 */
export function brandCard(
  usage: Usage | null | undefined,
  totals: TeamSummaryTotals | null | undefined,
): CardView {
  if (!usage) return { value: '—', foot: '前往管理' }
  const quota = quotaView(usage.brands)
  const competitors =
    toCount(totals?.competitorCount) ??
    usage.competitors.reduce((sum, item) => sum + (toCount(item.current) ?? 0), 0)
  return {
    value: `${quota.current} / ${formatLimit(quota.limit)} 个品牌`,
    ratio: quota.ratio,
    tone: quota.tone,
    foot: `已配置 ${competitors} 个竞品 · 前往管理`,
  }
}

/** 按引擎代码去重（忽略 provider 与大小写），保留首次出现顺序。 */
export function uniqueEngines(targets: readonly TeamBrandTarget[] | null | undefined) {
  const seen = new Set<string>()
  const result: TeamBrandTarget[] = []
  for (const target of targets ?? []) {
    const key = target.engine.trim().toLowerCase()
    if (!key || seen.has(key)) continue
    seen.add(key)
    result.push(target)
  }
  return result
}

export interface MonitoringCardView extends CardView {
  engines: TeamBrandTarget[]
}

/** 大模型监控配置卡：团队去重引擎数 + 引擎图标 + 套餐日级监控频次。 */
export function monitoringCard(
  summary: TeamSummary | null | undefined,
  plan: SubscriptionPlan | null | undefined,
): MonitoringCardView {
  const engines = uniqueEngines(summary?.enabledEngines)
  const limit = toCount(plan?.dailyMonitoringLimit)
  return {
    value: summary ? `${engines.length} 个平台已启用` : '—',
    engines,
    foot: limit === null ? '前往配置' : `${limit} 次/天 · 前往配置`,
  }
}

/** 提问分组卡（D07）：有分组显示计数，无分组显示引导文案。 */
export function promptGroupCard(totals: TeamSummaryTotals | null | undefined): CardView {
  const count = toCount(totals?.promptGroupCount)
  if (count === null) return { value: '—', foot: '前往管理' }
  if (count > 0) return { value: `${count} 个分组`, foot: '前往管理' }
  return { value: '尚未创建分组', foot: '创建分组，便于筛选与管理用户提问' }
}

/** 成员&邀请卡：「a / b 名成员」+ 配额条。 */
export function memberCard(usage: Usage | null | undefined): CardView {
  const foot = '查看成员角色与品牌权限'
  if (!usage) return { value: '—', foot }
  const quota = quotaView(usage.members)
  return {
    value: `${quota.current} / ${formatLimit(quota.limit)} 名成员`,
    ratio: quota.ratio,
    tone: quota.tone,
    foot,
  }
}

export interface MeteringCardView extends CardView {
  lowBalance: boolean
}

/**
 * 计量中心卡：套餐名 + 积分已用进度（付费取周期，免费体验取一次性赠送）；
 * 可用积分 / 发放额度 < 10% 时追加「余额偏低」。
 */
export function meteringCard(
  subscription: TenantSubscription | null | undefined,
): MeteringCardView {
  const progress = periodProgress(subscription ?? null)
  if (!subscription || !progress) return { value: '—', foot: '', lowBalance: false }
  const prompts = quotaView(subscription.usage.prompts)
  const percent = Math.round(progress.ratio * 100)
  const available = Math.max(0, toCount(subscription.usage.availableCredits) ?? 0)
  const lowBalance = progress.quota > 0 && available / progress.quota < LOW_BALANCE_THRESHOLD
  return {
    value: subscription.plan.name,
    ratio: progress.ratio,
    tone: progress.ratio >= METERING_ALERT_THRESHOLD ? 'rose' : 'primary',
    foot: `提问 ${prompts.current}/${formatLimit(prompts.limit)} · 积分已用 ${percent}%${
      lowBalance ? '，余额偏低' : ''
    }`,
    lowBalance,
  }
}

/** 页头副文案：auth/me 没有团队创建时间，用订阅生效时间；无订阅或日期无效时返回空串。 */
export function subscriptionStartedText(
  subscription: TenantSubscription | null | undefined,
): string {
  const day = formatDay(subscription?.startedAt)
  return day === '—' ? '' : `订阅起始于 ${day}`
}

/** 团队头像首字：取首个非空白字符（按码点）；空名返回「?」。 */
export function teamInitial(name: string | null | undefined): string {
  const first = Array.from((name ?? '').trim())[0]
  return first ? first.toUpperCase() : '?'
}
