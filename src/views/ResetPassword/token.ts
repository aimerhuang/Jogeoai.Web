import { readonly, shallowRef } from 'vue'
import type { RouteLocationNormalized } from 'vue-router'

export const RESET_PASSWORD_ROUTE = 'ResetPassword'

/** 与后端 PasswordResetRules.MaxTokenLength 一致：更长的令牌不可能有效，直接按无效链接处理，不发请求。 */
const MAX_TOKEN_LENGTH = 128

/**
 * 重置令牌只保存在内存里：不进地址栏、路由状态、history.state、日志、埋点或浏览器存储。
 * 因此刷新页面后令牌即丢失，需要重新打开邮件里的链接（链接在有效期内、使用前可以反复打开）。
 */
const token = shallowRef<string | null>(null)
export const resetToken = readonly(token)

/**
 * 从路由的 `#token=…` 片段取令牌；缺失、为空或超长时返回 null。
 * Vue Router 给出的 `to.hash` 已经解码过一次，这里按原样截取，不再用 URLSearchParams（它会把 `+` 再解成空格）。
 * 后端令牌是 base64url，不含 `&`。
 */
export function parseResetToken(hash: string): string | null {
  const value = /(?:^#?|&)token=([^&]*)/.exec(hash)?.[1]?.trim() ?? ''
  return value && value.length <= MAX_TOKEN_LENGTH ? value : null
}

/**
 * 全局前置守卫，须最先注册：进入设置新密码页且地址带片段时，把令牌收进内存，再以 replace 重定向到不带片段的同一地址。
 * Vue Router 随即用 history.replaceState 改写地址栏，令牌不会留在当前路由、history.state 或新的历史记录里；
 * 页面已打开时再粘贴新链接（只改片段）同样经过这里。
 */
export function captureResetToken(to: RouteLocationNormalized) {
  if (to.name !== RESET_PASSWORD_ROUTE || !to.hash) return true
  token.value = parseResetToken(to.hash)
  return { path: to.path, query: to.query, hash: '', replace: true }
}

export function clearResetToken() {
  token.value = null
}
