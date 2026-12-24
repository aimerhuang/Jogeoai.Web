import type {
  CollectionPlatform,
  PlatformFrequency,
  SitePlatformWrite,
  SiteTargets,
  SiteTargetsWrite,
  TargetsEstimate,
} from '@/api/collection'
import { MODEL_GROUPS, MODEL_GROUP_LABEL, type ModelGroup } from '@/utils/modelGroup'
import { resolveModelName } from '@/utils/modelName'
import { domesticReasonLabel } from '@/views/Prompts/domesticEligibility'

// 「大模型监控配置」页的草稿与预估纯函数：每个平台一行，行身份就是 platformKey。

// ---------- 频率 ----------

export type MonitoringFrequency = PlatformFrequency

export const DEFAULT_FREQUENCY: MonitoringFrequency = 'daily'
/** 频率选项（每天只有一轮监控，只有三档）：1天1次（默认）、3天1次、1周1次，与后端 MonitoringFrequencyRules.All 同序。 */
export const FREQUENCY_OPTIONS: readonly { value: MonitoringFrequency; label: string }[] = [
  { value: 'daily', label: '1天1次' },
  { value: 'every_three_days', label: '3天1次' },
  { value: 'weekly', label: '1周1次' },
]
export function frequencyLabel(frequency: MonitoringFrequency | null | undefined): string {
  return FREQUENCY_OPTIONS.find((item) => item.value === frequency)?.label ?? '1天1次'
}
/** 每周采集轮数（与后端 MonitoringFrequencyRules.WeeklyRuns 一致：7 / 7⁄3 / 1）。 */
export function weeklyRuns(frequency: MonitoringFrequency | null | undefined): number {
  switch (frequency) {
    case 'every_three_days':
      return 7 / 3
    case 'weekly':
      return 1
    default:
      return 7
  }
}
/** 预计消耗的计费周期：1天1次按天，3天1次按 3 天，1周1次按周。 */
export function creditPeriod(frequency: MonitoringFrequency | null | undefined): {
  days: number
  unit: string
} {
  switch (frequency) {
    case 'every_three_days':
      return { days: 3, unit: '3天' }
    case 'weekly':
      return { days: 7, unit: '周' }
    default:
      return { days: 1, unit: '天' }
  }
}
/** 每周数值折算为一个计费周期的数值。 */
export function perPeriod(
  weekly: number,
  frequency: MonitoringFrequency | null | undefined,
): number {
  return (weekly * creditPeriod(frequency).days) / 7
}

// ---------- 平台行 ----------

export interface PlatformRow {
  platformKey: string
  label: string
  /** 国内大模型 / 国外大模型。 */
  group: ModelGroup
  /** 目录中当前可用；不在目录中的平台视为不可用。 */
  available: boolean
  creditsPerAnswer: number
  /** 每条提问每轮的检测次数，取自品牌配置（国外平台随已启用的设备数变化）。 */
  checksPerPrompt: number
  enabled: boolean
  /** 已保存的配置里是否启用：暂不可用的平台在保存前取消后，据此仍可恢复。 */
  savedEnabled: boolean
  frequency: MonitoringFrequency
}
export type MonitoringMatrix = PlatformRow[]

const num = (value: unknown): number => {
  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed : 0
}

/**
 * 目录 × 品牌配置 → 平台行：目录决定顺序与可用性，品牌配置决定启用、频率与检测次数。
 * 已启用但暂不可用的平台保持启用（保存时照常提交，否则会被静默停用）；已启用但不在目录中的追加在末尾，不能新启用。
 */
export function buildMonitoringMatrix(
  catalog: readonly CollectionPlatform[],
  siteTargets: Pick<SiteTargets, 'platforms'> | null | undefined,
): MonitoringMatrix {
  const saved = new Map((siteTargets?.platforms ?? []).map((item) => [item.platformKey, item]))
  const row = (item: CollectionPlatform, available: boolean): PlatformRow => {
    const target = saved.get(item.platformKey)
    return {
      platformKey: item.platformKey,
      label: resolveModelName(item.platformKey, item.displayName),
      group: item.group,
      available,
      creditsPerAnswer: num(item.creditsPerAnswer),
      checksPerPrompt: num(target?.checksPerPrompt) || 1,
      enabled: target?.enabled === true,
      savedEnabled: target?.enabled === true,
      frequency: target?.frequency ?? DEFAULT_FREQUENCY,
    }
  }
  const listed = new Set(catalog.map((item) => item.platformKey))
  return [
    ...catalog.map((item) => row(item, item.available)),
    ...[...saved.values()]
      .filter((item) => item.enabled && !listed.has(item.platformKey))
      .map((item) => row(item, false)),
  ]
}

/**
 * 目录重新加载后把未保存的草稿搬到新的平台行上：启用与频率取草稿，可用性等取新目录。
 * 草稿新启用的平台已不可用时仍显示为已选，由用户取消。
 */
export function rebaseDraft(baseline: MonitoringMatrix, draft: MonitoringMatrix): MonitoringMatrix {
  const edited = new Map(draft.map((row) => [row.platformKey, row]))
  const listed = new Set(baseline.map((row) => row.platformKey))
  return [
    ...baseline.map((row) => {
      const current = edited.get(row.platformKey)
      return current ? { ...row, enabled: current.enabled, frequency: current.frequency } : row
    }),
    ...draft
      .filter((row) => row.enabled && !listed.has(row.platformKey))
      .map((row) => ({ ...row, available: false })),
  ]
}

export const enabledRows = (matrix: MonitoringMatrix) => matrix.filter((row) => row.enabled)

/** 可以切换：平台可用，或（草稿、已保存配置里）已启用；暂不可用的平台可以取消和撤销取消，不能新启用。 */
export const rowSelectable = (row: PlatformRow): boolean =>
  row.available || row.enabled || row.savedEnabled

/**
 * 「未接入可用模型」提示：传入已保存配置构成的行（不是草稿），没有可用平台且没有已启用平台时为 true。
 * 草稿里取消已启用的不可用平台不会让卡片消失。
 */
export function noSelectableModels(baseline: MonitoringMatrix): boolean {
  return !baseline.some(rowSelectable)
}

/** 启用 / 停用一个平台：启用时写入给定频率；不可用且从未启用的平台不变。 */
export function setPlatformEnabled(
  matrix: MonitoringMatrix,
  platformKey: string,
  enabled: boolean,
  frequency: MonitoringFrequency,
): MonitoringMatrix {
  return matrix.map((row) => {
    if (row.platformKey !== platformKey || row.enabled === enabled || !rowSelectable(row))
      return row
    return enabled ? { ...row, enabled, frequency } : { ...row, enabled }
  })
}
/**
 * 全选可用：启用全部可以切换的平台；新启用的使用给定频率，已启用的不变。
 * 已保存为启用但暂不可用的一并恢复，否则「全部关闭」再「全选可用」会把它静默停用。
 */
export function selectAllAvailable(
  matrix: MonitoringMatrix,
  frequency: MonitoringFrequency,
): MonitoringMatrix {
  return matrix.map((row) =>
    rowSelectable(row) && !row.enabled ? { ...row, enabled: true, frequency } : row,
  )
}
/** 全部关闭：取消全部已启用的平台（含暂不可用的）。 */
export function clearMatrix(matrix: MonitoringMatrix): MonitoringMatrix {
  return matrix.map((row) => (row.enabled ? { ...row, enabled: false } : row))
}
/** 统一全部已启用平台的频率。 */
export function setAllFrequencies(
  matrix: MonitoringMatrix,
  frequency: MonitoringFrequency,
): MonitoringMatrix {
  return matrix.map((row) => (row.enabled ? { ...row, frequency } : row))
}

/** 保存与预估的平台列表：提交全部可见平台，未启用的显式为 false。 */
export function toPlatformWrites(matrix: MonitoringMatrix): SitePlatformWrite[] {
  return matrix.map(({ platformKey, enabled, frequency }) => ({ platformKey, enabled, frequency }))
}
export function toMonitoringTargetsWrite(
  matrix: MonitoringMatrix,
  configVersion: number | string,
): SiteTargetsWrite {
  return { expectedVersion: configVersion, platforms: toPlatformWrites(matrix) }
}

/** 草稿签名：判断是否有改动、预估结果是否对应当前草稿；只看已启用的平台与频率。 */
export function matrixSignature(matrix: MonitoringMatrix): string {
  return enabledRows(matrix)
    .map((row) => `${row.platformKey}|${row.frequency}`)
    .sort()
    .join(';')
}

export interface MatrixSummary {
  /** 已启用的平台数（含暂不可用的）。 */
  enabledCount: number
  /** 每条提问每周的检测次数：已启用且可用的平台，每周轮数 × 每轮检测次数之和。 */
  weeklyRunsPerPrompt: number
}
/** 草稿的本地汇总（积分取后端预估，不在此计算）。 */
export function matrixSummary(matrix: MonitoringMatrix): MatrixSummary {
  const rows = enabledRows(matrix)
  return {
    enabledCount: rows.length,
    weeklyRunsPerPrompt: rows
      .filter((row) => row.available)
      .reduce((sum, row) => sum + weeklyRuns(row.frequency) * row.checksPerPrompt, 0),
  }
}

/** 每周采集次数展示：四舍五入到一位小数，整数（含 3 × 7/3 的浮点误差）不带小数。 */
export function formatRuns(value: number): string {
  const rounded = Math.round(value * 10) / 10
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1)
}

// ---------- 预估 ----------

/** 预估阻断项：这两类阻止保存；其他只提示。 */
export const BLOCKING_ESTIMATE_CODES: ReadonlySet<string> = new Set([
  'MONITORING_TOO_LARGE',
  'MONITORING_TARGETS_REQUIRED',
])
const BLOCKER_MESSAGES: Readonly<Record<string, string>> = {
  // 规模上限只计国外平台的检测数。
  MONITORING_TOO_LARGE: '超过每日监控规模上限，请减少国外平台或提问',
  // 只在没有启用任何平台时返回；平台暂不可用或提问不能采集时不返回。
  MONITORING_TARGETS_REQUIRED: '请至少启用一个 AI 平台',
}
export function blockerMessage(code: string): string {
  return BLOCKER_MESSAGES[code] ?? '当前配置可能无法全部采集，请稍后再试或联系管理员'
}
export interface EstimateBlocker {
  code: string
  /** 阻止保存（BLOCKING_ESTIMATE_CODES）；其他只提示。 */
  blocking: boolean
  message: string
}
/** 预估的阻断项 → 展示条目（预计消耗与「能否保存」共用同一口径）。 */
export function estimateBlockers(codes: readonly string[] | null | undefined): EstimateBlocker[] {
  return (codes ?? []).map((code) => ({
    code,
    blocking: BLOCKING_ESTIMATE_CODES.has(code),
    message: blockerMessage(code),
  }))
}

/** 每周积分与下一轮缺口：都已合计国内与国外，前端不再拆分或相加。 */
export function estimateCredits(view: TargetsEstimate): {
  weeklyCredits: number
  shortfall: number
} {
  return { weeklyCredits: num(view.weeklyCredits), shortfall: num(view.shortfall) }
}

export interface EstimateBreakdownRow {
  group: ModelGroup
  label: string
  /** 每周积分；界面按所选频率折算为一个计费周期。 */
  weekly: number
}
/** 消耗明细：按国内 / 国外合计，只有一组时只有一行。 */
export function estimateBreakdown(
  view: TargetsEstimate | null | undefined,
): EstimateBreakdownRow[] {
  const platforms = view?.platforms ?? []
  return MODEL_GROUPS.map((group) => ({
    group,
    label: MODEL_GROUP_LABEL[group],
    items: platforms.filter((item) => item.group === group),
  }))
    .filter(({ items }) => items.length > 0)
    .map(({ group, label, items }) => ({
      group,
      label,
      weekly: items.reduce((sum, item) => sum + num(item.weeklyCredits), 0),
    }))
}
/** 采集能力不足的平台提示；没有不足的平台时为空串。 */
export function capacityNote(view: TargetsEstimate | null | undefined): string {
  const names = (view?.platforms ?? [])
    .filter((item) => num(item.expectedUncollected) > 0)
    .map((item) => resolveModelName(item.platformKey))
  return names.length ? `${names.join('、')} 采集能力不足，未采到的不扣积分` : ''
}
/** 未计入预计消耗的提问说明：不采集国内平台的条数与原因、只采集部分平台的条数。 */
export function promptNotes(view: TargetsEstimate | null | undefined): string[] {
  if (!view) return []
  const notes: string[] = []
  const excluded = num(view.excludedPrompts?.total)
  if (excluded > 0) {
    const reasons = (view.excludedPrompts.byReason ?? [])
      .filter((item) => num(item.count) > 0)
      .map((item) => `${domesticReasonLabel(item.reasonCode)} ${num(item.count)} 条`)
    notes.push(
      `${excluded} 条提问不采集国内平台${reasons.length ? `（${reasons.join('、')}）` : ''}，未计入预计消耗`,
    )
  }
  const limited = num(view.scopeLimitedPrompts)
  if (limited > 0)
    notes.push(`${excluded > 0 ? '另有 ' : ''}${limited} 条提问按各自的采集范围只采集部分平台`)
  return notes
}
