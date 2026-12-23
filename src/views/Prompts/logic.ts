import type { Schema } from '@/types'
import type { PromptViewWithGroup } from '@/api/prompts'
import type { MonitoringChannel } from '@/views/Team/monitoringMatrix'
import { createCitationWindow, type CitationWindow } from '@/utils/window'
import { PRESETS, presetDays, previousWindow, type Preset } from '@/views/Overview/logic'

export { PRESETS, previousWindow }
export type { Preset }

export const UNGROUPED_KEY = '__ungrouped__'
export const DEFAULT_PRESET: Preset = '7d'

/** 页面筛选；报表一律按全渠道口径（请求固定带 collectionScope=all）。 */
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

export type Performance = Schema<'PromptPerformanceView'>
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
 * 后端按「提问版本 × 来源（provider|captureMode|evidenceClass）」各返回一行；
 * 同一提问的多行合并：计数与比率分子分母分别相加，与品牌概览的全来源口径一致。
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
    source: current.source === next.source ? current.source : null,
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

/**
 * 提问实际监测的平台（按渠道与引擎去重）：all 为品牌全部可监控平台；custom 只取所选且仍启用的平台
 * （交集为空时该提问本轮不采集，返回空数组）。
 */
export function promptEngines(
  prompt: Pick<PromptViewWithGroup, 'targetScope' | 'targetKeys'>,
  targets: readonly {
    targetKey: string
    engine: string
    label: string
    rowKey?: string
    channel?: MonitoringChannel
  }[],
) {
  const scoped =
    prompt.targetScope === 'custom'
      ? targets.filter((target) => prompt.targetKeys?.includes(target.targetKey))
      : targets
  const seen = new Map<
    string,
    {
      engine: string
      label: string
      rowKey: string
      channel: MonitoringChannel
    }
  >()
  for (const target of scoped) {
    const channel = target.channel ?? 'api'
    const rowKey = target.rowKey ?? `${channel}:${target.engine}`
    if (!seen.has(rowKey))
      seen.set(rowKey, {
        engine: target.engine,
        label: target.label,
        rowKey,
        channel,
      })
  }
  return [...seen.values()]
}

// ---------- 列表行内选择模型（R1）与立即采集提示（R5） ----------

type ScopePrompt = Pick<PromptViewWithGroup, 'targetScope' | 'targetKeys'>
type ScopeOption = { targetKey: string; availability?: string; channel?: MonitoringChannel }

/**
 * 提问当前实际监测的单元格键（按 targets 顺序）：all 为全部单元格；custom 只取所选且品牌仍启用的单元格，
 * 已停用的旧键不计入。弹层打开时的勾选状态即为此值。
 */
export function scopeDraft(prompt: ScopePrompt, targets: readonly ScopeOption[]): string[] {
  if (prompt.targetScope !== 'custom') return targets.map((target) => target.targetKey)
  const chosen = new Set(prompt.targetKeys ?? [])
  return targets.filter((target) => chosen.has(target.targetKey)).map((target) => target.targetKey)
}

/** custom 范围的已选平台全部属于后台已在全系统停用的模型时的显示文案。 */
export const NO_VISIBLE_SCOPE_LABEL = '自定义（当前无可用平台）'

/**
 * 自定义范围但服务端没有返回任何可见平台键：已选平台全部属于后台在全系统停用的模型（服务端隐藏这些键但仍保留，
 * 模型重新启用后自动恢复）。接口形态为 targetScope = 'custom'、targetKeys = []，绝不能当作「全部平台」。
 */
export function scopeHasNoVisiblePlatform(prompt: ScopePrompt): boolean {
  return prompt.targetScope === 'custom' && !prompt.targetKeys?.length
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
export type ScopePatch = { resetTargetScope: true } | { targetKeys: string[] }

/**
 * 弹层关闭时要保存的范围：草稿与当前实际监测范围相同时返回 null（不保存）；全部勾选保存为「全部平台」；
 * 否则保存为自定义（只保留品牌仍启用的键，排序后提交）。草稿为空时返回 null，空数组在 PATCH 中意味着恢复全部平台，绝不能隐式发送。
 */
export function scopePatch(
  prompt: ScopePrompt,
  draft: readonly string[],
  targets: readonly ScopeOption[],
): ScopePatch | null {
  const listed = new Set(targets.map((target) => target.targetKey))
  const keys = [...new Set(draft.filter((key) => listed.has(key)))].sort()
  if (!keys.length) return null
  const all = targets.length > 0 && targets.every((target) => keys.includes(target.targetKey))
  if (all) return prompt.targetScope === 'custom' ? { resetTargetScope: true } : null
  const before = [...scopeDraft(prompt, targets)].sort()
  if (prompt.targetScope === 'custom' && before.join('|') === keys.join('|')) return null
  return { targetKeys: keys }
}

/** 草稿相对当前实际监测范围新增的单元格键（只计可用的 API 单元格；手机 App 与网页端不计），用于预估本次补采。 */
export function addedTargetKeys(
  prompt: ScopePrompt,
  draft: readonly string[],
  targets: readonly ScopeOption[],
): string[] {
  const before = new Set(scopeDraft(prompt, targets))
  const chosen = new Set(draft)
  return targets
    .filter(
      (target) =>
        (target.channel ?? 'api') === 'api' && (target.availability ?? 'available') === 'available',
    )
    .map((target) => target.targetKey)
    .filter((key) => chosen.has(key) && !before.has(key))
}

export type InstantCollection = Schema<'InstantCollectionView'>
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

/** 写接口返回的立即采集结果 → 提示文案；没有结果（未触发）时返回 null。 */
export function instantCollectionMessage(view?: InstantCollection | null): InstantNotice | null {
  if (!view) return null
  if (view.status === 'started')
    return {
      kind: 'success',
      text: `已开始采集：${view.checkCount} 次检测，约 ${credits(view.estimatedCredits)} 积分`,
    }
  if (view.status === 'already_collected')
    return { kind: 'info', text: '这些提问与模型今天已采集过，不重复采集' }
  switch (view.reasonCode) {
    case 'CREDIT_INSUFFICIENT':
      return {
        kind: 'warning',
        text: `积分不足，未立即采集（需要 ${credits(view.estimatedCredits)} 积分${
          view.shortfall != null ? `，还差 ${credits(view.shortfall)}` : ''
        }）；将在下一次计划采集时执行`,
      }
    case 'MONITORING_PAUSED':
      return { kind: 'info', text: '监控计划已暂停，未立即采集' }
    case 'MONITORING_TARGETS_REQUIRED':
      return { kind: 'info', text: '提问没有可用的 AI 平台，未立即采集' }
    case 'TARGET_UNAVAILABLE':
    case 'CLORO_KEY_POOL_EXHAUSTED':
      return {
        kind: 'warning',
        text: `采集服务暂不可用，未立即采集：${view.message ?? view.reasonCode}`,
      }
    default:
      return {
        kind: 'warning',
        text: `未能立即采集：${view.message ?? view.reasonCode ?? '未知原因'}`,
      }
  }
}
