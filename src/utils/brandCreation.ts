import type { Schema } from '@/types'
import { websiteDomain } from '@/utils/onboarding'

export interface BrandDraft {
  name: string
  description: string
  primaryDomain: string
  aliases: string
}

export const emptyBrandDraft = (): BrandDraft => ({
  name: '',
  description: '',
  primaryDomain: '',
  aliases: '',
})

export function brandAliases(value: string): string[] {
  return [
    ...new Set(
      value
        .split(/[,，、;；\n\r]+/)
        .map((item) => item.trim())
        .filter(Boolean),
    ),
  ]
}

export function brandDraftError(draft: BrandDraft): string {
  const name = draft.name.trim(),
    description = draft.description.trim()
  if (!name || name.length > 200) return '请填写 1–200 字的品牌名称'
  if (!description || description.length > 2000) return '请填写 1–2000 字的品牌简介'
  if (draft.primaryDomain.trim()) {
    try {
      websiteDomain(draft.primaryDomain)
    } catch (failure) {
      return failure instanceof Error ? failure.message : '官网地址格式不正确'
    }
  }
  if (
    brandAliases(draft.aliases).length > 20 ||
    brandAliases(draft.aliases).some((item) => item.length > 200)
  )
    return '别名最多 20 个，每个不超过 200 字'
  return ''
}

/** 官网为空就传 null，不将资料来源网址自动当作官网。 */
export function brandCreateBody(draft: BrandDraft): Schema<'BrandWrite'> {
  const failure = brandDraftError(draft)
  if (failure) throw new Error(failure)
  return {
    name: draft.name.trim(),
    description: draft.description.trim(),
    primaryDomain: draft.primaryDomain.trim() ? websiteDomain(draft.primaryDomain) : null,
    aliases: brandAliases(draft.aliases),
    defaultCountry: 'CN',
    defaultLocale: 'zh-CN',
    timeZone: 'Asia/Shanghai',
  }
}

/** 相同规范化内容超时重试复用请求标识；内容变化才轮换。 */
export function createBrandRequestIdentity() {
  let previous = '',
    requestId = ''
  return (body: Schema<'BrandWrite'>): string => {
    const fingerprint = JSON.stringify(body)
    if (fingerprint !== previous) {
      previous = fingerprint
      requestId = crypto.randomUUID()
    }
    return requestId
  }
}

export interface BrandRecognitionSource {
  name: string
  aliases: string[]
  description: string
  url: string
}

export function brandSourceError(source: BrandRecognitionSource): string {
  const { name, aliases, description, url } = source
  if (!name && !description && !url) return '请先填写品牌名称、简介或网址'
  if (name.length > 200) return '品牌名称不能超过 200 字'
  if (aliases.length > 20 || aliases.some((alias) => alias.length > 200))
    return '别名最多 20 个，每个不超过 200 字'
  if (description.length > 4000) return '品牌简介不能超过 4000 字'
  if (url.length > 2000) return '网址不能超过 2000 字'
  if (url) {
    try {
      const parsed = new URL(url)
      if (!['http:', 'https:'].includes(parsed.protocol) || parsed.username || parsed.password)
        throw new Error()
    } catch {
      return '请填写有效的 HTTP(S) 网址'
    }
  }
  return ''
}

/** 智能识别按已填的名称、别名和官网联网搜索，并结合简介；无协议的网址按 HTTPS 访问。 */
export function brandRecognitionSource(draft: BrandDraft): BrandRecognitionSource {
  const site = draft.primaryDomain.trim()
  return {
    name: draft.name.trim(),
    aliases: brandAliases(draft.aliases),
    description: draft.description.trim(),
    url: site && !site.includes('://') ? `https://${site}` : site,
  }
}

/** 识别结果只补全空字段，已填写内容保持不变。 */
export function mergeRecognizedBrand(
  draft: BrandDraft,
  result: Schema<'BrandRecognitionView'>,
): { draft: BrandDraft; filled: number } {
  const recognized: BrandDraft = {
    name: result.name ?? '',
    description: result.description ?? '',
    primaryDomain: result.primaryDomain ?? '',
    aliases: result.aliases.join(', '),
  }
  const next = { ...draft }
  let filled = 0
  for (const key of Object.keys(recognized) as (keyof BrandDraft)[]) {
    if (draft[key].trim() || !recognized[key].trim()) continue
    next[key] = recognized[key]
    filled++
  }
  return { draft: next, filled }
}
