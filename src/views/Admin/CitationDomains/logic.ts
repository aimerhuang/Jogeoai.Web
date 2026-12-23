import type {
  CandidateCategory,
  CandidateSiteType,
  CandidateStatus,
  CitationDomainCandidate,
  CitationDomainClassifierRun,
} from '@/api/adminCitationDomains'
import type { TagTone } from '@/components/common/tag'
import { websiteCategories } from '@/utils/citationDomains'
import { ApiError, errorMessage } from '@/utils/request'

export const PAGE_SIZE = 50
export const QUERY_MAX = 100
export const BATCH_MAX = 100
/** 「高置信度」门槛：批量通过只勾选不低于它的建议。 */
export const HIGH_CONFIDENCE = 0.8
export const REASON_MAX = 500

// ---------- 状态 ----------

export const STATUS_OPTIONS: readonly { value: CandidateStatus; label: string; tone: TagTone }[] = [
  { value: 'pending_review', label: '待审核', tone: 'primary' },
  { value: 'queued', label: '待识别', tone: 'neutral' },
  { value: 'unresolved', label: '无法识别', tone: 'warn' },
  { value: 'approved', label: '已通过', tone: 'good' },
  { value: 'rejected', label: '已驳回', tone: 'neutral' },
  { value: 'superseded', label: '已被覆盖', tone: 'neutral' },
]
export const DEFAULT_STATUS: CandidateStatus = 'pending_review'

export function statusLabel(status: string): string {
  return STATUS_OPTIONS.find((item) => item.value === status)?.label ?? status
}
export function statusTone(status: string): TagTone {
  return STATUS_OPTIONS.find((item) => item.value === status)?.tone ?? 'neutral'
}
/** 待识别、待审核、无法识别：还可以审核。 */
export function isOpen(status: string): boolean {
  return status === 'queued' || status === 'pending_review' || status === 'unresolved'
}
/** 可以退回重新识别的状态。 */
export function canRequeue(status: string): boolean {
  return status === 'pending_review' || status === 'unresolved' || status === 'rejected'
}

// ---------- 类别与站点粗类 ----------

/** 11 个可选类别（与引用来源页同一套中文名与顺序，不含未分类）。 */
export const CATEGORY_OPTIONS = websiteCategories
  .filter((item) => item.value !== 'unclassified')
  .map((item) => ({ value: item.value as CandidateCategory, label: item.label }))

export function categoryLabel(value: string | null | undefined): string {
  return CATEGORY_OPTIONS.find((item) => item.value === value)?.label ?? '—'
}

export const SITE_TYPE_OPTIONS: readonly { value: CandidateSiteType; label: string }[] = [
  { value: 'brand_site', label: '品牌官网' },
  { value: 'media_platform', label: '媒体平台' },
  { value: 'ecommerce_b2b', label: '电商B2B' },
  { value: 'other', label: '其他' },
]
export function siteTypeLabel(value: string | null | undefined): string {
  return SITE_TYPE_OPTIONS.find((item) => item.value === value)?.label ?? '—'
}

/** 类别对应的默认站点粗类（与后端 CitationDomainCandidateRules.DefaultSiteType 一致）。 */
export function defaultSiteType(category: CandidateCategory): CandidateSiteType {
  if (category === 'corporate') return 'brand_site'
  if (category === 'ecommerce') return 'ecommerce_b2b'
  if (
    [
      'news_media',
      'community_forum',
      'reference',
      'blog_personal',
      'video',
      'social_media',
    ].includes(category)
  )
    return 'media_platform'
  return 'other'
}
/** 品牌官网只能配企业官网，电商B2B 只能配电商平台。 */
export function siteTypeCompatible(
  siteType: CandidateSiteType,
  category: CandidateCategory,
): boolean {
  if (siteType === 'brand_site') return category === 'corporate'
  if (siteType === 'ecommerce_b2b') return category === 'ecommerce'
  return true
}

// ---------- 数字 ----------

export function count(value: unknown): number {
  const number = Number(value)
  return Number.isFinite(number) ? number : 0
}
/** 0–1 → 整数百分比；缺失显示「—」。 */
export function confidenceText(value: unknown): string {
  if (value == null || value === '') return '—'
  const number = Number(value)
  return Number.isFinite(number) ? `${Math.round(number * 100)}%` : '—'
}
export function isHighConfidence(row: CitationDomainCandidate): boolean {
  return (
    row.status === 'pending_review' &&
    !!row.suggestion &&
    count(row.suggestion.confidence) >= HIGH_CONFIDENCE
  )
}

// ---------- 规则域名（与后端 RuleProblem 一致，提交前先给出提示） ----------

const PUBLIC_SUFFIXES = new Set([
  'com.cn', 'net.cn', 'org.cn', 'gov.cn', 'edu.cn', 'ac.cn', 'mil.cn',
  'com.hk', 'org.hk', 'edu.hk', 'gov.hk', 'com.tw', 'org.tw', 'edu.tw', 'gov.tw', 'com.mo',
  'co.jp', 'ne.jp', 'or.jp', 'ac.jp', 'go.jp', 'co.kr', 'or.kr', 'ac.kr', 'go.kr',
  'co.uk', 'org.uk', 'ac.uk', 'gov.uk', 'com.au', 'net.au', 'org.au', 'edu.au', 'gov.au',
  'com.sg', 'edu.sg', 'gov.sg', 'com.my', 'co.in', 'co.id', 'co.th', 'com.vn', 'com.br', 'com.mx',
  'co.nz', 'co.za', 'com.tr', 'com.ru', 'github.io', 'blogspot.com',
]) // prettier-ignore

/** 小写、去首尾空白与末尾的点、去一个前导 www.。 */
export function normalizeRuleDomain(value: string): string {
  const host = value.trim().toLowerCase().replace(/\.+$/, '')
  return host.startsWith('www.') ? host.slice(4) : host
}

/** 规则域名能否覆盖候选域名；不合法时返回中文原因，否则返回空串。 */
export function ruleProblem(host: string, ruleDomain: string, includeSubdomains: boolean): string {
  if (
    !/^(?=.{1,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)(\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*$/.test(
      ruleDomain,
    )
  )
    return '规则域名不是有效的主机域名。'
  if (!ruleDomain.includes('.') || PUBLIC_SUFFIXES.has(ruleDomain))
    return '规则域名不能是顶级域或公共后缀。'
  if (ruleDomain === host) return ''
  if (!host.endsWith(`.${ruleDomain}`)) return '规则域名必须是该域名本身或它的上级域名。'
  return includeSubdomains ? '' : '规则域名是上级域名时必须覆盖子域。'
}

/** 候选域名本身及其各级上级域名（至少两段、去掉公共后缀），用作规则域名的快捷选项。 */
export function ruleDomainOptions(host: string): string[] {
  const labels = host.split('.')
  const options: string[] = []
  for (let index = 0; index <= labels.length - 2; index++) {
    const candidate = labels.slice(index).join('.')
    if (!PUBLIC_SUFFIXES.has(candidate)) options.push(candidate)
  }
  return options
}

// ---------- 审核表单 ----------

export interface ApproveForm {
  ruleDomain: string
  includeSubdomains: boolean
  category: CandidateCategory | ''
  siteType: CandidateSiteType | ''
}

/** 打开审核弹窗时的初始值：有建议用建议，命中无类别字典行时规则固定为那一行。 */
export function initialForm(row: CitationDomainCandidate): ApproveForm {
  const suggestion = row.suggestion
  const category = suggestion?.websiteCategory ?? ''
  return {
    ruleDomain: row.existingRuleDomain ?? suggestion?.ruleDomain ?? row.domain,
    includeSubdomains: suggestion?.includeSubdomains ?? true,
    category,
    siteType: suggestion?.siteType ?? (category ? defaultSiteType(category) : ''),
  }
}

/** 表单问题（空串表示可以提交）。 */
export function formProblem(row: CitationDomainCandidate, form: ApproveForm): string {
  if (!form.category) return '请选择类别。'
  if (!form.siteType) return '请选择站点粗类。'
  if (!siteTypeCompatible(form.siteType, form.category))
    return '站点粗类与类别不匹配：品牌官网只能是企业/品牌官网，电商B2B 只能是电商/B2B 平台。'
  if (row.existingRuleDomain) return ''
  return ruleProblem(row.domain, normalizeRuleDomain(form.ruleDomain), form.includeSubdomains)
}

/** 只提交与建议不同的字段；命中无类别字典行时只提交类别。 */
export function approveChange(row: CitationDomainCandidate, form: ApproveForm) {
  const suggestion = row.suggestion
  const change: {
    ruleDomain?: string
    includeSubdomains?: boolean
    websiteCategory?: CandidateCategory
    siteType?: CandidateSiteType
  } = {}
  if (form.category && form.category !== suggestion?.websiteCategory)
    change.websiteCategory = form.category
  if (row.existingRuleDomain) return change
  const ruleDomain = normalizeRuleDomain(form.ruleDomain)
  if (ruleDomain !== suggestion?.ruleDomain) change.ruleDomain = ruleDomain
  if (form.includeSubdomains !== suggestion?.includeSubdomains)
    change.includeSubdomains = form.includeSubdomains
  if (form.siteType && form.siteType !== suggestion?.siteType) change.siteType = form.siteType
  return change
}

/** 规则覆盖范围的一句话说明。 */
export function ruleScopeText(ruleDomain: string, includeSubdomains: boolean): string {
  return includeSubdomains ? `${ruleDomain} 及其全部子域` : `仅 ${ruleDomain}`
}

// ---------- 证据与运行 ----------

const FETCH_ERRORS: Readonly<Record<string, string>> = {
  SOURCE_TIMEOUT: '首页读取超时',
  SOURCE_UNREADABLE: '首页无法读取',
  SOURCE_BLOCKED: '首页拒绝读取',
  SOURCE_LOGIN_REQUIRED: '首页需要登录或启用脚本',
  SOURCE_DNS_FAILED: '域名无法解析',
  SOURCE_PRIVATE_HOST: '地址不允许读取',
  SOURCE_EMPTY: '首页没有可读正文',
  SOURCE_TOO_LARGE: '首页内容过大',
  SOURCE_UNSUPPORTED_TYPE: '首页不是网页',
  TOO_MANY_REDIRECTS: '首页重定向过多',
}
const ATTEMPT_ERRORS: Readonly<Record<string, string>> = {
  NO_EVIDENCE: '首页读不到，也没有被引用文章标题',
  INVALID_OUTPUT: '模型输出无效',
  CLASSIFIER_UNAVAILABLE: '模型服务暂时不可用',
  CLASSIFIER_REJECTED: '模型请求被拒绝',
  TIMEOUT: '识别超时',
}
export function fetchErrorText(code: string | null | undefined): string {
  return code ? (FETCH_ERRORS[code] ?? `首页读取失败（${code}）`) : ''
}
export function attemptErrorText(code: string | null | undefined): string {
  return code ? (ATTEMPT_ERRORS[code] ?? code) : ''
}

/** 最近一次运行的一句话摘要。 */
export function runSummary(run: CitationDomainClassifierRun | null | undefined): string {
  if (!run) return '每日识别尚未运行过（默认每天北京时间 03:00）。'
  const date = run.runDate.slice(0, 10)
  if (run.status === 'running') return `${date} 的识别正在运行。`
  if (run.status === 'failed')
    return `${date} 的识别失败（${run.errorCode ?? '未知错误'}），将自动重试。`
  const parts = [`发现 ${count(run.discovered)} 个`, `新入队 ${count(run.newlyQueued)} 个`]
  if (count(run.superseded)) parts.push(`已被覆盖 ${count(run.superseded)} 个`)
  if (!run.providerConfigured)
    return `${date} 已运行：${parts.join('、')}；通用模型未配置，没有识别。`
  parts.push(`识别 ${count(run.classified)} 个`)
  if (count(run.failed)) parts.push(`失败 ${count(run.failed)} 个`)
  if (count(run.unresolved)) parts.push(`转为无法识别 ${count(run.unresolved)} 个`)
  return `${date} 已运行：${parts.join('、')}。`
}

// ---------- 错误 ----------

const ERROR_MESSAGES: Readonly<Record<string, string>> = {
  CITATION_DOMAIN_CANDIDATE_SCHEMA_NOT_MIGRATED: '来源域名审核尚未启用（迁移 078 未执行）。',
  CITATION_DOMAIN_VERSION_CONFLICT:
    '该域名已被其他管理员或每日任务修改，已为你刷新列表，请确认后重试。',
  CITATION_DOMAIN_INVALID_STATE: '该域名的状态已变化，不能执行这个操作；已为你刷新列表。',
  CITATION_DOMAIN_RULE_CONFLICT:
    '字典里已有这个规则域名，不能覆盖已审核的规则；请改用更具体的规则域名。',
  INVALID_CURSOR: '列表已变化，已从第一页重新加载。',
  ADMIN_REQUIRED: '需要系统管理员权限。',
}
export function errorCode(failure: unknown): string | null {
  return failure instanceof ApiError ? failure.code : null
}
export function failureText(failure: unknown): string {
  const code = errorCode(failure)
  return (code && ERROR_MESSAGES[code]) || errorMessage(failure)
}
/** 需要刷新列表的写操作错误。 */
export function needsRefresh(failure: unknown): boolean {
  const code = errorCode(failure)
  return code === 'CITATION_DOMAIN_VERSION_CONFLICT' || code === 'CITATION_DOMAIN_INVALID_STATE'
}

// ---------- 筛选（与 URL 同步） ----------

export interface CandidateFilters {
  status: CandidateStatus | null
  q: string
}
export function filtersFromQuery(query: Record<string, unknown>): CandidateFilters {
  const status = typeof query.status === 'string' ? query.status : ''
  const q = typeof query.q === 'string' ? query.q.trim().slice(0, QUERY_MAX) : ''
  if (status === 'all') return { status: null, q }
  return {
    status: STATUS_OPTIONS.some((item) => item.value === status)
      ? (status as CandidateStatus)
      : DEFAULT_STATUS,
    q,
  }
}
export function filtersToQuery(filters: CandidateFilters): Record<string, string> {
  const query: Record<string, string> = {}
  if (filters.status !== DEFAULT_STATUS) query.status = filters.status ?? 'all'
  if (filters.q) query.q = filters.q
  return query
}
export function filtersKey(filters: CandidateFilters): string {
  return `${filters.status ?? 'all'}|${filters.q.toLowerCase()}`
}
