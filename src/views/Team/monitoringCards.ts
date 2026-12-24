import type { MonitoringRoundTimes } from '@/api/monitoringRoundTimes'
import { MODEL_GROUPS, MODEL_GROUP_LABEL, type ModelGroup } from '@/utils/modelGroup'
import {
  FREQUENCY_OPTIONS,
  enabledRows,
  rowSelectable,
  weeklyRuns,
  type MonitoringFrequency,
  type MonitoringMatrix,
  type PlatformRow,
} from './monitoringMatrix'

// 「大模型监控配置」页的卡片与监测设置：都是 MonitoringMatrix（唯一草稿）的只读投影。
// 草稿的修改、保存体与签名都在 monitoringMatrix.ts。

/** 平台不可用时的统一说明，不解释具体原因。 */
export const PLATFORM_UNAVAILABLE_TEXT = '该平台暂不可用'

export interface ModelCard {
  platformKey: string
  label: string
  group: ModelGroup
  enabled: boolean
  available: boolean
  /** 可以切换：平台可用，或已启用（暂不可用的可以取消、保存前可以恢复，不能新启用）。 */
  selectable: boolean
  /** 开关的可读名称，如「豆包 启用」。 */
  ariaLabel: string
  /** 「10 积分/次」；每轮多次检测时为「10 积分/次 × 2 次」。 */
  creditsLabel: string
}

export function creditsLabel(
  row: Pick<PlatformRow, 'creditsPerAnswer' | 'checksPerPrompt'>,
): string {
  const base = `${row.creditsPerAnswer} 积分/次`
  return row.checksPerPrompt > 1 ? `${base} × ${row.checksPerPrompt} 次` : base
}

/** 平台行 → 卡片，按「国内大模型」「国外大模型」分组，组内保持目录顺序；空组不返回。 */
export function groupModelCards(
  matrix: MonitoringMatrix,
): { group: ModelGroup; label: string; cards: ModelCard[] }[] {
  return MODEL_GROUPS.map((group) => ({
    group,
    label: MODEL_GROUP_LABEL[group],
    cards: matrix
      .filter((row) => row.group === group)
      .map((row) => ({
        platformKey: row.platformKey,
        label: row.label,
        group,
        enabled: row.enabled,
        available: row.available,
        selectable: rowSelectable(row),
        ariaLabel: `${row.label} 启用`,
        creditsLabel: creditsLabel(row),
      })),
  })).filter((section) => section.cards.length > 0)
}

// ---------- 监测设置：执行时间 ----------

/**
 * 执行时刻（品牌时区，取自后台「系统设置」的每日监控时刻 GET /monitoring/round-times）：每天只有一轮，
 * 全部平台都在这一时刻执行，三档频率只决定哪天到期。
 */
export function scheduleTime(times: MonitoringRoundTimes): string {
  return times.mainLocalTime
}
/** 执行日期的一句话说明（不含时刻）。 */
function scheduleDays(frequency: MonitoringFrequency): string {
  switch (frequency) {
    case 'every_three_days':
      return '从保存当天起每 3 天的'
    case 'weekly':
      return '从保存当天起每周同一天的'
    default:
      return '每天'
  }
}
/** 执行时间的一句话说明（不含时区），如默认时刻下的「每天 12:01」。 */
export function scheduleDescription(
  times: MonitoringRoundTimes,
  frequency: MonitoringFrequency,
): string {
  return `${scheduleDays(frequency)} ${scheduleTime(times)}`
}
/** 频率作用范围的一句话。 */
export const FREQUENCY_SCOPE_NOTE = '频率作用于全部已选的模型。'
/**
 * 监测设置下方的灰字：执行时间 + 时区 + 生效说明；zone 为品牌时区或「按各品牌自己的时区」。
 * 监控已开启的品牌保存后，国内平台立即采集本周期还没采到的提问（结果见保存提示），国外平台从下一轮开始。
 */
export function scheduleNote(
  times: MonitoringRoundTimes,
  frequency: MonitoringFrequency,
  zone: string,
): string {
  return `${scheduleDescription(times, frequency)}（${zone}）开始执行；修改从下一次执行开始生效。监控已开启时，国内平台会在保存后立即采集本周期还没采到的提问。`
}

// ---------- 统一频率 ----------

export type FrequencyState =
  | { kind: 'none' }
  | { kind: 'uniform'; frequency: MonitoringFrequency }
  | { kind: 'mixed'; frequencies: MonitoringFrequency[] }

/** 已启用平台的频率状态。 */
export function frequencyState(matrix: MonitoringMatrix): FrequencyState {
  const used = new Set(enabledRows(matrix).map((row) => row.frequency))
  if (used.size === 0) return { kind: 'none' }
  if (used.size === 1) return { kind: 'uniform', frequency: [...used][0]! }
  const frequencies = FREQUENCY_OPTIONS.map((option) => option.value).filter((value) =>
    used.has(value),
  )
  return { kind: 'mixed', frequencies }
}
/** 已启用平台中占多数的频率；并列时取每周轮数更多（更高频）的一档；没有已启用的平台为 null。 */
export function majorityFrequency(matrix: MonitoringMatrix): MonitoringFrequency | null {
  const counts = new Map<MonitoringFrequency, number>()
  for (const row of enabledRows(matrix))
    counts.set(row.frequency, (counts.get(row.frequency) ?? 0) + 1)
  let best: MonitoringFrequency | null = null
  for (const [frequency, count] of counts) {
    const top = best === null ? 0 : counts.get(best)!
    if (best === null || count > top || (count === top && weeklyRuns(frequency) > weeklyRuns(best)))
      best = frequency
  }
  return best
}
