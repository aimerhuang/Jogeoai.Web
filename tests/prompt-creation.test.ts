import { effectScope, nextTick, ref } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { collectionApi, type SitePlatform } from '@/api/collection'
import {
  promptsApi,
  type PromptImportResult,
  type PromptMonitoringEstimate,
  type PromptViewWithGroup,
} from '@/api/prompts'
import { ApiError } from '@/utils/request'
import { usePromptCreation } from '@/views/Prompts/create/usePromptCreation'
import { brandFixture } from './fixtures'

vi.mock('@/api/collection', () => ({
  collectionApi: { targets: vi.fn(), catalog: vi.fn() },
}))
vi.mock('@/api/prompts', () => ({
  promptsApi: { list: vi.fn(), estimate: vi.fn(), createBatch: vi.fn() },
}))
vi.mock('@/api/subscription', () => ({
  subscriptionApi: { current: vi.fn().mockRejectedValue(new Error('套餐未读取')) },
}))
vi.mock('@/composables/usePlanLimit', () => ({
  usePlanLimit: () => ({ notify: () => false, message: () => null }),
}))
const targets = vi.mocked(collectionApi.targets)
const catalog = vi.mocked(collectionApi.catalog)
const api = vi.mocked(promptsApi)

const platform = (
  platformKey: string,
  group: SitePlatform['group'],
  patch: Partial<SitePlatform> = {},
): SitePlatform => ({
  platformKey,
  displayName: platformKey,
  group,
  available: true,
  unavailableMessage: null,
  creditsPerAnswer: 10,
  enabled: true,
  frequency: 'daily',
  frequencyAnchor: null,
  checksPerPrompt: 1,
  ...patch,
})
const siteTargets = (platforms: SitePlatform[]) => ({
  configVersion: 1,
  followsTeamDefault: false,
  platforms,
})
const ALL = [
  platform('doubao', 'domestic'),
  platform('ernie', 'domestic', { available: false }),
  platform('qwen', 'domestic', { enabled: false }),
  platform('chatgpt', 'international'),
]

const scopes: ReturnType<typeof effectScope>[] = []
async function setup() {
  const onCreated = vi.fn()
  const scope = effectScope()
  scopes.push(scope)
  const creation = scope.run(() =>
    usePromptCreation({
      open: ref(true),
      brand: ref(brandFixture('site-a')),
      groups: ref([]),
      onCreated,
    }),
  )!
  await vi.advanceTimersByTimeAsync(0)
  const add = (...contents: string[]) =>
    creation.addPicks(contents.map((content) => ({ content, groupName: content, branded: false })))
  /** 等待防抖后的预估请求。 */
  const settle = async () => {
    await nextTick()
    await vi.advanceTimersByTimeAsync(300)
  }
  return { creation, onCreated, add, settle }
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  vi.clearAllMocks()
  targets.mockResolvedValue(siteTargets(ALL))
  catalog.mockResolvedValue(ALL)
  api.list.mockResolvedValue({ items: [] as PromptViewWithGroup[], nextCursor: null })
  api.estimate.mockResolvedValue({ blockers: [] } as unknown as PromptMonitoringEstimate)
})
afterEach(() => {
  scopes.splice(0).forEach((scope) => scope.stop())
  vi.useRealTimers()
})

describe('新增监测问题的平台范围与预估', () => {
  it('默认选中全部已启用平台（含暂不可用的），不含未启用的', async () => {
    const { creation } = await setup()
    expect(creation.platformKeys.value).toEqual(['doubao', 'ernie', 'chatgpt'])
  })

  it('5 条新提问中 2 条不能采国内：预估带 domesticIneligibleCount=2，改好后重新预估', async () => {
    const { creation, add, settle } = await setup()
    add('问题一', '问题二', '问题三', '跑'.repeat(201), '看看 https://a.com')
    await settle()
    expect(api.estimate.mock.lastCall?.[1]).toEqual({
      newPromptCount: 5,
      // 选中全部平台时省略范围，由服务端按「全部平台」计算。
      platformKeys: undefined,
      domesticIneligibleCount: 2,
    })
    // 条数不变，只改内容：不采国内的条数变化时重新预估。
    creation.selected.value = creation.selected.value.map((item) =>
      item.content.includes('https') ? { ...item, content: '看看这家怎么样' } : item,
    )
    await settle()
    expect(api.estimate).toHaveBeenCalledTimes(2)
    expect(api.estimate.mock.lastCall?.[1]).toMatchObject({
      newPromptCount: 5,
      domesticIneligibleCount: 1,
    })
    // 只提示，不阻止创建。
    expect(creation.canSubmit.value).toBe(true)
  })

  it('提交所选平台；平台已被停用时刷新列表并去掉失效的选择', async () => {
    const { creation, onCreated, add, settle } = await setup()
    add('问题一')
    creation.platformKeys.value = ['doubao', 'ernie']
    await settle()
    expect(api.estimate.mock.lastCall?.[1]).toMatchObject({ platformKeys: ['doubao', 'ernie'] })
    targets.mockResolvedValue(siteTargets(ALL.filter((item) => item.platformKey !== 'doubao')))
    api.createBatch.mockRejectedValueOnce(
      new ApiError('平台范围包含未启用的平台。', 400, 'PROMPT_TARGET_INVALID'),
    )
    await creation.submit()
    await settle()
    expect(creation.submitError.value).toContain('已刷新 AI 平台列表')
    expect(creation.platformKeys.value).toEqual(['ernie'])

    const instantCollection = { status: 'started' }
    api.createBatch.mockResolvedValueOnce({
      createdCount: 1,
      instantCollection,
    } as unknown as PromptImportResult)
    await creation.submit()
    expect(api.createBatch.mock.lastCall?.[1]).toMatchObject({ platformKeys: ['ernie'] })
    expect(onCreated).toHaveBeenCalledWith(1, instantCollection)
  })
})

describe('全系统停用的平台', () => {
  it('不列出也不提交：全选时省略范围，创建后仍是「全部平台」', async () => {
    targets.mockResolvedValue(
      siteTargets([...ALL, platform('gemini', 'international', { available: false })]),
    )
    const { creation, add, settle } = await setup()
    expect(creation.targets.value.map((item) => item.platformKey)).toEqual([
      'doubao',
      'ernie',
      'chatgpt',
    ])
    add('问题一')
    await settle()
    api.createBatch.mockResolvedValue({ createdCount: 1 } as unknown as PromptImportResult)
    await creation.submit()
    expect(api.createBatch.mock.lastCall?.[1].platformKeys).toBeUndefined()
  })

  it('目录读取失败时提示并阻止创建，不把范围当成全部', async () => {
    catalog.mockRejectedValue(new Error('目录未读取'))
    const { creation, add } = await setup()
    add('问题一')
    expect(creation.targetsError.value).toContain('读取 AI 平台失败')
    expect(creation.canSubmit.value).toBe(false)
  })
})

describe('提问创建夹具', () => {
  type Fixture = typeof import('./prompt-wizard-fixture.mjs')
  const context = () => ({ prompts: [] as unknown[], promptGroups: [] })
  async function fixture(env: Record<string, string> = {}): Promise<Fixture> {
    for (const [key, value] of Object.entries(env))
      vi.stubEnv(`PROMPT_WIZARD_FIXTURE_${key}`, value)
    vi.resetModules()
    return import('./prompt-wizard-fixture.mjs')
  }
  afterEach(() => vi.unstubAllEnvs())
  const estimatePath = '/sites/brand-a/prompt-monitoring/estimate'

  it('预估：国内按扣除后的条数、国外按全部条数计算，暂不可用的平台不计入', async () => {
    const { handlePromptWizard } = await fixture()
    const { body } = handlePromptWizard(
      'POST',
      estimatePath,
      {
        newPromptCount: 5,
        platformKeys: ['doubao', 'ernie', 'google-ai-overview'],
        domesticIneligibleCount: 2,
      },
      {},
      context(),
    )
    // 豆包 3 条 × 1 次 + Google AI Overview 5 条 × 2 次。
    expect(body).toMatchObject({
      addedChecksPerRound: 13,
      addedCreditsPerRound: 130,
      domesticIneligibleCount: 2,
    })
  })

  it('余额 500、需要 700：采 50 条，另有 20 条积分不足；旧字段返回 409', async () => {
    const { handlePromptWizard, promptView } = await fixture({ BALANCE: '500' })
    const store = context()
    const rows = Array.from({ length: 70 }, (_, index) => ({ content: `问题 ${index}` }))
    const create = (body: object, key: string) =>
      handlePromptWizard(
        'POST',
        '/sites/brand-a/prompts/batch',
        body,
        { 'idempotency-key': key },
        store,
      )
    expect(create({ rows, targetKeys: ['doubao'] }, 'legacy-key').body.error.code).toBe(
      'CONFIG_FORMAT_CHANGED',
    )
    const { body } = create({ rows, platformKeys: ['doubao'] }, 'batch-key')
    expect(body.instantCollection).toMatchObject({
      status: 'started',
      checkCount: 50,
      estimatedCredits: 500,
      skippedForCredits: 20,
      shortfall: 200,
    })
    expect(promptView(store.prompts[0])).toMatchObject({
      targetScope: 'custom',
      platformKeys: ['doubao'],
      domesticEligibility: { eligible: true, reasonCode: null },
    })
  })

  it('全系统停用：目录与提问范围不返回，监控配置排在末尾且不可用；省略范围存为全部平台', async () => {
    vi.stubEnv('TEAM_FIXTURE_SYSTEM_DISABLED', 'chatgpt')
    const { handlePromptWizard, promptView } = await fixture()
    const { handleTeam } = await import('./team-fixture.mjs')
    const get = (path: string) =>
      handleTeam('GET', path, new URL(`http://fixture${path}`), undefined)!.body.platforms
    const keys = (rows: { platformKey: string }[]) => rows.map((row) => row.platformKey)
    expect(keys(get('/collection-targets'))).not.toContain('chatgpt')
    expect(get('/sites/brand-a/targets').at(-1)).toMatchObject({
      platformKey: 'chatgpt',
      enabled: true,
      available: false,
    })
    const store = context()
    const create = (content: string, platformKeys?: string[]) =>
      handlePromptWizard(
        'POST',
        '/sites/brand-a/prompts/batch',
        { rows: [{ content }], platformKeys },
        { 'idempotency-key': `key-${content}` },
        store,
      )
    create('全部平台的问题')
    create('自定义范围的问题', ['doubao', 'chatgpt'])
    expect(store.prompts.map((prompt) => promptView(prompt))).toMatchObject([
      { targetScope: 'all', platformKeys: null },
      { targetScope: 'custom', platformKeys: ['doubao'] },
    ])
  })
})
