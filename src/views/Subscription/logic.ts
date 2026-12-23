import type { SubscriptionPlan, TenantSubscription } from '@/api/subscription'
import { ApiError } from '@/utils/request'
import { DOMESTIC_ENGINES, INTERNATIONAL_ENGINES, type ModelGroup } from '@/utils/modelGroup'
import { resolveModelName } from '@/utils/modelName'

export const FREE_TRIAL = 'free_trial'

export function toCount(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null
  const number = Number(value)
  return Number.isFinite(number) ? number : null
}

/** 上限：明确的 null → ∞；未加载/非法值 → —；否则千分位整数。 */
export function formatLimit(value: unknown): string {
  if (value === null) return '∞'
  const count = toCount(value)
  return count === null ? '—' : count.toLocaleString('zh-CN', { maximumFractionDigits: 0 })
}

export function formatCredits(value: unknown): string {
  const count = toCount(value)
  return count === null ? '—' : count.toLocaleString('zh-CN', { maximumFractionDigits: 0 })
}

/**
 * 套餐卡片与对比表：按 sortOrder 升序，含体验版；停用的套餐（如入门版、标准版）不再展示，
 * 但当前团队仍订阅它时保留，避免当前套餐从页面上消失。
 */
export function planOrder(plans: SubscriptionPlan[], currentCode: string | null = null): SubscriptionPlan[] {
  return [...plans]
    .filter((plan) => plan.enabled || plan.code === currentCode)
    .sort((a, b) => Number(a.sortOrder) - Number(b.sortOrder))
}

// ---------- 价格（仅展示月付；开通仍走卡密兑换） ----------

/** ¥88、¥88.5：整数不带小数，否则保留两位。 */
export function formatPrice(value: number): string {
  const rounded = Math.round(value * 100) / 100
  return `¥${rounded.toLocaleString('zh-CN', {
    minimumFractionDigits: Number.isInteger(rounded) ? 0 : 2,
    maximumFractionDigits: 2,
  })}`
}

export interface PriceView {
  /** 大字：¥88、免费、价格待定。 */
  amount: string
  /** 单位：/月；免费或待定时为空。 */
  unit: string
}
/**
 * 只展示月付价格（季付 / 年付不展示，后端折扣字段忽略）。
 * 未定价（null / 非法值）显示「价格待定」，0 显示「免费」，不把未定价当成免费。
 */
export function priceView(plan: SubscriptionPlan): PriceView {
  const price = toCount(plan.pricing?.monthlyPrice)
  if (price === null || price < 0) return { amount: '价格待定', unit: '' }
  if (price === 0) return { amount: '免费', unit: '' }
  return { amount: formatPrice(price), unit: '/月' }
}

/**
 * 额度行的颜色：体验版红字（免费额度有限），付费套餐绿字；当前套餐同样按此着色。
 * 只有非当前的付费套餐带上升箭头，表示升级后可获得的额度。
 */
export function limitTone(plan: SubscriptionPlan, isCurrent: boolean): { tone: 'bad' | 'good'; arrow: boolean } {
  if (plan.code === FREE_TRIAL) return { tone: 'bad', arrow: false }
  return { tone: 'good', arrow: !isCurrent }
}

/** 套餐包含的大模型范围：体验版只含国内大模型，付费套餐含国内与国外全部大模型。 */
export function planModelScope(plan: Pick<SubscriptionPlan, 'code'>): {
  groups: ModelGroup[]
  label: string
} {
  return plan.code === FREE_TRIAL
    ? { groups: ['domestic'], label: '国内大模型' }
    : { groups: ['domestic', 'international'], label: '全部大模型' }
}

/**
 * 套餐卡片展示的大模型：按套餐范围取国内 / 国外名单（顺序同 modelGroup.ts）。
 * available 为采集目标目录（GET /collection-targets）里的引擎代码时，只保留目录中仍有的模型——
 * 后台在全系统停用的模型已被目录剔除，不再出现在套餐卡片上；null / undefined（未登录或读取失败）时用完整名单。
 */
export function planEngines(
  plan: Pick<SubscriptionPlan, 'code'>,
  available?: readonly string[] | null,
): { key: string; label: string }[] {
  const { groups } = planModelScope(plan)
  const codes: readonly string[] = [
    ...(groups.includes('domestic') ? DOMESTIC_ENGINES : []),
    ...(groups.includes('international') ? INTERNATIONAL_ENGINES : []),
  ]
  const present = available ? new Set(available) : null
  return codes
    .filter((code) => !present || present.has(code))
    .map((code) => ({ key: code, label: resolveModelName(code) }))
}

export interface ButtonState {
  kind: 'current' | 'upgrade' | 'included'
  label: string
  disabled: boolean
}
/**
 * 当前套餐灰态「当前版本」；体验版不是当前套餐时灰态「注册即享」（不能兑换或降级到体验版）；
 * 其他「升级到 X」。
 */
export function buttonState(plan: SubscriptionPlan, currentCode: string | null): ButtonState {
  if (currentCode && plan.code === currentCode)
    return { kind: 'current', label: '当前版本', disabled: true }
  if (plan.code === FREE_TRIAL) return { kind: 'included', label: '注册即享', disabled: true }
  return { kind: 'upgrade', label: `升级到 ${plan.name}`, disabled: false }
}

export interface PeriodProgress {
  /** 已用（周期内结算合计；免费体验版为累计结算）。 */
  used: number
  /** 额度（周期额度；免费体验版为一次性赠送）。 */
  quota: number
  /** 0–1，额度为 0 时为 0。 */
  ratio: number
  /** 是否来自一次性赠送（免费体验版）。 */
  oneTime: boolean
}
/**
 * 当前套餐的环形进度：付费套餐取 period.used / period.quota；
 * 无周期（免费体验版或付费已到期）取 usage.signupUsed / usage.signupCredits。
 */
export function periodProgress(subscription: TenantSubscription | null): PeriodProgress | null {
  if (!subscription) return null
  const period = subscription.period
  if (period) {
    const quota = Math.max(0, toCount(period.quota) ?? 0)
    const used = Math.max(0, toCount(period.used) ?? 0)
    return { used, quota, ratio: quota > 0 ? Math.min(1, used / quota) : 0, oneTime: false }
  }
  const quota = Math.max(0, toCount(subscription.usage.signupCredits) ?? 0)
  const used = Math.max(0, toCount(subscription.usage.signupUsed) ?? 0)
  return { used, quota, ratio: quota > 0 ? Math.min(1, used / quota) : 0, oneTime: true }
}

export type LimitKey = 'brands' | 'members' | 'prompts' | 'competitors'
export const LIMIT_ROWS: { key: LimitKey; label: string; unit: string }[] = [
  { key: 'brands', label: '品牌数', unit: '个品牌' },
  { key: 'members', label: '成员数', unit: '位成员' },
  { key: 'prompts', label: '监控提问', unit: '条提问' },
  { key: 'competitors', label: '竞品对比', unit: '个竞品/品牌' },
]

export function planLimitValue(plan: SubscriptionPlan, key: LimitKey): number | null | undefined {
  const values = {
    brands: plan.limits.maxBrands,
    members: plan.limits.maxMembers,
    prompts: plan.limits.maxPrompts,
    competitors: plan.limits.maxCompetitorsPerBrand,
  }
  const value = values[key]
  return value === null ? null : (toCount(value) ?? undefined)
}

export interface LimitRowView {
  key: LimitKey
  label: string
  /** 套餐权益上限；明确的 null 显示「∞ 个品牌」。套餐页只做权益对比，不显示当前用量。 */
  text: string
}
export function limitRows(plan: SubscriptionPlan): LimitRowView[] {
  return LIMIT_ROWS.map(({ key, label, unit }) => ({
    key,
    label,
    text: `${formatLimit(planLimitValue(plan, key))} ${unit}`,
  }))
}

export const FEATURE_ROWS: { key: keyof SubscriptionPlan['features']; label: string }[] = [
  { key: 'domainAnalysis', label: '域名分析、全网文章追踪' },
  { key: 'promptRecommendation', label: '智能提问推荐' },
  { key: 'articleRecommendation', label: '高引用文章推荐' },
  { key: 'geoAgent', label: 'GEO Agent' },
]

// ---------- 兑换 ----------

const CODE_BODY = /^[A-Z2-9]{16}$/

/** 大写、去空白与连字符；缺 JG 前缀时补上；返回标准格式 JG-XXXX-XXXX-XXXX-XXXX。 */
export function normalizeCode(input: string): string {
  let raw = input.toUpperCase().replace(/[\s-]+/g, '')
  if (raw.startsWith('JG')) raw = raw.slice(2)
  if (!raw) return ''
  const groups = raw.match(/.{1,4}/g) ?? []
  return `JG-${groups.join('-')}`
}

/** 规范化后是否为 16 位 base32 体（不含 I / O / 0 / 1）。 */
export function isCodeComplete(input: string): boolean {
  const body = normalizeCode(input).replace(/^JG-/, '').replace(/-/g, '')
  return CODE_BODY.test(body)
}

export const REDEEM_ERRORS: Record<string, string> = {
  PLAN_CODE_INVALID: '卡密无效，请核对后重新输入。',
  PLAN_CODE_USED: '该卡密已被使用。',
  PLAN_CODE_REVOKED: '该卡密已作废。',
  PLAN_CODE_EXPIRED: '该卡密已过期。',
  PLAN_DOWNGRADE_NOT_ALLOWED: '卡密对应的套餐低于当前套餐，不能降级。',
  PLAN_REDEEM_RATE_LIMITED: '尝试次数过多，请稍后再试。',
  CONTENT_FORBIDDEN: '仅团队所有者或管理员可兑换卡密。',
  PLAN_NOT_FOUND: '卡密对应的套餐已停用，请联系客服。',
}

export function redeemErrorMessage(error: unknown): string {
  if (error instanceof ApiError && REDEEM_ERRORS[error.code]) return REDEEM_ERRORS[error.code]!
  return error instanceof Error && error.message ? error.message : '兑换失败，请重试。'
}

export interface RedeemOutcome {
  planName: string
  planCode: string
  expiresAt: string | null
  /** 本次发放额度：切换到新套餐时等于新周期额度；同套餐续期为 0（不发放）。 */
  grantedCredits: number
  extended: boolean
}
/** 用前后订阅推断结果区文案：套餐变化 → 发放周期额度；同套餐 → 仅顺延。 */
export function redeemOutcome(
  before: TenantSubscription | null,
  after: TenantSubscription,
): RedeemOutcome {
  const changed = !before || before.plan.code !== after.plan.code
  const samePeriod =
    !!before?.period &&
    !!after.period &&
    before.period.startedAt === after.period.startedAt &&
    Number(before.period.index) === Number(after.period.index)
  const granted = changed || !samePeriod ? (toCount(after.period?.quota) ?? 0) : 0
  return {
    planName: after.plan.name,
    planCode: after.plan.code,
    expiresAt: after.expiresAt,
    grantedCredits: granted,
    extended: !changed,
  }
}
