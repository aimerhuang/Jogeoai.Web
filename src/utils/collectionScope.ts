/**
 * 报表一律按全渠道口径查询：前端只发送 collectionScope=all，不再提供按渠道或设备筛选
 * （后端仍接受 app / api / web 与 device，前端不再使用）。
 */
export type CollectionScope = 'all'

/** 快照 meta 里的口径：只认 all；其他取值（旧前端签发的快照）不回传。 */
export function collectionScope(value: unknown): CollectionScope | undefined {
  return value === 'all' ? value : undefined
}

/**
 * 旧链接遗留的渠道 / 设备参数（collectionScope 非 all、device，以及调用方指定的其他旧键）：
 * 有则返回去掉这些键后的 query，供页面初始化时 router.replace；没有返回 null。
 * collectionScope=all 是报表下钻的合法口径，保留。
 */
export function withoutLegacyScope<T extends Record<string, unknown>>(
  query: T,
  extraKeys: readonly string[] = [],
): Partial<T> | null {
  const drop = Object.keys(query).filter(
    (key) =>
      key === 'device' ||
      (key === 'collectionScope' && query[key] !== 'all') ||
      extraKeys.includes(key),
  )
  if (!drop.length) return null
  const next: Partial<T> = { ...query }
  for (const key of drop) delete next[key]
  return next
}

/** 首次查询默认启用全渠道；从快照继续翻页或下钻时沿用快照签发时的口径。 */
export function reportParams<
  T extends { snapshotToken?: string; collectionScope?: CollectionScope },
>(params: T) {
  return params.snapshotToken || params.collectionScope
    ? params
    : { ...params, collectionScope: 'all' as const }
}
