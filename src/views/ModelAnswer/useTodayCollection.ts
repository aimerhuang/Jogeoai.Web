// 回答记录页状态条的「今日采集结论」：读 collection-coverage（各平台当前周期的完成度），在任务透视报告空闲时给出一个结论。
// 只在任务透视报告空闲时请求（由 observe 驱动，不单独轮询）：首次空闲、从活跃转为空闲时立即请求，
// 持续空闲时至多每 5 分钟复查一次（跨过当地零点后自然回到正常）；点击状态条的刷新按钮时立即复查（recheck）。
// 品牌或团队变化时取消在途请求并清空。未请求或请求失败时结论为 null：状态条保留实时三项，不默认判定为完成。
import { onScopeDispose, shallowRef, watch } from 'vue'
import { collectionApi, type CollectionCoverage } from '@/api/collection'

type CoverageCounts = CollectionCoverage['platforms'][number]['counts']

/** 持续空闲时复查 collection-coverage 的最短间隔。 */
export const TODAY_COLLECTION_RECHECK_MS = 5 * 60_000

/** 整轮跳过、部分未采、一条都不够三种积分不足，后端统一为这一个原因码。 */
const CREDIT_REASON = 'NOT_COLLECTED_CREDIT'

/** 未采到的原因文案；未知码与空值一律显示「未采到」，不显示原码。 */
const MISSING_REASON_LABELS: Readonly<Record<string, string>> = {
  NOT_COLLECTED_CITATIONS: '未获取到足够的引用来源',
  NOT_COLLECTED_CAPACITY: '采集能力不足',
  NOT_COLLECTED_BINDING: '该平台暂不可用',
  NOT_COLLECTED_PLATFORM: '该平台暂不可用',
  PLATFORM_UNAVAILABLE: '该平台暂不可用',
  NOT_COLLECTED_FAILED: '多次尝试未成功',
}
export function missingReasonLabel(reasonCode: string | null | undefined): string {
  return MISSING_REASON_LABELS[reasonCode ?? ''] ?? '未采到'
}

export interface MissingReason {
  label: string
  count: number
}
/** 悬停说明最多逐条列出的原因数，其余合并为「其他」。 */
const MAX_MISSING_REASONS = 3

/**
 * 状态条在没有活跃任务时显示的结论，按判定顺序：
 * paused 监控已暂停 → credit 积分不足 → not_started 监控未开启 → no_platforms 暂无可采集的平台 → missing 有缺失（count 为失败 + 未生成）
 * → waiting 只剩未到采集时间的组合 → done 应采全部已采。
 */
export type CoverageConclusion =
  | { kind: 'paused' }
  | { kind: 'credit' }
  | { kind: 'not_started' }
  | { kind: 'no_platforms' }
  | { kind: 'missing'; count: number; reasons: MissingReason[] }
  | { kind: 'waiting' }
  | { kind: 'done' }

export type CoverageConclusionKind = CoverageConclusion['kind']

function toCount(value: number | string | undefined): number {
  const n = Number(value ?? 0)
  return Number.isFinite(n) && n > 0 ? n : 0
}

/** 全部平台的计数按项相加。 */
function sumCounts(view: CollectionCoverage): Record<keyof CoverageCounts, number> {
  const total = {
    expected: 0,
    succeeded: 0,
    inProgress: 0,
    failed: 0,
    notGenerated: 0,
    notYetScheduled: 0,
  }
  for (const { counts } of view.platforms)
    for (const key of Object.keys(total) as (keyof CoverageCounts)[])
      total[key] += toCount(counts[key])
  return total
}

/** 按原因文案合并缺失清单，条数从多到少；超出上限或清单没有给出原因的部分归入「其他」。 */
function missingReasons(view: CollectionCoverage, count: number): MissingReason[] {
  const byLabel = new Map<string, number>()
  for (const platform of view.platforms)
    for (const { reasonCode } of platform.missing) {
      const label = missingReasonLabel(reasonCode)
      byLabel.set(label, (byLabel.get(label) ?? 0) + 1)
    }
  const reasons = [...byLabel]
    .map(([label, value]) => ({ label, count: value }))
    .sort((a, b) => b.count - a.count)
    .slice(0, MAX_MISSING_REASONS)
  const rest = count - reasons.reduce((sum, reason) => sum + reason.count, 0)
  if (reasons.length && rest > 0) reasons.push({ label: '其他', count: rest })
  return reasons
}

/** 「今日有 N 项未采到」的悬停说明。 */
export function missingHint(reasons: readonly MissingReason[]): string {
  const detail = reasons.map(({ label, count }) => `${label} ${count} 项`).join('、')
  return `${detail && `${detail}。`}未采到的不扣积分，下一轮会继续采集。`
}

/**
 * 由 collection-coverage 得出状态条结论；未请求或请求失败（null）时返回 null。
 * 进行中的组合尚未结束（其余都已采）时也返回 null：交给实时三项展示，不判定为完成。
 */
export function coverageConclusion(
  view: CollectionCoverage | null | undefined,
): CoverageConclusion | null {
  if (!view) return null
  if (view.state === 'paused') return { kind: 'paused' }
  if (
    view.platforms.some((platform) =>
      platform.missing.some((item) => item.reasonCode === CREDIT_REASON),
    )
  )
    return { kind: 'credit' }
  const total = sumCounts(view)
  if (total.expected === 0)
    return { kind: view.state === 'not_started' ? 'not_started' : 'no_platforms' }
  const missing = total.failed + total.notGenerated
  if (missing > 0)
    return { kind: 'missing', count: missing, reasons: missingReasons(view, missing) }
  if (total.notYetScheduled > 0) return { kind: 'waiting' }
  if (total.inProgress > 0) return null
  return { kind: 'done' }
}

export type CoverageFetcher = (siteId: string, signal: AbortSignal) => Promise<CollectionCoverage>

export interface TodayCollectionDeps {
  /** 页面作用域（团队:品牌）；空串表示未选品牌，不请求。 */
  contextKey: () => string
  siteId: () => string
  api?: CoverageFetcher
  now?: () => number
}

const defaultFetcher: CoverageFetcher = (siteId, signal) => collectionApi.coverage(siteId, signal)

export function useTodayCollection(deps: TodayCollectionDeps) {
  const api = deps.api ?? defaultFetcher
  const now = deps.now ?? Date.now

  /** 今日采集结论；未请求、请求失败或尚未有结论时为 null。 */
  const conclusion = shallowRef<CoverageConclusion | null>(null)

  let generation = 0
  let controller: AbortController | undefined
  /** 最近一次请求发出时刻（含失败，用于节流）；切换品牌后为 null。 */
  let checkedAt: number | null = null
  /** 上一份任务透视结果是否有活跃任务；活跃转空闲时立即复查。 */
  let wasActive = false
  let disposed = false

  async function check() {
    const siteId = deps.siteId()
    if (disposed || !deps.contextKey() || !siteId) return
    controller?.abort()
    const id = ++generation
    const current = new AbortController()
    controller = current
    checkedAt = now()
    try {
      const view = await api(siteId, current.signal)
      if (disposed || id !== generation || current.signal.aborted) return
      conclusion.value = coverageConclusion(view)
    } catch {
      if (disposed || id !== generation || current.signal.aborted) return
      conclusion.value = null
    } finally {
      if (controller === current) controller = undefined
    }
  }

  /** 每份任务透视结果到达时调用：空闲时按需复查采集完成度，活跃时只记下状态。 */
  function observe(active: boolean) {
    const transitioned = wasActive
    wasActive = active
    if (active || controller) return
    if (checkedAt === null || transitioned || now() - checkedAt >= TODAY_COLLECTION_RECHECK_MS)
      void check()
  }

  /** 立即复查（刷新按钮）：不受空闲节流限制。 */
  function recheck() {
    void check()
  }

  function reset() {
    generation++
    controller?.abort()
    controller = undefined
    checkedAt = null
    wasActive = false
    conclusion.value = null
  }

  watch(deps.contextKey, reset)

  onScopeDispose(() => {
    disposed = true
    reset()
  })

  return { conclusion, observe, recheck }
}
