import type { DomesticEligibility, DomesticIneligibleReason } from '@/api/prompts'
import type { ModelGroup } from '@/utils/modelGroup'

/** 提问不采集国内平台的原因文案（提问页与监控配置页共用）。 */
export const DOMESTIC_REASON_LABELS: Readonly<Record<DomesticIneligibleReason, string>> = {
  EMPTY: '内容为空',
  TOO_LONG: '超过 200 字',
  MULTILINE: '含换行',
  CONTROL_CHARACTER: '含控制字符',
  CONTAINS_URL: '含网址',
  EXCLUDED_BY_OPERATOR: '已由平台运营设为不采集',
}

/** 原因码 → 文案；未知码不显示原码。 */
export function domesticReasonLabel(reasonCode: string | null | undefined): string {
  return DOMESTIC_REASON_LABELS[reasonCode as DomesticIneligibleReason] ?? '其他原因'
}

/** 国内平台可采集的提问长度上限（去首尾空白后的 UTF-16 码元数）。 */
export const DOMESTIC_PROMPT_MAX = 200

/**
 * 录入时的本地判断：提问能否采集国内平台，规则与顺序同后端 AppPromptRules.Evaluate（调整时两边同步）。
 * 去首尾空白后依次检查：为空 → 超长 → 换行 → 其他控制字符 → 网址；可以采集返回 null。
 * 只用于即时提示与预估条数，不阻止录入；保存后以服务端返回的 domesticEligibility 为准。
 */
export function domesticPromptIssue(
  content: string,
): Exclude<DomesticIneligibleReason, 'EXCLUDED_BY_OPERATOR'> | null {
  // 后端的 Trim 还会去掉 U+0085，JS 的 trim 不会。
  const text = content.replace(/^[\s\u0085]+|[\s\u0085]+$/g, '')
  if (!text) return 'EMPTY'
  if (text.length > DOMESTIC_PROMPT_MAX) return 'TOO_LONG'
  if (/[\r\n\u0085\u2028\u2029]/.test(text)) return 'MULTILINE'
  if (/\p{Cc}/u.test(text)) return 'CONTROL_CHARACTER'
  if (/https?:\/\/|(?<![a-z0-9])www\.[a-z0-9]/i.test(text)) return 'CONTAINS_URL'
  return null
}

/** 服务端判定的不采集原因；可以采集或没有返回判定时为 null。 */
export function domesticReason(eligibility: DomesticEligibility | null | undefined): string | null {
  if (!eligibility || eligibility.eligible) return null
  return eligibility.reasonCode ?? 'UNKNOWN'
}

/**
 * 编辑提问时的原因：人工排除不随内容变化；内容没有改动时用服务端判定，改动后按本地规则即时判断。
 */
export function editedDomesticReason(
  prompt: { content: string; domesticEligibility?: DomesticEligibility | null } | null,
  content: string,
): string | null {
  const saved = prompt?.domesticEligibility
  if (saved && (saved.reasonCode === 'EXCLUDED_BY_OPERATOR' || prompt.content === content.trim()))
    return domesticReason(saved)
  return domesticPromptIssue(content)
}

/**
 * 录入提示：所选平台没有国内平台时不提示；全是国内平台时说明这条提问完全不会采集。
 * 还没有选择平台（或平台未读取）时按一般情况提示。
 */
export function domesticNotice(
  reason: string | null,
  selected: readonly { group: ModelGroup }[],
): string {
  if (!reason) return ''
  const label = domesticReasonLabel(reason)
  if (!selected.length) return `国内平台不采集：${label}`
  const domestic = selected.filter((platform) => platform.group === 'domestic').length
  if (!domestic) return ''
  return domestic === selected.length
    ? `所选平台都不会采集这条提问：${label}`
    : `国内平台不采集：${label}`
}
