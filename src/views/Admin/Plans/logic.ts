import type { PlanUpdateRequest } from '@/api/adminPlans'
import type { SubscriptionPlan } from '@/api/subscription'
import { formatCredits, FREE_TRIAL, priceView, toCount } from '@/views/Subscription/logic'

/** 与后端 SubscriptionStore 的校验一致。 */
export const PRICE_MAX = 1_000_000
export const CREDITS_MAX = 100_000_000
export const REASON_MAX = 500

/** 可配置的套餐：启用中的付费套餐，按目录排序；体验版固定免费、只有一次性赠送，不在此修改。 */
export function configurablePlans(plans: SubscriptionPlan[]): SubscriptionPlan[] {
  return plans
    .filter((plan) => plan.enabled && plan.code !== FREE_TRIAL)
    .sort((a, b) => Number(a.sortOrder) - Number(b.sortOrder))
}

export interface PlanForm {
  /** 月付金额（元）；留空表示未定价。 */
  price: string
  monthlyCredits: string
  reason: string
}
export type PlanFormErrors = Partial<Record<keyof PlanForm, string>>
export const EMPTY_PLAN_FORM: PlanForm = { price: '', monthlyCredits: '', reason: '' }

export function formFromPlan(plan: SubscriptionPlan): PlanForm {
  const price = toCount(plan.pricing.monthlyPrice)
  return {
    price: price === null ? '' : String(price),
    monthlyCredits: String(toCount(plan.monthlyCredits) ?? ''),
    reason: '',
  }
}

const PRICE = /^\d+(\.\d{1,2})?$/
const INTEGER = /^\d+$/

export function validatePlanForm(form: PlanForm): PlanFormErrors {
  const errors: PlanFormErrors = {}
  const price = form.price.trim()
  if (price && (!PRICE.test(price) || Number(price) > PRICE_MAX))
    errors.price = '请输入 0–1,000,000 的金额，最多两位小数，不带逗号。'
  // 0 会让付费团队在下个周期清零后拿不到新积分，所以至少为 1。
  const credits = form.monthlyCredits.trim()
  if (!INTEGER.test(credits) || Number(credits) < 1 || Number(credits) > CREDITS_MAX)
    errors.monthlyCredits = '请输入 1–100,000,000 的整数，不带逗号。'
  // 后端按 UTF-16 长度计 500 字符。
  if (form.reason.trim().length > REASON_MAX) errors.reason = `原因最多 ${REASON_MAX} 个字符。`
  return errors
}

export interface PlanChange {
  label: string
  from: string
  to: string
}
const priceText = (plan: SubscriptionPlan) => {
  const view = priceView(plan)
  return `${view.amount}${view.unit}`
}

/**
 * 表单相对当前套餐的修改：请求体只含变化的字段，没有变化时 body 为 null（只改原因不算修改）。
 * 调用前须先通过 validatePlanForm。
 */
export function planUpdate(
  plan: SubscriptionPlan,
  form: PlanForm,
): { body: PlanUpdateRequest | null; changes: PlanChange[] } {
  const body: PlanUpdateRequest = {}
  const changes: PlanChange[] = []
  const price = form.price.trim() ? Number(form.price) : null
  if (price !== toCount(plan.pricing.monthlyPrice)) {
    // 后端整体替换 pricing：带回原折扣，避免被清空。
    body.pricing = { ...plan.pricing, monthlyPrice: price }
    changes.push({
      label: '月付金额',
      from: priceText(plan),
      to: priceText({ ...plan, pricing: body.pricing }),
    })
  }
  const credits = Number(form.monthlyCredits)
  if (credits !== toCount(plan.monthlyCredits)) {
    body.monthlyCredits = credits
    changes.push({
      label: '每月积分额度',
      from: formatCredits(plan.monthlyCredits),
      to: formatCredits(credits),
    })
  }
  if (!changes.length) return { body: null, changes }
  const reason = form.reason.trim()
  if (reason) body.reason = reason
  return { body, changes }
}
