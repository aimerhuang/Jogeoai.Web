import { ApiError, errorMessage } from '@/utils/request'

/** 与注册规则、后端 IdentityStore.ValidatePassword 一致：按 UTF-16 长度计 8–128 个字符，不去空格。 */
export const PASSWORD_MIN_LENGTH = 8
export const PASSWORD_MAX_LENGTH = 128
export const PASSWORD_RULE = `密码长度为 ${PASSWORD_MIN_LENGTH}–${PASSWORD_MAX_LENGTH} 个字符`

/** 返回错误文案，合规时返回空字符串。 */
export function validateNewPassword(value: string): string {
  if (!value) return '请输入新密码'
  if (value.length < PASSWORD_MIN_LENGTH || value.length > PASSWORD_MAX_LENGTH) return PASSWORD_RULE
  return ''
}

export function validateConfirmPassword(password: string, confirm: string): string {
  if (!confirm) return '请再次输入新密码'
  if (confirm !== password) return '两次输入的密码不一致'
  return ''
}

/**
 * 确认接口的失败分三类：
 * - token：令牌不存在、过期、已用、已作废或账号不再可用（后端不区分原因），表单作废，引导到 /forgot-password 重新申请；
 * - password：新密码不合规，令牌仍可用，改完可以直接重试；
 * - alert：限流、服务不可用、网络等，保留表单稍后重试。
 */
export type ResetFailure =
  { kind: 'token' } | { kind: 'password'; message: string } | { kind: 'alert'; message: string }

export function describeResetFailure(failure: unknown): ResetFailure {
  if (failure instanceof ApiError) {
    if (failure.code === 'PASSWORD_RESET_TOKEN_INVALID') return { kind: 'token' }
    if (failure.code === 'INVALID_PASSWORD')
      return { kind: 'password', message: `${PASSWORD_RULE}，请修改后重试。` }
    if (failure.status === 429) return { kind: 'alert', message: '尝试次数过多，请稍后再试。' }
    if (failure.status === 503) return { kind: 'alert', message: '服务暂不可用，请稍后再试。' }
  }
  return { kind: 'alert', message: errorMessage(failure) }
}
