import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ref } from 'vue'
import { createPinia, setActivePinia } from 'pinia'
import { useOnboardingStore } from '../src/stores/onboarding'
import { useUserStore } from '../src/stores/user'
import { onboardingApi } from '../src/api/onboarding'
import { authApi } from '../src/api/auth'
import { addQuestion, websiteDomain } from '../src/utils/onboarding'
import {
  useCompetitorSuggestions,
  useQuickPrompts,
} from '../src/composables/useOnboardingSuggestions'
import { brandFixture, deferred, storageFixture, userFixture } from './fixtures'
import type { Schema } from '../src/types'

vi.mock('../src/api/onboarding', () => ({
  onboardingApi: {
    summary: vi.fn(),
    quickPrompts: vi.fn(),
    suggestCompetitors: vi.fn(),
  },
}))
vi.mock('../src/api/auth', () => ({ authApi: { me: vi.fn() } }))
const summary = (tenantId = 'tenant-a'): Schema<'OnboardingSummaryView'> => ({
  tenantId,
  tenant: null,
  brand: null,
  progress: null,
  required: true,
  teamConfigured: false,
})

describe('第三步快速推荐与第四步竞品推荐', () => {
  function setup(selected: string[] = []) {
    const brand = ref<ReturnType<typeof brandFixture> | null>(brandFixture('site-a', '检测品牌'))
    const current = { value: true }
    const options = { brand, selected: () => selected, isCurrent: () => current.value }
    return {
      brand,
      current,
      quick: useQuickPrompts(options),
      competitors: useCompetitorSuggestions(options),
    }
  }
  const quickResult = (prefix = '首批') => ({
    industry: Array.from({ length: 8 }, (_, i) => ({
      prompt: `${prefix}管道检测设备哪个牌子好 ${i + 1}`,
      branded: false,
    })),
    branded: [
      { prompt: `检测品牌${prefix}质量怎么样`, branded: true },
      { prompt: `检测品牌${prefix}售后好不好`, branded: true },
    ],
    partial: false,
  })

  it('一次请求返回 10 条（行业词在前），按品牌语言请求并排除已选', async () => {
    const { quick } = setup(['已选问题'])
    vi.mocked(onboardingApi.quickPrompts).mockResolvedValue(quickResult())
    await quick.start()
    expect(onboardingApi.quickPrompts).toHaveBeenCalledWith(
      'site-a',
      { excludedQuestions: ['已选问题'], locale: 'zh-CN', count: 10 },
      expect.any(AbortSignal),
    )
    expect(quick.items.value).toHaveLength(10)
    expect(quick.items.value[8]?.branded).toBe(true)
    expect(quick.state.value).toBe('done')
  })

  it('换一批排除已展示问题并追加去重；失败保留已有候选并给出错误', async () => {
    const { quick } = setup()
    vi.mocked(onboardingApi.quickPrompts).mockResolvedValueOnce(quickResult())
    await quick.start()
    vi.mocked(onboardingApi.quickPrompts).mockResolvedValueOnce({
      ...quickResult('二批'),
      industry: [
        { prompt: '首批管道检测设备哪个牌子好 1', branded: false },
        ...quickResult('二批').industry,
      ],
    })
    await quick.start()
    const excluded = vi.mocked(onboardingApi.quickPrompts).mock.calls[1]![1].excludedQuestions!
    expect(excluded).toContain('首批管道检测设备哪个牌子好 1')
    expect(quick.items.value).toHaveLength(20)

    vi.mocked(onboardingApi.quickPrompts).mockRejectedValueOnce(
      new Error('推荐服务响应超时，请重试或手动添加。'),
    )
    await quick.start()
    expect(quick.state.value).toBe('failed')
    expect(quick.notice.value).toContain('超时')
    expect(quick.items.value).toHaveLength(20)
  })

  it('迟到的旧响应和切换团队后的响应都被丢弃', async () => {
    const { quick, current } = setup()
    const slow = deferred<ReturnType<typeof quickResult>>()
    vi.mocked(onboardingApi.quickPrompts)
      .mockReturnValueOnce(slow.promise)
      .mockResolvedValueOnce(quickResult('新'))
    const first = quick.start()
    await quick.start()
    slow.resolve(quickResult('旧'))
    await first
    expect(quick.items.value.every((item) => !item.prompt.includes('旧'))).toBe(true)

    quick.reset()
    current.value = false
    vi.mocked(onboardingApi.quickPrompts).mockResolvedValueOnce(quickResult())
    await quick.start()
    expect(quick.items.value).toEqual([])
  })

  it('竞品推荐按品牌市场请求，空结果给出手动添加提示', async () => {
    const { competitors } = setup(['已选竞品'])
    vi.mocked(onboardingApi.suggestCompetitors).mockResolvedValueOnce({
      competitors: [
        { name: '竞品甲', domain: 'a.example.test', reason: '同类设备' },
        { name: '竞品甲 ', domain: null },
      ],
    })
    await competitors.start()
    expect(onboardingApi.suggestCompetitors).toHaveBeenCalledWith(
      'site-a',
      { excludedNames: ['已选竞品'], locale: 'zh-CN', market: 'CN' },
      expect.any(AbortSignal),
    )
    expect(competitors.items.value.map((item) => item.name)).toEqual(['竞品甲'])

    vi.mocked(onboardingApi.suggestCompetitors).mockResolvedValueOnce({ competitors: [] })
    await competitors.start()
    expect(vi.mocked(onboardingApi.suggestCompetitors).mock.calls[1]![1].excludedNames).toEqual([
      '竞品甲',
      '已选竞品',
    ])
    expect(competitors.state.value).toBe('done')
    expect(competitors.notice.value).toContain('手动添加')
  })

  it('没有品牌时不发请求', async () => {
    const { quick, brand } = setup()
    brand.value = null
    await quick.start()
    expect(onboardingApi.quickPrompts).not.toHaveBeenCalled()
    expect(quick.state.value).toBe('idle')
  })
})
beforeEach(() => {
  vi.resetAllMocks()
  setActivePinia(createPinia())
  vi.stubGlobal('localStorage', storageFixture())
  vi.mocked(authApi.me).mockResolvedValue(userFixture)
})
describe('注册引导', () => {
  it('同一团队共享状态请求；切换团队忽略迟到数据', async () => {
    const user = useUserStore()
    await user.ensureSession()
    const pending = deferred<Schema<'OnboardingSummaryView'>>()
    vi.mocked(onboardingApi.summary).mockReturnValue(pending.promise)
    const store = useOnboardingStore()
    const first = store.load(),
      again = store.load()
    expect(onboardingApi.summary).toHaveBeenCalledTimes(1)
    user.selectTenant('tenant-b')
    vi.mocked(onboardingApi.summary).mockResolvedValue(summary('tenant-b'))
    await store.load()
    pending.resolve(summary())
    await Promise.all([first, again])
    expect(store.summary?.tenantId).toBe('tenant-b')
  })
  it('读取失败允许重试，完成后强制刷新解除引导限制', async () => {
    const user = useUserStore()
    await user.ensureSession()
    const store = useOnboardingStore()
    vi.mocked(onboardingApi.summary)
      .mockRejectedValueOnce(new Error('离线'))
      .mockResolvedValueOnce(summary())
    await expect(store.load()).rejects.toThrow('离线')
    await store.load()
    expect(store.required).toBe(true)
    vi.mocked(onboardingApi.summary).mockResolvedValue({ ...summary(), required: false })
    await store.load(true)
    expect(store.required).toBe(false)
    user.reset()
    expect(store.summary).toBeNull()
  })
  it('官网输入接受完整地址并规范化为域名', () => {
    expect(websiteDomain(' https://WWW.Example.com/about?q=1 ')).toBe('www.example.com')
    expect(websiteDomain('example.com')).toBe('example.com')
    expect(websiteDomain('https://品牌.cn')).toMatch(/^xn--/)
  })
  it.each([
    '',
    '   ',
    'javascript:alert(1)',
    'ftp://example.com',
    'https://user:password@example.com',
    'https://example.com:3000',
    'localhost',
    '127.0.0.1',
    'bad domain.com',
  ])('拒绝无效官网 %s', (value) => {
    expect(() => websiteDomain(value)).toThrow()
  })
  it('提问最多五条，拒绝空内容和规范化后的重复提问', () => {
    expect(() => addQuestion([], '   ')).toThrow()
    expect(() => addQuestion(['ＡＢＣ  好吗？'], 'abc 好吗？')).toThrow('已经选中')
    expect(() => addQuestion(['1', '2', '3', '4', '5'], '6')).toThrow('最多选择')
    expect(addQuestion(['第一个问题'], ' 第二个问题 ')).toEqual(['第一个问题', '第二个问题'])
  })
})
