// 回答记录页状态条的「今日采集结论」：读 collection-coverage（API 渠道当天、App 渠道当前周期），在任务透视报告空闲时给出一个结论。
// 只在任务透视报告空闲时请求（由 observe 驱动，不单独轮询）：首次空闲、从活跃转为空闲时立即请求，
// 持续空闲时至多每 5 分钟复查一次（跨过当地零点后自然回到正常）；点击状态条的刷新按钮时立即复查（recheck）。
// 品牌或团队变化时取消在途请求并清空。未请求或请求失败时结论为 null：状态条保留实时三项，不默认判定为完成。
import { onScopeDispose, shallowRef, watch } from 'vue'
import { collectionApi } from '@/api/collection'
import type { Schema } from '@/types'

type CoverageView = Schema<'CollectionCoverageView'>
type CoverageCounts = Schema<'CollectionCoverageCounts'>

/** 持续空闲时复查 collection-coverage 的最短间隔。 */
export const TODAY_COLLECTION_RECHECK_MS = 5 * 60_000

const CREDIT_INSUFFICIENT = 'CREDIT_INSUFFICIENT'

/**
 * 状态条在没有活跃任务时显示的结论，按判定顺序：
 * credit 积分不足 → not_started 监控未开启 → no_models 暂无可采集的模型 → missing 有缺失（count 为失败 + 未生成）
 * → waiting 只剩未到采集时间的组合 → done 应采全部已采。
 */
export type CoverageConclusion =
  | { kind: 'credit' }
  | { kind: 'not_started' }
  | { kind: 'no_models' }
  | { kind: 'missing'; count: number }
  | { kind: 'waiting' }
  | { kind: 'done' }

export type CoverageConclusionKind = CoverageConclusion['kind']

/** 当天每日监控（默认 12:01，后台「系统设置」可改）主时隙因积分不足被整轮跳过（skipped + CREDIT_INSUFFICIENT）。 */
export function todayRunCreditInsufficient(view: CoverageView | null | undefined): boolean {
  const slot = view?.api?.slot
  return slot?.status === 'skipped' && slot.code === CREDIT_INSUFFICIENT
}

function toCount(value: number | string | undefined): number {
  const n = Number(value ?? 0)
  return Number.isFinite(n) && n > 0 ? n : 0
}

/** API 渠道与全部 App 平台的计数按项相加。 */
function sumCounts(view: CoverageView): Record<keyof CoverageCounts, number> {
  const all: CoverageCounts[] = []
  if (view.api) all.push(view.api.counts)
  for (const platform of view.app?.platforms ?? []) all.push(platform.counts)
  const total = {
    expected: 0,
    succeeded: 0,
    inProgress: 0,
    failed: 0,
    notGenerated: 0,
    notYetScheduled: 0,
  }
  for (const counts of all)
    for (const key of Object.keys(total) as (keyof CoverageCounts)[])
      total[key] += toCount(counts[key])
  return total
}

/**
 * 由 collection-coverage 得出状态条结论；未请求或请求失败（null）时返回 null。
 * 进行中的组合尚未结束（其余都已采）时也返回 null：交给实时三项展示，不判定为完成。
 */
export function coverageConclusion(
  view: CoverageView | null | undefined,
): CoverageConclusion | null {
  if (!view) return null
  const missingCredit =
    view.api?.missing.some((item) => item.reasonCode === CREDIT_INSUFFICIENT) ||
    (view.app?.platforms ?? []).some((platform) =>
      platform.missing.some((item) => item.reasonCode === CREDIT_INSUFFICIENT),
    )
  if (todayRunCreditInsufficient(view) || missingCredit) return { kind: 'credit' }
  if (view.api?.state === 'not_started' && !view.app?.platforms.length)
    return { kind: 'not_started' }
  const total = sumCounts(view)
  if (total.expected === 0) return { kind: 'no_models' }
  const missing = total.failed + total.notGenerated
  if (missing > 0) return { kind: 'missing', count: missing }
  if (total.notYetScheduled > 0) return { kind: 'waiting' }
  if (total.inProgress > 0) return null
  return { kind: 'done' }
}

export type CoverageFetcher = (siteId: string, signal: AbortSignal) => Promise<CoverageView>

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
