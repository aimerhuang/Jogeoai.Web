/** 对齐 FreeCheckRules 的三个字段、NFKC 规范化和 Unicode 码点计数。 */
export const fields = [
  {
    key: 'brandName',
    label: '品牌名称',
    placeholder: '输入你的企业或品牌名，例如：飞书',
    hint: '1–30 字，不支持网址和特殊符号',
  },
  {
    key: 'category',
    label: '核心品类词',
    placeholder: '客户搜什么词找你，例如：企业协同办公',
    hint: '尽量贴近客户真实提问的业务或产品词',
  },
  {
    key: 'competitorName',
    label: '竞品名称',
    placeholder: '输入一个同行或对标品牌，例如：钉钉',
    hint: '用于同组品类提问的提及次数对比',
  },
] as const

export type Field = (typeof fields)[number]['key']
export type CheckInput = Record<Field, string>
export type FieldErrors = Partial<Record<Field, string>>

export const MAX_FIELD_LENGTH = 30

export const EXAMPLE_CHECK_INPUT: Readonly<CheckInput> = {
  brandName: '飞书',
  category: '企业协同办公',
  competitorName: '钉钉',
}

export function normalizeFieldText(raw: string): string {
  return raw
    .normalize('NFKC')
    .replace(/\p{Zs}+/gu, ' ')
    .replace(/^ | $/gu, '')
}

export function fieldLength(raw: string): number {
  return Array.from(normalizeFieldText(raw)).length
}

function sameBrand(left: string, right: string) {
  // OrdinalIgnoreCase 逐码点比较，不展开 ß 为 SS，也不把土耳其语的无点 ı 视为 I。
  const a = Array.from(left)
  const b = Array.from(right)
  return (
    a.length === b.length &&
    a.every((char, i) => {
      const other = b[i]!
      return (
        char === other ||
        (char !== 'ı' && other !== 'ı' && char.toUpperCase() === other.toUpperCase())
      )
    })
  )
}

export function validateInput(raw: CheckInput) {
  const input = { ...raw }
  const errors: FieldErrors = {}
  for (const { key } of fields) {
    if (/\p{Cs}/u.test(raw[key])) {
      errors[key] = '输入含有无法识别的字符。'
      continue
    }
    const text = normalizeFieldText(raw[key])
    input[key] = text
    if (text.includes('://') || /www\./iu.test(text)) errors[key] = '名称中不能包含网址。'
    else if (/[^\p{L}\p{N} ·&+.'-]/u.test(text))
      errors[key] = "只允许文字、数字、空格和连接符号 · - & + . '。"
    else if (!text || Array.from(text).length > MAX_FIELD_LENGTH)
      errors[key] = '请输入 1 至 30 个字符。'
  }
  if (
    !errors.brandName &&
    !errors.competitorName &&
    sameBrand(input.brandName, input.competitorName)
  )
    errors.competitorName = '竞品名称须与品牌名称不同。'
  return { input, errors }
}

const unavailable: Readonly<Record<string, string>> = {
  FREE_CHECK_DISABLED: '免费体检暂未开放。',
  FREE_CHECK_SCHEMA_NOT_MIGRATED: '免费体检暂未开放。',
  FREE_CHECK_UNAVAILABLE: '当前没有可用于体检的平台。',
  FREE_CHECK_DAILY_LIMIT: '今天的免费体检名额已用完。',
  FREE_CHECK_IP_LIMIT: '当前来源今天的免费体检名额已用完。',
}

export function unavailableMessage(code?: string | null) {
  return code && isUnavailableCode(code) ? unavailable[code]! : '当前无法创建免费体检。'
}

export function isUnavailableCode(code: string) {
  return Object.hasOwn(unavailable, code)
}

export function isQuotaCode(code?: string | null) {
  return code === 'FREE_CHECK_DAILY_LIMIT' || code === 'FREE_CHECK_IP_LIMIT'
}
