import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createRenderer, nextTick, type App } from 'vue'
import { createPinia, setActivePinia } from 'pinia'
import { createOnboardingFlow } from '@/views/Onboarding/useOnboardingFlow'
import { brandApi } from '@/api/brand'
import { freeCheckApi } from '@/api/freeCheck'
import { rememberFreeCheck, lastFreeCheck } from '@/utils/freeCheckStorage'
import { ApiError } from '@/utils/request'
import { authApi } from '@/api/auth'
import { onboardingApi } from '@/api/onboarding'
import { subscriptionApi } from '@/api/subscription'
import { useUserStore } from '@/stores/user'
import { useBrandStore } from '@/stores/brand'
import { brandFixture, deferred, storageFixture, userFixture } from './fixtures'
import type { Brand, Schema } from '@/types'

vi.mock('vue-router', () => ({ useRouter: () => ({ replace: vi.fn(), push: vi.fn() }) }))
vi.mock('vue-sonner', () => ({ toast: { success: vi.fn(), warning: vi.fn(), error: vi.fn() } }))
vi.mock('@/api/freeCheck', () => ({ freeCheckApi: { get: vi.fn() } }))
vi.mock('@/api/auth', () => ({ authApi: { me: vi.fn() } }))
vi.mock('@/api/brand', () => ({ brandApi: { create: vi.fn(), update: vi.fn() } }))
vi.mock('@/api/subscription', () => ({ subscriptionApi: { plans: vi.fn(), current: vi.fn() } }))
vi.mock('@/api/onboarding', () => ({
  onboardingApi: {
    summary: vi.fn(),
    saveDraft: vi.fn(),
    team: vi.fn(),
    complete: vi.fn(),
    quickPrompts: vi.fn(),
    suggestCompetitors: vi.fn(),
  },
}))
const renderer = createRenderer({
  patchProp() {},
  insert() {},
  remove() {},
  createElement: () => ({}),
  createText: () => ({}),
  createComment: () => ({}),
  setText() {},
  setElementText() {},
  parentNode: () => null,
  nextSibling: () => null,
})
const apps: App[] = []
const savedBrand = (): Brand => ({
  ...brandFixture('first'),
  primaryDomain: null,
  description: '原始品牌介绍。',
})
const summary = (brand: Brand | null): Schema<'OnboardingSummaryView'> => ({
  tenantId: 'tenant-a',
  tenant: userFixture.memberships[0]!,
  brand,
  progress: null,
  teamConfigured: true,
  required: true,
})
async function setup(brand: Brand | null, options: Partial<Schema<'OnboardingSummaryView'>> = {}) {
  vi.mocked(onboardingApi.summary).mockResolvedValue({ ...summary(brand), ...options })
  let flow!: ReturnType<typeof createOnboardingFlow>
  const app = renderer.createApp({
    setup() {
      flow = createOnboardingFlow()
      return () => null
    },
  })
  apps.push(app)
  app.mount({})
  await vi.waitFor(() => expect(flow.ready.value).toBe(true))
  return flow
}
beforeEach(async () => {
  vi.resetAllMocks()
  vi.stubGlobal('localStorage', storageFixture())
  setActivePinia(createPinia())
  vi.mocked(authApi.me).mockResolvedValue(userFixture)
  await useUserStore().ensureSession()
  vi.mocked(subscriptionApi.plans).mockResolvedValue([])
  vi.mocked(subscriptionApi.current).mockRejectedValue(new Error('用量暂不可用'))
  vi.mocked(onboardingApi.saveDraft).mockResolvedValue({} as never)
  vi.mocked(onboardingApi.quickPrompts).mockRejectedValue(new Error('推荐暂不可用'))
})
afterEach(() => apps.splice(0).forEach((app) => app.unmount()))
describe('首次引导品牌保存', () => {
  it('纯文字无官网可创建并进入提问步骤，并自动请求快速推荐', async () => {
    const flow = await setup(null)
    expect(flow.step.value).toBe(2)
    flow.brandDraft.value = {
      name: '首次品牌',
      description: '品牌提供照明服务。',
      primaryDomain: '',
      aliases: '光之屋',
    }
    const saved = { ...savedBrand(), name: '首次品牌', description: '品牌提供照明服务。' }
    vi.mocked(brandApi.create).mockResolvedValue(saved)
    await flow.next()
    expect(brandApi.create).toHaveBeenCalledWith(
      expect.objectContaining({
        name: '首次品牌',
        primaryDomain: null,
        description: '品牌提供照明服务。',
        creationRequestId: expect.any(String),
      }),
      expect.any(AbortSignal),
    )
    expect(flow.step.value).toBe(3)
    expect(onboardingApi.quickPrompts).toHaveBeenCalledWith(
      'first',
      expect.objectContaining({ count: 10 }),
      expect.any(AbortSignal),
    )
    expect(onboardingApi.saveDraft).toHaveBeenCalledWith(
      'first',
      expect.objectContaining({ researchJobId: null }),
    )
    expect(useBrandStore().currentBrandId).toBe('first')
  })
  it('只改介绍只PATCH description与expectedVersion，不触发主体修订', async () => {
    const source = savedBrand(),
      flow = await setup(source)
    flow.step.value = 2
    flow.brandDraft.value.description = '更新后的业务介绍。'
    vi.mocked(brandApi.update).mockResolvedValue({ ...source, description: '更新后的业务介绍。' })
    await flow.next()
    expect(brandApi.update).toHaveBeenCalledExactlyOnceWith('first', {
      expectedVersion: 1,
      description: '更新后的业务介绍。',
    })
    expect(flow.brand.value!.subjectConfigVersion).toBe(1)
    expect(brandApi.create).not.toHaveBeenCalled()
  })
  it('创建超时重试复用UUID，收到成功前切团队不写品牌Store', async () => {
    const flow = await setup(null)
    flow.brandDraft.value = {
      name: '首次品牌',
      description: '业务介绍。',
      primaryDomain: '',
      aliases: '',
    }
    vi.mocked(brandApi.create).mockRejectedValueOnce(new Error('超时'))
    await flow.next()
    const pending = deferred<Brand>()
    vi.mocked(brandApi.create).mockReturnValue(pending.promise)
    const retry = flow.next()
    expect(vi.mocked(brandApi.create).mock.calls[0]![0].creationRequestId).toBe(
      vi.mocked(brandApi.create).mock.calls[1]![0].creationRequestId,
    )
    useUserStore().selectTenant('tenant-b')
    expect(vi.mocked(brandApi.create).mock.calls[1]![1]!.aborted).toBe(true)
    pending.resolve(savedBrand())
    await retry
    await nextTick()
    expect(useBrandStore().brandList).toEqual([])
    expect(flow.brand.value).toBeNull()
  })
})

const token = 'a'.repeat(64)
const report: Schema<'FreeCheckResult'> = {
  status: 'generating',
  brandName: '青山',
  category: '户外装备',
  competitorName: '白鹭',
  prompts: [
    '户外装备有哪些值得推荐的品牌？',
    '想买户外装备，哪个牌子口碑好、值得选？',
    '青山和白鹭相比怎么样，哪个更值得选？',
  ],
  completedChecks: 3,
  totalChecks: 18,
  unlocked: true,
  report: null,
}

describe('体检报告预填引导', () => {
  beforeEach(() => {
    rememberFreeCheck(token)
    vi.mocked(freeCheckApi.get).mockResolvedValue(report)
  })

  it.each([null, 'b'.repeat(64)])(
    '新账号能编辑预填，成功后只清除本次令牌 %#',
    async (newerToken) => {
      const flow = await setup(null, { teamConfigured: false })
      expect(flow.step.value).toBe(1)
      expect(flow.brandName.value).toBe('青山')
      expect(flow.brandDraft.value.description).toBe('')
      expect(flow.selectedQuestions.value).toEqual(report.prompts)
      expect(flow.selectedCompetitors.value.map((c) => c.name)).toEqual(['白鹭'])
      expect(brandApi.create).not.toHaveBeenCalled()
      expect(onboardingApi.saveDraft).not.toHaveBeenCalled()
      await flow.next()
      flow.brandName.value = '青山商店'
      flow.brandDraft.value.description = '户外装备店。'
      const brand = { ...savedBrand(), name: '青山商店' }
      vi.mocked(brandApi.create).mockResolvedValue(brand)
      await flow.next()
      expect(flow.step.value).toBe(3)
      flow.toggleQuestion(report.prompts[1]!)
      flow.customQuestion.value = '有哪些防雨的背包？'
      flow.addCustomQuestion()
      await flow.next()
      flow.toggleCompetitor({ name: '白鹭' })
      flow.customCompetitorName.value = '苍鹭'
      flow.addCustomCompetitor()
      vi.mocked(onboardingApi.complete).mockRejectedValueOnce(new Error('保存失败'))
      await flow.next()
      expect(lastFreeCheck()?.token).toBe(token)
      expect(flow.step.value).toBe(4)
      if (newerToken) rememberFreeCheck(newerToken)
      vi.mocked(onboardingApi.complete).mockResolvedValue({
        brand,
        progress: {
          siteId: brand.siteId,
          currentStep: 'complete',
          completed: true,
          selectedPromptLimit: 5,
          updatedAt: new Date().toISOString(),
        },
        promptsCreated: 3,
        competitorsCreated: 1,
      })
      await flow.next()
      expect(onboardingApi.complete).toHaveBeenLastCalledWith(
        brand.siteId,
        expect.objectContaining({
          prompts: [report.prompts[0], report.prompts[2], '有哪些防雨的背包？'].map((content) => ({
            content,
            locale: 'zh-CN',
          })),
          competitors: [{ name: '苍鹭', aliases: [], domains: [] }],
        }),
      )
      expect(flow.step.value).toBe(5)
      expect(lastFreeCheck()?.token ?? null).toBe(newerToken)
    },
  )

  it.each([{ items: [] }, { items: [{ content: '已保存的问题', locale: 'zh-CN' }] }])(
    '已有草稿（包括主动清空的草稿）保持原选择 %#',
    async ({ items }) => {
      const brand = savedBrand()
      const flow = await setup(brand, {
        progress: {
          siteId: brand.siteId,
          currentStep: 'select_prompts',
          completed: false,
          selectedPromptLimit: 5,
          updatedAt: new Date().toISOString(),
          draft: { currentStep: 'select_prompts', prompts: items, competitors: [] },
        },
      })
      expect(freeCheckApi.get).not.toHaveBeenCalled()
      expect(flow.brandName.value).toBe(brand.name)
      expect(flow.selectedQuestions.value).toEqual(items.map((p) => p.content))
      expect(flow.selectedCompetitors.value).toEqual([])
    },
  )

  it.each([404, 410, 503])('报告返回 %s 时仍可手工引导，仅清除已失效的报告链接', async (status) => {
    vi.mocked(freeCheckApi.get).mockRejectedValue(
      new ApiError('无法读取', status, 'FREE_CHECK_ERROR'),
    )
    const flow = await setup(null)
    expect(flow.ready.value).toBe(true)
    expect(flow.brandName.value).toBe('')
    expect(flow.selectedQuestions.value).toEqual([])
    expect(flow.error.value).toBe('')
    expect(lastFreeCheck()?.token ?? null).toBe(status === 503 ? token : null)
  })
})
