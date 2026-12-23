/**
 * 图表色值的唯一来源（依据见 docs/prd-visual-refresh-olive.md §4.4）。
 * ECharts 画在 canvas 上，读不到 CSS 变量，所以这里写十六进制；与 src/style.css 的主题令牌保持同色系。
 */

/** 「我的品牌」系列：比主色亮一档，线条和柱子在白底上更清楚。 */
export const CHART_BRAND = '#637D21'

/**
 * 分类色的固定顺序（竞品、平台、用量类型按位取色，不循环）。
 * 与 CHART_BRAND 连起来的相邻色已通过色觉障碍校验；橄榄绿与橙色在红色盲下难以区分，
 * 所以橙色排在后面，使用方还要配合线型、图例或标注，不能只靠颜色。
 */
export const CHART_SERIES = [
  '#2A78D6',
  '#E87BA4',
  '#EDA100',
  '#6250D6',
  '#EB6834',
  '#1BAF7A',
] as const

/** 超出分类色数量的系列、汇总线和「其他」。 */
export const CHART_NEUTRAL = '#9A9C92'

/** 按位取分类色；位次超出时返回中性灰，而不是从头循环（循环会让两个系列同色）。 */
export function chartSeriesColor(index: number): string {
  return CHART_SERIES[index] ?? CHART_NEUTRAL
}

/** 状态色：只表达好 / 中性 / 差，不当作普通系列色使用。 */
export const CHART_STATUS = {
  positive: '#10B981',
  neutral: CHART_NEUTRAL,
  negative: '#F43F5E',
} as const

/** 顺序色阶（较低 → 较高）：单一色相，由浅到深。 */
export const CHART_SEQUENTIAL = [
  '#EEF3E1',
  '#D9E4BF',
  '#BFD099',
  '#A2B874',
  '#849E4E',
  '#667F2A',
  '#4A5E1A',
] as const
/** 色阶上从这一档开始用白字（#667F2A 上白字对比度 4.53:1），之前用 CHART_SEQUENTIAL_INK。 */
export const CHART_SEQUENTIAL_LIGHT_TEXT_FROM = 5
export const CHART_SEQUENTIAL_INK = '#354311'

/** 坐标轴文字、图例文字、轴线与网格、提示框。 */
export const CHART_AXIS_TEXT = '#63645C'
export const CHART_LEGEND_TEXT = '#45463F'
export const CHART_GRID = '#E4E4E0'
export const CHART_SURFACE = '#FFFFFF'
export const CHART_INK = '#13150F'
