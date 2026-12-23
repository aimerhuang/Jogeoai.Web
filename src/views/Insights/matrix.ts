import type { RouteLocationRaw } from 'vue-router'
import type { TagTone } from '@/components/common/tag'
import type { Schema } from '@/types'
import { resolveModelName } from '@/utils/modelName'
import { EMPTY_FILTERS as ANSWER_EMPTY_FILTERS, filtersToQuery } from '@/views/ModelAnswer/logic'

export type MatrixView = Schema<'PromptMatrixView'>
export type MatrixPlatform = Schema<'PromptMatrixPlatform'>
export type MatrixRow = Schema<'PromptMatrixRow'>
export type MatrixCell = Schema<'PromptMatrixCell'>
export type MatrixDay = Schema<'PromptMatrixDay'>

/** 矩阵显示的指标：曝光分（0–100）或本品牌在回答中的名次。 */
export type MatrixMode = 'score' | 'rank'
export const MATRIX_MODES: readonly { key: MatrixMode; label: string }[] = [
  { key: 'score', label: '曝光分' },
  { key: 'rank', label: '排名' },
]

/** 曝光分三档（图例与格子同一规则）：颜色只表达高低状态。 */
export const SCORE_BANDS: readonly { label: string; tone: TagTone; min: number }[] = [
  { label: '0–39', tone: 'bad', min: 0 },
  { label: '40–69', tone: 'warn', min: 40 },
  { label: '70–100', tone: 'good', min: 70 },
]
export function scoreTone(value: number): TagTone {
  return value >= 70 ? 'good' : value >= 40 ? 'warn' : 'bad'
}

/** 名次三档（图例与格子同一规则）：按显示的一位小数判断，数字越小越好。 */
export const RANK_BANDS: readonly { label: string; tone: TagTone; max: number }[] = [
  { label: '第 1–3 位', tone: 'good', max: 3 },
  { label: '第 4–6 位', tone: 'warn', max: 6 },
  { label: '第 7 位及以后', tone: 'bad', max: Infinity },
]
export function rankTone(value: number): TagTone {
  const rounded = Math.round(value * 10) / 10
  return RANK_BANDS.find((band) => rounded <= band.max)!.tone
}

export const MATRIX_ORIGIN = '可见度分析'

/** 列标题里的渠道：App 采集、官方接口；其余（Cloro 与国内网页采集）都是从网页界面取得的回答。 */
export function channelLabel(platform: Pick<MatrixPlatform, 'channel' | 'captureMode'>): string {
  if (platform.channel === 'app') return 'App'
  if (platform.captureMode === 'api') return '接口'
  return '网页'
}

export function platformLabel(
  platform: Pick<MatrixPlatform, 'engine' | 'channel' | 'captureMode'>,
): string {
  return `${resolveModelName(platform.engine)}-${channelLabel(platform)}`
}

export function formatScore(value: number): string {
  return String(Math.round(value))
}

/** 平均名次保留一位小数（整数不带小数）。 */
export function formatRank(value: number): string {
  const rounded = Math.round(value * 10) / 10
  return `第${Number.isInteger(rounded) ? rounded : rounded.toFixed(1)}位`
}

export type CellKind =
  'value' | 'unscored' | 'not_mentioned' | 'pending' | 'running' | 'no_data' | 'not_configured'
export interface CellDisplay {
  kind: CellKind
  text: string
  /** 只有数值格带色调；null 表示中性。 */
  tone: TagTone | null
  /** 有回答即可跳转到回答记录。 */
  clickable: boolean
}

const EMPTY_TEXT: Record<'running' | 'no_data' | 'not_configured', string> = {
  running: '采集中',
  no_data: '暂无回答',
  not_configured: '未配置',
}

/**
 * 单元格展示：数值格按模式取曝光分或平均名次；已提及但取不到数值（未配置竞品不计曝光分、缺少出现位置）显示「已提及」。
 * 未提及、分析中、采集中、暂无回答、未配置分别展示，不以 0 代替。
 */
export function cellDisplay(cell: MatrixCell, mode: MatrixMode): CellDisplay {
  const answered = Number(cell.answerCount) > 0
  switch (cell.state) {
    case 'running':
    case 'no_data':
    case 'not_configured':
      return { kind: cell.state, text: EMPTY_TEXT[cell.state], tone: null, clickable: false }
    case 'pending':
      return { kind: 'pending', text: '分析中', tone: null, clickable: answered }
    case 'not_mentioned':
      return { kind: 'not_mentioned', text: '未提及', tone: null, clickable: answered }
  }
  if (mode === 'score') {
    const value = toNumber(cell.exposure)
    if (value !== null)
      return {
        kind: 'value',
        text: formatScore(value),
        tone: scoreTone(value),
        clickable: answered,
      }
  } else {
    const value = toNumber(cell.ranking)
    if (value !== null)
      return {
        kind: 'value',
        text: formatRank(value),
        tone: rankTone(value),
        clickable: answered,
      }
  }
  return { kind: 'unscored', text: '已提及', tone: null, clickable: answered }
}

/** 逐日代表回答在当前模式下的取值文字（弹层列表用）。 */
export function dayValue(day: MatrixDay, mode: MatrixMode): string {
  if (day.mentionState === 'not_mentioned') return '未提及'
  if (day.mentionState !== 'mentioned') return day.mentionState === 'unknown' ? '分析中' : '无回答'
  if (mode === 'score') {
    const value = toNumber(day.exposure)
    return value === null ? '已提及' : `${formatScore(value)} 分`
  }
  const value = toNumber(day.ranking)
  return value === null ? '已提及' : formatRank(value)
}

/**
 * 跳到回答记录中某一天的该条回答：日期限定为当天，模型 + 接入方 + 采集方式锁定到这一列，监测问题锁定到这一行，
 * 并通过 checkId 直接打开当天最近的一条回答；「来自：可见度分析」标签可一键清除这些条件。
 */
export function answerLink(
  platform: MatrixPlatform,
  promptId: string,
  day: MatrixDay,
): RouteLocationRaw {
  return {
    name: 'ModelAnswer',
    query: filtersToQuery(
      {
        ...ANSWER_EMPTY_FILTERS,
        engines: [platform.engine],
        range: { from: day.date, to: day.date },
        provider: platform.provider,
        captureMode: platform.captureMode,
        promptIds: [promptId],
        origin: MATRIX_ORIGIN,
      },
      day.checkId,
    ),
  }
}

/**
 * 隐藏整列没有回答的平台：所有问题在该平台上都没有回答、也没有采集进行中（例如网页采集下线后仍启用的目标）。
 * 单元格按列下标与 platforms 对应，过滤时同步剔除；只要一行有回答，该列就保留，其余行照常显示「暂无回答」。
 */
export function withoutEmptyColumns(view: Pick<MatrixView, 'platforms' | 'rows'>) {
  const keep = view.platforms.map((_, index) =>
    view.rows.some((row) => {
      const cell = row.cells[index]
      return !!cell && (Number(cell.answerCount) > 0 || cell.running)
    }),
  )
  return {
    platforms: view.platforms.filter((_, index) => keep[index]),
    rows: view.rows.map((row) => ({ ...row, cells: row.cells.filter((_, index) => keep[index]) })),
    hiddenCount: keep.filter((value) => !value).length,
  }
}

export type SummaryKey = 'mention' | 'first' | 'exposure' | 'ranking'
export interface SummaryCard {
  key: SummaryKey
  label: string
  /** 原始数值（提及率、首位率为 0–100 百分数）；分母为 0 时为 null，不显示成 0。 */
  number: number | null
  /** 格式化后的最终值。 */
  value: string | null
  hint: string
  format: (value: number) => string
  /** 0–100 口径，数字下方画比例条。 */
  bar: boolean
  /** 首次出现时是否从 0 滚动；名次从 0 起没有意义，直接显示。 */
  countFromZero: boolean
}

const formatPercent = (value: number) => `${value.toFixed(1)}%`

/** 汇总卡片的数值（分母为 0 时为 null，不显示成 0）。 */
export function summaryCards(summary: Schema<'PromptMatrixSummary'>): SummaryCard[] {
  const percent = (value: unknown) => {
    const number = toNumber(value)
    return number === null ? null : number * 100
  }
  const cards: Omit<SummaryCard, 'value'>[] = [
    {
      key: 'mention',
      label: '提及率',
      number: percent(summary.brandMentionRate.value),
      hint: '提及本品牌的回答数 / 合格回答数',
      format: formatPercent,
      bar: true,
      countFromZero: true,
    },
    {
      key: 'first',
      label: '首位率',
      number: percent(summary.firstPositionRate.value),
      hint: '本品牌名次为第 1 的回答数 / 合格回答数',
      format: formatPercent,
      bar: true,
      countFromZero: true,
    },
    {
      key: 'exposure',
      label: '曝光分',
      number: toNumber(summary.exposure.value),
      hint: '40×提及 + 30×名次分 + 20×声量 + 10×自有引用，0–100；需配置竞品',
      format: formatScore,
      bar: true,
      countFromZero: true,
    },
    {
      key: 'ranking',
      label: '平均排名',
      number: toNumber(summary.averageRanking.value),
      hint: '已提及且可确定名次的回答中，本品牌名次的平均值，越小越靠前',
      format: formatRank,
      bar: false,
      countFromZero: false,
    },
  ]
  return cards.map((card) => ({
    ...card,
    value: card.number === null ? null : card.format(card.number),
  }))
}

/**
 * 汇总卡与矩阵联动：曝光分 / 平均排名切换矩阵显示的指标；提及率突出已提及的格子；
 * 首位率切到排名并突出平均名次为第 1 位的格子。再次点击提及率 / 首位率取消突出显示。
 */
export type MatrixFocus = 'mention' | 'first'
export interface MatrixLink {
  mode: MatrixMode
  focus: MatrixFocus | null
}
export function selectSummary(key: SummaryKey, state: MatrixLink): MatrixLink {
  switch (key) {
    case 'exposure':
      return { mode: 'score', focus: null }
    case 'ranking':
      return { mode: 'rank', focus: null }
    case 'mention':
      return { mode: state.mode, focus: state.focus === 'mention' ? null : 'mention' }
    case 'first':
      return state.focus === 'first'
        ? { mode: state.mode, focus: null }
        : { mode: 'rank', focus: 'first' }
  }
}
/** 当前选中的汇总卡：有突出显示时是对应卡，否则是矩阵指标对应的卡。 */
export function selectedSummary(state: MatrixLink): SummaryKey {
  return state.focus ?? (state.mode === 'score' ? 'exposure' : 'ranking')
}

/** 格子是否属于当前突出显示的范围；首位按显示精度（一位小数）判断平均名次为第 1 位。 */
export function cellInFocus(cell: Pick<MatrixCell, 'state' | 'ranking'>, focus: MatrixFocus): boolean {
  if (cell.state !== 'mentioned') return false
  if (focus === 'mention') return true
  const ranking = toNumber(cell.ranking)
  return ranking !== null && Math.round(ranking * 10) / 10 === 1
}

export function toNumber(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null
  const number = Number(value)
  return Number.isFinite(number) ? number : null
}

/** 本地分页：页码从 0 开始，越界时回到最后一页。 */
export function pageSlice<T>(items: readonly T[], page: number, size: number) {
  const pages = Math.max(1, Math.ceil(items.length / size))
  const current = Math.min(Math.max(0, page), pages - 1)
  const start = current * size
  return {
    items: items.slice(start, start + size),
    page: current,
    pages,
    from: items.length ? start + 1 : 0,
    to: Math.min(items.length, start + size),
  }
}
