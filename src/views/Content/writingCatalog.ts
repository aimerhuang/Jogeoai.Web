// 文章写作模板目录（策略、篇幅、风格）的中文文案与篇幅区间。旧向导删除后由详情页「文章信息」反查展示；
// 文章创作页的策略、篇幅、风格由服务端按优化目标自动补齐，前端不再提供选择。
import type { ContentLanguage } from './shared'

export type Strategy =
  'answer_guide' | 'product_selection' | 'pain_comparison' | 'reference_structure'
export type LengthProfile = 'short' | 'medium' | 'long'
export type WritingStyle = 'professional' | 'plain_explainer' | 'purchase_decision'

export const STRATEGY_CHOICES: { value: Strategy; label: string; description: string }[] = [
  {
    value: 'answer_guide',
    label: '问题解答指南',
    description: '直接回答问题，再给出适用条件、判断维度与常见问题，适合信息与方法类提问',
  },
  {
    value: 'product_selection',
    label: '产品选型指南',
    description:
      '围绕所选问题，结合品牌介绍、产品型号与参考文章，按选型标准、分档比较和问答组织内容；缺失资料明确待核对',
  },
  {
    value: 'pain_comparison',
    label: '痛点驱动的方案比较',
    description: '从痛点出发建立评价维度，给出有依据的方案对比与场景建议，适合存在权衡的提问',
  },
  {
    value: 'reference_structure',
    label: '参考范文结构提取',
    description: '借鉴仿写源文章的章节组织与论证方式，围绕当前提问原创写作，需至少 1 篇可读范文',
  },
]

export const LENGTH_CHOICES: { value: LengthProfile; label: string }[] = [
  { value: 'short', label: '短篇' },
  { value: 'medium', label: '中篇' },
  { value: 'long', label: '长篇' },
]

export const STYLE_CHOICES: { value: WritingStyle; label: string; description: string }[] = [
  { value: 'professional', label: '客观专业', description: '中立严谨，适合行业读者' },
  { value: 'plain_explainer', label: '通俗科普', description: '少术语，循序解释概念' },
  { value: 'purchase_decision', label: '采购决策', description: '围绕选型标准与采购考量' },
]

const LENGTH_RANGES: Record<ContentLanguage, Record<LengthProfile, string>> = {
  'zh-CN': { short: '800–1200 字', medium: '1500–2200 字', long: '2500–3500 字' },
  'en-US': { short: '600–900 words', medium: '1000–1400 words', long: '1600–2200 words' },
}

/** 篇幅区间（沿用 09-29 PRD §5.5：中文按可见字符，英文按词）；中文中篇选型指南为 2000–3000 字。 */
export function lengthRangeLabel(
  profile: LengthProfile,
  language: ContentLanguage,
  strategy?: string | null,
): string {
  if (strategy === 'product_selection' && language === 'zh-CN' && profile === 'medium')
    return '2000–3000 字'
  return LENGTH_RANGES[language][profile]
}
