import type { Schema } from '@/types'

export interface StepMeta {
  label: string
  title: string
  description: string
}

export const STEPS: StepMeta[] = [
  { label: '创建团队', title: '创建你的团队', description: '给品牌和团队一个共同的工作空间。' },
  {
    label: '创建品牌',
    title: '添加你的第一个品牌',
    description: '填写品牌名称、简介和网址，可用智能识别补全；没有官网也可以创建。',
  },
  {
    label: '选择提问',
    title: '选择监控提问',
    description: '挑选你想持续监测的提问，平台会追踪它们在各大模型中的提及率与排名。',
  },
  {
    label: '选择竞品',
    title: '选择关注的竞品',
    description: '了解你的品牌与竞品在 AI 回答中的表现。',
  },
  {
    label: '完成',
    title: '开启品牌监控之旅',
    description: '每一次提问，都是让品牌被看见的新机会。',
  },
]

export const PROMPT_LIMIT = 5
export const COMPETITOR_LIMIT = 10

/** 引导可选竞品数：取套餐「每品牌竞品上限」与引导上限 10 的较小值；套餐未加载或不限时为 10。 */
export function competitorLimit(planMax: number | string | null | undefined): number {
  if (planMax === null || planMax === undefined || planMax === '') return COMPETITOR_LIMIT
  const value = Number(planMax)
  return Number.isFinite(value)
    ? Math.max(0, Math.min(COMPETITOR_LIMIT, Math.floor(value)))
    : COMPETITOR_LIMIT
}

/** 超出可选竞品数时的提示：受套餐限制时带套餐名，便于用户理解为何少于 10 个。 */
export function competitorLimitMessage(limit: number, planName?: string | null): string {
  return limit < COMPETITOR_LIMIT && planName
    ? `当前套餐「${planName}」每个品牌最多 ${limit} 个竞品`
    : `最多选择 ${limit} 个竞品`
}

/** 按旧工程规则从引导摘要推导恢复到哪一步。 */
export function resumeStep(
  summary: Pick<
    Schema<'OnboardingSummaryView'>,
    'teamConfigured' | 'brand' | 'progress' | 'required'
  >,
  selectedCount: number,
): 1 | 2 | 3 | 4 | 5 {
  if (!summary.teamConfigured) return 1
  if (!summary.brand) return 2
  if (summary.progress?.completed || !summary.required) return 5
  if (summary.progress?.draft?.currentStep === 'select_competitors' && selectedCount > 0) return 4
  return 3
}

export function canContinue(
  step: number,
  input: {
    ready: boolean
    teamName: string
    brandName: string
    brandDescription: string
    website: string
    selectedCount: number
  },
): boolean {
  if (!input.ready) return false
  switch (step) {
    case 1:
      return !!input.teamName.trim()
    case 2:
      return (
        !!input.brandName.trim() &&
        input.brandName.trim().length <= 200 &&
        !!input.brandDescription.trim() &&
        input.brandDescription.trim().length <= 2000
      )
    case 3:
      return input.selectedCount > 0 && input.selectedCount <= PROMPT_LIMIT
    default:
      return true
  }
}
