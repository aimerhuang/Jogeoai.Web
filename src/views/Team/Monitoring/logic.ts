import type { TeamMonitoringBrand } from '@/api/team'

export type { TeamMonitoringBrand }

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
