import { cn } from '@/lib/utils'

/** 筛选条按钮样式（概览与洞察共用）；激活态用 cn 合并以覆盖默认文字色。 */
export function filterChipClass(active = false): string {
  return cn(
    'inline-flex h-8 items-center gap-1.5 rounded-lg border bg-card px-2.5 text-xs text-foreground/80 transition-colors hover:bg-muted disabled:cursor-not-allowed disabled:opacity-60',
    active && 'border-primary/40 text-primary',
  )
}
