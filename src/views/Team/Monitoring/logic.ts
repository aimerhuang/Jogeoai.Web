import type { Schema } from '@/types'
import { resolveModelName } from '@/utils/modelName'
import {
  DEFAULT_FREQUENCY,
  appDeepOf,
  isAnswerMode,
  catalogRows,
  cellAnswerMode,
  enabledCells,
  isAndroidTarget,
  markStoredAppDeep,
  orderedRows,
  rowIdentity,
  storedCellMode,
  type AnswerMode,
  type MatrixRow,
  type MonitoringMatrix,
} from '../monitoringMatrix'

type CollectionTarget = Schema<'CollectionTargetView'>
export type TeamMonitoringCell = Schema<'TeamMonitoringCellView'>
export type TeamMonitoringCellWrite = Schema<'TeamMonitoringCellWrite'>
export type TeamMonitoringBrand = Schema<'TeamMonitoringBrandView'>

/** 页面固定文案。 */
export const TEAM_MONITORING_TEXT = {
  frequencyMixed: '当前各模型频率不一致，保存后统一为所选频率',
  frequencyMixedReadonly: '当前各模型频率不一致，此处显示占多数的频率',
  subjectMissing: '未找到该品牌的监控配置',
  discardTitle: '放弃未保存的修改？',
  discardDescription: '当前配置有未保存的修改，离开后这些修改将会丢失。',
  conflict: '配置已被他人修改，已加载最新配置',
  minSelection: '至少选择 1 个模型',
} as const

/** 目录中没有的模型（已下线）：只有默认配置里出现的模式视为支持，整行不可用，只能取消。 */
function orphanRow(cell: TeamMonitoringCell): MatrixRow {
  const blank = (mode: AnswerMode) => ({
    mode,
    supported: false,
    enabled: false,
    frequency: DEFAULT_FREQUENCY,
    available: false,
    targetKey: null,
  })
  const identity = rowIdentity(cell)
  return {
    ...identity,
    inCatalog: false,
    ...(identity.channel === 'app' ? { appDeep: appDeepOf(null, false) } : {}),
    fixedFrequency: null,
    unavailableReason: null,
    label: resolveModelName(cell.engine, cell.displayName),
    provider: cell.provider,
    captureMode: '',
    country: '',
    locale: '',
    available: false,
    cells: { fast: blank('fast'), deep: blank('deep') },
  }
}

/**
 * 目录 × 团队默认单元格 → 与品牌弹窗相同结构的矩阵（targetKey 恒为 null）：只取可参与每日监控的目录项，
 * 同一引擎的 API 和 App 分行显示；默认配置里有、目录里已没有的模型保留为不可用。
 * Provider 与目录不一致或目录不支持该模式的单元格忽略并告警（与品牌矩阵一致）；安卓单元格忽略。
 */
export function buildDefaultMatrix(
  catalog: readonly CollectionTarget[],
  cells: readonly TeamMonitoringCell[] | null | undefined,
): MonitoringMatrix {
  const rows = catalogRows(catalog)
  for (const cell of cells ?? []) {
    if (!isAnswerMode(cell.answerMode) || isAndroidTarget(cell)) continue
    const { rowKey } = rowIdentity(cell)
    let row = rows.get(rowKey)
    if (!row) {
      row = orphanRow(cell)
      rows.set(rowKey, row)
    }
    if (row.provider !== cell.provider) {
      console.warn(
        `团队默认配置：引擎 ${cell.engine} 的 Provider ${cell.provider} 与目录不一致，已忽略`,
      )
      continue
    }
    // App 的深度思考是同一个单元格的属性：落在 cells.fast，深度记在 appDeep 上。
    const target = row.cells[storedCellMode(row, cell.answerMode)]
    if (!row.inCatalog && (row.channel !== 'app' || target.mode === 'fast')) target.supported = true
    else if (!target.supported) {
      console.warn(`团队默认配置：${cell.engine} 不再支持回答模式 ${cell.answerMode}，已忽略`)
      continue
    }
    target.enabled = true
    target.frequency = row.fixedFrequency ?? cell.frequency ?? DEFAULT_FREQUENCY
    markStoredAppDeep(row, cell.answerMode, true)
  }
  return orderedRows(rows)
}

/**
 * 矩阵 → 团队默认配置写入单元格：只发 provider / engine / answerMode / frequency（地区由后端按品牌取）；
 * 手机 App 每个平台一个单元格，开启深度思考时 answerMode 为 deep。
 */
export function toDefaultCells(matrix: MonitoringMatrix): TeamMonitoringCellWrite[] {
  return enabledCells(matrix).map(({ row, cell }) => ({
    provider: row.provider,
    engine: row.engine,
    answerMode: cellAnswerMode(row, cell),
    frequency: cell.frequency,
  }))
}

/** 品牌监控配置：owner / admin / member 可写，viewer 只读（与品牌目标保存相同）。 */
export function canEditBrandTargets(role: string | null | undefined): boolean {
  return role !== 'viewer'
}

/**
 * 配置对象（每个品牌单独配置，没有团队默认配置选项）。没有 siteId 为 none（页面随后选定默认品牌）；
 * 品牌列表未加载时为 pending；不在本团队品牌列表中（已停用、不属本团队）为 missing。
 */
export type SubjectResolution =
  | { kind: 'none' }
  | { kind: 'brand'; siteId: string; brand: TeamMonitoringBrand }
  | { kind: 'pending'; siteId: string }
  | { kind: 'missing'; siteId: string }

/** 路由查询参数中的 siteId（数组取第一个；空串视为没有）。 */
export function querySiteId(value: unknown): string {
  const first = Array.isArray(value) ? value[0] : value
  return typeof first === 'string' ? first.trim() : ''
}

/** 配置对象来自查询参数 siteId，只在团队监控配置的品牌列表中按 siteId 查找。 */
export function resolveSubject(
  siteId: unknown,
  brands: readonly TeamMonitoringBrand[] | null | undefined,
): SubjectResolution {
  const id = querySiteId(siteId)
  if (!id) return { kind: 'none' }
  if (!brands) return { kind: 'pending', siteId: id }
  const brand = brands.find((item) => item.siteId === id)
  return brand ? { kind: 'brand', siteId: id, brand } : { kind: 'missing', siteId: id }
}

/** 没有指定品牌时默认打开的品牌：顶栏当前品牌在本团队监控品牌列表中时取它，否则取第一个；没有品牌为 null。 */
export function defaultBrandId(
  brands: readonly TeamMonitoringBrand[],
  currentId: string | null | undefined,
): string | null {
  if (currentId && brands.some((item) => item.siteId === currentId)) return currentId
  return brands[0]?.siteId ?? null
}

/** 配置对象选择器中品牌的状态标签：只标未开启监控，其余为空。 */
export function brandSubjectTag(brand: TeamMonitoringBrand): string {
  return brand.monitoringStarted ? '' : '未开启监控'
}
