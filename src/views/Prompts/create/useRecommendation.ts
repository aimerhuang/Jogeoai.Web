import { onBeforeUnmount, ref } from 'vue'
import { onboardingApi } from '@/api/onboarding'
import { ApiError, errorMessage } from '@/utils/request'
import { capExclusions } from './logic'
import type { Brand, Schema } from '@/types'

const PHASES: Record<string, string> = {
  collecting: '正在读取品牌资料，了解品牌业务…',
  profiling: '正在分析行业、产品和客户场景…',
  generating: '正在生成监测方向和候选问题…',
  reviewing: '正在审核业务相关性和重复问题…',
}
const POLL_MS = 2000
const MAX_POLLS = 240
const QUEUED_NOTICE_AFTER = 15
const ACTIVE_CODE = 'RESEARCH_ALREADY_ACTIVE'
const DAILY_LIMIT_CODE = 'RESEARCH_DAILY_LIMIT'
const RESUMED_PREFIX = '继续该品牌未完成的推荐任务：'

/** 409 RESEARCH_ALREADY_ACTIVE 的 `error.details.jobId`（该品牌进行中的任务）；其他错误返回 null。 */
function activeJobId(failure: unknown): string | null {
  if (!(failure instanceof ApiError) || failure.code !== ACTIVE_CODE) return null
  const id = failure.details.jobId
  return typeof id === 'string' && id ? id : null
}

/** 每日次数用完时重试没有意义，不加「可重试」。 */
function failureNotice(failure: unknown) {
  const message = errorMessage(failure)
  return failure instanceof ApiError && failure.code === DAILY_LIMIT_CODE
    ? message
    : `${message} 可重试。`
}

export type RecommendationState = 'idle' | 'working' | 'done' | 'failed' | 'needs_input'

/**
 * 每个品牌最近一次完成的推荐任务。下次推荐（含「换一批」和重新打开弹窗）以 reuseJobId 复用其业务画像，
 * 跳过约 10 秒的画像提取；业务描述、官网、语言等变化时由服务端判定画像失效并重新提取。
 */
const lastDoneJob = new Map<string, string>()

/**
 * 「AI 推荐」：复用 brand-research 任务（不扣积分，由 Worker 处理）。与引导不同，每次都用新的 refreshKey，
 * 避免命中引导任务的固定幂等键；不写引导草稿；结果条数不足 10 条也可使用。
 */
export function useRecommendation(options: {
  brand: () => Brand | null
  excluded: () => string[]
  /** 弹窗当前语言；推荐问题使用该语言。 */
  locale: () => string
}) {
  const state = ref<RecommendationState>('idle')
  const notice = ref('')
  const prompts = ref<Schema<'SuggestedPrompt'>[]>([])
  const jobId = ref<string | null>(null)
  let controller: AbortController | undefined
  let timer: ReturnType<typeof setTimeout> | undefined
  let version = 0
  let businessDescription: string | null = null

  /** 停止本地轮询；cancelJob 时同时取消进行中的服务端任务，返回值在取消请求结束（成功或失败）后完成。 */
  function stop(cancelJob = false): Promise<void> {
    version++
    clearTimeout(timer)
    controller?.abort()
    const brand = options.brand()
    if (!cancelJob || !brand || !jobId.value || state.value !== 'working') return Promise.resolve()
    return onboardingApi.cancelResearch(brand.siteId, jobId.value).then(
      () => undefined,
      () => undefined,
    )
  }

  async function start(changes: { businessDescription?: string } = {}) {
    const brand = options.brand()
    if (!brand) return
    const cancelled = stop(true)
    const expected = version
    if (changes.businessDescription !== undefined)
      businessDescription = changes.businessDescription.trim() || null
    controller = new AbortController()
    state.value = 'working'
    notice.value = '正在提交推荐任务…'
    // 每个品牌同时只能有一个进行中的任务：等上一个任务取消完成再提交，否则新任务会被 409 拒绝。
    await cancelled
    if (expected !== version) return
    const shown = prompts.value.map((item) => item.prompt)
    const submit = (reuseJobId: string | null) =>
      onboardingApi.research(
        brand.siteId,
        {
          website: brand.primaryDomain ? `https://${brand.primaryDomain}` : null,
          businessDescription: businessDescription ?? brand.description?.trim() ?? null,
          brandName: brand.name,
          maxPrompts: 10,
          maxCompetitors: 10,
          market: brand.defaultCountry || 'CN',
          language: options.locale() || brand.defaultLocale || 'zh-CN',
          // 后端要求 ≤300 条、总字数 ≤60000、每条非空；保留最新的（已展示、已选）以免「换一批」重复。
          excludedQuestions: capExclusions([...options.excluded(), ...shown]),
          refreshKey: crypto.randomUUID(),
          reuseJobId,
          // 弹窗只跑一轮生成与审核，通过几条就展示几条，「换一批」再补。
          singleRound: true,
        },
        controller!.signal,
      )
    try {
      const reuse = lastDoneJob.get(brand.siteId) ?? null
      const submitWithFallback = async () => {
        try {
          return await submit(reuse)
        } catch (failure) {
          // 复用的任务已不存在（如被清理）：放弃复用，重新提取画像。
          if (!reuse || !(failure instanceof ApiError) || failure.status !== 404) throw failure
          lastDoneJob.delete(brand.siteId)
          if (expected !== version) return null
          return await submit(null)
        }
      }
      let id: string
      let resumed = false
      try {
        const job = await submitWithFallback()
        if (!job) return
        id = job.jobId
      } catch (failure) {
        // 该品牌已有进行中的任务（如刷新页面前没有结束的推荐）：接管它，继续轮询，用户也可以取消它。
        const active = activeJobId(failure)
        if (!active) throw failure
        id = active
        resumed = true
      }
      if (expected !== version) return
      jobId.value = id
      if (resumed) notice.value = `${RESUMED_PREFIX}正在查询进度…`
      await poll(brand.siteId, id, expected, 0, resumed)
    } catch (failure) {
      if (expected !== version) return
      state.value = 'failed'
      notice.value = failureNotice(failure)
    }
  }

  async function poll(
    siteId: string,
    id: string,
    expected: number,
    attempt: number,
    resumed = false,
  ) {
    if (expected !== version) return
    controller = new AbortController()
    try {
      const result = await onboardingApi.researchStatus(siteId, id, controller.signal)
      if (expected !== version) return
      if (result.status === 'Done') {
        lastDoneJob.set(siteId, id)
        // 接管的任务不是按当前排除清单生成的，所以同时去掉已展示和已排除的问题。
        const seen = new Set<string>([
          ...prompts.value.map((item) => item.prompt),
          ...options.excluded(),
        ])
        prompts.value = [
          ...prompts.value,
          ...(result.suggestion?.prompts ?? [])
            .map((item) => ({ ...item, prompt: item.prompt.trim() }))
            .filter(
              (item) =>
                item.prompt &&
                item.prompt.length <= 10000 &&
                !seen.has(item.prompt) &&
                seen.add(item.prompt),
            ),
        ]
        state.value = 'done'
        notice.value = prompts.value.length
          ? ''
          : '本次没有生成新的候选问题，可换一批或补充业务信息后重试。'
        return
      }
      if (result.status === 'Failed' || result.status === 'Cancelled') {
        state.value = result.errorCode === 'RESEARCH_NEEDS_INPUT' ? 'needs_input' : 'failed'
        notice.value = result.errorMessage || '推荐未完成，可重试或补充主营业务。'
        return
      }
      if (attempt >= MAX_POLLS) {
        state.value = 'failed'
        notice.value = '推荐耗时较长，请稍后重试。'
        return
      }
      const progress =
        result.status === 'Pending'
          ? attempt >= QUEUED_NOTICE_AFTER
            ? '推荐服务排队中，可以先用其他方式添加，或取消后稍后再试。'
            : '正在等待推荐任务…'
          : PHASES[result.research?.phase ?? 'collecting'] || PHASES.collecting!
      notice.value = resumed ? RESUMED_PREFIX + progress : progress
      timer = setTimeout(() => void poll(siteId, id, expected, attempt + 1, resumed), POLL_MS)
    } catch (failure) {
      if (expected !== version) return
      state.value = 'failed'
      notice.value = failureNotice(failure)
    }
  }

  function cancel() {
    void stop(true)
    state.value = prompts.value.length ? 'done' : 'idle'
    notice.value = ''
  }
  function reset() {
    void stop(true)
    prompts.value = []
    jobId.value = null
    businessDescription = null
    state.value = 'idle'
    notice.value = ''
  }
  onBeforeUnmount(() => void stop(true))

  return { state, notice, prompts, start, cancel, reset }
}
