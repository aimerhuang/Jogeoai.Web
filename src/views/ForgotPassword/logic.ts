import { ApiError, errorMessage } from '@/utils/request'
import { formatWaitDuration } from '@/utils/format'

/**
 * 202 之后的统一提示：后端不论邮箱是否注册、账号是否可用都返回同样的响应（防枚举），
 * 页面也只能给出这一句，不能写成「已发送」。
 */
export const RESET_REQUEST_NOTICE =
  '如果该邮箱已注册，你会收到一封重置密码邮件，请在 30 分钟内打开链接。'
/** 503（站点地址或发信未配置、迁移未执行）：都是运维问题，对用户统一一句。 */
export const RESET_REQUEST_UNAVAILABLE = '暂时无法发送重置邮件，请联系管理员。'
/** 后端 resendAfterSeconds 缺失或不可用时的再次申请等待秒数（与后端的 60 秒间隔一致）。 */
export const DEFAULT_RESEND_SECONDS = 60
/** 与登录页同一条格式规则：只挡明显的输入错误，其余交给后端的 INVALID_EMAIL。 */
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
/** RFC 5321 的地址长度上限；路由状态里带来的更长的值不预填。 */
const MAX_EMAIL_LENGTH = 254

/** 返回错误文案，合规时返回空字符串。 */
export function validateEmail(value: string): string {
  const email = value.trim()
  if (!email) return '请输入邮箱'
  if (email.length > MAX_EMAIL_LENGTH || !EMAIL_PATTERN.test(email)) return '请输入有效的邮箱地址'
  return ''
}

/** 后端给的 resendAfterSeconds（生成类型为 number | string）换成正整数秒；无法使用时退回 60。 */
export function resendDelaySeconds(value: unknown): number {
  const seconds = typeof value === 'string' ? Number(value) : value
  return typeof seconds === 'number' && Number.isFinite(seconds) && seconds > 0
    ? Math.ceil(seconds)
    : DEFAULT_RESEND_SECONDS
}

/** 倒计时剩余秒数（向上取整，不小于 0）。 */
export function secondsUntil(until: number, now: number): number {
  return Math.max(0, Math.ceil((until - now) / 1000))
}

/** 提交按钮文案：冷却中显示剩余时间（一分钟以上按分钟），否则区分首次发送与重新发送。 */
export function submitLabel(remaining: number, sent: boolean): string {
  if (remaining > 0) return `${formatWaitDuration(remaining)}后可重新发送`
  return sent ? '重新发送' : '发送重置邮件'
}

/**
 * 登录页「忘记密码？」把已输入的邮箱放在路由的 history state（`{ email }`）里带过来，不进地址栏。
 * 只接受去掉空格后长度合理的字符串；格式不对也照样预填，交给提交前的校验提示。
 */
export function readPrefillEmail(state: unknown): string {
  if (!state || typeof state !== 'object') return ''
  const value = (state as Record<string, unknown>).email
  if (typeof value !== 'string') return ''
  const email = value.trim()
  return email.length <= MAX_EMAIL_LENGTH ? email : ''
}

/**
 * 申请接口的失败分三类：
 * - email：400 INVALID_EMAIL，只是格式问题，标在邮箱字段下；
 * - wait：429 RATE_LIMITED（同一客户端申请过于频繁），按 Retry-After 锁住按钮，缺失时按 60 秒；
 * - alert：503 统一为「请联系管理员」，其余（网络等）沿用请求层文案。
 */
export type ResetRequestFailure =
  | { kind: 'email'; message: string }
  | { kind: 'wait'; message: string; seconds: number }
  | { kind: 'alert'; message: string }

export function describeResetRequestFailure(failure: unknown): ResetRequestFailure {
  if (failure instanceof ApiError) {
    if (failure.code === 'INVALID_EMAIL') return { kind: 'email', message: '请输入有效的邮箱地址' }
    if (failure.status === 429) {
      const seconds = resendDelaySeconds(failure.retryAfterSeconds)
      return {
        kind: 'wait',
        seconds,
        message: `申请过于频繁，请 ${formatWaitDuration(seconds)}后再试。`,
      }
    }
    if (failure.status === 503) return { kind: 'alert', message: RESET_REQUEST_UNAVAILABLE }
  }
  return { kind: 'alert', message: errorMessage(failure) }
}
