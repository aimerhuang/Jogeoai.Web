import type { LocationQuery } from 'vue-router'
import { ApiError, errorMessage } from '@/utils/request'

/**
 * 谷歌账号登录的错误码（Jogeoai.Api ExternalLoginCodes，design §5）。登录流程失败时后端 302 到 `/login?authError=代码`，
 * 绑定流程落到 `/account/security?google=代码`（成功为 `google=linked`）；绑定 / 解绑接口的 JSON 错误体用同一组代码。
 */
export const GOOGLE_LINKED = 'linked'
export const GOOGLE_NETWORK_HINT = '需要能访问谷歌的网络'

export const GOOGLE_ERROR_MESSAGES: Readonly<Record<string, string>> = {
  GOOGLE_LOGIN_UNAVAILABLE: '谷歌登录暂不可用，请改用邮箱登录，或稍后再试。',
  GOOGLE_LOGIN_EXPIRED:
    '谷歌登录已过期或已失效，请重新点击「使用谷歌账号登录」。请在同一个浏览器里、10 分钟内完成授权。',
  GOOGLE_LOGIN_CANCELLED: '你已取消谷歌授权，没有登录。',
  GOOGLE_LOGIN_FAILED:
    '谷歌登录没有成功，请重试。如果一直失败，请确认当前网络可以访问谷歌，或改用邮箱登录。',
  GOOGLE_EMAIL_UNVERIFIED: '这个谷歌账号没有已验证的邮箱，不能用它登录或注册，请改用邮箱注册。',
  GOOGLE_ADMIN_LINK_REQUIRED: '请先用密码登录，再到「账号与安全」绑定谷歌账号。',
  ACCOUNT_UNAVAILABLE: '该账号已被禁用或尚未激活，无法登录。如有疑问请联系管理员。',
  GOOGLE_ALREADY_LINKED_OTHER: '这个谷歌账号已经绑定了其他账号，不能重复绑定。',
  GOOGLE_ALREADY_LINKED: '当前账号已经绑定了谷歌账号。',
  GOOGLE_NOT_LINKED: '当前账号没有绑定谷歌账号。',
  GOOGLE_UNLINK_REQUIRES_PASSWORD: '账号还没有设置密码，解绑后将无法登录。请先设置密码再解绑。',
  EXTERNAL_IDENTITY_SCHEMA_NOT_MIGRATED: '谷歌登录尚未完成部署，暂时不可用。',
}
const FALLBACK = '谷歌登录没有成功，请重试或改用邮箱登录。'

/** 错误码 → 中文提示；未知代码给通用提示（不把原始代码直接展示给用户）。 */
export function googleErrorMessage(code: unknown): string {
  return (typeof code === 'string' && GOOGLE_ERROR_MESSAGES[code]) || FALLBACK
}

/** 取查询参数的第一个字符串值；没有时为 ''。 */
export function queryText(query: LocationQuery, key: string): string {
  const value = query[key]
  const first = Array.isArray(value) ? value[0] : value
  return typeof first === 'string' ? first : ''
}

/** 去掉一个查询参数，其余原样保留（用于读完 authError / google 后清理地址栏）。 */
export function withoutQueryKey(query: LocationQuery, key: string): LocationQuery {
  const next: LocationQuery = { ...query }
  delete next[key]
  return next
}

/** 登录页 `authError` → 提示文案；没有该参数时为 ''。 */
export function loginErrorFromQuery(query: LocationQuery): string {
  const code = queryText(query, 'authError')
  return code ? googleErrorMessage(code) : ''
}

/** 账号与安全页 `google` 查询参数 → 结果；没有该参数时为 null。 */
export function linkResultFromQuery(
  query: LocationQuery,
): { kind: 'success' | 'error'; message: string } | null {
  const code = queryText(query, 'google')
  if (!code) return null
  if (code === GOOGLE_LINKED)
    return { kind: 'success', message: '已绑定谷歌账号，之后可以用它登录。' }
  return { kind: 'error', message: googleErrorMessage(code) }
}

/** `GET /auth/providers` 的结果里谷歌是否可用；结构不对（旧后端、请求失败）一律当作不可用。 */
export function isGoogleEnabled(providers: unknown): boolean {
  if (!providers || typeof providers !== 'object') return false
  const google = (providers as { google?: unknown }).google
  return (
    !!google && typeof google === 'object' && (google as { enabled?: unknown }).enabled === true
  )
}

/** 绑定 / 解绑接口失败的提示：已知谷歌错误码用固定文案，其余沿用请求层文案。 */
export function googleActionFailure(failure: unknown): string {
  if (failure instanceof ApiError && GOOGLE_ERROR_MESSAGES[failure.code])
    return GOOGLE_ERROR_MESSAGES[failure.code]!
  if (failure instanceof ApiError && failure.status === 503)
    return GOOGLE_ERROR_MESSAGES.GOOGLE_LOGIN_UNAVAILABLE!
  return errorMessage(failure)
}
