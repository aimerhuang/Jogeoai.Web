import request from '@/utils/request'
import type { Schema } from '@/types'

export type ReferralSummary = Schema<'ReferralSummaryView'>
export type ReferralInvitation = Schema<'ReferralInvitationView'>
export type ReferralInvitationPage = Schema<'ReferralInvitationPage'>
export type ReferralReason = Schema<'ReferralReason'>

export const referralsApi = {
  /** 团队邀请概况（owner / admin）；团队首次读取时后端生成邀请码。迁移 082 未执行时 503。 */
  summary: (signal?: AbortSignal) => request.get<ReferralSummary>('/referrals/me', { signal }),
  /** 通过本团队邀请码注册的记录，按注册时间倒序，邮箱已脱敏。 */
  invitations: (params: { cursor?: string; limit?: number } = {}, signal?: AbortSignal) =>
    request.get<ReferralInvitationPage>('/referrals/invitations', { params, signal }),
}
