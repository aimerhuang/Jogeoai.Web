import { cn } from '@/lib/utils'

/**
 * 标签的统一规格（docs/prd-visual-refresh-olive.md §4.7）：20px 高、12px 字、6px 圆角、无描边。
 * 五种色调：neutral 用于分类与一般属性；primary 表示选中或「我方」；good / warn / bad 只表达状态。
 * 分类标签一律用 neutral，靠文字（必要时加图标）区分，不各占一种颜色。
 */
export type TagTone = 'neutral' | 'primary' | 'good' | 'warn' | 'bad'

export const TAG_BASE =
  'inline-flex h-5 shrink-0 items-center gap-1 rounded-sm px-1.5 text-xs font-medium leading-none whitespace-nowrap'

export const TAG_TONE: Readonly<Record<TagTone, string>> = {
  neutral: 'bg-muted text-foreground/80',
  primary: 'bg-primary-soft text-primary',
  good: 'bg-emerald-50 text-emerald-700',
  warn: 'bg-amber-50 text-amber-800',
  bad: 'bg-rose-50 text-rose-700',
}

export function tagClass(tone: TagTone = 'neutral', extra?: string): string {
  return cn(TAG_BASE, TAG_TONE[tone], extra)
}

/** 监控配置、提问范围和回答记录共用的渠道标记。 */
export const APP_TAG = { label: 'App', title: 'App 渠道采集', className: tagClass() }

/** 网页端渠道标记（国内大模型网页版，由网页节点采集）：监控配置、提问范围和回答记录共用。 */
export const WEB_TAG = { label: '网页', title: '网页端采集', className: tagClass() }
