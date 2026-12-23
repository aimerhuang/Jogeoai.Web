import type { ReferralReason } from '@/api/referrals'

/**
 * 规范化邀请链接里的邀请码（与后端 ReferralRules.NormalizeCode 一致）：去空白与连字符、转大写，
 * 长度 6–16 且只含 A–Z / 0–9；不合法时返回 undefined，注册请求不带邀请码。
 */
export function normalizeInviteCode(value: unknown): string | undefined {
  const raw = Array.isArray(value) ? value[0] : value
  if (typeof raw !== 'string' || raw.length > 64) return undefined
  const compact = raw.replace(/[\s-]/g, '').toUpperCase()
  return /^[A-Z0-9]{6,16}$/.test(compact) ? compact : undefined
}

/** 邀请注册链接：注册页读取 `invite` 查询参数。 */
export function buildInviteLink(origin: string, code: string): string {
  return `${origin.replace(/\/$/, '')}/register?invite=${encodeURIComponent(code)}`
}

const REASON_LABELS: Record<ReferralReason, string> = {
  ip_not_new: '注册网络此前已出现过',
  ip_unknown: '无法识别注册网络',
  reward_disabled: '活动已关闭',
}

export function referralReasonLabel(reason: ReferralReason | null | undefined): string {
  return reason ? REASON_LABELS[reason] ?? reason : ''
}
