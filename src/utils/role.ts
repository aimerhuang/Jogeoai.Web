/** 租户角色到中文标签的映射；未知角色原样返回。 */
export function roleLabel(role: string | null | undefined): string {
  switch (role) {
    case 'owner':
    case 'admin':
      return '管理员'
    case 'member':
      return '成员'
    case 'viewer':
      return '只读'
    default:
      return role || '成员'
  }
}

/** 头像首字：优先显示名，其次邮箱，最后占位。 */
export function avatarInitial(displayName?: string | null, email?: string | null): string {
  const source = (displayName || email || '').trim()
  return source ? source.slice(0, 1).toUpperCase() : '?'
}
