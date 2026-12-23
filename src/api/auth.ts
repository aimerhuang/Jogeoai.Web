import request, { API_BASE_URL } from '@/utils/request'
import type { Schema, LoginRequest, RegisterRequest, User } from '@/types'
import { safeRedirect } from '@/utils/format'
import { normalizeInviteCode } from '@/utils/referral'
const anonymous = { skipTenant: true, handleUnauthorized: false }

/** 后端 returnTo 的长度上限（ExternalLoginRules，design §7）。 */
const RETURN_TO_MAX = 512

/**
 * 谷歌登录的发起地址（浏览器整页跳转，GET /auth/google/start）。returnTo 只带通过 safeRedirect 原样放行的站内路径
 * （外部地址、//、反斜杠、登录注册等页面、超长一律省略，由后端按缺省落点处理）；邀请码按注册规则规范化，不合法时省略。
 */
export function googleStartUrl(
  returnTo?: unknown,
  inviteCode?: unknown,
  base = API_BASE_URL,
): string {
  const params = new URLSearchParams()
  if (
    typeof returnTo === 'string' &&
    returnTo.length <= RETURN_TO_MAX &&
    safeRedirect(returnTo) === returnTo
  )
    params.set('returnTo', returnTo)
  const invite = normalizeInviteCode(inviteCode)
  if (invite) params.set('inviteCode', invite)
  const query = params.toString()
  return `${base.replace(/\/$/, '')}/auth/google/start${query ? `?${query}` : ''}`
}
export const authApi = {
  sendRegistrationCode: (email: string) =>
    request.post<Schema<'RegistrationCodeSentView'>>(
      '/auth/register/email-code',
      { email },
      anonymous,
    ),
  login: (body: LoginRequest) =>
    request.post<Schema<'AuthSessionView'>>('/auth/login', body, anonymous),
  register: (body: RegisterRequest) =>
    request.post<Schema<'AuthSessionView'>>('/auth/register', body, anonymous),
  me: () => request.get<User>('/auth/me', anonymous),
  /** 凭邮件链接中的令牌设置新密码（免登录）；成功 204，吊销该账号全部会话，不自动登录。 */
  confirmPasswordReset: (body: Schema<'PasswordResetConfirmRequest'> & { token: string }) =>
    request.post<void>('/auth/password-reset/confirm', body, anonymous),
  /**
   * 忘记密码：申请重置邮件（免登录）。不论邮箱是否注册都返回 202 与 resendAfterSeconds，响应不透露账号是否存在。
   * 400 INVALID_EMAIL；429 RATE_LIMITED（带 Retry-After）；503 未配置或未迁移。
   */
  requestPasswordReset: (email: string) =>
    request.post<Schema<'PasswordResetRequestAccepted'>>(
      '/auth/password-reset/request',
      { email } satisfies Schema<'PasswordResetSelfRequest'>,
      anonymous,
    ),
  /**
   * 已登录用户修改自己的密码；成功 204，保留当前会话、吊销其他会话。接口不读团队头，但这里不设 skipTenant：
   * 只读管理员视角的标签页即使误调用，也会带上 X-Admin-View-Tenant-Id 而被后端拒绝（页面本身不提供入口）。
   */
  changePassword: (body: Schema<'PasswordChangeRequest'>) =>
    request.post<void>('/auth/password/change', body),
  logout: () => request.post<void>('/auth/logout', undefined, { skipTenant: true }),
  /** 可用的第三方登录方式（免登录）；google.enabled 为 false 时不显示谷歌登录按钮。 */
  providers: () => request.get<Schema<'AuthProvidersView'>>('/auth/providers', anonymous),
  /**
   * 已登录用户发起绑定谷歌账号：返回谷歌授权页地址，由调用方整页跳转；完成后回到 /account/security?google=linked（或错误码）。
   * 409 GOOGLE_ALREADY_LINKED；503 GOOGLE_LOGIN_UNAVAILABLE / EXTERNAL_IDENTITY_SCHEMA_NOT_MIGRATED。与修改密码一样不设 skipTenant。
   */
  startGoogleLink: () => request.post<Schema<'GoogleLinkStartView'>>('/auth/google/link'),
  /** 解绑谷歌账号；成功 204。404 GOOGLE_NOT_LINKED；409 GOOGLE_UNLINK_REQUIRES_PASSWORD；503 未迁移。 */
  unlinkGoogle: () => request.delete<void>('/auth/google/link'),
}

export const getAuthProviders = authApi.providers
export const startGoogleLink = authApi.startGoogleLink
export const unlinkGoogle = authApi.unlinkGoogle
