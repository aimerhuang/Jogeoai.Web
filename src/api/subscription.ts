import request from '@/utils/request'
import type { Schema } from '@/types'

export type SubscriptionPlan = Schema<'SubscriptionPlanView'>
export type TenantSubscription = Schema<'TenantSubscriptionView'>

export const subscriptionApi = {
  /** 套餐目录（含 isCurrent / recommended / enabled）。 */
  plans: (signal?: AbortSignal) => request.get<SubscriptionPlan[]>('/plans', { signal }),
  /** 当前租户订阅：套餐、到期、周期额度、各上限用量。 */
  current: (signal?: AbortSignal) => request.get<TenantSubscription>('/subscription', { signal }),
  /** 卡密兑换（owner / admin）；成功返回更新后的订阅。卡密只在请求体中出现，不做任何持久化。 */
  redeem: (body: Schema<'RedeemPlanCodeRequest'>) =>
    request.post<TenantSubscription>('/subscription/redeem', body),
}
