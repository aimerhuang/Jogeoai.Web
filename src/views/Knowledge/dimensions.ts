// 品牌知识 6 个固定维度的唯一来源：键、中文名、图标、徽标配色、填写提示与排序。
// 键与顺序与后端 BrandKnowledgeDimension / BrandKnowledgeRules.Dimensions 一致；页面其他位置不得另写一份。
import type { Component } from 'vue'
import { BookOpen, Boxes, CircleHelp, Sparkles, Trophy, Users } from 'lucide-vue-next'
import type { BrandKnowledgeDimension } from '@/api/knowledgeItems'

export interface DimensionMeta {
  key: BrandKnowledgeDimension
  /** 中文名，用于徽标、筛选胶囊与下拉。 */
  label: string
  icon: Component
  /** 维度徽标样式。六个维度同为中性色，靠图标和名称区分（颜色只留给状态）。 */
  badgeClass: string
  /** 添加 / 编辑弹窗中下拉下方的填写提示（PRD §4.2）。 */
  hint: string
  /** 列表与筛选的固定顺序，从 0 开始。 */
  order: number
}

const NEUTRAL_BADGE = 'bg-muted text-foreground/80 ring-1 ring-border'

export const DIMENSIONS: readonly DimensionMeta[] = Object.freeze([
  {
    key: 'brand_intro',
    label: '品牌介绍',
    icon: BookOpen,
    badgeClass: NEUTRAL_BADGE,
    hint: '公司定位、成立背景、资质荣誉',
    order: 0,
  },
  {
    key: 'selling_point',
    label: '核心卖点',
    icon: Sparkles,
    badgeClass: NEUTRAL_BADGE,
    hint: '用户最该记住的 1 个卖点，一条写一个',
    order: 1,
  },
  {
    key: 'audience',
    label: '目标人群',
    icon: Users,
    badgeClass: NEUTRAL_BADGE,
    hint: '谁在用、什么场景用',
    order: 2,
  },
  {
    key: 'differentiator',
    label: '差异化优势',
    icon: Trophy,
    badgeClass: NEUTRAL_BADGE,
    hint: '与竞品相比的不同点，尽量给出可验证事实',
    order: 3,
  },
  {
    key: 'product_service',
    label: '产品/服务',
    icon: Boxes,
    badgeClass: NEUTRAL_BADGE,
    hint: '一个产品或服务一条，写清型号、参数、适用范围',
    order: 4,
  },
  {
    key: 'faq',
    label: '常见问题',
    icon: CircleHelp,
    badgeClass: NEUTRAL_BADGE,
    hint: '标题写问题，内容写回答',
    order: 5,
  },
])

export const DIMENSION_KEYS: readonly BrandKnowledgeDimension[] = DIMENSIONS.map((item) => item.key)

const BY_KEY = new Map<string, DimensionMeta>(DIMENSIONS.map((item) => [item.key, item]))

export function isDimension(value: unknown): value is BrandKnowledgeDimension {
  return typeof value === 'string' && BY_KEY.has(value)
}

/** 未知维度（更新的后端新增了维度）返回中性徽标，不让页面崩溃。 */
export function dimensionMeta(key: string | null | undefined): DimensionMeta {
  return (
    BY_KEY.get(key ?? '') ?? {
      key: (key ?? '') as BrandKnowledgeDimension,
      label: key || '—',
      icon: CircleHelp,
      badgeClass: NEUTRAL_BADGE,
      hint: '',
      order: DIMENSIONS.length,
    }
  )
}
