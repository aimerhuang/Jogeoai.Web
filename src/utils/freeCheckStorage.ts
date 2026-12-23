const LAST_KEY = 'jogeo:free-check:last'
const HISTORY_KEY = 'jogeo:free-check:history'
const MAX_HISTORY = 5
const TOKEN_PATTERN = /^[0-9a-f]{64}$/

export interface FreeCheckMeta {
  brandName?: string
  category?: string
  competitorName?: string
}

export interface LastFreeCheck extends FreeCheckMeta {
  token: string
  createdAt: string
}

function normalizeMeta(meta?: FreeCheckMeta): FreeCheckMeta {
  if (!meta) return {}
  const result: FreeCheckMeta = {}
  if (typeof meta.brandName === 'string' && meta.brandName.trim()) {
    result.brandName = meta.brandName.trim()
  }
  if (typeof meta.category === 'string' && meta.category.trim()) {
    result.category = meta.category.trim()
  }
  if (typeof meta.competitorName === 'string' && meta.competitorName.trim()) {
    result.competitorName = meta.competitorName.trim()
  }
  return result
}

function parseEntry(raw: unknown): LastFreeCheck | null {
  if (!raw || typeof raw !== 'object') return null
  const item = raw as Record<string, unknown>
  if (
    typeof item.token !== 'string' ||
    !TOKEN_PATTERN.test(item.token) ||
    typeof item.createdAt !== 'string' ||
    !Number.isFinite(Date.parse(item.createdAt))
  ) {
    return null
  }
  return {
    token: item.token,
    createdAt: item.createdAt,
    ...normalizeMeta({
      brandName: typeof item.brandName === 'string' ? item.brandName : undefined,
      category: typeof item.category === 'string' ? item.category : undefined,
      competitorName: typeof item.competitorName === 'string' ? item.competitorName : undefined,
    }),
  }
}

export function lastFreeCheck(): LastFreeCheck | null {
  try {
    return parseEntry(JSON.parse(localStorage.getItem(LAST_KEY) ?? 'null'))
  } catch {
    return null
  }
}

export function recentFreeChecks(): LastFreeCheck[] {
  try {
    const parsed = JSON.parse(localStorage.getItem(HISTORY_KEY) ?? 'null')
    const list = Array.isArray(parsed)
      ? parsed.map(parseEntry).filter((item): item is LastFreeCheck => item !== null)
      : []
    if (list.length) return list.slice(0, MAX_HISTORY)
    const last = lastFreeCheck()
    return last ? [last] : []
  } catch {
    return []
  }
}

export function rememberFreeCheck(token: string, meta?: FreeCheckMeta) {
  if (!TOKEN_PATTERN.test(token)) return
  try {
    const cleanMeta = normalizeMeta(meta)
    const history = recentFreeChecks()
    const existing = history.find((item) => item.token === token)
    const last = lastFreeCheck()
    const base = existing ?? (last?.token === token ? last : undefined)
    const entry: LastFreeCheck = {
      token,
      createdAt: base?.createdAt ?? new Date().toISOString(),
      ...normalizeMeta(base),
      ...cleanMeta,
    }
    localStorage.setItem(LAST_KEY, JSON.stringify(entry))
    const nextHistory = [entry, ...history.filter((item) => item.token !== token)].slice(
      0,
      MAX_HISTORY,
    )
    localStorage.setItem(HISTORY_KEY, JSON.stringify(nextHistory))
  } catch {
    /* 浏览器禁用存储时仍可凭报告链接回看。 */
  }
}

export function clearLastFreeCheck(token: string) {
  try {
    if (lastFreeCheck()?.token === token) localStorage.removeItem(LAST_KEY)
    const nextHistory = recentFreeChecks().filter((item) => item.token !== token)
    if (nextHistory.length) localStorage.setItem(HISTORY_KEY, JSON.stringify(nextHistory))
    else localStorage.removeItem(HISTORY_KEY)
  } catch {
    /* 隐私模式可能拒绝访问存储。 */
  }
}
