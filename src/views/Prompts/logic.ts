import type { InstantCollection } from '@/api/collection'
import type { PromptViewWithGroup } from '@/api/prompts'
import type { PromptPerformance } from '@/api/visibility'
import { ApiError } from '@/utils/request'
import { createCitationWindow, type CitationWindow } from '@/utils/window'
import { PRESETS, presetDays, previousWindow, type Preset } from '@/views/Overview/logic'

export { PRESETS, previousWindow }
export type { Preset }

export const UNGROUPED_KEY = '__ungrouped__'
export const DEFAULT_PRESET: Preset = '7d'

/** 页面筛选；报表一律按平台合并。 */
export interface PromptFilters {
  preset: Preset
  search: string
  tagId: string
  engines: string[]
}
export const EMPTY_FILTERS: PromptFilters = {
  preset: DEFAULT_PRESET,
  search: '',
  tagId: '',
  engines: [],
}

/** 合并多个平台的行之后没有单一平台，platformKey 为空。 */
export type Performance = Omit<PromptPerformance, 'platformKey'> & { platformKey: string | null }
export type PerformanceMap = Map<string, Performance>

export function buildPromptWindow(preset: Preset, timeZone?: string, now = new Date()) {
  return createCitationWindow(presetDays(preset), timeZone, now)
}

export interface PerformanceQuery {
  from: string
  to: string
  timeZone?: string
  aggregationMode: 'observed'
  engine?: string[]
  tag?: string[]
  limit: number
  sort: 'visibility'
}
export function buildPerformanceParams(
  window: CitationWindow,
  engines: string[],
  tagName: string,
): PerformanceQuery {
  const query: PerformanceQuery = {
    from: window.from,
    to: window.to,
    timeZone: window.timeZone,
    aggregationMode: 'observed',
    limit: 100,
    sort: 'visibility',
  }
  if (engines.length) query.engine = [...engines]
  if (tagName) query.tag = [tagName]
  return query
}

export function toNumber(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null
  const number = Number(value)
  return Number.isFinite(number) ? number : null
}

type Ratio = Performance['visibility']
function sumRatio(a: Ratio, b: Ratio): Ratio {
  const numerator = Number(a.numerator) + Number(b.numerator)
  const denominator = Number(a.denominator) + Number(b.denominator)
  return { numerator, denominator, value: denominator > 0 ? numerator / denominator : null }
}
const capturedTime = (entry: Performance) =>
  entry.lastCapturedAt ? Date.parse(entry.lastCapturedAt) : -Infinity
/**
 * 后端按「提问版本 × 平台」各返回一行；同一提问的多行合并：计数与比率的分子分母分别相加，与品牌概览同一口径。
 */
export function mergePerformance(current: Performance | undefined, next: Performance): Performance {
  if (!current) return next
  const latest = capturedTime(next) > capturedTime(current) ? next : current
  return {
    promptId: current.promptId,
    promptSnapshot: latest.promptSnapshot ?? current.promptSnapshot ?? next.promptSnapshot,
    checkCount: Number(current.checkCount) + Number(next.checkCount),
    eligibleChecks: Number(current.eligibleChecks) + Number(next.eligibleChecks),
    brandMentions: Number(current.brandMentions) + Number(next.brandMentions),
    missingSnapshotChecks:
      Number(current.missingSnapshotChecks) + Number(next.missingSnapshotChecks),
    lastCapturedAt: latest.lastCapturedAt,
    visibility: sumRatio(current.visibility, next.visibility),
    anyCompetitorMentionRate: sumRatio(
      current.anyCompetitorMentionRate,
      next.anyCompetitorMentionRate,
    ),
    ownCitationRate: sumRatio(current.ownCitationRate, next.ownCitationRate),
    promptVersionId:
      current.promptVersionId === next.promptVersionId ? current.promptVersionId : null,
    platformKey: current.platformKey === next.platformKey ? current.platformKey : null,
  }
}

/** 提问提及率：0–100 百分数；分母为零返回 null。 */
export function mentionRate(entry: Performance | undefined): number | null {
  if (!entry) return null
  if (Number(entry.visibility?.denominator) <= 0) return null
  const value = toNumber(entry.visibility?.value)
  return value === null ? null : value * 100
}

export interface Aggregate {
  rate: number | null
  numerator: number
  denominator: number
}
/** 分组提及率 = 组内各提问分子之和 / 分母之和；没有任何样本时为 null。 */
export function aggregateMention(
  prompts: { promptId: string }[],
  performance: PerformanceMap,
): Aggregate {
  let numerator = 0,
    denominator = 0
  for (const prompt of prompts) {
    const entry = performance.get(prompt.promptId)
    if (!entry) continue
    numerator += Number(entry.visibility?.numerator ?? 0)
    denominator += Number(entry.visibility?.denominator ?? 0)
  }
  return {
    numerator,
    denominator,
    rate: denominator > 0 ? (numerator / denominator) * 100 : null,
  }
}

export interface Delta {
  value: number
  improved: boolean
  flat: boolean
}
/** 环比：当前 − 上期，单位百分点；任一侧无值则无环比。 */
export function mentionDelta(current: number | null, previous: number | null): Delta | null {
  if (current === null || previous === null) return null
  const value = current - previous
  const flat = Math.abs(value) < 1e-9
  return { value, flat, improved: !flat && value > 0 }
}

export function formatRate(value: number | null): string {
  return value === null ? '—' : `${value.toFixed(1)}%`
}
export function formatDeltaPoints(delta: Delta | null): string {
  if (!delta) return '-'
  if (delta.flat) return '持平'
  return `${delta.value > 0 ? '+' : '−'}${Math.abs(delta.value).toFixed(1)} pp`
}

export type SortKey = 'mentionRate' | null
export type SortDirection = 'desc' | 'asc'
export function sortByRate<T>(
  list: T[],
  rate: (item: T) => number | null,
  direction: SortDirection,
): T[] {
  return [...list].sort((a, b) => {
    const av = rate(a),
      bv = rate(b)
    if (av === null && bv === null) return 0
    if (av === null) return 1
    if (bv === null) return -1
    return direction === 'desc' ? bv - av : av - bv
  })
}

/**
 * 提问页唯一的可写判断：只有 owner / admin / member 可写；viewer 和空角色不可写。
 * 系统管理员的只读视角给出的是合成的 viewer，与真实 viewer 成员走同一个判断，页面里不另写只读视角的分支。
 */
export const PROMPT_WRITER_ROLES: readonly string[] = ['owner', 'admin', 'member']
export function canWritePrompts(role: string | null | undefined): boolean {
  return PROMPT_WRITER_ROLES.includes(role ?? '')
}

/**
 * 进入页面（或切换品牌）后第一次读取监控状态的方法：有写权限时先 POST（幂等建立每日计划与首轮采集），之后 GET；
 * 没有写权限时从第一次起就只 GET（后端对 viewer 的 POST 本来也只读，只读视角下的 POST 会被拒绝）。
 */
export function initialMonitoringMethod(canWrite: boolean): 'POST' | 'GET' {
  return canWrite ? 'POST' : 'GET'
}

/** 首次开启监控时已启用的平台都暂不可用。服务端没有建立计划，也不会改用其他平台；之后再次进入或刷新会重新开启。 */
export const MONITORING_UNAVAILABLE_NOTICE =
  '已启用的 AI 平台暂不可用，每日监控尚未开启。平台恢复后刷新本页即可开启，期间不扣积分。'
/** 开启监控失败时页面上的提示；只说明平台暂不可用这一种，其余错误不在页面上提示，返回空串。 */
export function monitoringStartNotice(failure: unknown): string {
  return failure instanceof ApiError &&
    failure.status === 503 &&
    failure.code === 'MONITORING_PROVIDER_UNAVAILABLE'
    ? MONITORING_UNAVAILABLE_NOTICE
    : ''
}

/** 至少保留 1 个启用提问；摘要未就绪时不允许停用。 */
export function canDisable(
  prompt: Pick<PromptViewWithGroup, 'enabled'>,
  enabledCount: number | null,
): boolean {
  if (!prompt.enabled) return true
  return enabledCount !== null && enabledCount > 1
}

export const LOCALES = [
  { value: 'zh-CN', label: '简体中文' },
  { value: 'zh-TW', label: '繁体中文' },
  { value: 'en-US', label: '英语' },
  { value: 'ja-JP', label: '日语' },
  { value: 'ko-KR', label: '韩语' },
]
export function localeLabel(value: string): string {
  return LOCALES.find((item) => item.value === value)?.label ?? value
}

export function brandedLabel(status: string): string {
  if (status === 'branded') return '品牌词'
  if (status === 'unbranded') return '非品牌词'
  return '未分类'
}

// ---------- 提问的平台范围与立即采集提示 ----------

type ScopePrompt = Pick<PromptViewWithGroup, 'targetScope' | 'platformKeys'>
type ScopeOption = { platformKey: string }

/**
 * 提问实际监测的平台（按 platforms 顺序）：all 为品牌启用的全部平台；custom 只取所选且仍启用的平台
 * （交集为空时该提问本轮不采集，返回空数组）。
 */
export function promptPlatforms<T extends ScopeOption>(
  prompt: ScopePrompt,
  platforms: readonly T[],
): T[] {
  return prompt.targetScope === 'custom'
    ? platforms.filter((platform) => prompt.platformKeys?.includes(platform.platformKey))
    : [...platforms]
}

/** 弹层打开时的勾选状态：提问当前实际监测的平台，已停用的旧平台不计入。 */
export function scopeDraft(prompt: ScopePrompt, platforms: readonly ScopeOption[]): string[] {
  return promptPlatforms(prompt, platforms).map((platform) => platform.platformKey)
}

/** custom 范围的已选平台全部属于后台已在全系统停用的模型时的显示文案。 */
export const NO_VISIBLE_SCOPE_LABEL = '自定义（当前无可用平台）'

/**
 * 自定义范围但服务端没有返回任何平台：已选平台全部属于后台在全系统停用的模型（服务端隐藏但仍保留，
 * 模型重新启用后自动恢复）。接口形态为 targetScope = 'custom'、platformKeys = []，绝不能当作「全部平台」。
 */
export function scopeHasNoVisiblePlatform(prompt: ScopePrompt): boolean {
  return prompt.targetScope === 'custom' && !prompt.platformKeys?.length
}

/**
 * 提问没有可显示的监测平台时的文案：已选平台全部在全系统停用 →「自定义（当前无可用平台）」；
 * 其余情况（品牌停用了所选平台等）沿用「平台已停用」。
 */
export function emptyScopeText(prompt: ScopePrompt): { label: string; title: string } {
  return scopeHasNoVisiblePlatform(prompt)
    ? {
        label: NO_VISIBLE_SCOPE_LABEL,
        title: '所选平台已在全系统停用，本轮不采集；模型重新启用后自动恢复',
      }
    : { label: '平台已停用', title: '所选平台均已停用，本轮不采集' }
}

/** 平台范围的 PATCH 片段。 */
export type ScopePatch = { resetTargetScope: true } | { platformKeys: string[] }

/**
 * 弹层关闭时要保存的范围：草稿与当前实际监测范围相同时返回 null（不保存）；全部勾选保存为「全部平台」；
 * 否则保存为自定义（只保留品牌仍启用的平台，排序后提交）。草稿为空时返回 null，空数组在 PATCH 中意味着恢复全部平台，绝不能隐式发送。
 */
export function scopePatch(
  prompt: ScopePrompt,
  draft: readonly string[],
  platforms: readonly ScopeOption[],
): ScopePatch | null {
  const listed = platforms.map((platform) => platform.platformKey)
  const keys = listed.filter((key) => draft.includes(key)).sort()
  if (!keys.length) return null
  if (keys.length === listed.length)
    return prompt.targetScope === 'custom' ? { resetTargetScope: true } : null
  const before = scopeDraft(prompt, platforms).sort()
  if (prompt.targetScope === 'custom' && before.join('|') === keys.join('|')) return null
  return { platformKeys: keys }
}

/** 草稿相对当前实际监测范围新增的平台，用于预估本次补采。 */
export function addedPlatforms<T extends ScopeOption>(
  prompt: ScopePrompt,
  draft: readonly string[],
  platforms: readonly T[],
): T[] {
  const before = new Set(scopeDraft(prompt, platforms))
  return platforms.filter(
    ({ platformKey }) => draft.includes(platformKey) && !before.has(platformKey),
  )
}

export type { InstantCollection }
export interface InstantNotice {
  kind: 'success' | 'info' | 'warning'
  text: string
}

const credits = (value: number | string | null | undefined) => {
  const number = Number(value ?? 0)
  return Number.isFinite(number)
    ? number.toLocaleString('zh-CN', { maximumFractionDigits: 1 })
    : '0'
}

/**
 * 写接口返回的立即采集结果 → 提示文案；没有结果（未触发）时返回 null。
 * scope = domestic 用于保存监控配置：结果只含国内平台（国外平台从下一轮开始），文案写明，避免误以为国外也已开始。
 */
export function instantCollectionMessage(
  view?: InstantCollection | null,
  scope: 'all' | 'domestic' = 'all',
): InstantNotice | null {
  if (!view) return null
  const domestic = scope === 'domestic'
  const subject = domestic ? '国内平台' : ''
  if (view.status === 'started') {
    const text = `${subject}已开始采集：${view.checkCount} 次检测，约 ${credits(view.estimatedCredits)} 积分`
    const skipped = Number(view.skippedForCredits ?? 0)
    return skipped > 0
      ? { kind: 'warning', text: `${text}；另有 ${skipped} 条因积分不足未采集` }
      : { kind: 'success', text }
  }
  if (view.status === 'already_collected')
    return {
      kind: 'info',
      text: domestic
        ? '国内平台本周期已处理过，不重复采集；未采到的下一轮继续采集'
        : '这些提问与平台本周期已处理过，不重复采集；未采到的下一轮继续采集',
    }
  switch (view.reasonCode) {
    case 'CREDIT_INSUFFICIENT':
      return {
        kind: 'warning',
        text: `积分不足，${subject}未立即采集（需要 ${credits(view.estimatedCredits)} 积分${
          view.shortfall != null ? `，还差 ${credits(view.shortfall)}` : ''
        }）；将在下一次计划采集时执行`,
      }
    case 'SCHEDULED_SLOT_PENDING':
      return { kind: 'info', text: `当前一轮采集结束后${subject}自动开始` }
    case 'MONITORING_PAUSED':
      return { kind: 'info', text: `监控计划已暂停，${subject}未立即采集` }
    case 'MONITORING_TARGETS_REQUIRED':
      return { kind: 'info', text: `提问没有可用的${subject || ' AI 平台'}，未立即采集` }
    case 'MONITORING_SELECTION_EMPTY':
      return { kind: 'info', text: '没有可在国内平台采集的提问，未立即采集' }
    case 'PLATFORM_UNAVAILABLE':
      return {
        kind: 'warning',
        text: `${domestic ? '国内平台' : '所选平台'}暂不可用，未立即采集；恢复后自动采集`,
      }
    case 'TARGET_UNAVAILABLE':
    case 'CLORO_KEY_POOL_EXHAUSTED':
      return {
        kind: 'warning',
        text: view.message
          ? `采集服务暂不可用，未立即采集：${view.message}`
          : '采集服务暂不可用，未立即采集',
      }
    default:
      return {
        kind: 'warning',
        // 未知原因码不显示原码。
        text: `${subject}未能立即采集：${view.message ?? '未知原因'}`,
      }
  }
}
