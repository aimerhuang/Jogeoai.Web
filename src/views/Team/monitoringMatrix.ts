import type { Schema } from '@/types'
import type { MonitoringRoundTimes } from '@/api/monitoringRoundTimes'
import { resolveModelName } from '@/utils/modelName'
import { ApiError } from '@/utils/request'

type CollectionTarget = Schema<'CollectionTargetView'>
type SiteTargets = Schema<'SiteTargetsView'>
type SiteTargetsWrite = Schema<'SiteTargetsWrite'>

// 「大模型监控配置」页品牌与团队默认配置共用的「模型 × 回答模式」矩阵纯函数（自 Brands/logic.ts 移出）。

// ---------- 监控目标（模型 × 回答模式矩阵） ----------

export type AnswerMode = Schema<'AnswerMode'>
export type MonitoringFrequency = Schema<'MonitoringFrequency'>
type EstimateView = Schema<'MonitoringTargetsEstimateView'>

/** 矩阵列顺序：快速回答、深度思考。 */
export const ANSWER_MODES: readonly AnswerMode[] = ['fast', 'deep']
export const ANSWER_MODE_LABELS: Readonly<Record<AnswerMode, string>> = {
  fast: '快速回答',
  deep: '深度思考',
}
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

export interface MatrixCell {
  mode: AnswerMode
  /** 模型是否支持该回答模式（来自目录 supportedAnswerModes）；不支持显示「—」。 */
  supported: boolean
  enabled: boolean
  frequency: MonitoringFrequency
  /** 支持且模型当前可用。 */
  available: boolean
  /** 已保存的站点目标键（提问平台范围使用）；草稿新勾选或未启用时为 null。 */
  targetKey: string | null
}
/** 矩阵行的渠道：api（官方接口与国外大模型）、app（国内手机 App）、web（国内网页端，provider = web_collector）。 */
export type MonitoringChannel = Schema<'CollectionChannel'>
/** 手机 App 采集 Provider。 */
export const APP_PROVIDER = 'app_collector'
/** 国内网页端采集 Provider（网页节点）；旧桌面网页采集 domestic_collector 不参与监控，不是它。 */
export const WEB_PROVIDER = 'web_collector'
/** 「按平台启用」的渠道（手机 App 与网页端）：每个平台一个目标、只有一个「启用」开关，目录里的行未勾选也显式提交停用。 */
export const isPlatformChannel = (channel: MonitoringChannel | null | undefined): boolean =>
  channel === 'app' || channel === 'web'
interface RowIdentity {
  engine: string
  rowKey: string
  channel: MonitoringChannel
}
/**
 * 安卓目标（device = android）已从前端下线：目录、站点目标和团队默认单元格里即使还返回，也一律忽略。
 * 保存时不提交这些行，后端在该渠道关闭时原样保留它们（不停用）。
 */
export const isAndroidTarget = (item: { device?: string | null }): boolean =>
  item.device === 'android'
/**
 * 行身份：行键为 api:<engine>、app:<engine> 或 web:<engine>。团队默认单元格和旧版站点视图不含 channel，按 Provider 判定
 * （app_collector → app，web_collector → web）。只有网页端（web_collector，或 channel = web 且可参与监控）是 web 行；
 * 旧桌面网页采集（domestic_collector，channel = web、monitoringEligible = false）仍归入同平台的 api 行身份，
 * 它在监控矩阵里本来就被 monitoringEligible 过滤掉。
 */
export function rowIdentity(
  item: Pick<CollectionTarget, 'engine' | 'provider' | 'channel'> & {
    monitoringEligible?: boolean | null
  },
): RowIdentity {
  const raw =
    item.channel ??
    (item.provider === APP_PROVIDER ? 'app' : item.provider === WEB_PROVIDER ? 'web' : 'api')
  const channel: MonitoringChannel =
    raw === 'app'
      ? 'app'
      : raw === 'web' && (item.provider === WEB_PROVIDER || item.monitoringEligible === true)
        ? 'web'
        : 'api'
  return { engine: item.engine, rowKey: `${channel}:${item.engine}`, channel }
}
/**
 * 手机 App 行的「开启深度思考」（D1：每个 App 平台只有一个目标，深度思考是它的属性）。
 * App 的启用状态仍在 cells.fast；开启深度思考后该目标按 answerMode = deep 保存（每次加收 extraCredits）。
 */
export interface AppDeepThinking {
  /** 目录当前为该平台提供深度思考（supportedAnswerModes 含 deep）；不提供时不能新勾选。 */
  offered: boolean
  /** 开启后每次采集加收的积分（目录 deepThinkingExtraCredits）；目录没有给出为 null。 */
  extraCredits: number | null
  /** 已勾选；只在 App 已启用时为 true（取消 App 会一并取消）。 */
  enabled: boolean
  /** 已保存的配置里该 App 目标是深度思考（目录不再提供时仍显示这一项及提示，D9）。 */
  stored: boolean
}
export interface MatrixRow extends RowIdentity {
  inCatalog: boolean
  /** 只有手机 App 行有：「开启深度思考」状态。 */
  appDeep?: AppDeepThinking
  /** 目录声明的固定频率（当前后端对所有行均为 null，App 也支持三档）；非空时监测设置不改该行。 */
  fixedFrequency: MonitoringFrequency | null
  unavailableReason: CollectionTarget['unavailableReason']
  label: string
  provider: string
  captureMode: string
  country: string
  locale: string
  /** Provider 当前可用（目录 availability = available）。 */
  available: boolean
  cells: Record<AnswerMode, MatrixCell>
}
export type MonitoringMatrix = MatrixRow[]

const isMode = (value: unknown): value is AnswerMode => value === 'fast' || value === 'deep'
export const isAnswerMode = isMode
const defaultModeOf = (item: CollectionTarget): AnswerMode =>
  isMode(item.defaultAnswerMode) ? item.defaultAnswerMode : 'fast'
const supportedModesOf = (item: CollectionTarget): AnswerMode[] => {
  const modes = (item.supportedAnswerModes ?? []).filter(isMode)
  return modes.length ? modes : [defaultModeOf(item)]
}
/** 目录给出的深度思考加收积分；缺省、非数字或负数为 null（界面不显示「+N 积分」）。 */
function extraCreditsOf(item: CollectionTarget): number | null {
  const raw = item.deepThinkingExtraCredits
  if (raw === null || raw === undefined || raw === '') return null
  const value = Number(raw)
  return Number.isFinite(value) && value >= 0 ? value : null
}
/** 新建 App 行的深度思考状态（未勾选）；只在目录行声明支持 deep 时 offered。 */
export function appDeepOf(item: CollectionTarget | null, inCatalog: boolean): AppDeepThinking {
  const offered = inCatalog && item !== null && supportedModesOf(item).includes('deep')
  return {
    offered,
    extraCredits: offered && item ? extraCreditsOf(item) : null,
    enabled: false,
    stored: false,
  }
}
/**
 * 已保存的单元格写入矩阵时实际落在哪个单元格：App 只有 cells.fast（启用即采集），
 * 深度思考记在行的 appDeep 上；其他渠道按模式对应各自的单元格。
 */
export function storedCellMode(row: MatrixRow, mode: AnswerMode): AnswerMode {
  return row.channel === 'app' ? 'fast' : mode
}
/** 载入已保存的 App 深度目标：App 已启用时勾选深度思考（目录不再提供时同样勾选，D9）。 */
export function markStoredAppDeep(row: MatrixRow, mode: AnswerMode, enabled: boolean) {
  if (row.channel !== 'app' || !row.appDeep) return
  const deep = enabled && mode === 'deep'
  row.appDeep = { ...row.appDeep, enabled: deep, stored: deep }
}

/** 目录项 → 一行矩阵（全部未勾选、默认频率）；品牌矩阵与团队默认配置矩阵共用同一行结构。 */
function matrixRow(item: CollectionTarget, inCatalog: boolean): MatrixRow {
  const identity = rowIdentity(item)
  const available = inCatalog && item.availability === 'available'
  const app = identity.channel === 'app'
  const web = identity.channel === 'web'
  // App 每个平台只有一个目标：启用状态在 cells.fast，深度思考是该目标的属性（appDeep），不是另一个单元格。
  // 网页端同样每个平台一个目标，而且只有快速回答（不开放深度思考）。
  const supported: AnswerMode[] = app || web ? ['fast'] : supportedModesOf(item)
  const fixedFrequency = item.fixedFrequency ?? null
  const cell = (mode: AnswerMode): MatrixCell => ({
    mode,
    supported: supported.includes(mode),
    enabled: false,
    frequency: fixedFrequency ?? DEFAULT_FREQUENCY,
    available: available && supported.includes(mode),
    targetKey: null,
  })
  return {
    ...identity,
    inCatalog,
    ...(app ? { appDeep: appDeepOf(item, inCatalog) } : {}),
    fixedFrequency,
    unavailableReason: item.unavailableReason ?? null,
    label: resolveModelName(item.engine, item.displayName),
    provider: item.provider,
    captureMode: app ? 'app' : web ? 'consumer_web' : item.captureMode,
    country: app || web ? 'CN' : item.country,
    locale: app || web ? 'zh-CN' : item.locale,
    available,
    cells: { fast: cell('fast'), deep: cell('deep') },
  }
}

/** 同一渠道同一引擎保留目录中的首个 Provider；安卓行忽略。 */
export function catalogRows(catalog: readonly CollectionTarget[]): Map<string, MatrixRow> {
  const rows = new Map<string, MatrixRow>()
  for (const item of catalog) {
    if (item.monitoringEligible !== true || isAndroidTarget(item)) continue
    const row = matrixRow(item, true)
    const existing = rows.get(row.rowKey)
    if (!existing) rows.set(row.rowKey, row)
    else if (existing.provider !== item.provider)
      console.warn(
        `监控矩阵：引擎 ${item.engine} 有多个可监控 Provider，使用 ${existing.provider}，忽略 ${item.provider}`,
      )
  }
  return rows
}

const CHANNEL_ORDER: readonly MonitoringChannel[] = ['api', 'app', 'web']
/**
 * 保持 API 行的顺序，同平台的 App、网页端依次紧随其后；没有 API 行的平台（如只有网页端的文心）按首次出现的顺序排在末尾，
 * 同样按 App → 网页端。
 */
export function orderedRows(rows: ReadonlyMap<string, MatrixRow>): MonitoringMatrix {
  const result: MonitoringMatrix = []
  const placed = new Set<string>()
  const place = (engine: string) => {
    if (placed.has(engine)) return
    placed.add(engine)
    for (const channel of CHANNEL_ORDER) {
      const row = rows.get(`${channel}:${engine}`)
      if (row) result.push(row)
    }
  }
  for (const row of rows.values()) if (row.channel === 'api') place(row.engine)
  for (const row of rows.values()) place(row.engine)
  return result
}

/** 目录 × 站点目标；已经启用但不在目录中的目标保留，以便显式取消。安卓目标忽略（不显示、不提交）。 */
export function buildMonitoringMatrix(
  catalog: readonly CollectionTarget[],
  siteTargets: SiteTargets | null | undefined,
): MonitoringMatrix {
  const rows = catalogRows(catalog)
  const items = (siteTargets?.items ?? []).filter(
    (item) => item.monitoringEligible === true && !isAndroidTarget(item),
  )
  for (const item of items) {
    const { rowKey } = rowIdentity(item)
    if (item.enabled && !rows.has(rowKey)) rows.set(rowKey, matrixRow(item, false))
  }
  // 先停用项（只带回频率）、再启用项；同一单元格多条时以启用项为准。
  const ordered = [
    ...items.filter((item) => !item.enabled),
    ...items.filter((item) => item.enabled),
  ]
  const located = new Set<string>()
  for (const item of ordered) {
    const row = rows.get(rowIdentity(item).rowKey)
    if (!row) continue
    if (row.provider !== item.provider) {
      if (item.enabled)
        console.warn(
          `监控矩阵：引擎 ${item.engine} 的站点目标 Provider ${item.provider} 与目录不一致，已忽略`,
        )
      continue
    }
    const mode = isMode(item.answerMode) ? item.answerMode : defaultModeOf(item)
    const cell = row.cells[storedCellMode(row, mode)]
    if (!cell.supported) {
      if (item.enabled)
        console.warn(`监控矩阵：${item.engine} 不再支持回答模式 ${mode}，已忽略该目标`)
      continue
    }
    if (item.frequency && !row.fixedFrequency) cell.frequency = item.frequency
    if (!item.enabled) continue
    cell.enabled = true
    cell.targetKey = item.targetKey ?? null
    markStoredAppDeep(row, mode, true)
    if (row.channel === 'api' && !located.has(row.rowKey)) {
      located.add(row.rowKey)
      row.country = item.country
      row.locale = item.locale
    }
  }
  return orderedRows(rows)
}

/**
 * 监控配置页的已保存矩阵：当前不可用的单元格（Provider 不可用、额度用完、已移出目录）不显示为勾选，
 * 已移出目录的行整行去掉；保存时这些单元格随之省略（与「不会采集」一致）。
 */
export function withoutUnavailable(matrix: MonitoringMatrix): MonitoringMatrix {
  return matrix
    .filter((row) => row.inCatalog)
    .map((row) => {
      if (ANSWER_MODES.every((mode) => row.cells[mode].available || !row.cells[mode].enabled))
        return row
      const cells = { ...row.cells }
      for (const mode of ANSWER_MODES)
        if (!cells[mode].available && cells[mode].enabled)
          cells[mode] = { ...cells[mode], enabled: false, targetKey: null }
      return syncAppDeep({ ...row, cells })
    })
}

export const enabledCells = (matrix: MonitoringMatrix) =>
  matrix.flatMap((row) =>
    ANSWER_MODES.map((mode) => row.cells[mode])
      .filter((cell) => cell.supported && cell.enabled)
      .map((cell) => ({ row, cell })),
  )

/** 单元格实际提交的回答模式：手机 App 勾选了「开启深度思考」时为 deep，其余为单元格自身的模式。 */
export function cellAnswerMode(row: MatrixRow, cell: MatrixCell): AnswerMode {
  return row.channel === 'app' && row.appDeep?.enabled ? 'deep' : cell.mode
}

/** App 未启用时不能保留深度思考勾选（取消 App 会一并取消深度思考）。 */
function syncAppDeep(row: MatrixRow): MatrixRow {
  return row.appDeep?.enabled && !row.cells.fast.enabled
    ? { ...row, appDeep: { ...row.appDeep, enabled: false } }
    : row
}

/**
 * 「开启深度思考」可以切换：App 已启用，且勾选时目录提供深度思考；目录不再提供而已保存为深度时（D9）可以取消，
 * 取消后不能再勾选回去。不是 App 行或该行没有这一项时为 false。
 */
export function appDeepToggleable(row: MatrixRow, enabled: boolean): boolean {
  const deep = row.appDeep
  if (!deep || !row.cells.fast.enabled) return false
  return enabled ? deep.offered && row.available : deep.enabled
}

/** 勾选 / 取消手机 App 的「开启深度思考」；不可切换时原样返回。 */
export function setAppDeep(
  matrix: MonitoringMatrix,
  rowKey: string,
  enabled: boolean,
): MonitoringMatrix {
  return matrix.map((row) =>
    row.rowKey === rowKey && row.appDeep && appDeepToggleable(row, enabled)
      ? { ...row, appDeep: { ...row.appDeep, enabled } }
      : row,
  )
}

/**
 * scope=monitoring 替换可监控目标。API 只发勾选项，目录中的 App 与网页端显式发启停；取消已移出目录的 App / 网页端时通过省略来停用。
 * 不提交 device；矩阵里没有安卓行，已有的安卓目标由后端按「渠道关闭时省略即保持原状」处理。
 */
export function toMonitoringTargetsWrite(
  matrix: MonitoringMatrix,
  configVersion: number | string,
): SiteTargetsWrite {
  return {
    expectedVersion: configVersion,
    scope: 'monitoring',
    targets: matrix.flatMap((row) =>
      ANSWER_MODES.map((mode) => row.cells[mode])
        .filter(
          (cell) =>
            cell.supported && (cell.enabled || (isPlatformChannel(row.channel) && row.inCatalog)),
        )
        .map((cell) => ({
          provider: row.provider,
          engine: row.engine,
          captureMode: row.captureMode,
          country: row.country,
          locale: row.locale,
          // 手机 App：每个平台一个目标，开启深度思考时为 deep，否则与原来一样为 fast。
          answerMode: cellAnswerMode(row, cell),
          frequency: cell.frequency,
          enabled: cell.enabled,
        })),
    ),
  }
}

/** 草稿签名：判断是否有改动、预估结果是否对应当前草稿（手机 App 的深度思考勾选也计入）。 */
export function matrixSignature(matrix: MonitoringMatrix): string {
  return enabledCells(matrix)
    .map(
      ({ row, cell }) =>
        `${row.provider}|${row.engine}|${row.country}|${row.locale}|${cellAnswerMode(row, cell)}|${cell.frequency}`,
    )
    .sort()
    .join(';')
}

/** 可勾选：支持该模式，且模型可用或已勾选（不可用模型保留已勾选状态，只能取消）。 */
export const cellSelectable = (row: MatrixRow, mode: AnswerMode): boolean =>
  row.cells[mode].supported && (row.available || row.cells[mode].enabled)

/**
 * 「未接入可用模型」提示：传入已保存配置构成的矩阵（不是草稿），没有可用单元格且没有已启用单元格时为 true。
 * 草稿里取消已启用的不可用单元格不会让整张表消失；目录已经加载后才显示该提示。
 */
export function noSelectableModels(baseline: MonitoringMatrix): boolean {
  return !baseline.some((row) => ANSWER_MODES.some((mode) => cellSelectable(row, mode)))
}

/** 列头三态：只统计该列可勾选的单元格。 */
export function columnState(matrix: MonitoringMatrix, mode: AnswerMode): boolean | 'indeterminate' {
  const cells = matrix.filter((row) => cellSelectable(row, mode)).map((row) => row.cells[mode])
  const on = cells.filter((cell) => cell.enabled).length
  if (!cells.length || on === 0) return false
  return on === cells.length ? true : 'indeterminate'
}

const mapCells = (
  matrix: MonitoringMatrix,
  update: (row: MatrixRow, cell: MatrixCell) => Partial<MatrixCell> | null,
): MonitoringMatrix =>
  matrix.map((row) =>
    syncAppDeep({
      ...row,
      cells: {
        fast: { ...row.cells.fast, ...(update(row, row.cells.fast) ?? {}) },
        deep: { ...row.cells.deep, ...(update(row, row.cells.deep) ?? {}) },
      },
    }),
  )

/** 勾选 / 取消一个单元格；不支持或不可用（且未勾选）的单元格不变。 */
export function setCellEnabled(
  matrix: MonitoringMatrix,
  rowKey: string,
  mode: AnswerMode,
  enabled: boolean,
): MonitoringMatrix {
  return mapCells(matrix, (row, cell) =>
    row.rowKey === rowKey &&
    cell.mode === mode &&
    cellSelectable(row, mode) &&
    (enabled ? row.available : true)
      ? { enabled }
      : null,
  )
}
export function setCellFrequency(
  matrix: MonitoringMatrix,
  rowKey: string,
  mode: AnswerMode,
  frequency: MonitoringFrequency,
): MonitoringMatrix {
  return mapCells(matrix, (row, cell) =>
    row.rowKey === rowKey && !row.fixedFrequency && cell.mode === mode && cell.supported
      ? { frequency }
      : null,
  )
}
/** 列头：全选只勾选可用模型的支持单元格；全不选取消该列全部勾选。 */
export function setColumn(
  matrix: MonitoringMatrix,
  mode: AnswerMode,
  enabled: boolean,
): MonitoringMatrix {
  return mapCells(matrix, (row, cell) =>
    cell.mode !== mode || !cell.supported
      ? null
      : enabled
        ? row.available
          ? { enabled: true }
          : null
        : { enabled: false },
  )
}
/** 一键关闭：取消全部勾选。 */
export function clearMatrix(matrix: MonitoringMatrix): MonitoringMatrix {
  return mapCells(matrix, (_row, cell) => (cell.enabled ? { enabled: false } : null))
}
/** 「批量设置」可用：至少有一个已勾选且频率可改的单元格（目录声明固定频率的行不算）。 */
export function frequencyEditable(matrix: MonitoringMatrix): boolean {
  return matrix.some(
    (row) =>
      !row.fixedFrequency &&
      ANSWER_MODES.some((mode) => row.cells[mode].supported && row.cells[mode].enabled),
  )
}
/** 批量设置：统一已勾选单元格的频率。 */
export function setAllFrequencies(
  matrix: MonitoringMatrix,
  frequency: MonitoringFrequency,
): MonitoringMatrix {
  return mapCells(matrix, (row, cell) =>
    !row.fixedFrequency && cell.supported && cell.enabled ? { frequency } : null,
  )
}

export interface SummaryItem extends RowIdentity {
  label: string
  frequency: MonitoringFrequency
  frequencyLabel: string
  available: boolean
}
export interface MatrixSummary {
  /** 已勾选单元格数。 */
  enabledCount: number
  /** 已勾选的 App 单元格数。 */
  enabledAppCount: number
  /** 已勾选的网页端单元格数。 */
  enabledWebCount: number
  /** 可勾选单元格数（「已启用 x / y」的 y）。 */
  selectableCount: number
  /** 每条提问每周采集次数 X = Σ 已勾选单元格的每周轮数（3天1次按 7/3）。 */
  weeklyRunsPerPrompt: number
  /** 提问数已知时 X × n；未知为 null。 */
  weeklyChecks: number | null
  /** 按回答模式分组（只含有勾选的模式）。 */
  groups: { mode: AnswerMode; label: string; items: SummaryItem[] }[]
}

/** 右侧「预计生效配置」的本地即时汇总（积分取后端预估，不在此计算）。 */
export function matrixSummary(matrix: MonitoringMatrix, promptCount: number | null): MatrixSummary {
  const cells = enabledCells(matrix)
  const weeklyRunsPerPrompt = cells.reduce((sum, { cell }) => sum + weeklyRuns(cell.frequency), 0)
  return {
    enabledCount: cells.length,
    enabledAppCount: cells.filter(({ row }) => row.channel === 'app').length,
    enabledWebCount: cells.filter(({ row }) => row.channel === 'web').length,
    selectableCount: matrix.reduce(
      (sum, row) => sum + ANSWER_MODES.filter((mode) => cellSelectable(row, mode)).length,
      0,
    ),
    weeklyRunsPerPrompt,
    weeklyChecks: promptCount === null ? null : weeklyRunsPerPrompt * promptCount,
    groups: ANSWER_MODES.map((mode) => ({
      mode,
      label: ANSWER_MODE_LABELS[mode],
      items: cells
        .filter(({ row, cell }) => cellAnswerMode(row, cell) === mode)
        .map(({ row, cell }) => ({
          engine: row.engine,
          rowKey: row.rowKey,
          channel: row.channel,
          label: row.label,
          frequency: cell.frequency,
          frequencyLabel: frequencyLabel(cell.frequency),
          available: row.available,
        })),
    })).filter((group) => group.items.length > 0),
  }
}

/** 每周采集次数展示：四舍五入到一位小数，整数（含 3 × 7/3 的浮点误差）不带小数。 */
export function formatRuns(value: number): string {
  const rounded = Math.round(value * 10) / 10
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1)
}

/** 预估阻断项：这两类阻止保存；其他只提示。 */
export const BLOCKING_ESTIMATE_CODES: ReadonlySet<string> = new Set([
  'MONITORING_TOO_LARGE',
  'MONITORING_TARGETS_REQUIRED',
])
const BLOCKER_MESSAGES: Readonly<Record<string, string>> = {
  MONITORING_TOO_LARGE: '超过每日监控规模上限，请减少启用的模型或回答模式。',
  MONITORING_TARGETS_REQUIRED: '没有可采集的单元格：请至少启用一个，或检查提问的平台范围。',
  ANSWER_MODE_UNSUPPORTED: '部分模型当前的接入配置无法按所选回答模式采集，请联系管理员。',
  TARGET_NOT_ALLOWED: '该平台的 App 或网页入口当前不可用，或该目标不在可监控范围内，请刷新后重试。',
}
/** 保存时 400 TARGET_NOT_ALLOWED 的提示：多半是勾选的 App 或网页端平台刚被停用。 */
export const TARGET_NOT_ALLOWED_SAVE_MESSAGE = '该平台的 App 或网页入口当前不可用，请取消后重试'
export function blockerMessage(code: string): string {
  return BLOCKER_MESSAGES[code] ?? `预估返回限制：${code}`
}
/** 保存监控配置（品牌弹窗、团队默认配置）失败的中文提示：目前只映射 400 TARGET_NOT_ALLOWED，其余返回 null 由调用方沿用原有处理。 */
export function monitoringSaveErrorMessage(failure: unknown): string | null {
  return failure instanceof ApiError &&
    failure.status === 400 &&
    failure.code === 'TARGET_NOT_ALLOWED'
    ? TARGET_NOT_ALLOWED_SAVE_MESSAGE
    : null
}
export interface EstimateBlocker {
  code: string
  /** 阻止保存（BLOCKING_ESTIMATE_CODES）；其他只提示。 */
  blocking: boolean
  message: string
}
/** 品牌预估的阻断项 → 展示条目（品牌弹窗的积分区与「能否保存」共用同一口径）。 */
export function estimateBlockers(codes: readonly string[] | null | undefined): EstimateBlocker[] {
  return (codes ?? []).map((code) => ({
    code,
    blocking: BLOCKING_ESTIMATE_CODES.has(code),
    message: blockerMessage(code),
  }))
}

export interface EstimateCredits {
  unitPrice: number
  nextSlotChecks: number
  nextSlotCredits: number
  nextSlotLabel: string
  weeklyChecks: number
  weeklyCredits: number
  balance: number
  shortfall: number
  promptCount: number
}
const num = (value: unknown): number => {
  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed : 0
}
/**
 * 产能不足的平台（预估 channels.app / channels.web 的 platforms 中 expectedUncollected > 0 的项，按返回顺序给出显示名）：
 * App 看设备产能，网页端看网页账号产能。两个渠道的积分都按全部需求预估，排不到的检测不扣积分，实际消耗可能更低；
 * 没有该渠道分项时为空。
 */
export function shortPlatforms(
  view: EstimateView | null | undefined,
  channel: 'app' | 'web',
): string[] {
  return (view?.channels?.[channel]?.platforms ?? [])
    .filter((platform) => num(platform.expectedUncollected) > 0)
    .map((platform) => resolveModelName(platform.engine))
}
/** 手机 App 设备产能不足的平台（见 shortPlatforms）。 */
export function appShortPlatforms(view: EstimateView | null | undefined): string[] {
  return shortPlatforms(view, 'app')
}
/** 网页端账号产能不足的平台（见 shortPlatforms）。 */
export function webShortPlatforms(view: EstimateView | null | undefined): string[] {
  return shortPlatforms(view, 'web')
}
/**
 * 预估视图 → 展示数值；每天只有一轮，下一轮显示每日监控时刻（品牌时区，取自 GET /monitoring/round-times；nextSlotKind 固定为 main）。
 */
export function estimateCredits(view: EstimateView, times: MonitoringRoundTimes): EstimateCredits {
  return {
    unitPrice: num(view.unitPrice),
    nextSlotChecks: num(view.nextSlotChecks),
    nextSlotCredits: num(view.nextSlotCredits),
    nextSlotLabel: times.mainLocalTime,
    weeklyChecks: num(view.weeklyChecks),
    weeklyCredits: num(view.weeklyCredits),
    balance: num(view.balance),
    shortfall: num(view.shortfall),
    promptCount: num(view.promptCount),
  }
}

export interface EnabledEngine extends RowIdentity {
  label: string
  /**
   * 该渠道当前在目录中可用（目录行 availability = available）；目录未加载为 null（不置灰）。
   * 站点目标自身的 availability 只反映启用状态，渠道是否关闭只能从目录判断。
   */
  available: boolean | null
}
/**
 * 品牌详情的已启用模型：按 rowKey 去重。App 目标单独一项（app:<engine>），网页端目标（web_collector）单独一项（web:<engine>）；
 * 旧桌面网页采集（domestic_collector，channel=web）仍归入同平台的 api:<engine> 项；安卓目标忽略；是否开放 App 渠道不影响结果。
 * 传入目录时按目录标记渠道是否可用（不在目录中的视为不可用，与监控矩阵一致）。
 */
export function enabledEngines(
  siteTargets: SiteTargets | null | undefined,
  catalog?: readonly CollectionTarget[] | null,
): EnabledEngine[] {
  const items = siteTargets?.items ?? []
  const rows = catalog ? catalogRows(catalog) : null
  const seen = new Map<string, EnabledEngine>()
  for (const item of items) {
    if (!item.enabled || isAndroidTarget(item)) continue
    const identity = rowIdentity(item)
    if (!seen.has(identity.rowKey))
      seen.set(identity.rowKey, {
        ...identity,
        label: resolveModelName(item.engine, item.displayName),
        available: rows ? rows.get(identity.rowKey)?.available === true : null,
      })
  }
  return [...seen.values()]
}
