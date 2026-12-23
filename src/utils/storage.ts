// 偏好设置失败不能阻止登录。不存储会话令牌。
export const preferences = {
  get(key: string): string | null {
    try {
      return localStorage.getItem(`jogeoai:${key}`)
    } catch {
      return null
    }
  },
  set(key: string, value: string) {
    try {
      localStorage.setItem(`jogeoai:${key}`, value)
    } catch {
      /* 可在无持久化时使用 */
    }
  },
}
