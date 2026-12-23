import type { GoogleLoginAdmin, GoogleLoginUpdate } from '@/api/adminAuthProviders'
import type { TagTone } from '@/components/common/tag'
import { ApiError, errorMessage } from '@/utils/request'

/** 回调地址必须使用的路径（后端 ExternalLoginRules.CallbackPath；以响应里的 expectedCallbackPath 为准）。 */
export const GOOGLE_CALLBACK_PATH = '/api/v1/auth/google/callback'
export const CLIENT_ID_MAX = 255
export const CLIENT_SECRET_MAX = 512
export const REDIRECT_URI_MAX = 512
export const REASON_MAX = 500
export const SCHEMA_NOT_MIGRATED = 'EXTERNAL_IDENTITY_SCHEMA_NOT_MIGRATED'

// ---------- 来源与状态 ----------

const SOURCE_LABELS: Readonly<Record<string, string>> = {
  admin: '后台',
  config: '配置文件',
  none: '未配置',
}
export function sourceLabel(source: string): string {
  return SOURCE_LABELS[source] ?? source
}
export function sourceTone(source: string): TagTone {
  return source === 'none' ? 'warn' : 'neutral'
}

// ---------- 表单 ----------

export interface GoogleLoginForm {
  enabled: boolean
  clientId: string
  /** 新密钥；留空表示不修改。 */
  clientSecret: string
  /** 点了「清除密钥」：保存时发送空字符串（clientSecret 输入框此时禁用）。 */
  clearSecret: boolean
  redirectUri: string
  reason: string
}
export type GoogleLoginFormErrors = Record<
  'clientId' | 'clientSecret' | 'redirectUri' | 'reason',
  string
>
export const EMPTY_ERRORS: GoogleLoginFormErrors = {
  clientId: '',
  clientSecret: '',
  redirectUri: '',
  reason: '',
}

/** 用读取结果初始化表单：只回填后台保存的值；从未保存时开关取当前生效值，文本留空（表示沿用配置文件）。 */
export function formFromView(view: GoogleLoginAdmin): GoogleLoginForm {
  return {
    enabled: view.saved?.enabled ?? view.effective.enabled,
    clientId: view.saved?.clientId ?? '',
    clientSecret: '',
    clearSecret: false,
    redirectUri: view.saved?.redirectUri ?? '',
    reason: '',
  }
}

/**
 * 表单 → PUT 请求体（design §8.2）：
 * - enabled 总是发送；
 * - clientId / redirectUri 发送去掉首尾空白后的值，空字符串 = 清除后台的值、回落到配置文件；
 * - clientSecret：点了「清除密钥」发送空字符串；输入了新密钥发送新值；否则省略（保留原值）；
 * - reason 可选，空白不发送。
 */
export function buildUpdateRequest(form: GoogleLoginForm): GoogleLoginUpdate {
  const body: GoogleLoginUpdate = {
    enabled: form.enabled,
    clientId: form.clientId.trim(),
    redirectUri: form.redirectUri.trim(),
  }
  if (form.clearSecret) body.clientSecret = ''
  else if (form.clientSecret.trim()) body.clientSecret = form.clientSecret.trim()
  const reason = form.reason.trim()
  if (reason) body.reason = reason
  return body
}

/** 表单与保存值相比是否有改动（决定「保存」是否可用、离开时是否提示）。 */
export function isDirty(form: GoogleLoginForm, view: GoogleLoginAdmin | null): boolean {
  if (!view) return false
  const initial = formFromView(view)
  return (
    form.enabled !== initial.enabled ||
    form.clientId.trim() !== initial.clientId.trim() ||
    form.redirectUri.trim() !== initial.redirectUri.trim() ||
    form.clearSecret ||
    !!form.clientSecret.trim()
  )
}

const VISIBLE_ASCII = /^[\x21-\x7e]+$/
const LOOPBACK = new Set(['localhost', '127.0.0.1'])

/** 与后端 GoogleLoginRules.TryValidateRedirectUri 一致的本地预检；空值合法（表示回落到配置文件）。返回错误文案或 ''。 */
export function validateRedirectUri(value: string, expectedPath = GOOGLE_CALLBACK_PATH): string {
  const text = value.trim()
  if (!text) return ''
  const rule = `回调地址必须是绝对地址、不带查询和片段，路径为 ${expectedPath}；除 localhost / 127.0.0.1 外必须是 https。`
  if (text.length > REDIRECT_URI_MAX) return `回调地址最多 ${REDIRECT_URI_MAX} 个字符。`
  if (/[\s?#\\]/.test(text) || /[\x00-\x1f\x7f]/.test(text)) return rule
  let url: URL
  try {
    url = new URL(text)
  } catch {
    return rule
  }
  if (url.username || url.password || !url.hostname) return rule
  const host = url.hostname.toLowerCase()
  const secure = url.protocol === 'https:'
  if (!secure && !(url.protocol === 'http:' && LOOPBACK.has(host))) return rule
  if (url.pathname !== expectedPath || !text.endsWith(expectedPath)) return rule
  return ''
}

/** 客户端 ID：空值合法（回落到配置文件），否则 1–255 个可见 ASCII 字符。 */
export function validateClientId(value: string): string {
  const text = value.trim()
  if (!text) return ''
  if (text.length > CLIENT_ID_MAX || !VISIBLE_ASCII.test(text))
    return `客户端 ID 须为 1–${CLIENT_ID_MAX} 个可见 ASCII 字符（不含空格）。`
  return ''
}

/** 新密钥：留空合法（不修改），否则 1–512 个可见 ASCII 字符。 */
export function validateClientSecret(value: string): string {
  const text = value.trim()
  if (!text) return ''
  if (text.length > CLIENT_SECRET_MAX || !VISIBLE_ASCII.test(text))
    return `客户端密钥须为 1–${CLIENT_SECRET_MAX} 个可见 ASCII 字符（不含空格）。`
  return ''
}

export function validateForm(form: GoogleLoginForm, expectedPath?: string): GoogleLoginFormErrors {
  return {
    clientId: validateClientId(form.clientId),
    clientSecret: form.clearSecret ? '' : validateClientSecret(form.clientSecret),
    redirectUri: validateRedirectUri(form.redirectUri, expectedPath),
    reason: form.reason.trim().length > REASON_MAX ? `原因最多 ${REASON_MAX} 个字符。` : '',
  }
}

// ---------- 回调地址与当前站点 ----------

/** 「填入当前站点」：当前浏览器所在站点 + 期望路径。 */
export function currentSiteRedirectUri(
  origin: string,
  expectedPath = GOOGLE_CALLBACK_PATH,
): string {
  return `${origin.replace(/\/$/, '')}${expectedPath}`
}

/**
 * 回调地址的站点（协议 + 主机 + 端口）与当前浏览器所在站点不同时返回 true（design §8.3：浏览器绑定 Cookie 写在发起登录的站点上，
 * 域名不一致时回调读不到它，结果是 GOOGLE_LOGIN_EXPIRED）。地址为空或无法解析时返回 false（由校验提示）。
 */
export function redirectOriginMismatch(
  redirectUri: string | null | undefined,
  origin: string,
): boolean {
  const text = redirectUri?.trim()
  if (!text) return false
  try {
    return new URL(text).origin !== new URL(origin).origin
  } catch {
    return false
  }
}

// ---------- 错误 ----------

export type SaveFailure =
  | { kind: 'field'; field: keyof GoogleLoginFormErrors; message: string }
  | { kind: 'notMigrated'; message: string }
  | { kind: 'alert'; message: string }

export const NOT_MIGRATED_MESSAGE =
  '后端尚未执行迁移 085，暂时不能查看或修改谷歌登录配置；谷歌登录按钮不会显示。'

/** 保存 / 读取失败的归类：400 的三个错误码落到对应字段（客户端凭据按请求里实际带了什么判断），503 视为未迁移。 */
export function describeSaveFailure(failure: unknown, sent?: GoogleLoginUpdate): SaveFailure {
  if (failure instanceof ApiError) {
    switch (failure.code) {
      case 'INVALID_REDIRECT_URI':
        return { kind: 'field', field: 'redirectUri', message: failure.message }
      case 'INVALID_CLIENT_CREDENTIAL':
        return {
          kind: 'field',
          field:
            sent?.clientSecret && !validateClientId(sent.clientId ?? '')
              ? 'clientSecret'
              : 'clientId',
          message: failure.message,
        }
      case 'INVALID_REASON':
        return { kind: 'field', field: 'reason', message: failure.message }
    }
    if (failure.status === 503) return { kind: 'notMigrated', message: NOT_MIGRATED_MESSAGE }
  }
  return { kind: 'alert', message: errorMessage(failure) }
}
