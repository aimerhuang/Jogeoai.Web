// 官网允许用户粘贴完整 HTTP(S) 地址；后端品牌契约保存规范化域名。
export function websiteDomain(value: string): string {
  const text = value.trim()
  if (!text || /\s/.test(text)) throw new Error('请填写有效的官网地址，例如 https://example.com')
  let url: URL
  try {
    url = new URL(text.includes('://') ? text : `https://${text}`)
  } catch {
    throw new Error('请填写有效的官网地址，例如 https://example.com')
  }
  const host = url.hostname.toLowerCase().replace(/\.$/, '')
  if (
    !['http:', 'https:'].includes(url.protocol) ||
    url.username ||
    url.password ||
    url.port ||
    !host.includes('.') ||
    host.length > 253 ||
    /^\d+(\.\d+){3}$/.test(host) ||
    host.split('.').some((label) => !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label))
  )
    throw new Error('请填写有效的官网域名，不支持 IP、端口或登录信息')
  return host
}

export const selectionKey = (value: string) =>
  value.normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase()
export function addQuestion(selected: string[], value: string, limit = 5): string[] {
  const text = value.trim()
  if (!text || text.length > 10000) throw new Error('提问内容长度必须为 1–10000 个字符')
  if (selected.some((item) => selectionKey(item) === selectionKey(text)))
    throw new Error('这个提问已经选中')
  if (selected.length >= limit) throw new Error(`最多选择 ${limit} 个监控提问`)
  return [...selected, text]
}
