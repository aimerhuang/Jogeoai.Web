import type {
  RankingAverage,
  RankingBrand,
  RankingEdition,
  RankingQuality,
  RankingQuestion,
  RankingRatio,
  RankingResult,
  RankingRow,
  RankingScope,
} from '@/api/adminRankings'
import type { TagTone } from '@/components/common/tag'
import { ApiError, errorMessage } from '@/utils/request'
import { count, REASON_MAX } from '@/views/Admin/Users/logic'

// ---------- 上限（与后端 PublicRankingAdminLimits / PublicRankingRules 一致，只用于前端提示与本地校验） ----------

export const LIMITS = {
  displayName: 60,
  alias: 100,
  aliasesPerBrand: 20,
  exclusion: 100,
  exclusions: 100,
  category: 32,
  question: 500,
  activeQuestions: 200,
  examples: 6,
  reason: REASON_MAX,
} as const
/** 命中片段每页条数（后端 1–100，默认 20）。 */
export const MENTION_PAGE_SIZE = 20
/** 各期列表里预取详情（各平台合格回答数、发布人）的期数上限：列表接口不带这两项。 */
export const EDITION_DETAIL_PREFETCH = 12
/** 名次变化超过这个位数时进入质量提示（后端口径，只用于文案）。 */
export const RANK_SHIFT_THRESHOLD = 3

// ---------- 平台（与后端 PublicRankingDefinition.Platforms 同序） ----------

export const PLATFORMS: readonly { slug: string; name: string; provider: string }[] = [
  { slug: 'doubao', name: '豆包', provider: 'doubao_api' },
  { slug: 'deepseek', name: 'DeepSeek', provider: 'deepseek_api' },
  { slug: 'qwen', name: '千问', provider: 'packy_qwen' },
  { slug: 'yuanbao', name: '腾讯元宝', provider: 'packy_yuanbao' },
  { slug: 'qingyan', name: '智谱清言', provider: 'packy_glm' },
  { slug: 'kimi', name: 'Kimi', provider: 'packy_kimi' },
]
/** 「全部」范围在页面上的键（结果快照里 platform 为 null）。 */
export const ALL_SCOPE = 'all'

export function platformName(slug: string | null | undefined): string {
  if (!slug || slug === ALL_SCOPE) return '全部平台'
  return PLATFORMS.find((item) => item.slug === slug)?.name ?? slug
}
export function providerName(provider: string): string {
  return PLATFORMS.find((item) => item.provider === provider)?.name ?? provider
}

/** 页面上的 7 个范围：全部 + 6 个平台（固定顺序）；结果里没有的平台 scope 为 null。 */
export interface ScopeView {
  key: string
  label: string
  scope: RankingScope | null
}
export function scopeViews(result: RankingResult | null | undefined): ScopeView[] {
  const scopes = result?.scopes ?? []
  return [
    {
      key: ALL_SCOPE,
      label: '全部',
      scope: scopes.find((scope) => scope.platform === null) ?? null,
    },
    ...PLATFORMS.map((item) => ({
      key: item.slug,
      label: item.name,
      scope: scopes.find((scope) => scope.platform === item.slug) ?? null,
    })),
  ]
}

// ---------- 状态 ----------

const RANKING_STATUS: Readonly<Record<string, { label: string; tone: TagTone }>> = {
  draft: { label: '草稿', tone: 'neutral' },
  active: { label: '已启用', tone: 'good' },
  paused: { label: '已暂停', tone: 'warn' },
}
export function rankingStatus(status: string): { label: string; tone: TagTone } {
  return RANKING_STATUS[status] ?? { label: status, tone: 'neutral' }
}

export type EditionStatus =
  'collecting' | 'ready' | 'published' | 'withdrawn' | 'failed' | 'discarded'
/** 「待发布」用警示色醒目显示；已发布用状态色；其他中性。 */
const EDITION_STATUS: Readonly<Record<EditionStatus, { label: string; tone: TagTone }>> = {
  collecting: { label: '采集中', tone: 'neutral' },
  ready: { label: '待发布', tone: 'warn' },
  published: { label: '已发布', tone: 'good' },
  withdrawn: { label: '已下线', tone: 'neutral' },
  failed: { label: '采集失败', tone: 'bad' },
  discarded: { label: '已放弃', tone: 'neutral' },
}
export function editionStatus(status: string): { label: string; tone: TagTone } {
  return EDITION_STATUS[status as EditionStatus] ?? { label: status, tone: 'neutral' }
}

export const brandStatusLabel = (status: string) =>
  status === 'active' ? '参与排名' : status === 'removed' ? '已移出' : status
export const questionStatusLabel = (status: string) =>
  status === 'active' ? '启用' : status === 'disabled' ? '已停用' : status

// ---------- 数字（与公开页面 PublicRankingPageRenderer 同一算法：分子分母现算，四舍五入保留 1 位） ----------

/** 非负整数 a ÷ b 的十分位，四舍五入（远离零）；用整数运算，避免浮点误差。 */
function tenths(numerator: number, denominator: number): string {
  const value = Math.floor((numerator * 20 + denominator) / (2 * denominator))
  return `${Math.floor(value / 10)}.${value % 10}`
}
/** 提及率：分母为 0 时「—」；否则百分比保留 1 位小数（分子为 0 时为 0.0%，与公开页面一致）。 */
export function formatRate(ratio: RankingRatio | null | undefined): string {
  const denominator = count(ratio?.denominator)
  if (denominator <= 0) return '—'
  return `${tenths(count(ratio?.numerator) * 100, denominator)}%`
}
/** 平均提及排名：提及次数或个数为 0 时「—」；否则名次之和 ÷ 个数，保留 1 位小数。 */
export function formatAverageRank(row: Pick<RankingRow, 'mentions' | 'averageRank'>): string {
  const average: RankingAverage = row.averageRank
  const n = count(average?.count)
  if (count(row.mentions) === 0 || n <= 0) return '—'
  return tenths(count(average.sum), n)
}

// ---------- 允许的操作 ----------

export type EditionActionKind = 'publish' | 'withdraw' | 'recompute' | 'recollect' | 'discard'
/** 按钮顺序即显示顺序。 */
export const EDITION_ACTIONS: readonly EditionActionKind[] = [
  'publish',
  'withdraw',
  'recompute',
  'recollect',
  'discard',
]
/**
 * 这一期当前允许的操作（与后端一致）：发布、重新计算只允许待发布 / 已下线；下线只允许已发布；
 * 重新采集只允许采集失败 / 待发布 / 已放弃；放弃允许待发布、采集失败，以及还没建出轮次（runId 为空）的采集中。
 */
export function allowedActions(
  edition: Pick<RankingEdition, 'status' | 'runId'> | null | undefined,
): EditionActionKind[] {
  if (!edition) return []
  const status = edition.status
  const allowed = new Set<EditionActionKind>()
  if (status === 'ready' || status === 'withdrawn') {
    allowed.add('publish')
    allowed.add('recompute')
  }
  if (status === 'published') allowed.add('withdraw')
  if (status === 'failed' || status === 'ready' || status === 'discarded') allowed.add('recollect')
  if (status === 'ready' || status === 'failed' || (status === 'collecting' && !edition.runId))
    allowed.add('discard')
  return EDITION_ACTIONS.filter((action) => allowed.has(action))
}

export interface ActionSpec {
  label: string
  title: string
  description: string
  notes: string[]
  confirmText: string
  destructive: boolean
  /** 主操作（发布）用主色按钮，其余用描边按钮。 */
  primary: boolean
  /** 需要填写原因（下线）。 */
  reason: boolean
}
/** 确认框文案；week 为统计周（yyyy-MM-dd），plannedChecks 为这一期上一次的计划回答数。 */
export function actionSpec(
  kind: EditionActionKind,
  week: string,
  plannedChecks?: number | string | null,
): ActionSpec {
  const subject = `${week} 当周这一期`
  switch (kind) {
    case 'publish':
      return {
        label: '发布',
        title: '发布这一期',
        description: `发布后${subject}在公开页面 /rankings 可见，并在统计周最新时成为最新一期。`,
        notes: [
          '要求「全部」范围达到样本量门槛，且服务端已配置申诉邮箱。',
          '公开页面缓存最多 5 分钟，发布后可能稍后才看到。',
        ],
        confirmText: '确认发布',
        destructive: false,
        primary: true,
        reason: false,
      }
    case 'withdraw':
      return {
        label: '下线',
        title: '下线这一期',
        description: `下线后${subject}的全部公开地址返回 404，最新一期退回上一个已发布的期。`,
        notes: ['下线后可以重新计算或重新发布。', '原因写入后台审计日志。'],
        confirmText: '确认下线',
        destructive: true,
        primary: false,
        reason: true,
      }
    case 'recompute':
      return {
        label: '重新计算',
        title: '重新计算这一期',
        description: `用当前的品牌、别名与排除词重新计算${subject}，完成后状态为「待发布」。`,
        notes: [
          '问题的分类与示例仍按采集时冻结的问题集。',
          '不会重新采集，不消耗积分，也不改变已发布的其他各期。',
        ],
        confirmText: '确认重新计算',
        destructive: false,
        primary: false,
        reason: false,
      }
    case 'recollect': {
      const planned = count(plannedChecks)
      return {
        label: '重新采集',
        title: '重新采集这一期',
        description: `清掉${subject}的旧结果，立即按当前启用的问题集与平台发起新一轮采集。`,
        notes: [
          planned > 0
            ? `会调用真实的 AI 平台并预留积分（上一次计划 ${planned} 条回答），产生真实费用。`
            : '会调用真实的 AI 平台并预留积分，产生真实费用。',
          '采集完成并计算后，这一期回到「待发布」，需要重新确认发布。',
        ],
        confirmText: '确认重新采集',
        destructive: true,
        primary: false,
        reason: false,
      }
    }
    default:
      return {
        label: '放弃',
        title: '放弃这一期',
        description: `放弃后${subject}不再发布；之后可以重新采集。`,
        notes: ['已经建出采集轮次的「采集中」不能放弃（那一轮已预留积分）。'],
        confirmText: '确认放弃',
        destructive: true,
        primary: false,
        reason: false,
      }
  }
}

export function actionToast(kind: EditionActionKind, status: string): string {
  switch (kind) {
    case 'publish':
      return '已发布，公开页面最多 5 分钟后更新'
    case 'withdraw':
      return '已下线'
    case 'recompute':
      return '已重新计算'
    case 'recollect':
      return status === 'failed' ? '已重置这一期，但发起采集失败，请查看失败原因' : '已发起重新采集'
    default:
      return '已放弃这一期'
  }
}

// ---------- 输入整理 ----------

/** 按字符（非 UTF-16 长度）计数。 */
export const charLength = (value: string) => [...value].length

/** 多行文本 → 词清单：按换行、逗号、顿号拆分，去首尾空白与空行，去掉完全相同的重复项，保留顺序。 */
export function parseTerms(input: string): string[] {
  const seen = new Set<string>()
  const terms: string[] = []
  for (const part of input.split(/[\n\r,，、]+/)) {
    const term = part.trim()
    if (!term || seen.has(term)) continue
    seen.add(term)
    terms.push(term)
  }
  return terms
}

/** 前端预检（后端仍做完整校验，包括全角半角与大小写视为相同的冲突）。返回中文错误或 null。 */
export function validateBrand(displayName: string, aliases: string[]): string | null {
  const name = displayName.trim()
  if (!name) return '请填写品牌显示名'
  if (charLength(name) > LIMITS.displayName) return `品牌显示名最多 ${LIMITS.displayName} 字`
  if (aliases.length > LIMITS.aliasesPerBrand)
    return `每个品牌最多 ${LIMITS.aliasesPerBrand} 个别名`
  const long = aliases.find((alias) => charLength(alias) > LIMITS.alias)
  if (long) return `别名最多 ${LIMITS.alias} 字：${long.slice(0, 20)}…`
  return null
}
export function validateExclusions(terms: string[]): string | null {
  if (terms.length > LIMITS.exclusions) return `排除词最多 ${LIMITS.exclusions} 个`
  const long = terms.find((term) => charLength(term) > LIMITS.exclusion)
  if (long) return `排除词最多 ${LIMITS.exclusion} 字：${long.slice(0, 20)}…`
  return null
}
export function validateQuestion(content: string, category: string): string | null {
  const text = content.trim()
  if (!text) return '请填写问题文本'
  if (/[\r\n]/.test(text)) return '问题文本只能是一行'
  if (charLength(text) > LIMITS.question) return `问题文本最多 ${LIMITS.question} 字`
  const name = category.trim()
  if (!name) return '请填写分类'
  if (charLength(name) > LIMITS.category) return `分类最多 ${LIMITS.category} 字`
  return null
}
export function validateWithdrawReason(input: string): string | null {
  const value = input.trim()
  if (!value) return '请填写下线原因'
  if (charLength(value) > LIMITS.reason) return `原因最多 ${LIMITS.reason} 字`
  return null
}

/** 品牌编辑：只发送有变化的字段；没有变化时返回 null。 */
export function brandChange(
  brand: Pick<RankingBrand, 'displayName' | 'aliases'>,
  displayName: string,
  aliases: string[],
): { displayName?: string; aliases?: string[] } | null {
  const change: { displayName?: string; aliases?: string[] } = {}
  const name = displayName.trim()
  if (name !== brand.displayName) change.displayName = name
  if (aliases.join('\n') !== brand.aliases.join('\n')) change.aliases = aliases
  return Object.keys(change).length ? change : null
}
/** 问题编辑：只发送有变化的字段；没有变化时返回 null。 */
export function questionChange(
  question: Pick<RankingQuestion, 'content' | 'category' | 'isExample'>,
  content: string,
  category: string,
  isExample: boolean,
): { content?: string; category?: string; isExample?: boolean } | null {
  const change: { content?: string; category?: string; isExample?: boolean } = {}
  if (content.trim() !== question.content) change.content = content.trim()
  if (category.trim() !== question.category) change.category = category.trim()
  if (isExample !== question.isExample) change.isExample = isExample
  return Object.keys(change).length ? change : null
}

// ---------- 配置汇总 ----------

export interface QuestionStats {
  active: number
  disabled: number
  /** 启用的问题里的示例数：后端按这个数限制 6 个，公开页面也只显示启用的示例。 */
  examples: number
  categories: string[]
}
export function questionStats(questions: readonly RankingQuestion[]): QuestionStats {
  const active = questions.filter((q) => q.status === 'active')
  return {
    active: active.length,
    disabled: questions.length - active.length,
    examples: active.filter((q) => q.isExample).length,
    categories: [...new Set(questions.map((q) => q.category))].sort((a, b) =>
      a.localeCompare(b, 'zh-Hans-CN'),
    ),
  }
}
export function brandStats(brands: readonly RankingBrand[]): { active: number; removed: number } {
  const active = brands.filter((brand) => brand.status === 'active').length
  return { active, removed: brands.length - active }
}

// ---------- 质量提示 ----------

export interface QualityHint {
  key: 'missing' | 'all-insufficient' | 'insufficient' | 'failures' | 'shifts' | 'ok'
  tone: TagTone
  title: string
  items: string[]
}
const ERROR_LABELS: Readonly<Record<string, string>> = {
  EMPTY_ANSWER: '采集成功但回答为空',
  NOT_FINISHED: '超过等待上限仍未完成',
}
export function errorCodeLabel(code: string | null | undefined): string {
  if (!code) return '未记录错误码'
  return ERROR_LABELS[code] ? `${ERROR_LABELS[code]}（${code}）` : code
}
/**
 * 把质量提示整理成要显示的几条：缺少的平台、「全部」样本不足、平台样本不足、失败数与错误码分布（按数量降序）、
 * 名次变化超过 3 位的品牌。品牌名先取这一期结果快照里冻结的显示名，再取当前配置，最后显示标识。
 * quality 为空（还没计算）时返回空数组；没有任何问题时返回一条「未发现问题」。
 */
export function qualityHints(
  quality: RankingQuality | null | undefined,
  brandName: (brandId: string) => string,
): QualityHint[] {
  if (!quality) return []
  const hints: QualityHint[] = []
  if (quality.missingPlatforms.length)
    hints.push({
      key: 'missing',
      tone: 'warn',
      title: `缺少 ${quality.missingPlatforms.length} 个平台的回答`,
      items: [
        `${quality.missingPlatforms.map(platformName).join('、')}：本期没有任何回答（被渠道开关或模型显示开关剔除，或 Provider 未配置）`,
      ],
    })
  if (quality.allInsufficient)
    hints.push({
      key: 'all-insufficient',
      tone: 'bad',
      title: '「全部」范围样本不足，这一期不能发布',
      items: ['合格回答少于发布门槛；可以重新采集这一期。'],
    })
  if (quality.insufficientPlatforms.length)
    hints.push({
      key: 'insufficient',
      tone: 'warn',
      title: `${quality.insufficientPlatforms.length} 个平台样本不足`,
      items: [
        `${quality.insufficientPlatforms.map(platformName).join('、')}：公开页面不显示这些平台的排名表，回答仍计入「全部」`,
      ],
    })
  const failed = count(quality.failedChecks)
  if (failed > 0) {
    const errors = [...quality.errors].sort(
      (a, b) => count(b.count) - count(a.count) || (a.code ?? '').localeCompare(b.code ?? ''),
    )
    hints.push({
      key: 'failures',
      tone: 'warn',
      title: `${failed} 条回答没有成为合格回答（计划 ${count(quality.plannedChecks)} 条）`,
      items: errors.map((error) => `${errorCodeLabel(error.code)}：${count(error.count)} 条`),
    })
  }
  if (quality.rankShifts.length)
    hints.push({
      key: 'shifts',
      tone: 'warn',
      title: `${quality.rankShifts.length} 个品牌的名次相对上一期已发布结果变化超过 ${RANK_SHIFT_THRESHOLD} 位`,
      items: quality.rankShifts.map((shift) => {
        const before = count(shift.previousRank)
        const after = count(shift.rank)
        const direction = after < before ? '上升' : '下降'
        return `${brandName(shift.brandId)}：第 ${before} 名 → 第 ${after} 名（${direction} ${Math.abs(before - after)} 位）`
      }),
    })
  if (!hints.length) hints.push({ key: 'ok', tone: 'good', title: '未发现质量问题', items: [] })
  return hints
}

/** 品牌名查找：结果快照里冻结的显示名优先，其次当前配置，最后显示标识。 */
export function brandNameLookup(
  result: RankingResult | null | undefined,
  brands: readonly Pick<RankingBrand, 'id' | 'displayName'>[] = [],
): (brandId: string) => string {
  const names = new Map<string, string>()
  for (const brand of brands) names.set(brand.id, brand.displayName)
  for (const brand of result?.brands ?? []) names.set(brand.id, brand.displayName)
  return (brandId) => names.get(brandId) ?? brandId
}

// ---------- 命中片段 ----------

export interface SnippetPart {
  text: string
  hit: boolean
}
/**
 * 把命中片段切成「普通文字 / 命中文字」几段，用文本插值渲染（不用 v-html）。
 * 片段是命中处前后各 40 个 UTF-16 字符，所以命中在片段里的位置是 min(offsetStart, 40)；
 * 对不上时退回在片段里找离预期位置最近的一处；仍找不到时整段不高亮。
 */
export function splitSnippet(
  snippet: string,
  matchedText: string,
  offsetStart: number | string,
): SnippetPart[] {
  if (!matchedText || !snippet) return snippet ? [{ text: snippet, hit: false }] : []
  const expected = Math.min(Math.max(count(offsetStart), 0), 40)
  let index = snippet.startsWith(matchedText, expected) ? expected : -1
  if (index < 0) {
    let best = -1
    for (let at = snippet.indexOf(matchedText); at >= 0; at = snippet.indexOf(matchedText, at + 1))
      if (best < 0 || Math.abs(at - expected) < Math.abs(best - expected)) best = at
    index = best
  }
  if (index < 0) return [{ text: snippet, hit: false }]
  const parts: SnippetPart[] = []
  if (index > 0) parts.push({ text: snippet.slice(0, index), hit: false })
  parts.push({ text: snippet.slice(index, index + matchedText.length), hit: true })
  const rest = snippet.slice(index + matchedText.length)
  if (rest) parts.push({ text: rest, hit: false })
  return parts
}

// ---------- 时间 ----------

/** 统计周：周一至周日（日期字符串直接计算，不经过时区换算）。 */
export function weekRange(weekStart: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(weekStart)
  if (!match) return weekStart
  const end = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]) + 6))
  return `${weekStart} 至 ${end.toISOString().slice(0, 10)}`
}

// ---------- 错误 ----------

export const SCHEMA_NOT_MIGRATED = 'PUBLIC_RANKING_SCHEMA_NOT_MIGRATED'
export const VERSION_CONFLICT = 'PUBLIC_RANKING_VERSION_CONFLICT'
export const NOT_MIGRATED_TEXT = '榜单功能尚未启用（数据库迁移 076 未执行）'

export const ERROR_MESSAGES: Readonly<Record<string, string>> = {
  [VERSION_CONFLICT]: '已被其他管理员修改，已重新加载最新数据，请确认后再操作。',
  PUBLIC_RANKING_INVALID_INPUT: '输入不合规，请检查长度与字符。',
  PUBLIC_RANKING_TERM_CONFLICT:
    '别名冲突：名称或别名与本榜单内其他品牌（含已移出的品牌）重复，或与排除词相同；不区分大小写与全角半角。',
  PUBLIC_RANKING_QUESTION_DUPLICATE:
    '与已有问题（含已停用的问题）文本重复，请修改文本，或恢复原来的问题。',
  PUBLIC_RANKING_QUESTION_LIMIT: `启用的问题已达 ${LIMITS.activeQuestions} 个上限，请先停用其他问题。`,
  PUBLIC_RANKING_EXAMPLE_LIMIT: `示例问题最多 ${LIMITS.examples} 个，请先取消其他问题的示例标记。`,
  PUBLIC_RANKING_NOT_READY: '不能启用：至少需要 1 个启用的问题和 2 个参与排名的品牌。',
  PUBLIC_RANKING_SAMPLE_INSUFFICIENT:
    '不能发布：「全部」范围样本不足，合格回答少于发布门槛。可以重新采集这一期。',
  PUBLIC_RANKING_CONTACT_MISSING:
    '不能发布：服务端没有配置申诉邮箱（PublicRanking:ContactEmail），请先配置后再发布。',
  PUBLIC_RANKING_INVALID_STATE: '这一期当前的状态不允许该操作，已重新加载最新状态。',
  INVALID_REASON: `下线原因必填，最多 ${LIMITS.reason} 字。`,
  RESOURCE_NOT_FOUND: '榜单、品牌、问题或这一期不存在，已重新加载。',
  [SCHEMA_NOT_MIGRATED]: `${NOT_MIGRATED_TEXT}。`,
  ADMIN_REQUIRED: '需要系统管理员权限。',
}
/** 后端文案更具体（指出是哪个词、哪个字段）时附在中文提示后面的错误码。 */
const WITH_DETAIL: ReadonlySet<string> = new Set([
  'PUBLIC_RANKING_INVALID_INPUT',
  'PUBLIC_RANKING_TERM_CONFLICT',
])
/** 写操作失败后需要重新读取的错误（数据已在别处变化）。 */
export const RELOAD_ON_ERROR: ReadonlySet<string> = new Set([
  VERSION_CONFLICT,
  'PUBLIC_RANKING_INVALID_STATE',
  'RESOURCE_NOT_FOUND',
])

export function rankingErrorCode(failure: unknown): string | null {
  return failure instanceof ApiError ? failure.code : null
}
export function rankingErrorMessage(failure: unknown): string {
  const code = rankingErrorCode(failure)
  const mapped = code ? ERROR_MESSAGES[code] : undefined
  if (!mapped) return errorMessage(failure)
  const detail = failure instanceof ApiError ? failure.message.trim() : ''
  if (code && WITH_DETAIL.has(code) && detail && detail !== mapped)
    return `${mapped.replace(/[。.]$/, '')}（${detail.replace(/[。.]$/, '')}）。`
  return mapped
}
export function isNotMigrated(failure: unknown): boolean {
  return rankingErrorCode(failure) === SCHEMA_NOT_MIGRATED
}
