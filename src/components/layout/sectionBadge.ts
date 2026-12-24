/** 二级侧栏的角标：品牌数、成员数、未处理告警数。 */
export type SectionBadge = 'brands' | 'members' | 'alerts'

/** 读屏文字，放在数字前面。 */
export const SECTION_BADGE_LABELS: Readonly<Record<SectionBadge, string>> = {
  brands: '品牌数',
  members: '成员数',
  alerts: '未处理告警',
}

/** 告警需要处理，用警示色；其他数量用主色。 */
export function badgeToneClass(alert: boolean): string {
  return alert ? 'bg-rose-50 text-rose-700' : 'bg-primary-soft text-primary'
}
