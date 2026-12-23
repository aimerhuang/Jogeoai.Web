import { effectScope } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { onboardingApi } from '@/api/onboarding'
import { ApiError } from '@/utils/request'
import type { Brand, Schema } from '@/types'
import { useRecommendation } from '@/views/Prompts/create/useRecommendation'

vi.mock('@/api/onboarding', () => ({
  onboardingApi: { research: vi.fn(), researchStatus: vi.fn(), cancelResearch: vi.fn() },
}))

const api = vi.mocked(onboardingApi)
const brand = { siteId: 'site-a', name: '品牌 A', primaryDomain: null } as unknown as Brand
type JobView = Schema<'BrandResearchJobView'>
type Accepted = Schema<'BrandResearchAccepted'>

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((res) => (resolve = res))
  return { promise, resolve }
}
const accepted = (jobId: string) => ({ jobId, status: 'Pending' }) as unknown as Accepted
const running = (jobId: string) =>
  ({ jobId, status: 'Running', research: { phase: 'generating' } }) as unknown as JobView
const done = (jobId: string, prompts: string[]) =>
  ({
    jobId,
    status: 'Done',
    suggestion: { prompts: prompts.map((prompt) => ({ prompt })), competitors: [] },
  }) as unknown as JobView
const flush = () => vi.advanceTimersByTimeAsync(0)

const scopes: ReturnType<typeof effectScope>[] = []
function setup(excluded: string[] = []) {
  const scope = effectScope()
  scopes.push(scope)
  return scope.run(() =>
    useRecommendation({ brand: () => brand, excluded: () => excluded, locale: () => 'zh-CN' }),
  )!
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  // 清掉上一个用例未消费的 mockResolvedValueOnce。
  api.research.mockReset()
  api.researchStatus.mockReset()
  api.cancelResearch.mockReset()
})
afterEach(() => {
  scopes.splice(0).forEach((scope) => scope.stop())
  vi.useRealTimers()
})

describe('useRecommendation', () => {
  it('waits for the previous job to be cancelled before submitting a new one', async () => {
    const recommendation = setup()
    api.research.mockResolvedValueOnce(accepted('job-1')).mockResolvedValueOnce(accepted('job-2'))
    api.researchStatus.mockResolvedValue(running('job-1'))
    void recommendation.start()
    await flush()
    expect(recommendation.state.value).toBe('working')
    expect(api.research).toHaveBeenCalledTimes(1)

    const cancelled = deferred<void>()
    api.cancelResearch.mockReturnValueOnce(cancelled.promise)
    const second = recommendation.start()
    await flush()
    expect(api.cancelResearch).toHaveBeenCalledWith('site-a', 'job-1')
    expect(api.research).toHaveBeenCalledTimes(1)

    cancelled.resolve()
    await second
    expect(api.research).toHaveBeenCalledTimes(2)
  })

  it('still submits when the cancel request fails', async () => {
    const recommendation = setup()
    api.research.mockResolvedValueOnce(accepted('job-1')).mockResolvedValueOnce(accepted('job-2'))
    api.researchStatus.mockResolvedValue(running('job-1'))
    void recommendation.start()
    await flush()
    api.cancelResearch.mockRejectedValueOnce(
      new ApiError('任务不存在。', 404, 'RESOURCE_NOT_FOUND'),
    )
    await recommendation.start()
    expect(api.research).toHaveBeenCalledTimes(2)
  })

  it('takes over the active job from a 409 RESEARCH_ALREADY_ACTIVE and can cancel it', async () => {
    const recommendation = setup(['已排除的问题'])
    api.research.mockRejectedValueOnce(
      new ApiError(
        '该品牌已有研究任务在进行中。',
        409,
        'RESEARCH_ALREADY_ACTIVE',
        {},
        { jobId: 'old-job' },
      ),
    )
    api.researchStatus.mockResolvedValueOnce(running('old-job'))
    await recommendation.start()
    expect(api.researchStatus).toHaveBeenCalledWith('site-a', 'old-job', expect.anything())
    expect(recommendation.state.value).toBe('working')
    expect(recommendation.notice.value).toContain('继续该品牌未完成的推荐任务')

    api.researchStatus.mockResolvedValueOnce(done('old-job', ['问题一', '已排除的问题']))
    await vi.advanceTimersByTimeAsync(2000)
    expect(recommendation.state.value).toBe('done')
    expect(recommendation.prompts.value.map((item) => item.prompt)).toEqual(['问题一'])
  })

  it('cancel() cancels a taken-over job', async () => {
    const recommendation = setup()
    api.research.mockRejectedValueOnce(
      new ApiError(
        '该品牌已有研究任务在进行中。',
        409,
        'RESEARCH_ALREADY_ACTIVE',
        {},
        { jobId: 'old-job' },
      ),
    )
    api.researchStatus.mockResolvedValueOnce(running('old-job'))
    api.cancelResearch.mockResolvedValueOnce(undefined)
    await recommendation.start()
    recommendation.cancel()
    expect(api.cancelResearch).toHaveBeenCalledWith('site-a', 'old-job')
    expect(recommendation.state.value).toBe('idle')
  })

  it('shows other 409s and the daily limit as failures', async () => {
    const recommendation = setup()
    api.research.mockRejectedValueOnce(
      new ApiError('该品牌已有研究任务在进行中。', 409, 'RESEARCH_ALREADY_ACTIVE'),
    )
    await recommendation.start()
    expect(recommendation.state.value).toBe('failed')
    expect(api.researchStatus).not.toHaveBeenCalled()

    api.research.mockRejectedValueOnce(
      new ApiError('今天的品牌研究次数已用完，请明天再试。', 429, 'RESEARCH_DAILY_LIMIT'),
    )
    await recommendation.start()
    expect(recommendation.state.value).toBe('failed')
    expect(recommendation.notice.value).toBe('今天的品牌研究次数已用完，请明天再试。')
  })
})
