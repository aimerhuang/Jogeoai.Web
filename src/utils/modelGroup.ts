/**
 * 国内 / 国外大模型的唯一判定。名单与后端 ModelCatalog.All 同序（国内 7 个、国外 6 个）；
 * 其他文件不得再按接入方自行判断。后端给租户侧模型接口加上分组字段后改为读接口。
 */
import { resolveModelName } from './modelName'

export type ModelGroup = 'domestic' | 'international'

export const MODEL_GROUPS: readonly ModelGroup[] = ['domestic', 'international']

export const MODEL_GROUP_LABEL: Readonly<Record<ModelGroup, string>> = {
  domestic: '国内大模型',
  international: '国外大模型',
}

export const DOMESTIC_ENGINES = [
  'doubao',
  'deepseek',
  'qwen',
  'zhipu_qingyan',
  'kimi',
  'tencent_yuanbao',
  'ernie',
] as const

export const INTERNATIONAL_ENGINES = [
  'chatgpt',
  'perplexity',
  'copilot',
  'gemini',
  'google-ai-mode',
  'google-ai-overview',
] as const

/** 分组简称：空间有限处（如模型筛选触发器里图标前的分组标记）使用。 */
export const MODEL_GROUP_SHORT_LABEL: Readonly<Record<ModelGroup, string>> = {
  domestic: '国内',
  international: '国外',
}

/** 国外大模型在目录中的接入方代码；只用于名单外模型的回落判定。 */
const INTERNATIONAL_PROVIDER = 'cloro'

/** 名单优先；名单外的按接入方判定，判定不了归国内。 */
export function modelGroupOf(
  engine: string | null | undefined,
  provider?: string | null,
): ModelGroup {
  const code = engine?.trim().toLowerCase() ?? ''
  if ((INTERNATIONAL_ENGINES as readonly string[]).includes(code)) return 'international'
  if ((DOMESTIC_ENGINES as readonly string[]).includes(code)) return 'domestic'
  return provider?.trim().toLowerCase() === INTERNATIONAL_PROVIDER ? 'international' : 'domestic'
}

/** 选项按组拆开，组内保持传入顺序；未带 group 的选项按名单判定。空组不返回。 */
export function groupOptions<T extends { value: string; group?: ModelGroup }>(
  options: readonly T[],
): { group: ModelGroup; label: string; options: T[] }[] {
  return MODEL_GROUPS.map((group) => ({
    group,
    label: MODEL_GROUP_LABEL[group],
    options: options.filter((option) => (option.group ?? modelGroupOf(option.value)) === group),
  })).filter((section) => section.options.length > 0)
}

/**
 * 模型筛选触发器文字：未选「全部模型」；恰好选中一整组显示组名；只选一个显示模型名；其余「N 个模型」。
 * selected 为空数组表示全部。
 */
export function modelFilterLabel<T extends { value: string; label: string; group?: ModelGroup }>(
  selected: readonly string[],
  options: readonly T[],
): string {
  const picked = options.filter((option) => selected.includes(option.value))
  const unknown = selected.filter((value) => !options.some((option) => option.value === value))
  const count = picked.length + unknown.length
  if (!count) return '全部模型'
  if (count === 1) return picked[0]?.label ?? unknown[0]!
  if (!unknown.length)
    for (const section of groupOptions(options))
      if (
        section.options.length === picked.length &&
        section.options.every((option) => selected.includes(option.value))
      )
        return section.label
  return `${count} 个模型`
}

/**
 * 模型控件的选项：品牌的模型选项，加上已选但不在其中的模型（如地址栏里的历史模型、已在全系统停用的模型），
 * 保证生效中的筛选总能看到并取消。选项尚未加载或读取失败时只有已选的模型。
 */
export function engineChoices(
  options: readonly { value: string; label: string; group?: ModelGroup }[] | undefined,
  selected: readonly string[],
): { value: string; label: string; group: ModelGroup }[] {
  const choices = (options ?? []).map((option) => ({
    value: option.value,
    label: option.label,
    group: option.group ?? modelGroupOf(option.value),
  }))
  for (const value of selected)
    if (!choices.some((choice) => choice.value === value))
      choices.push({ value, label: resolveModelName(value), group: modelGroupOf(value) })
  return choices
}

/** 整组勾选框的三态：组内全选、部分选中、未选。 */
export function groupCheckState(
  values: readonly string[],
  checked: readonly string[],
): boolean | 'indeterminate' {
  const count = values.filter((value) => checked.includes(value)).length
  if (!count) return false
  return count === values.length ? true : 'indeterminate'
}

/** 勾选或取消一批模型（整组或单个），保持去重。 */
export function toggleValues(
  checked: readonly string[],
  values: readonly string[],
  on: boolean,
): string[] {
  return on
    ? [...new Set([...checked, ...values])]
    : checked.filter((value) => !values.includes(value))
}

/** 勾选结果 → 筛选值：全部勾选等同不限模型（空数组），否则按选项顺序保留勾选项。 */
export function engineSelection(
  choices: readonly { value: string }[],
  checked: readonly string[],
): string[] {
  const picked = choices.filter((choice) => checked.includes(choice.value))
  return picked.length === choices.length ? [] : picked.map((choice) => choice.value)
}

const APP_PROVIDER = 'app_collector'
const APP_CAPTURE_MODE = 'app'
const WEB_PROVIDER = 'web_collector'

/**
 * 采集方式的对外名称（不暴露接入方代码与设备等采集手段）：App 采集为「App」，国内大模型网页端（web_collector）为「网页端」，
 * 官方接口（captureMode = api）为「官方接口」，其余（含旧桌面网页采集）为「其他」；两者都为空时返回空串。
 */
export function collectionMethodLabel(
  provider: string | null | undefined,
  captureMode: string | null | undefined,
): string {
  if (!provider && !captureMode) return ''
  if (provider === APP_PROVIDER || captureMode === APP_CAPTURE_MODE) return 'App'
  if (provider === WEB_PROVIDER) return '网页端'
  if (captureMode === 'api') return '官方接口'
  return '其他'
}
