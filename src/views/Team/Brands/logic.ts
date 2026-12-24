import type { SiteTargets } from '@/api/collection'
import type { Brand, Schema } from '@/types'
import { resolveModelName } from '@/utils/modelName'
import { toCount } from '@/views/Subscription/logic'

type PlanUsage = Schema<'PlanUsageView'>
type BrandPatch = Schema<'BrandPatch'>
type CompetitorWrite = Schema<'CompetitorWrite'>
export type Competitor = Schema<'CompetitorView'>

// ---------- 语言 ----------

export type BrandLocale = 'zh-CN' | 'en-US'
export const LOCALE_OPTIONS: readonly { value: BrandLocale; label: string; flag: string }[] = [
  { value: 'zh-CN', label: '简体中文', flag: '🇨🇳' },
  { value: 'en-US', label: 'English', flag: '🇺🇸' },
]
/** 语言标识 → 展示文案与国旗；未知标识原样显示、无国旗。 */
export function localeLabel(locale: string | null | undefined): { label: string; flag: string } {
  const option = LOCALE_OPTIONS.find((item) => item.value === locale)
  return option ? { label: option.label, flag: option.flag } : { label: locale || '—', flag: '' }
}

// ---------- 品牌信息表单 ----------

export const BRAND_LIMITS = { name: 200, remark: 200, description: 2000 } as const

export interface BrandForm {
  name: string
  /** 多值输入：逗号（中英文）或换行分隔。 */
  aliases: string
  defaultLocale: string
  remark: string
  primaryDomain: string
  includeSubdomains: boolean
  description: string
}
export type BrandFormErrors = Partial<Record<keyof BrandForm, string>>

const count = (value: string) => [...value].length

/** 逗号 / 顿号 / 分号 / 换行分隔，去空白、去重、保持顺序。 */
export function parseList(input: string): string[] {
  const seen = new Set<string>()
  const items: string[] = []
  for (const raw of input.split(/[,，、;；\n\r]+/)) {
    const value = raw.trim()
    if (!value || seen.has(value)) continue
    seen.add(value)
    items.push(value)
  }
  return items
}
export const parseAliases = parseList

/** 去协议、路径、查询与端口，小写；只保留主机名。 */
export function normalizeDomain(input: string): string {
  let value = input.trim().toLowerCase()
  value = value.replace(/^[a-z][a-z0-9+.-]*:\/\//, '')
  value = value.replace(/^\/\//, '')
  value = value.split(/[/?#]/)[0] ?? ''
  value = value.replace(/^[^@]*@/, '').replace(/:\d+$/, '')
  return value
}

export function emptyForm(): BrandForm {
  return {
    name: '',
    aliases: '',
    defaultLocale: 'zh-CN',
    remark: '',
    primaryDomain: '',
    includeSubdomains: false,
    description: '',
  }
}

export function toForm(brand: Brand): BrandForm {
  return {
    name: brand.name ?? '',
    aliases: (brand.aliases ?? []).join(', '),
    defaultLocale: brand.defaultLocale || 'zh-CN',
    remark: brand.remark ?? '',
    primaryDomain: brand.primaryDomain ?? '',
    includeSubdomains: brand.includeSubdomains ?? false,
    description: brand.description ?? '',
  }
}

export function validateForm(form: BrandForm): BrandFormErrors {
  const errors: BrandFormErrors = {}
  const name = form.name.trim()
  if (!name) errors.name = '请输入品牌名称'
  else if (count(name) > BRAND_LIMITS.name) errors.name = `品牌名称不能超过 ${BRAND_LIMITS.name} 字`
  if (
    form.primaryDomain.trim() &&
    !/^[a-z0-9.-]+\.[a-z0-9-]+$/.test(normalizeDomain(form.primaryDomain))
  )
    errors.primaryDomain = '官网域名格式不正确'
  if (!LOCALE_OPTIONS.some((item) => item.value === form.defaultLocale))
    errors.defaultLocale = '请选择品牌语言'
  if (count(form.remark.trim()) > BRAND_LIMITS.remark)
    errors.remark = `备注不能超过 ${BRAND_LIMITS.remark} 字`
  if (count(form.description.trim()) > BRAND_LIMITS.description)
    errors.description = `描述不能超过 ${BRAND_LIMITS.description} 字`
  return errors
}

const sameList = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length && a.every((item, index) => item === b[index])

/**
 * 表单 → PATCH 体：只带与当前品牌不同的字段（只改备注 / 描述时后端不递增主体配置版本），
 * 备注、描述清空时发空串；始终携带 expectedVersion。
 */
export function toPatch(form: BrandForm, brand: Brand): BrandPatch {
  const patch: BrandPatch = { expectedVersion: brand.subjectConfigVersion }
  const name = form.name.trim()
  if (name !== brand.name) patch.name = name
  const aliases = parseAliases(form.aliases)
  if (!sameList(aliases, brand.aliases ?? [])) patch.aliases = aliases
  if (form.defaultLocale !== brand.defaultLocale) patch.defaultLocale = form.defaultLocale
  const domain = normalizeDomain(form.primaryDomain)
  if (domain !== (brand.primaryDomain ?? '')) patch.primaryDomain = domain
  if (form.includeSubdomains !== (brand.includeSubdomains ?? false))
    patch.includeSubdomains = form.includeSubdomains
  const remark = form.remark.trim()
  if (remark !== (brand.remark ?? '')) patch.remark = remark
  const description = form.description.trim()
  if (description !== (brand.description ?? '')) patch.description = description
  return patch
}

/** 除 expectedVersion 外是否还有改动。 */
export function patchHasChanges(patch: BrandPatch): boolean {
  return Object.keys(patch).some((key) => key !== 'expectedVersion')
}

// ---------- 限额 ----------

export interface LimitState {
  current: number
  /** null 表示不限。 */
  limit: number | null
  reached: boolean
}

export function brandLimit(usage: PlanUsage | null | undefined): LimitState {
  const current = toCount(usage?.brands.current) ?? 0
  const limit = toCount(usage?.brands.limit)
  return { current, limit, reached: limit !== null && current >= limit }
}

/**
 * 该品牌的竞品限额；current 可由调用方传入本地的 active 竞品数（新增 / 停用后订阅缓存可能滞后），
 * 否则取订阅用量；品牌不在用量列表时视为不限。
 */
export function competitorLimit(
  usage: PlanUsage | null | undefined,
  siteId: string,
  current?: number,
): LimitState {
  const entry = usage?.competitors.find((item) => item.siteId === siteId)
  const value = current ?? toCount(entry?.current) ?? 0
  const limit = toCount(entry?.limit)
  return { current: value, limit, reached: limit !== null && value >= limit }
}

export function limitText(state: LimitState): string {
  return `${state.current} / ${state.limit === null ? '不限' : state.limit}`
}

// ---------- 品牌列表 ----------

export function filterBrands(list: readonly Brand[], query: string): Brand[] {
  const needle = query.trim().toLowerCase()
  if (!needle) return [...list]
  return list.filter(
    (brand) =>
      brand.name.toLowerCase().includes(needle) ||
      (brand.primaryDomain ?? '').toLowerCase().includes(needle),
  )
}

/** 头像首字：取名称第一个字符并大写；空名显示「品」。 */
export function brandInitial(name: string | null | undefined): string {
  const first = [...(name ?? '').trim()][0]
  return first ? first.toUpperCase() : '品'
}

export function websiteUrl(domain: string | null | undefined): string {
  const host = normalizeDomain(domain ?? '')
  return host ? `https://${host}/` : ''
}

// ---------- 竞品表单 ----------

export interface CompetitorForm {
  name: string
  aliases: string
  domains: string
}
export type CompetitorFormErrors = Partial<Record<keyof CompetitorForm, string>>
export const COMPETITOR_NAME_LIMIT = 200

export function toCompetitorForm(competitor: Competitor | null): CompetitorForm {
  return {
    name: competitor?.name ?? '',
    aliases: (competitor?.aliases ?? []).join(', '),
    domains: (competitor?.domains ?? []).join(', '),
  }
}

export function validateCompetitor(form: CompetitorForm): CompetitorFormErrors {
  const errors: CompetitorFormErrors = {}
  const name = form.name.trim()
  if (!name) errors.name = '请输入竞品名称'
  else if (count(name) > COMPETITOR_NAME_LIMIT)
    errors.name = `竞品名称不能超过 ${COMPETITOR_NAME_LIMIT} 字`
  if (parseList(form.domains).some((item) => !normalizeDomain(item)))
    errors.domains = '域名格式不正确'
  return errors
}

/** 表单 → 竞品写入体（新增与修改共用字段；域名规范化为主机名）。 */
export function toCompetitorWrite(
  form: CompetitorForm,
  expectedVersion: number | string,
): CompetitorWrite {
  const domains = [...new Set(parseList(form.domains).map(normalizeDomain).filter(Boolean))]
  return {
    name: form.name.trim(),
    aliases: parseAliases(form.aliases),
    domains,
    expectedVersion,
  }
}

// ---------- 已启用平台 ----------

export interface EnabledPlatform {
  platformKey: string
  label: string
  available: boolean
}
/** 品牌已启用的平台，每个平台一项；暂不可用的保留并标记，恢复后自动采集。 */
export function enabledPlatforms(siteTargets: SiteTargets | null | undefined): EnabledPlatform[] {
  return (siteTargets?.platforms ?? [])
    .filter((item) => item.enabled)
    .map((item) => ({
      platformKey: item.platformKey,
      label: resolveModelName(item.platformKey, item.displayName),
      available: item.available,
    }))
}

/** 识别配置变化后 Worker 会在合并等待后自动全站重新分析（AnalysisRebuild，约 1–2 分钟）。 */
export const REANALYSIS_NOTICE = '识别配置已更新，约 1–2 分钟后自动重新分析历史回答。'

/** 保存后主体配置版本变大才需要提示；只改备注、描述等显示字段时版本不变。 */
export function subjectConfigChanged(before: unknown, after: unknown): boolean {
  const from = Number(before)
  const to = Number(after)
  return Number.isFinite(from) && Number.isFinite(to) && to > from
}
