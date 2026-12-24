import { monitoringApi } from '@/api/answer'
import type { CitationWindow } from '@/utils/window'
import { collectionApi } from '@/api/collection'
import { promptGroupsApi } from '@/api/promptGroups'
import { promptsApi } from '@/api/prompts'
import { tagsApi } from '@/api/tags'
import { modelGroupOf, type ModelGroup } from '@/utils/modelGroup'
import { resolveModelName } from '@/utils/modelName'

/** 分析筛选下拉的选项；count 只在接口提供计数时填写（如分组内提问数）。 */
export interface Option {
  value: string
  label: string
  count?: number
  /** 模型选项的国内 / 国外分组（loadEngineOptions 填写）；其他选项不带。 */
  group?: ModelGroup
}

/** 传给筛选条的选项状态：加载中或失败时禁用对应下拉（概览与洞察共用）。 */
export interface OptionSource {
  data: Option[] | undefined
  loading: boolean
  error: string
}

/**
 * 分析筛选（概览、洞察）与回答记录模型下拉的大模型，按平台去重，顺序：品牌已启用平台 → 已停用平台 →
 * 目录中其余国外模型。停用不删除平台配置，历史回答仍需按这些模型查看；国外模型按目录固定列出，
 * 即使品牌从未勾选或当前不可用（如额度耗尽）。
 * 报表窗口内已有观测的模型即使后来停用，也保留入口。
 */
export async function loadEngineOptions(
  siteId: string,
  signal: AbortSignal,
  window?: Pick<CitationWindow, 'from' | 'to' | 'timeZone'>,
): Promise<Option[]> {
  const [targets, catalog, models] = await Promise.all([
    collectionApi.targets(siteId, signal),
    collectionApi.catalog(signal),
    monitoringApi.models(
      siteId,
      { from: window?.from, to: window?.to, timeZone: window?.timeZone },
      signal,
    ),
  ])
  const ordered = [
    ...targets.platforms.filter((item) => item.enabled),
    // 从未保存过的平台（频率为空）不算已停用，不在这里列出。
    ...targets.platforms.filter((item) => !item.enabled && item.frequency !== null),
    ...catalog.filter((item) => item.group === 'international'),
    ...models.filter((model) => Number(model.rangeChecks) > 0),
  ]
  const seen = new Map<string, Option>()
  for (const item of ordered)
    if (!seen.has(item.platformKey))
      seen.set(item.platformKey, {
        value: item.platformKey,
        label: resolveModelName(item.platformKey, item.displayName),
        group: 'group' in item ? item.group : modelGroupOf(item.platformKey),
      })
  return [...seen.values()]
}

/** 提问分组；count 为分组内未归档提问数（PromptGroupView.promptCount）。 */
export async function loadPromptGroupOptions(
  siteId: string,
  signal: AbortSignal,
): Promise<Option[]> {
  const options: Option[] = []
  let cursor: string | undefined
  do {
    const page = await promptGroupsApi.list(siteId, { limit: 100, cursor }, signal)
    options.push(
      ...page.items.map((item) => ({
        value: item.groupId,
        label: item.name,
        count: Number(item.promptCount),
      })),
    )
    cursor = page.nextCursor ?? undefined
  } while (cursor)
  return options
}

/** 未归档的提问标签；分析筛选按标签名称匹配。 */
export async function loadTagOptions(siteId: string, signal: AbortSignal): Promise<Option[]> {
  const options: Option[] = []
  let cursor: string | undefined
  do {
    const page = await tagsApi.list(siteId, { limit: 100, cursor }, signal)
    options.push(
      ...page.items
        .filter((item) => item.status !== 'archived')
        .map((item) => ({ value: item.name, label: item.name })),
    )
    cursor = page.nextCursor ?? undefined
  } while (cursor)
  return options
}

/** 未归档提问（含已停用：停用前的回答仍在分析范围内），停用项在名称后标注。 */
export async function loadPromptOptions(siteId: string, signal: AbortSignal): Promise<Option[]> {
  const options: Option[] = []
  let cursor: string | undefined
  do {
    const page = await promptsApi.list(siteId, { limit: 100, cursor }, signal)
    options.push(
      ...page.items.map((item) => ({
        value: item.promptId,
        label: item.enabled ? item.content : `${item.content}（已停用）`,
      })),
    )
    cursor = page.nextCursor ?? undefined
  } while (cursor)
  return options
}

/** 把所选分组展开为去重后的 promptId 列表（逐组翻页）。 */
export async function resolveGroupPromptIds(
  siteId: string,
  groupIds: string[],
  signal: AbortSignal,
): Promise<string[]> {
  const ids: string[] = []
  for (const groupId of groupIds) {
    let cursor: string | undefined
    do {
      const page = await promptGroupsApi.listPrompts(
        siteId,
        groupId,
        { limit: 100, cursor },
        signal,
      )
      ids.push(...page.items.map((item) => item.promptId))
      cursor = page.nextCursor ?? undefined
    } while (cursor)
  }
  return [...new Set(ids)]
}
