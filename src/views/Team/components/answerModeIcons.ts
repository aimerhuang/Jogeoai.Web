import { Brain, Zap } from 'lucide-vue-next'

/** 回答模式图标与颜色（矩阵弹窗、团队默认配置卡、品牌摘要共用）。 */
export const MODE_ICONS = { fast: Zap, deep: Brain } as const
export const MODE_ICON_CLASS = { fast: 'text-amber-500', deep: 'text-primary' } as const
