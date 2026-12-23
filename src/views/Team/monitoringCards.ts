import {
  ANSWER_MODES,
  FREQUENCY_OPTIONS,
  appDeepToggleable,
  cellSelectable,
  enabledCells,
  isPlatformChannel,
  matrixSummary,
  setAllFrequencies,
  setAppDeep,
  setCellEnabled,
  setCellFrequency,
  setColumn,
  weeklyRuns,
  type AnswerMode,
  type MatrixRow,
  type MatrixSummary,
  type MonitoringFrequency,
  type MonitoringMatrix,
} from './monitoringMatrix'
import { MODEL_GROUPS, MODEL_GROUP_LABEL, modelGroupOf, type ModelGroup } from '@/utils/modelGroup'
import type { MonitoringRoundTimes } from '@/api/monitoringRoundTimes'
import type { Schema } from '@/types'

// 「大模型监控配置」页的卡片与监测设置：都是 MonitoringMatrix（唯一草稿）的只读投影 + 纯函数更新。
// 写入仍只经过 monitoringMatrix.ts 的单元格函数；保存体与草稿签名不在这里另写。

type Channel = MatrixRow['channel']

/**
 * 国内模型卡片的采集方式行：官方接口（api 渠道）、手机 App（app 渠道）与网页端（web 渠道，网页节点）。
 * 国外大模型只有一行，展示为手机 App 采集。
 */
export type CollectionSource = 'api' | 'app' | 'web'

/** 一行（或一个已启用目标）的采集方式。 */
export function collectionSource(row: Pick<MatrixRow, 'channel'>): CollectionSource {
  return row.channel === 'app' ? 'app' : row.channel === 'web' ? 'web' : 'api'
}

/** 国内模型卡片的行名。 */
export const SOURCE_LABELS: Readonly<Record<CollectionSource, string>> = {
  api: '官方接口',
  app: '手机 App',
  web: '网页端',
}
/**
 * 后端 api 渠道（国内官方接口与国外大模型）在执行时间和积分估算里的合称。
 * 国外大模型卡片展示为「手机 App」，但按这一组的时刻执行、计费，因此这里点名国外大模型。
 */
export const STANDARD_COLLECTION_LABEL = '官方接口与国外大模型'
/** 后端 app 渠道（国内手机 App）在执行时间和积分估算里的名称，与国外大模型区分。 */
export const APP_COLLECTION_LABEL = '国内手机 App'
/** 后端 web 渠道（国内大模型网页端）在积分估算里的名称。 */
export const WEB_COLLECTION_LABEL = '国内网页端'
/** 回答模式标签。 */
export const MODE_CHIP_LABELS: Readonly<Record<AnswerMode, string>> = {
  fast: '快速',
  deep: '深度',
}
/** 卡片行名后的 ⓘ 说明（按 displaySource 取）。 */
export const SOURCE_HINTS: Readonly<Record<CollectionSource, string>> = {
  api: '通过模型官方接口提问，结果稳定，按下方频率准时采集。',
  app: '在手机 App 中真实提问，最贴近用户看到的回答。',
  web: '在国内大模型网页版中真实提问（网页节点登录采集），只有快速回答，与手机 App 分开计费。',
}
/** 回答模式 ⓘ 说明。 */
export const MODE_HINTS: Readonly<Record<AnswerMode, string>> = {
  fast: '模型直接作答，速度快。',
  deep: '开启深度思考后作答，更慢、回答更长；同一模型两种都选会各算一次检测、各扣一次积分。',
}
export interface ModeChip {
  mode: AnswerMode
  label: string
  /** 开关的可读名称，如「豆包 官方接口 深度」；国外大模型不带采集方式，如「ChatGPT 快速」。 */
  ariaLabel: string
  enabled: boolean
  /** 可以切换：模型可用，或已选中（不可用但已选中的只能取消）。 */
  selectable: boolean
  /** 模型当前可用；已选中但不可用时显示警示。 */
  available: boolean
  frequency: MonitoringFrequency
}
/** 手机 App 行的「开启深度思考」勾选项文案。 */
export const APP_DEEP_LABEL = '开启深度思考'
/** 手机 App 与网页端启用开关的文案。 */
export const APP_ENABLE_LABEL = '启用'
/** 已保存为深度思考、但目录已不再为该平台提供深度思考时的提示（D9）。 */
export const APP_DEEP_UNAVAILABLE_HINT = '深度思考暂不可用，取消勾选可恢复快速采集'
/** 「开启深度思考」的说明。 */
export const APP_DEEP_HINT =
  '在手机 App 中开启深度思考后提问，回答更慢、更长；每次采集在基础积分之外加收积分。不勾选按快速回答采集。'

export interface AppDeepOption {
  /** 勾选框的可读名称，如「豆包 手机 App 开启深度思考」。 */
  ariaLabel: string
  enabled: boolean
  /** 现在可以切换（App 已启用；勾选还要求目录提供深度思考）。 */
  selectable: boolean
  /** 目录当前为该平台提供深度思考。 */
  offered: boolean
  /** 「+N 积分」的 N（目录 deepThinkingExtraCredits）；目录没给出为 null，不显示。 */
  extraCredits: number | null
  /** 已勾选但目录不再提供：显示 APP_DEEP_UNAVAILABLE_HINT（D9）。 */
  unavailable: boolean
}
export interface ChannelLine {
  rowKey: string
  channel: Channel
  /** 采集方式（官方接口 / 手机 App / 网页端）。 */
  source: CollectionSource
  /**
   * 卡片上展示的采集类型（行名、ⓘ 说明与 App 标记）：国内同 source；国外大模型后端归入 api 渠道，
   * 但实际是 App 采集，展示为「手机 App」。保存、频率与积分仍按 channel / source。
   */
  displaySource: CollectionSource
  /** 行名：国内为「官方接口」「手机 App」「网页端」，国外大模型为「手机 App」（displaySource 的行名）。 */
  label: string
  /** 目录声明的固定频率（当前后端恒为 null）；非空时不受监测设置影响。 */
  fixedFrequency: MonitoringFrequency | null
  available: boolean
  /** 只含模型支持的回答模式；手机 App 与网页端只有一项，界面上是该平台的「启用」开关。 */
  chips: ModeChip[]
  /**
   * 手机 App 的「开启深度思考」：目录提供深度思考，或已保存为深度（目录不再提供时仍显示，D9）时才有；
   * 其余行与只提供快速的平台为 null，界面与原来一致。
   */
  deep: AppDeepOption | null
}
export interface ModelCard {
  engine: string
  label: string
  /** 国内大模型 / 国外大模型（modelGroupOf 判定）。 */
  group: ModelGroup
  /** 任一渠道可用。 */
  available: boolean
  /** 全部渠道不可用时取第一条原因；没有原因为 null。 */
  unavailableReason: string | null
  /** 依次为官方接口、手机 App、网页端；国外大模型只有一行。 */
  lines: ChannelLine[]
}

/** 开关的可读名称：模型名 + 采集方式（国外大模型不带）+ 模式（手机 App 与网页端的启用开关不带模式）。 */
export function chipAriaLabel(
  modelLabel: string,
  source: CollectionSource | null,
  mode: AnswerMode | null,
): string {
  return [modelLabel, source && SOURCE_LABELS[source], mode && MODE_CHIP_LABELS[mode]]
    .filter(Boolean)
    .join(' ')
}

/** 手机 App 行的「开启深度思考」投影；不是 App 行、目录不提供且未保存为深度时为 null。 */
function appDeepOption(row: MatrixRow, modelLabel: string): AppDeepOption | null {
  const deep = row.appDeep
  if (row.channel !== 'app' || !deep || !(deep.offered || deep.enabled || deep.stored)) return null
  return {
    ariaLabel: `${chipAriaLabel(modelLabel, 'app', null)} ${APP_DEEP_LABEL}`,
    enabled: deep.enabled,
    selectable: appDeepToggleable(row, !deep.enabled),
    offered: deep.offered,
    extraCredits: deep.offered ? deep.extraCredits : null,
    unavailable: deep.enabled && !deep.offered,
  }
}

/** 「+N 积分」；没有加收积分数值时为空串。 */
export function extraCreditsLabel(extraCredits: number | null): string {
  return extraCredits === null ? '' : `+${extraCredits} 积分`
}
/** 「基础 X 积分/次」；单价未知（还没有预估结果）时为空串。 */
export function baseCreditsLabel(unitPrice: number | null | undefined): string {
  return typeof unitPrice === 'number' && Number.isFinite(unitPrice) && unitPrice > 0
    ? `基础 ${unitPrice} 积分/次`
    : ''
}

const LINE_ORDER: Readonly<Record<Channel, number>> = { api: 0, app: 1, web: 2 }

/** 矩阵 → 模型卡片：按矩阵行顺序首次出现的模型分组，同一模型的官方接口、手机 App 与网页端合成一张卡片。 */
export function toModelCards(matrix: MonitoringMatrix): ModelCard[] {
  const cards = new Map<string, { label: string; rows: MatrixRow[] }>()
  for (const row of matrix) {
    const card = cards.get(row.engine)
    if (card) {
      card.rows.push(row)
      if (row.channel === 'api') card.label = row.label
    } else cards.set(row.engine, { label: row.label, rows: [row] })
  }
  return [...cards.entries()].map(([engine, { label, rows }]) => {
    const sorted = [...rows].sort((a, b) => LINE_ORDER[a.channel] - LINE_ORDER[b.channel])
    const group = modelGroupOf(engine, sorted[0]?.provider)
    const domestic = group === 'domestic'
    const lines: ChannelLine[] = sorted
      .map((row) => {
        const source = collectionSource(row)
        // 手机 App 与网页端：每个平台一个目标，只有一个「启用」开关。
        const platform = isPlatformChannel(row.channel)
        const displaySource: CollectionSource = domestic ? source : 'app'
        return {
          rowKey: row.rowKey,
          channel: row.channel,
          source,
          displaySource,
          label: SOURCE_LABELS[displaySource],
          fixedFrequency: row.fixedFrequency,
          available: row.available,
          chips: ANSWER_MODES.filter((mode) => row.cells[mode].supported).map((mode) => ({
            mode,
            label: platform ? APP_ENABLE_LABEL : MODE_CHIP_LABELS[mode],
            // 手机 App / 网页端的开关是「启用该平台」，名称不带模式。
            ariaLabel: platform
              ? chipAriaLabel(label, source, null)
              : chipAriaLabel(label, domestic ? source : null, mode),
            enabled: row.cells[mode].enabled,
            selectable: cellSelectable(row, mode),
            available: row.cells[mode].available,
            frequency: row.cells[mode].frequency,
          })),
          deep: appDeepOption(row, label),
        }
      })
      .filter((line) => line.chips.length > 0)
    const available = sorted.some((row) => row.available)
    // 同一卡片里有可用渠道时，隐藏不可用且未选中的渠道（如官方接口已关闭）；已选中的仍显示，供取消。
    const visible = lines.filter(
      (line) => line.available || line.chips.some((chip) => chip.enabled) || line.deep?.enabled,
    )
    const reason = available
      ? null
      : (sorted.find((row) => row.unavailableReason?.message)?.unavailableReason?.message ?? null)
    return {
      engine,
      label,
      group,
      available,
      unavailableReason: reason,
      lines: available ? visible : lines,
    }
  })
}

/** 模型卡片分组：国内大模型在前、国外大模型在后，组内保持卡片顺序；空组不返回。 */
export function groupModelCards(
  cards: readonly ModelCard[],
): { group: ModelGroup; label: string; cards: ModelCard[] }[] {
  return MODEL_GROUPS.map((group) => ({
    group,
    label: MODEL_GROUP_LABEL[group],
    cards: cards.filter((card) => card.group === group),
  })).filter((section) => section.cards.length > 0)
}

/** 切换一个标签：勾选时写入当前监测设置的频率（官方接口与手机 App 相同）；取消只改启用状态。 */
export function toggleChip(
  matrix: MonitoringMatrix,
  rowKey: string,
  mode: AnswerMode,
  enabled: boolean,
  frequency: MonitoringFrequency,
): MonitoringMatrix {
  const row = matrix.find((item) => item.rowKey === rowKey)
  if (!row || !cellSelectable(row, mode)) return matrix
  const next = setCellEnabled(matrix, rowKey, mode, enabled)
  if (!enabled || !row.available) return next
  return setCellFrequency(next, rowKey, mode, frequency)
}

/**
 * 勾选 / 取消手机 App 的「开启深度思考」：App 未启用时不变；目录不提供深度思考时只能取消（D9）。
 * 取消 App 时深度思考由矩阵函数一并取消，不需要另行调用。
 */
export function toggleAppDeep(
  matrix: MonitoringMatrix,
  rowKey: string,
  enabled: boolean,
): MonitoringMatrix {
  return setAppDeep(matrix, rowKey, enabled)
}

/** 全选可用：只勾选可用模型支持的标签（含可用的手机 App 与网页端）；新勾选项使用给定频率，已选项不变。 */
export function selectAllAvailable(
  matrix: MonitoringMatrix,
  frequency: MonitoringFrequency,
): MonitoringMatrix {
  const before = new Set(enabledCells(matrix).map(({ row, cell }) => `${row.rowKey}|${cell.mode}`))
  let next = ANSWER_MODES.reduce((acc, mode) => setColumn(acc, mode, true), matrix)
  for (const { row, cell } of enabledCells(next))
    if (!before.has(`${row.rowKey}|${cell.mode}`))
      next = setCellFrequency(next, row.rowKey, cell.mode, frequency)
  return next
}

/** 已选项数（含手机 App 与网页端）。 */
export function selectedCount(matrix: MonitoringMatrix): number {
  return matrixSummary(matrix, null).enabledCount
}

// ---------- 预计消耗明细 ----------

export interface EstimateBreakdownRow {
  label: string
  /** 每周积分；界面按所选频率折算为一个计费周期。 */
  weekly: number
}
const credits = (value: unknown): number => {
  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed : 0
}
/**
 * 「③ 预计消耗」的消耗列表：本地勾选了手机 App 或网页端、且预估带渠道分项时，依次列出
 * 「官方接口与国外大模型」「国内手机 App」（有 App 时）「国内网页端」（有网页端时）；否则只有一行，取顶层每周积分。
 */
export function estimateBreakdown(
  view: Schema<'MonitoringTargetsEstimateView'> | null | undefined,
  summary: Pick<MatrixSummary, 'enabledAppCount' | 'enabledWebCount'>,
): EstimateBreakdownRow[] {
  if (!view) return []
  const channels = view.channels
  if (!channels || (summary.enabledAppCount === 0 && summary.enabledWebCount === 0))
    return [{ label: STANDARD_COLLECTION_LABEL, weekly: credits(view.weeklyCredits) }]
  const rows: EstimateBreakdownRow[] = [
    { label: STANDARD_COLLECTION_LABEL, weekly: credits(channels.api.weeklyCredits) },
  ]
  if (summary.enabledAppCount > 0)
    rows.push({ label: APP_COLLECTION_LABEL, weekly: credits(channels.app.weeklyCredits) })
  if (summary.enabledWebCount > 0)
    rows.push({ label: WEB_COLLECTION_LABEL, weekly: credits(channels.web?.weeklyCredits) })
  return rows
}

// ---------- 监测设置：执行时间 ----------

/**
 * 执行时刻（品牌时区，取自后台「系统设置」的每日监控时刻 GET /monitoring/round-times）：每天只有一轮，
 * 官方接口、国外大模型与国内手机 App 都在这一时刻执行，三档频率只决定哪天到期。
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
/**
 * 频率作用范围的一句话：当前对象有手机 App / 网页端行时注明「含国内手机 App」「含国内网页端」或两者都含。
 */
export function frequencyScopeNote(hasApp: boolean, hasWeb: boolean): string {
  const parts = [hasApp && '国内手机 App', hasWeb && '国内网页端'].filter(Boolean)
  const scope = parts.length === 2 ? '国内手机 App 与网页端' : parts[0]
  return `频率作用于全部已选的模型${scope ? `（含${scope}）` : ''}。`
}
/** 监测设置下方的灰字：执行时间 + 时区 + 生效说明；zone 为品牌时区或「按各品牌自己的时区」。各渠道时刻相同，只写一次。 */
export function scheduleNote(
  times: MonitoringRoundTimes,
  frequency: MonitoringFrequency,
  zone: string,
): string {
  return `${scheduleDescription(times, frequency)}（${zone}）开始执行；修改从下一次执行开始生效，不补采已错过的时间。`
}

// ---------- 统一频率 ----------

export type FrequencyState =
  | { kind: 'none' }
  | { kind: 'uniform'; frequency: MonitoringFrequency }
  | { kind: 'mixed'; frequencies: MonitoringFrequency[] }

/** 频率可改的已选单元格（官方接口、国外大模型与国内手机 App；目录声明固定频率的行除外）。 */
const adjustableCells = (matrix: MonitoringMatrix) =>
  enabledCells(matrix).filter(({ row }) => !row.fixedFrequency)

/** 已选项的频率状态（含手机 App）。 */
export function frequencyState(matrix: MonitoringMatrix): FrequencyState {
  const used = new Set(adjustableCells(matrix).map(({ cell }) => cell.frequency))
  if (used.size === 0) return { kind: 'none' }
  if (used.size === 1) return { kind: 'uniform', frequency: [...used][0]! }
  const frequencies = FREQUENCY_OPTIONS.map((option) => option.value).filter((value) =>
    used.has(value),
  )
  return { kind: 'mixed', frequencies }
}
/** 已选项中占多数的频率；并列时取每周轮数更多（更高频）的一档；没有已选项为 null。 */
export function majorityFrequency(matrix: MonitoringMatrix): MonitoringFrequency | null {
  const counts = new Map<MonitoringFrequency, number>()
  for (const { cell } of adjustableCells(matrix))
    counts.set(cell.frequency, (counts.get(cell.frequency) ?? 0) + 1)
  let best: MonitoringFrequency | null = null
  for (const [frequency, count] of counts) {
    const top = best === null ? 0 : counts.get(best)!
    if (best === null || count > top || (count === top && weeklyRuns(frequency) > weeklyRuns(best)))
      best = frequency
  }
  return best
}
/** 统一为所选频率：所有已选项（含手机 App）改为同一频率。 */
export function applyUniformFrequency(
  matrix: MonitoringMatrix,
  frequency: MonitoringFrequency,
): MonitoringMatrix {
  return setAllFrequencies(matrix, frequency)
}
