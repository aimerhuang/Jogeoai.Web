import request from '@/utils/request'
import type { Schema } from '@/types'

export type GoogleLoginAdmin = Schema<'GoogleLoginAdminView'>
export type GoogleLoginSaved = Schema<'GoogleLoginSavedView'>
export type GoogleLoginEffective = Schema<'GoogleLoginEffectiveView'>
export type GoogleLoginProblem = Schema<'GoogleLoginProblemView'>
export type GoogleLoginUpdate = Schema<'GoogleLoginSettingsUpdateRequest'>

/**
 * 后台「登录方式」：谷歌登录配置（迁移 085，仅系统管理员）。响应不含客户端密钥，只有 credentialHint（****末 4 位）。
 * 401 AUTHENTICATION_REQUIRED；403 ADMIN_REQUIRED；503 EXTERNAL_IDENTITY_SCHEMA_NOT_MIGRATED。
 */
export const adminAuthProvidersApi = {
  getGoogle: (signal?: AbortSignal) =>
    request.get<GoogleLoginAdmin>('/admin/auth-providers/google', { signal }),
  /**
   * 保存并返回保存后的配置。字段省略 = 保留原值；clientId / redirectUri / clientSecret 传空字符串 = 清除后台的值（回落到配置文件）。
   * 400 INVALID_REDIRECT_URI / INVALID_CLIENT_CREDENTIAL / INVALID_REASON。
   */
  saveGoogle: (body: GoogleLoginUpdate) =>
    request.put<GoogleLoginAdmin>('/admin/auth-providers/google', body),
}
