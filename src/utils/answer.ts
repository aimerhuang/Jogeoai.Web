/** 只放行 http(s) 绝对地址，拒绝控制字符、反斜杠和带凭据的 authority；其余返回 null。 */
export function safeHttpUrl(value?: string | null): string | null {
  if (!value) return null
  const input = value.trim()
  if (!/^https?:\/\//i.test(input) || /[\u0000-\u0020\u007f\\]/.test(input)) return null
  try {
    const url = new URL(input)
    const authority = input.slice(input.indexOf('://') + 3).split(/[/?#]/)[0]!
    if (!url.hostname || url.username || url.password || authority.includes('@')) return null
    return url.href
  } catch {
    return null
  }
}

const copyUnsupported = '当前环境不支持复制，请手动选择并复制。'

/** 复制文本：优先 Clipboard API；非安全上下文或被拒时退回隐藏 textarea + execCommand。 */
export async function copyText(text: string): Promise<void> {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text)
      return
    } catch {
      // 走降级分支
    }
  }
  if (typeof document === 'undefined') throw new Error(copyUnsupported)
  const area = document.createElement('textarea')
  area.value = text
  area.setAttribute('readonly', '')
  area.setAttribute('aria-hidden', 'true')
  area.style.position = 'fixed'
  area.style.top = '0'
  area.style.left = '0'
  area.style.opacity = '0'
  document.body.appendChild(area)
  let copied = false
  try {
    area.select()
    area.setSelectionRange(0, text.length)
    copied = document.execCommand('copy')
  } catch {
    copied = false
  } finally {
    area.remove()
  }
  if (!copied) throw new Error(copyUnsupported)
}
