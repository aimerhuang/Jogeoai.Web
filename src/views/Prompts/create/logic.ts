// 「新增监测问题」弹窗的纯函数：文本规范化（与后端 ManagementStore 保持一致）、批量导入解析、
// 品牌词预判、候选归组、已选清单去重与提交体构建、额度与预估提示。

import type { Schema } from '@/types'
import { MODEL_GROUPS, MODEL_GROUP_LABEL, modelGroupOf, type ModelGroup } from '@/utils/modelGroup'
import { ANSWER_MODES, buildMonitoringMatrix, isAndroidTarget } from '@/views/Team/Brands/logic'
import type { MonitoringEstimate, ScopeTarget } from './types'

export const KEYWORD_MAX = 20
export const GROUP_NAME_MAX = 100
export const PROMPT_MAX = 10000
export const IMPORT_MAX_ROWS = 200
export const TAG_MAX = 50
export const MONITORING_PROMPT_MAX = 200
export const CHECKS_PER_ROUND_MAX = 1000
export const AI_RECOMMEND_FALLBACK_GROUP = 'AI 推荐'

export type CreationMethod = 'ai' | 'keyword' | 'import'
export type CreationSource = 'ai_recommend' | 'keyword_expand' | 'batch_import'
export type BrandedStatus = 'branded' | 'unbranded'
export type ImportFormat = 'line' | 'pair'

export const METHOD_SOURCE: Record<CreationMethod, CreationSource> = {
  ai: 'ai_recommend',
  keyword: 'keyword_expand',
  import: 'batch_import',
}

/** 与后端 NormalizePromptContent / NormalizeGroupKey 一致：NFKC、去首尾空白、空白折叠为单个空格、小写。 */
export function normalizeText(value: string) {
  return value.normalize('NFKC').trim().split(/\s+/u).filter(Boolean).join(' ').toLowerCase()
}

/** 与后端 ContentKey 一致的提问去重键。 */
export function contentKey(content: string, locale: string) {
  return `${normalizeText(content)}|${locale.toLowerCase()}`
}

/** 与后端 prompt_groups.normalized_name 一致的分组键。 */
export function groupKey(name: string) {
  return normalizeText(name)
}

/** 分组名：修剪后截断到 100 字（「每行一句提问」以提问句作分组名时可能超长）。 */
export function groupNameFrom(value: string) {
  return value.trim().slice(0, GROUP_NAME_MAX).trim()
}

/** 品牌已有提问的去重键集合：按每条提问自己的 locale 计算（与后端 FindDuplicate 一致，不同语言的同文提问不算重复）。 */
export function existingKeySet(prompts: readonly { content: string; locale: string }[]) {
  return new Set(prompts.map((prompt) => contentKey(prompt.content, prompt.locale)))
}

/**
 * 发给推荐 / 核心词拓展的排除问题：去空白、按规范化文本去重（保留最后一次出现）、跳过超长项，
 * 再从末尾保留不超过 maxCount 条且总字数不超过 maxChars（越靠后越新：已展示 > 已选 > 已有）。
 * brand-research 要求 ≤300 条、总字数 ≤60000、每条非空且 ≤10000，并只使用末尾 100 条、≤1000 字的项。
 */
export function capExclusions(
  items: readonly string[],
  limits: { maxCount?: number; maxChars?: number; maxItem?: number } = {},
) {
  const { maxCount = 300, maxChars = 60000, maxItem = 1000 } = limits
  const latest = new Map<string, string>()
  for (const raw of items) {
    const value = raw.trim()
    if (!value || value.length > maxItem) continue
    const key = normalizeText(value)
    latest.delete(key)
    latest.set(key, value)
  }
  const kept: string[] = []
  let chars = 0
  for (const value of [...latest.values()].reverse()) {
    if (kept.length >= maxCount || chars + value.length > maxChars) break
    kept.push(value)
    chars += value.length
  }
  return kept.reverse()
}

/** 与后端 KeywordExpansionRules.NormalizeKeyword 一致：NFKC、空白折叠为单个空格、去首尾空白。 */
export function normalizeKeyword(value: string) {
  return value.normalize('NFKC').replace(/\s+/gu, ' ').trim()
}

export type ImportErrorCode =
  'EMPTY_GROUP' | 'GROUP_TOO_LONG' | 'MISSING_PROMPT' | 'PROMPT_TOO_LONG' | 'TOO_MANY_ROWS'

export interface ImportRowDraft {
  /** 提问句所在的原文行号（从 1 开始）。 */
  line: number
  content: string
  groupName: string
}

export interface ImportParseResult {
  rows: ImportRowDraft[]
  errors: { line: number; code: ImportErrorCode }[]
}

export const IMPORT_ERROR_TEXT: Record<ImportErrorCode, string> = {
  EMPTY_GROUP: '分组为空',
  GROUP_TOO_LONG: `分组名超过 ${GROUP_NAME_MAX} 字`,
  MISSING_PROMPT: '缺少提问句（两行一组时最后一个分组没有对应提问）',
  PROMPT_TOO_LONG: `提问超过 ${PROMPT_MAX} 字`,
  TOO_MANY_ROWS: `单次最多导入 ${IMPORT_MAX_ROWS} 条`,
}

/**
 * 解析粘贴文本。空行忽略、首尾空白去掉。
 * line：每行一句提问，分组默认等于提问句；pair：奇数个非空行为分组，紧随其后的非空行为提问句。
 */
export function parseImportText(text: string, format: ImportFormat): ImportParseResult {
  const lines = text
    .split(/\r?\n/)
    .map((raw, index) => ({ line: index + 1, value: raw.trim() }))
    .filter((item) => item.value)
  const rows: ImportRowDraft[] = []
  const errors: ImportParseResult['errors'] = []
  const push = (line: number, content: string, groupName: string) => {
    if (content.length > PROMPT_MAX) errors.push({ line, code: 'PROMPT_TOO_LONG' })
    else rows.push({ line, content, groupName })
  }
  if (format === 'line') {
    for (const item of lines) push(item.line, item.value, groupNameFrom(item.value))
  } else {
    for (let i = 0; i < lines.length; i += 2) {
      const group = lines[i]!
      const prompt = lines[i + 1]
      if (!prompt) {
        errors.push({ line: group.line, code: 'MISSING_PROMPT' })
        break
      }
      // 两行一组的分组名由用户显式给出：超长时标出分组行号，不静默截断（PRD R3.3.6）。
      if (group.value.length > GROUP_NAME_MAX)
        errors.push({ line: group.line, code: 'GROUP_TOO_LONG' })
      else push(prompt.line, prompt.value, group.value)
    }
  }
  if (rows.length > IMPORT_MAX_ROWS) {
    errors.push({ line: rows[IMPORT_MAX_ROWS]!.line, code: 'TOO_MANY_ROWS' })
    rows.length = IMPORT_MAX_ROWS
  }
  return { rows, errors }
}

/**
 * 品牌词预判，规则同后端 ClassifyBrand：含非 ASCII 的词直接包含匹配，ASCII 词要求两侧不是字母或数字。
 * 只用于界面预览，创建时以服务端判定为准（除非用户手动修改）。
 */
export function detectBranded(content: string, terms: readonly string[]): BrandedStatus {
  const normalized = normalizeText(content)
  const matched = terms
    .map(normalizeText)
    .filter(Boolean)
    .some((term) => {
      // eslint-disable-next-line no-control-regex
      if (/[^\x00-\x7f]/.test(term)) return normalized.includes(term)
      const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
      return new RegExp(`(?<![\\p{L}\\p{N}])${escaped}(?![\\p{L}\\p{N}])`, 'u').test(normalized)
    })
  return matched ? 'branded' : 'unbranded'
}

/** 品牌名与别名，作为品牌词预判和核心词建议的来源。 */
export function brandTerms(
  brand: { name: string; aliases?: readonly string[] } | null | undefined,
) {
  if (!brand) return []
  return [brand.name, ...(brand.aliases ?? [])].map((term) => term.trim()).filter(Boolean)
}

/** AI 推荐候选的「监测方向」：场景 → 第一个标签 → 兜底名。 */
export function recommendationDirection(suggestion: {
  scenario?: string | null
  tags?: readonly string[] | null
}) {
  const direction =
    suggestion.scenario?.trim() || suggestion.tags?.find((tag) => tag.trim())?.trim()
  return groupNameFrom(direction || AI_RECOMMEND_FALLBACK_GROUP)
}

export function keywordError(value: string) {
  const keyword = normalizeKeyword(value)
  if (!keyword) return '请输入核心词'
  if (keyword.length > KEYWORD_MAX) return `核心词最多 ${KEYWORD_MAX} 字`
  return ''
}

export interface SelectedPrompt {
  /** 前端临时标识。 */
  key: string
  content: string
  groupName: string
  branded: BrandedStatus
  /** 用户手动改过类型时才把 brandedStatus 发给服务端。 */
  brandedManual: boolean
  source: CreationSource
}

let sequence = 0
export function selectedKey() {
  sequence += 1
  return `sel-${Date.now().toString(36)}-${sequence}`
}

export type SelectedIssue =
  'EMPTY' | 'TOO_LONG' | 'DUPLICATE_IN_LIST' | 'DUPLICATE_EXISTING' | 'EMPTY_GROUP'

export const SELECTED_ISSUE_TEXT: Record<SelectedIssue, string> = {
  EMPTY: '提问不能为空',
  TOO_LONG: `提问超过 ${PROMPT_MAX} 字`,
  DUPLICATE_IN_LIST: '与清单中的其他提问重复',
  DUPLICATE_EXISTING: '品牌已有相同提问',
  EMPTY_GROUP: '分组不能为空',
}

/** 已选清单逐条校验；清单内重复只标记后出现的一条。 */
export function selectedIssues(
  items: readonly SelectedPrompt[],
  locale: string,
  existingKeys: ReadonlySet<string>,
): Map<string, SelectedIssue> {
  const issues = new Map<string, SelectedIssue>()
  const seen = new Set<string>()
  for (const item of items) {
    const content = item.content.trim()
    if (!content) issues.set(item.key, 'EMPTY')
    else if (content.length > PROMPT_MAX) issues.set(item.key, 'TOO_LONG')
    else if (!groupNameFrom(item.groupName)) issues.set(item.key, 'EMPTY_GROUP')
    else {
      const key = contentKey(content, locale)
      if (existingKeys.has(key)) issues.set(item.key, 'DUPLICATE_EXISTING')
      else if (seen.has(key)) issues.set(item.key, 'DUPLICATE_IN_LIST')
      seen.add(key)
    }
  }
  return issues
}

/** 加入候选时去掉与已选、已有提问重复的条目。 */
export function mergeSelected(
  current: readonly SelectedPrompt[],
  additions: readonly SelectedPrompt[],
  locale: string,
  existingKeys: ReadonlySet<string>,
) {
  const keys = new Set(current.map((item) => contentKey(item.content, locale)))
  const next = [...current]
  let skipped = 0
  for (const item of additions) {
    const key = contentKey(item.content, locale)
    if (keys.has(key) || existingKeys.has(key)) {
      skipped += 1
      continue
    }
    keys.add(key)
    next.push(item)
  }
  return { items: next, skipped }
}

export interface GroupRef {
  groupId: string
  name: string
}

export interface GroupPickerOption {
  name: string
  /** 品牌已有分组；false 表示本次清单里将新建的分组。 */
  existing: boolean
}

/**
 * 分组选择器的选项：品牌已有分组（含空分组）在前，本次清单里将新建的分组在后，按规范化分组名去重；
 * 关键词按包含过滤。关键词与任何选项都不同名时给出可新建的分组名。
 */
export function groupPickerOptions(
  groups: readonly GroupRef[],
  pendingNames: readonly string[],
  keyword: string,
) {
  const seen = new Set<string>()
  const options: GroupPickerOption[] = []
  const add = (name: string, existing: boolean) => {
    const key = groupKey(name)
    if (!key || seen.has(key)) return
    seen.add(key)
    options.push({ name, existing })
  }
  for (const group of groups) add(group.name, true)
  for (const name of pendingNames) add(groupNameFrom(name), false)
  const text = groupKey(keyword)
  return {
    options: text ? options.filter((option) => groupKey(option.name).includes(text)) : options,
    create: text && !seen.has(text) ? groupNameFrom(keyword) : null,
  }
}

/** 已选清单里用户指定（非默认）的分组名，供同批其他问题复用。 */
export function pendingGroupNames(items: readonly SelectedPrompt[]) {
  return items
    .filter((item) => item.groupName !== groupNameFrom(item.content))
    .map((item) => groupNameFrom(item.groupName))
}

/** 按分组聚合已选清单，并标出将新建的分组。 */
export function groupSelected(items: readonly SelectedPrompt[], groups: readonly GroupRef[]) {
  const existing = new Map(groups.map((group) => [groupKey(group.name), group]))
  const buckets = new Map<
    string,
    { name: string; groupId: string | null; items: SelectedPrompt[] }
  >()
  for (const item of items) {
    const name = groupNameFrom(item.groupName)
    const key = groupKey(name)
    let bucket = buckets.get(key)
    if (!bucket) {
      const match = existing.get(key)
      bucket = { name: match?.name ?? name, groupId: match?.groupId ?? null, items: [] }
      buckets.set(key, bucket)
    }
    bucket.items.push(item)
  }
  const list = [...buckets.values()]
  return { groups: list, newGroupCount: list.filter((group) => !group.groupId).length }
}

/** 导入预览的分组归属：按规范化分组名去重（同一批同名只建一次，与后端一致），列出将新建与归入已有的分组名。 */
export function importGroupSummary(
  rows: readonly { groupName: string }[],
  groups: readonly GroupRef[],
) {
  const existing = new Map(groups.map((group) => [groupKey(group.name), group.name]))
  const created = new Map<string, string>()
  const reused = new Map<string, string>()
  for (const row of rows) {
    const name = groupNameFrom(row.groupName)
    const key = groupKey(name)
    if (!key) continue
    const match = existing.get(key)
    if (match !== undefined) reused.set(key, match)
    else if (!created.has(key)) created.set(key, name)
  }
  return { created: [...created.values()], existing: [...reused.values()] }
}

export function brandedCounts(items: readonly SelectedPrompt[]) {
  const branded = items.filter((item) => item.branded === 'branded').length
  return { branded, unbranded: items.length - branded }
}

export interface ImportRowPayload {
  content: string
  locale: string
  tagIds?: string[]
  groupId?: string
  groupName?: string
  brandedStatus?: BrandedStatus
  source: CreationSource
}

/** 构建 import 请求行：命中已有分组发 groupId，否则发 groupName 由服务端在同一事务新建。 */
export function buildImportRows(
  items: readonly SelectedPrompt[],
  options: { locale: string; tagIds: readonly string[]; groups: readonly GroupRef[] },
): ImportRowPayload[] {
  const existing = new Map(options.groups.map((group) => [groupKey(group.name), group.groupId]))
  return items.map((item) => {
    const name = groupNameFrom(item.groupName)
    const groupId = existing.get(groupKey(name))
    const row: ImportRowPayload = {
      content: item.content.trim(),
      locale: options.locale,
      source: item.source,
    }
    if (options.tagIds.length) row.tagIds = [...options.tagIds]
    if (groupId) row.groupId = groupId
    else row.groupName = name
    if (item.brandedManual) row.brandedStatus = item.branded
    return row
  })
}

/** 套餐额度：maxPrompts 为空表示不限。 */
export function quotaState(
  enabledCount: number,
  maxPrompts: number | null | undefined,
  adding: number,
) {
  if (maxPrompts === null || maxPrompts === undefined)
    return { label: `额度 ${enabledCount}/不限`, over: 0 }
  return {
    label: `额度 ${enabledCount}/${maxPrompts}`,
    over: Math.max(0, enabledCount + adding - maxPrompts),
  }
}

export function formatCredits(value: number | string | null | undefined) {
  const number = Number(value ?? 0)
  return Number.isFinite(number) ? number.toFixed(1) : '0.0'
}

/**
 * 创建后立即采集这一轮的检测数、积分与缺口：等于预估中「本次新增」的每轮检测与积分
 * （新增提问 × 有效单元格 × 采样数，不看频率是否到期）；缺口按当前余额计算，只提示，不阻止创建。
 */
export function instantCollectionEstimate(estimate: MonitoringEstimate | null) {
  if (!estimate) return null
  const checks = Number(estimate.addedChecksPerRound) || 0
  const amount = Number(estimate.addedCreditsPerRound) || 0
  const available = Number(estimate.availableCredits) || 0
  return { checks, credits: amount, shortfall: Math.max(0, amount - available) }
}

export const BLOCKER_TEXT: Record<string, string> = {
  MONITORING_TOO_LARGE: `每个品牌最多监测 ${MONITORING_PROMPT_MAX} 个问题，每轮最多 ${CHECKS_PER_ROUND_MAX} 次检测`,
  PLAN_LIMIT_EXCEEDED: '超出套餐提问额度',
  MONITORING_TARGETS_REQUIRED: '请至少选择一个可用的 AI 平台',
}

export function blockerText(code: string) {
  return BLOCKER_TEXT[code] ?? code
}

/** 已有提问中出现最多的语言；并列时取先出现的；没有提问时返回 fallback。 */
export function dominantLocale(prompts: readonly { locale: string }[], fallback: string) {
  const counts = new Map<string, number>()
  for (const prompt of prompts) counts.set(prompt.locale, (counts.get(prompt.locale) ?? 0) + 1)
  let best = fallback
  let max = 0
  for (const [locale, count] of counts)
    if (count > max) {
      best = locale
      max = count
    }
  return best
}

/** 平台范围选择器的模式标签：同一模型两种模式都启用时才区分。 */
export const SCOPE_MODE_TAGS = { fast: '快速', deep: '深度' } as const

/** 勾选一个平台：只加入该项（去重），不联动其他目标。 */
export function selectScopeTarget(selected: readonly string[], key: string): string[] {
  return [...new Set([...selected, key])]
}

/** 平台范围项的名称：手机 App 加后缀「 App」，网页端加后缀「 网页」。 */
export function scopeTargetLabel(target: ScopeTarget): string {
  const name =
    target.channel === 'app'
      ? `${target.displayName} App`
      : target.channel === 'web'
        ? `${target.displayName} 网页`
        : target.displayName
  return target.modeTag ? `${name}（${target.modeTag}）` : name
}

/** 平台范围分组：国内大模型在前、国外大模型在后，组内保持传入顺序；空组不返回。 */
export function groupScopeTargets(
  targets: readonly ScopeTarget[],
): { group: ModelGroup; label: string; targets: ScopeTarget[] }[] {
  return MODEL_GROUPS.map((group) => ({
    group,
    label: MODEL_GROUP_LABEL[group],
    targets: targets.filter((target) => target.group === group),
  })).filter((section) => section.targets.length > 0)
}

/**
 * 站点目标 → 平台范围选择项：与品牌监控弹窗共用「模型 × 回答模式」矩阵，只列品牌已启用、
 * 可参与每日监控且有 targetKey 的单元格（安卓目标忽略）；每项带国内 / 国外分组，界面按组列出。
 * 同一模型同时启用快速 / 深度时各占一项并带模式标签，选择值仍是 targetKey。
 */
export function scopeTargetsFrom(items: readonly Schema<'CollectionTargetView'>[]): ScopeTarget[] {
  const enabled = items.filter(
    (item) =>
      item.enabled && item.targetKey && item.monitoringEligible === true && !isAndroidTarget(item),
  )
  const matrix = buildMonitoringMatrix(enabled, { configVersion: 0, items: enabled })
  return matrix.flatMap((row) => {
    const modes = ANSWER_MODES.filter(
      (mode) => row.cells[mode].enabled && row.cells[mode].targetKey,
    )
    return modes.map((mode) => ({
      targetKey: row.cells[mode].targetKey!,
      displayName: row.label,
      engine: row.engine,
      rowKey: row.rowKey,
      channel: row.channel,
      group: modelGroupOf(row.engine, row.provider),
      availability: row.available ? 'available' : 'unavailable',
      mode,
      modeTag: modes.length > 1 ? SCOPE_MODE_TAGS[mode] : null,
    }))
  })
}
