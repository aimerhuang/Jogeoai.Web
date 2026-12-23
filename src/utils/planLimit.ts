import { toast } from 'vue-sonner'
import { ApiError } from '@/utils/request'

export const PLAN_LIMIT_CODE = 'PLAN_LIMIT_EXCEEDED'
export const SUBSCRIPTION_PATH = '/subscription'

export type PlanLimitKind = 'brands' | 'members' | 'prompts' | 'competitors'

export interface PlanLimitDetails {
  planCode: string
  limit: PlanLimitKind
  limitValue: number | null
  currentValue: number | null
}

const LIMIT_LABELS: Record<PlanLimitKind, string> = {
  brands: '品牌',
  members: '成员',
  prompts: '监控提问',
  competitors: '竞品',
}

/** 中文量词：与后端提示一致（个品牌 / 位成员 / 条监控提问 / 个竞品）。 */
const LIMIT_UNITS: Record<PlanLimitKind, string> = {
  brands: '个',
  members: '位',
  prompts: '条',
  competitors: '个',
}

const PLAN_NAMES: Record<string, string> = {
  free_trial: '体验版',
  starter: '入门版',
  basic: '基础版',
  standard: '标准版',
  pro: '专业版',
}

function asCount(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null
  const number = Number(value)
  return Number.isFinite(number) ? number : null
}

/** 从 ApiError.details 解析 PLAN_LIMIT_EXCEEDED 的结构；不是限额错误时返回 null。 */
export function planLimitDetails(error: unknown): PlanLimitDetails | null {
  if (!(error instanceof ApiError) || error.code !== PLAN_LIMIT_CODE) return null
  const details = error.details
  const limit = details.limit
  if (typeof limit !== 'string' || !(limit in LIMIT_LABELS)) return null
  return {
    planCode: typeof details.planCode === 'string' ? details.planCode : '',
    limit: limit as PlanLimitKind,
    limitValue: asCount(details.limitValue),
    currentValue: asCount(details.currentValue),
  }
}

/** 套餐显示名：优先调用方传入的目录名，其次固定编码映射，最后原样编码。 */
export function planDisplayName(code: string, lookup?: (code: string) => string | undefined) {
  return lookup?.(code) || PLAN_NAMES[code] || code || '当前套餐'
}

/** 「当前套餐「X」最多 N 个Y（已有 M）」，量词随限制项变化；缺少数字时退化为后端 message。 */
export function planLimitMessage(
  error: unknown,
  lookup?: (code: string) => string | undefined,
): string | null {
  const details = planLimitDetails(error)
  if (!details) return null
  const plan = planDisplayName(details.planCode, lookup)
  const label = LIMIT_LABELS[details.limit]
  if (details.limitValue === null) return (error as ApiError).message
  const current = details.currentValue === null ? '' : `（已有 ${details.currentValue}）`
  return `当前套餐「${plan}」最多 ${details.limitValue} ${LIMIT_UNITS[details.limit]}${label}${current}`
}

export interface ShowPlanLimitOptions {
  /** 套餐编码 → 目录名；通常传 subscription store 的查找函数。 */
  lookup?: (code: string) => string | undefined
  /** 「升级套餐」动作；默认跳转 /subscription。 */
  navigate?: (path: string) => void
}

/**
 * 命中 PLAN_LIMIT_EXCEEDED 时弹出带「升级套餐」动作的提示并返回 true；
 * 其他错误返回 false，由调用方沿用原有错误处理。
 */
export function showPlanLimit(error: unknown, options: ShowPlanLimitOptions = {}): boolean {
  const message = planLimitMessage(error, options.lookup)
  if (!message) return false
  const navigate =
    options.navigate ??
    ((path: string) => {
      window.location.assign(path)
    })
  toast.error(message, {
    duration: 8000,
    action: { label: '升级套餐', onClick: () => navigate(SUBSCRIPTION_PATH) },
  })
  return true
}
