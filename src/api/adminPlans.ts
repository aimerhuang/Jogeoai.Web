import request from '@/utils/request'
import type { Schema } from '@/types'
import type { SubscriptionPlan } from './subscription'

export type PlanUpdateRequest = Schema<'SubscriptionPlanUpdate'>

/**
 * 系统管理员修改套餐目录（后端已有接口，依赖迁移 081）；目录读取沿用 subscriptionApi.plans。
 * 省略的字段保持不变，但 pricing 提供时整体替换，必须带回原来的季付 / 年付折扣。
 * 400 INVALID_PLAN / INVALID_REASON；401 / 403（ADMIN_REQUIRED）；404 PLAN_NOT_FOUND。
 */
export const adminPlansApi = {
  update: (code: string, body: PlanUpdateRequest) =>
    request.put<SubscriptionPlan>(`/admin/plans/${encodeURIComponent(code)}`, body),
}
