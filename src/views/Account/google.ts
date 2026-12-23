import type { User } from '@/types'

export const UNLINK_REQUIRES_PASSWORD_REASON =
  '账号还没有设置密码，解绑后将无法登录。请先在下方通过邮件设置密码，再解绑。'

/** 是否已有密码；旧后端不返回 hasPassword 时按「有」处理（原来的修改密码表单照常显示）。 */
export function hasPassword(user: User | null | undefined): boolean {
  return user?.hasPassword !== false
}

export interface GoogleCardState {
  linked: boolean
  /** 绑定时谷歌返回的邮箱（后端已脱敏）。 */
  email: string | null
  /** 已绑定且有密码时才能解绑（没有密码的账号解绑后将无法登录，后端也会 409）。 */
  canUnlink: boolean
  /** 未绑定且谷歌登录可用（providers 读取失败时也提供，由接口给出结果）。 */
  canLink: boolean
}

/** 账号与安全页「谷歌账号」卡片的状态。providers 为 GET /auth/providers 的读取结果。 */
export function googleCardState(
  user: User | null | undefined,
  providers: 'loading' | 'enabled' | 'disabled' | 'unknown',
): GoogleCardState {
  const linked = user?.google?.linked === true
  return {
    linked,
    email: linked ? (user?.google?.email ?? null) : null,
    canUnlink: linked && hasPassword(user),
    canLink: !linked && (providers === 'enabled' || providers === 'unknown'),
  }
}
