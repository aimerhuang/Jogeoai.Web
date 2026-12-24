/**
 * 旧链接遗留的采集渠道参数：报表与回答记录一律按平台合并，这些参数后端忽略，页面也不再识别。
 * 只用于客户页面；后台任务监控的 `provider`、`channel` 是现役筛选，不能套用。
 */
export const LEGACY_QUERY_KEYS = [
  'collectionScope',
  'provider',
  'captureMode',
  'channel',
  'device',
  'evidenceClass',
] as const

/**
 * 去掉旧链接里的渠道参数（以及调用方指定的其他旧键）：有则返回剩余的 query，供页面首次进入时
 * router.replace 改写地址；没有返回 null。其余筛选原样保留。
 */
export function withoutLegacyQuery<T extends Record<string, unknown>>(
  query: T,
  extraKeys: readonly string[] = [],
): Partial<T> | null {
  const legacy: readonly string[] = [...LEGACY_QUERY_KEYS, ...extraKeys]
  const drop = Object.keys(query).filter((key) => legacy.includes(key))
  if (!drop.length) return null
  const next: Partial<T> = { ...query }
  for (const key of drop) delete next[key]
  return next
}
