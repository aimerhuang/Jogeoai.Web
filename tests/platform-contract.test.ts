import { beforeEach, describe, expect, it, vi } from 'vitest'
import { monitoringApi } from '@/api/answer'
import { collectionApi } from '@/api/collection'
import { promptsApi } from '@/api/prompts'
import { reputationApi } from '@/api/reputation'
import { sourcesApi } from '@/api/sources'
import { teamApi } from '@/api/team'
import { analyticsApi } from '@/api/visibility'
import request from '@/utils/request'

vi.mock('@/utils/request', () => ({
  default: { get: vi.fn(), post: vi.fn(), put: vi.fn(), patch: vi.fn(), delete: vi.fn() },
}))
const http = vi.mocked(request)

const platform = (platformKey: string, group: 'domestic' | 'global') => ({
  platformKey,
  group,
  displayName: platformKey,
})
const wire = { platforms: [platform('doubao', 'domestic'), platform('chatgpt', 'global')] }
const groups = [
  ['doubao', 'domestic'],
  ['chatgpt', 'international'],
]
const read = (platforms: readonly { platformKey: string; group: string }[]) =>
  platforms.map((item) => [item.platformKey, item.group])

describe('平台级接口适配', () => {
  beforeEach(() => vi.resetAllMocks())

  it('分组 global 换算为 international，顺序与其他字段不变，不修改原响应', async () => {
    http.get.mockResolvedValue({ ...wire, configVersion: 3, generatedAt: 't' })
    http.put.mockResolvedValue({ ...wire, configVersion: 4, instantCollection: { checkCount: 1 } })
    http.post.mockResolvedValue({ ...wire, weeklyCredits: 20 })
    expect(read(await collectionApi.catalog())).toEqual(groups)
    const targets = await collectionApi.targets('site')
    expect(read(targets.platforms)).toEqual(groups)
    expect(targets.configVersion).toBe(3)
    expect(read((await collectionApi.coverage('site')).platforms)).toEqual(groups)
    const body = {
      expectedVersion: 3,
      platforms: [{ platformKey: 'chatgpt', enabled: true, frequency: 'daily' as const }],
    }
    const saved = await collectionApi.updateTargets('site', body)
    expect(http.put).toHaveBeenCalledWith('/sites/site/targets', body)
    expect(read(saved.platforms)).toEqual(groups)
    expect(saved.instantCollection).toEqual({ checkCount: 1 })
    const estimate = await collectionApi.estimateTargets('site', { platforms: body.platforms })
    expect(read(estimate.platforms)).toEqual(groups)
    expect(estimate.weeklyCredits).toBe(20)
    expect(wire.platforms.map((item) => item.group)).toEqual(['domestic', 'global'])
  })

  it('提问写入与预估使用 platformKeys', async () => {
    const rows = [{ content: '好用的管道机器人' }] as never
    await promptsApi.createBatch('site', {
      rows,
      idempotencyKey: 'batch-key',
      platformKeys: ['doubao'],
    })
    expect(http.post.mock.calls[0]!.slice(0, 2)).toEqual([
      '/sites/site/prompts/batch',
      { rows, platformKeys: ['doubao'] },
    ])
    const estimate = { newPromptCount: 5, platformKeys: ['doubao'], domesticIneligibleCount: 2 }
    await promptsApi.estimate('site', estimate)
    expect(http.post.mock.calls[1]![1]).toEqual(estimate)
  })

  it('报表请求原样发送筛选，不再附带采集口径', async () => {
    const params = { from: 'a', to: 'b', engine: ['doubao'] }
    await analyticsApi.dashboard('site', params)
    await analyticsApi.promptMatrix('site', params)
    await monitoringApi.records('site', params)
    await monitoringApi.models('site', params)
    await reputationApi.summary('site', { ...params, view: 'range' })
    await teamApi.summary({ from: 'a', to: 'b' })
    await sourcesApi.list('site', { limit: 20 })
    await sourcesApi.ownedDomains('site')
    expect(http.get).toHaveBeenCalledTimes(8)
    for (const [url, options] of http.get.mock.calls)
      expect(options?.params ?? {}, url).not.toHaveProperty('collectionScope')
    expect(http.get.mock.calls[0]![1]?.params).toEqual(params)
  })
})
