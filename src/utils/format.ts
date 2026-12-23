export function formatDate(value: unknown): string {
  if (typeof value !== 'string' || !value) return '—'
  const date = new Date(value)
  return Number.isNaN(date.getTime())
    ? '—'
    : new Intl.DateTimeFormat('zh-CN', { dateStyle: 'medium', timeStyle: 'short' }).format(date)
}
/** 仅日期，固定 YYYY-MM-DD。 */
export function formatDay(value: unknown): string {
  if (typeof value !== 'string' || !value) return '—'
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? '—' : new Intl.DateTimeFormat('sv-SE').format(date)
}
/** 当地日期 YYYY-MM-DD → M/D（图表轴与热力图表头）。 */
export function formatMonthDay(value: string): string {
  const [, month, day] = value.split('-')
  return month && day ? `${Number(month)}/${Number(day)}` : value
}
export function formatNumber(value: unknown, digits = 0): string {
  if (value == null || value === '' || !Number.isFinite(Number(value))) return '—'
  return Number(value).toLocaleString('zh-CN', { maximumFractionDigits: digits })
}
/** A 0–1 ratio as a percentage with up to two decimals; null stays unavailable, 0 stays 0%. */
export function formatRatioPercent(value: unknown): string {
  const formatted = formatNumber(value == null || value === '' ? null : Number(value) * 100, 2)
  return formatted === '—' ? formatted : `${formatted}%`
}
export function safeRedirect(value: unknown): string {
  if (
    typeof value !== 'string' ||
    !value.startsWith('/') ||
    value.startsWith('//') ||
    /[\\\x00-\x20]/.test(value)
  )
    return '/overview'
  const path = value.split(/[?#]/)[0]
  return /^\/(login|register|session-unavailable|reset-password|forgot-password)\/?$/i.test(
    path ?? '',
  )
    ? '/overview'
    : value
}

/** 把等待秒数写成「N 秒」或「N 分钟」（60 秒以内按秒，否则向上取整到分钟）；用于 429 Retry-After 与重发倒计时。 */
export function formatWaitDuration(seconds: number): string {
  const value = Math.max(1, Math.ceil(seconds))
  return value <= 60 ? `${value} 秒` : `${Math.ceil(value / 60)} 分钟`
}
