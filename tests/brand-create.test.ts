import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { effectScope } from 'vue'
import { createPinia, setActivePinia } from 'pinia'
import { useBrandCreate } from '@/composables/useBrandCreate'
import { brandApi } from '@/api/brand'
import { authApi } from '@/api/auth'
import { subscriptionApi } from '@/api/subscription'
import { useUserStore } from '@/stores/user'
import { useBrandStore } from '@/stores/brand'
import { useSubscriptionStore } from '@/stores/subscription'
import {
  brandCreateBody,
  brandDraftError,
  createBrandRequestIdentity,
  emptyBrandDraft,
} from '@/utils/brandCreation'
import { toForm, toPatch, validateForm } from '@/views/Team/Brands/logic'
import type { Brand } from '@/types'
import { brandFixture, deferred, storageFixture, userFixture } from './fixtures'

const router = vi.hoisted(() => ({ replace: vi.fn(), push: vi.fn() }))
vi.mock('vue-router', () => ({ useRouter: () => router }))
vi.mock('vue-sonner', () => ({ toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn() } }))
vi.mock('@/api/auth', () => ({ authApi: { me: vi.fn() } }))
vi.mock('@/api/brand', () => ({ brandApi: { create: vi.fn(), list: vi.fn() } }))
vi.mock('@/api/subscription', () => ({ subscriptionApi: { plans: vi.fn(), current: vi.fn() } }))
const scopes: ReturnType<typeof effectScope>[] = []
const validDraft = () => ({
  ...emptyBrandDraft(),
  name: ' 新品牌 ',
  description: ' 提供照明设计服务。 ',
  aliases: '澄光, 澄光, 光之屋',
})
const savedBrand = (): Brand => ({
  ...brandFixture('new'),
  name: '新品牌',
  primaryDomain: null,
  description: '提供照明设计服务。',
})
function setup() {
  const scope = effectScope()
  scopes.push(scope)
  const form = scope.run(() => useBrandCreate())!
  form.draft.value = validDraft()
  return { ...form, scope }
}
beforeEach(async () => {
  vi.resetAllMocks()
  vi.stubGlobal('localStorage', storageFixture())
  setActivePinia(createPinia())
  vi.mocked(authApi.me).mockResolvedValue(userFixture)
  await useUserStore().ensureSession()
  vi.mocked(subscriptionApi.plans).mockResolvedValue([])
  vi.mocked(subscriptionApi.current).mockRejectedValue(new Error('用量未加载'))
  vi.mocked(brandApi.list).mockResolvedValue({
    items: [brandFixture('old'), savedBrand()],
    nextCursor: null,
  })
  router.replace.mockResolvedValue(undefined)
})
afterEach(() => scopes.splice(0).forEach((scope) => scope.stop()))
describe('独立新增品牌', () => {
  it('名称与介绍必填，官网可空、非空严格校验，别名去重', () => {
    expect(brandDraftError(emptyBrandDraft())).toBeTruthy()
    expect(brandDraftError({ ...validDraft(), description: ' ' })).toBeTruthy()
    expect(brandDraftError({ ...validDraft(), primaryDomain: 'http://127.0.0.1' })).toBeTruthy()
    expect(brandCreateBody(validDraft())).toMatchObject({
      name: '新品牌',
      primaryDomain: null,
      description: '提供照明设计服务。',
      aliases: ['澄光', '光之屋'],
    })
  })
  it('官网从空到设置、从有值到清空、原本空不写PATCH', () => {
    const saved = savedBrand(),
      form = toForm(saved)
    expect(validateForm(form)).toEqual({})
    expect(toPatch(form, saved)).toEqual({ expectedVersion: saved.subjectConfigVersion })
    expect(toPatch({ ...form, primaryDomain: 'https://light.test/path' }, saved)).toMatchObject({
      primaryDomain: 'light.test',
    })
    expect(toPatch(form, { ...saved, primaryDomain: 'light.test' })).toMatchObject({
      primaryDomain: '',
    })
  })
  it('规范化相同内容重试复用UUID，内容变化轮换', () => {
    const identity = createBrandRequestIdentity(),
      body = brandCreateBody(validDraft())
    const first = identity(body)
    expect(identity(brandCreateBody(validDraft()))).toBe(first)
    expect(identity({ ...body, name: '另一个品牌' })).not.toBe(first)
  })
  it('超时后重试复用请求标识，成功后不覆盖旧品牌并跳新详情', async () => {
    vi.mocked(brandApi.create)
      .mockRejectedValueOnce(new Error('请求超时'))
      .mockResolvedValue(savedBrand())
    const form = setup()
    await form.submit()
    expect(form.created.value).toBeNull()
    expect(form.error.value).toContain('超时')
    await form.submit()
    expect(brandApi.create).toHaveBeenCalledTimes(2)
    expect(vi.mocked(brandApi.create).mock.calls[0]![0].creationRequestId).toBe(
      vi.mocked(brandApi.create).mock.calls[1]![0].creationRequestId,
    )
    expect(useBrandStore().brandList.map((item) => item.siteId)).toEqual(['old', 'new'])
    expect(useBrandStore().currentBrandId).toBe('new')
    expect(router.replace).toHaveBeenCalledWith({
      name: 'TeamBrandDetail',
      params: { siteId: 'new' },
    })
  })
  it('提交成功后即使用量、列表和导航失败，重试只刷新导航，不重复创建', async () => {
    vi.mocked(brandApi.create).mockResolvedValue(savedBrand())
    vi.mocked(brandApi.list).mockRejectedValue(new Error('列表刷新失败'))
    router.replace.mockRejectedValueOnce(new Error('导航失败')).mockResolvedValue(undefined)
    const form = setup()
    await form.submit()
    expect(form.error.value).toContain('品牌已创建')
    await form.submit()
    expect(brandApi.create).toHaveBeenCalledTimes(1)
    expect(useBrandStore().currentBrandId).toBe('new')
  })
  it('重复点击只发一次，切团队取消且迟到成功不污染新团队', async () => {
    const pending = deferred<Brand>()
    vi.mocked(brandApi.create).mockReturnValue(pending.promise)
    const form = setup()
    const submit = form.submit()
    await form.submit()
    expect(brandApi.create).toHaveBeenCalledTimes(1)
    const signal = vi.mocked(brandApi.create).mock.calls[0]![1]!
    useUserStore().selectTenant('tenant-b')
    expect(signal.aborted).toBe(true)
    pending.resolve(savedBrand())
    await submit
    expect(form.created.value).toBeNull()
    expect(useBrandStore().brandList).toEqual([])
    expect(router.replace).not.toHaveBeenCalled()
  })
  it('viewer不能直接触发创建；达到额度不发新请求', async () => {
    const form = setup()
    useUserStore().userInfo!.memberships[0]!.role = 'viewer'
    await form.submit()
    expect(brandApi.create).not.toHaveBeenCalled()
    useUserStore().userInfo!.memberships[0]!.role = 'owner'
    useSubscriptionStore().current = { usage: { brands: { current: 20, limit: 20 } } } as never
    await form.submit()
    expect(brandApi.create).not.toHaveBeenCalled()
  })
  it('卸载取消创建请求，不再写入Store', async () => {
    const pending = deferred<Brand>()
    vi.mocked(brandApi.create).mockReturnValue(pending.promise)
    const form = setup()
    const submit = form.submit()
    form.scope.stop()
    expect(vi.mocked(brandApi.create).mock.calls[0]![1]!.aborted).toBe(true)
    pending.resolve(savedBrand())
    await submit
    expect(useBrandStore().brandList).toEqual([])
  })
})
