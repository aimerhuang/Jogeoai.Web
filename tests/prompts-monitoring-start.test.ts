import { effectScope, nextTick, reactive } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { promptMonitoringApi, type PromptMonitoring } from '@/api/prompt-monitoring'
import { ApiError } from '@/utils/request'
import { toast } from 'vue-sonner'
import { MONITORING_UNAVAILABLE_NOTICE } from '@/views/Prompts/logic'
import { usePromptsPage } from '@/views/Prompts/usePromptsPage'

const user = reactive({ contextKey: 'tenant-a', currentTenant: { role: 'owner' } })
const brand = reactive({ currentBrandId: 'site-a', currentBrand: null })
const pending = () => new Promise<never>(() => {})
vi.mock('vue-sonner', () => ({
  toast: { success: vi.fn(), warning: vi.fn(), info: vi.fn(), error: vi.fn() },
}))
vi.mock('@/stores/user', () => ({ useUserStore: () => user }))
vi.mock('@/stores/brand', () => ({ useBrandStore: () => brand }))
vi.mock('@/composables/usePlanLimit', () => ({ usePlanLimit: () => ({}) }))
vi.mock('@/composables/analyticsOptions', () => ({ loadEngineOptions: () => pending() }))
vi.mock('@/api/prompt-monitoring', () => ({
  promptMonitoringApi: { start: vi.fn(), get: vi.fn() },
}))
vi.mock('@/api/collection', () => ({
  collectionApi: { targets: () => pending(), catalog: () => pending() },
}))
vi.mock('@/api/prompts', () => ({ promptsApi: { summary: () => pending() } }))
vi.mock('@/api/promptGroups', () => ({ promptGroupsApi: { list: () => pending() } }))
vi.mock('@/api/tags', () => ({ tagsApi: { list: () => pending() } }))
vi.mock('@/api/visibility', () => ({ analyticsApi: { prompts: () => pending() } }))

const start = vi.mocked(promptMonitoringApi.start)
const get = vi.mocked(promptMonitoringApi.get)
const unavailable = () =>
  new ApiError('监控服务尚未配置或不可用，请联系管理员。', 503, 'MONITORING_PROVIDER_UNAVAILABLE')
const started = { promptIds: [], schedule: null, run: null } as unknown as PromptMonitoring

let scope: ReturnType<typeof effectScope>
const settle = async () => {
  for (let i = 0; i < 5; i++) await nextTick()
}
async function setup() {
  scope = effectScope()
  const page = scope.run(() => usePromptsPage())!
  await settle()
  return page
}
beforeEach(() => {
  vi.stubGlobal('document', {
    visibilityState: 'visible',
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  })
  vi.resetAllMocks()
  user.currentTenant.role = 'owner'
  brand.currentBrandId = 'site-a'
})
afterEach(() => {
  scope.stop()
  vi.unstubAllGlobals()
})

describe('首次开启监控时平台都暂不可用', () => {
  it('显示中性提示；刷新会重新开启，成功后提示消失', async () => {
    start.mockRejectedValueOnce(unavailable())
    const page = await setup()
    expect(page.monitoringNotice.value).toBe(MONITORING_UNAVAILABLE_NOTICE)
    start.mockResolvedValueOnce(started)
    page.reload()
    await settle()
    expect(start).toHaveBeenCalledTimes(2)
    expect(get).not.toHaveBeenCalled()
    expect(page.monitoringNotice.value).toBe('')
  })

  it('切换品牌时清掉上一品牌的提示；其他错误不显示这条提示', async () => {
    start.mockRejectedValueOnce(unavailable())
    const page = await setup()
    start.mockRejectedValueOnce(new ApiError('x', 409, 'MONITORING_TARGETS_REQUIRED'))
    brand.currentBrandId = 'site-b'
    expect(page.monitoringNotice.value).toBe('')
    await settle()
    expect(page.monitoringError.value).not.toBe('')
    expect(page.monitoringNotice.value).toBe('')
  })

  it('只读成员只读取状态，不会触发开启', async () => {
    user.currentTenant.role = 'viewer'
    get.mockResolvedValue(started)
    const page = await setup()
    expect(start).not.toHaveBeenCalled()
    expect(page.monitoringNotice.value).toBe('')
  })
})

describe('开启监控时积分不够全部提问（PRD D8、AC13）', () => {
  const instant = (patch: Record<string, unknown>) =>
    ({ ...started, instantCollection: { checkCount: 0, estimatedCredits: 0, ...patch } }) as never
  const partial = {
    status: 'started',
    checkCount: 50,
    estimatedCredits: 500,
    skippedForCredits: 20,
  }
  const refused = {
    status: 'skipped',
    reasonCode: 'CREDIT_INSUFFICIENT',
    estimatedCredits: 190,
    skippedForCredits: 19,
    shortfall: 190,
  }
  const open = async (site: string, result: never) => {
    brand.currentBrandId = site
    start.mockResolvedValueOnce(result)
    await setup()
  }

  it('提示已开始多少、多少因积分不足未采集', async () => {
    await open('site-partial', instant(partial))
    expect(toast.warning).toHaveBeenCalledExactlyOnceWith(
      '已开始采集：50 次检测，约 500 积分；另有 20 条因积分不足未采集',
    )
  })
  it('一条都不够时每个品牌只提示一次；之后又采到一部分时再提示', async () => {
    await open('site-refused', instant(refused))
    await open('site-refused', instant(refused))
    expect(toast.warning).toHaveBeenCalledTimes(1)
    await open('site-refused', instant({ ...partial, checkCount: 1, estimatedCredits: 10 }))
    expect(toast.warning).toHaveBeenCalledTimes(2)
  })
  it('积分够用或没有要采集的内容时不提示', async () => {
    await open('site-enough', instant({ ...partial, skippedForCredits: 0 }))
    await open('site-none', started as never)
    for (const kind of [toast.success, toast.warning, toast.info])
      expect(kind).not.toHaveBeenCalled()
  })
})
