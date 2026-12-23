import { ApiError, errorMessage } from '@/utils/request'
import { formatWaitDuration } from '@/utils/format'
import {
  PASSWORD_RULE,
  validateConfirmPassword,
  validateNewPassword,
} from '@/views/ResetPassword/logic'

/** 204 之后的提示：后端保留当前会话、吊销同一账号的其他会话，并作废未使用的重置链接。 */
export const PASSWORD_CHANGED_MESSAGE = '密码已修改，其他设备已退出登录。'
export const PASSWORD_UNCHANGED_MESSAGE = '新密码不能与当前密码相同'
export const INVALID_CURRENT_PASSWORD_MESSAGE = '当前密码不正确'
export const PASSWORD_CHANGE_UNAVAILABLE = '修改密码暂不可用，请稍后再试或联系管理员。'
export const PASSWORD_CHANGED_CONCURRENTLY_MESSAGE =
  '密码刚刚在其他地方被修改过。请确认最新的密码后重新填写；如果不是你本人操作，请通过「忘记密码」重置。'

export interface PasswordChangeForm {
  current: string
  next: string
  confirm: string
}
export type PasswordChangeErrors = PasswordChangeForm

export function validateCurrentPassword(value: string): string {
  return value ? '' : '请输入当前密码'
}

/** 新密码：先按注册规则（8–128 个字符），再要求与当前密码不同（与后端 PASSWORD_UNCHANGED 同一个按原样比较）。 */
export function validateChangedPassword(next: string, current: string): string {
  return (
    validateNewPassword(next) || (current && next === current ? PASSWORD_UNCHANGED_MESSAGE : '')
  )
}

/** 提交前的整表校验；三个字段都没有错误时才发请求。 */
export function validatePasswordChange(form: PasswordChangeForm): PasswordChangeErrors {
  return {
    current: validateCurrentPassword(form.current),
    next: validateChangedPassword(form.next, form.current),
    confirm: validateConfirmPassword(form.next, form.confirm),
  }
}

/**
 * 修改密码接口的失败分四类：
 * - current：400 INVALID_CURRENT_PASSWORD，标在当前密码下（连续输错会被限流）；
 * - next：400 INVALID_PASSWORD / PASSWORD_UNCHANGED，标在新密码下；
 * - wait：429 RATE_LIMITED（当前密码输错次数过多，锁定中），按 Retry-After 暂停提交；没有该头时只提示稍后再试；
 * - alert：409 并发修改、503 未迁移、401 与其他错误。
 */
export type PasswordChangeFailure =
  | { kind: 'current'; message: string }
  | { kind: 'next'; message: string }
  | { kind: 'wait'; message: string; seconds: number | null }
  | { kind: 'alert'; message: string }

export function describePasswordChangeFailure(failure: unknown): PasswordChangeFailure {
  if (failure instanceof ApiError) {
    switch (failure.code) {
      case 'INVALID_CURRENT_PASSWORD':
        return { kind: 'current', message: INVALID_CURRENT_PASSWORD_MESSAGE }
      case 'INVALID_PASSWORD':
        return { kind: 'next', message: `${PASSWORD_RULE}，请修改后重试。` }
      case 'PASSWORD_UNCHANGED':
        return { kind: 'next', message: PASSWORD_UNCHANGED_MESSAGE }
      case 'PASSWORD_CHANGED_CONCURRENTLY':
        return { kind: 'alert', message: PASSWORD_CHANGED_CONCURRENTLY_MESSAGE }
    }
    if (failure.status === 429) {
      const seconds =
        failure.retryAfterSeconds && failure.retryAfterSeconds > 0
          ? failure.retryAfterSeconds
          : null
      return {
        kind: 'wait',
        seconds,
        message: seconds
          ? `当前密码输错次数过多，请 ${formatWaitDuration(seconds)}后再试。`
          : '当前密码输错次数过多，请稍后再试。',
      }
    }
    if (failure.status === 503) return { kind: 'alert', message: PASSWORD_CHANGE_UNAVAILABLE }
    if (failure.status === 401)
      return { kind: 'alert', message: '登录已过期，请重新登录后再修改密码。' }
  }
  return { kind: 'alert', message: errorMessage(failure) }
}
