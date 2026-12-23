import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { effectScope, nextTick, watch } from 'vue'
import { authApi } from '../src/api/auth'
import { brandApi } from '../src/api/brand'
import { promptsApi } from '../src/api/prompts'
import { useUserStore } from '../src/stores/user'
import { useBrandStore } from '../src/stores/brand'
import { usePromptBadge } from '../src/composables/usePromptBadge'
import { brandFixture, storageFixture, userFixture } from './fixtures'
vi.mock('../src/api/auth', () => ({ authApi: { me: vi.fn() } }))
vi.mock('../src/api/brand', () => ({ brandApi: { list: vi.fn() } }))
vi.mock('../src/api/prompts', () => ({ promptsApi: { summary: vi.fn() } }))

const settle = () => new Promise((resolve) => setTimeout(resolve, 0))

beforeEach(async () => {
  vi.resetAllMocks()
  vi.stubGlobal('localStorage', storageFixture())
  setActivePinia(createPinia())
  vi.mocked(authApi.me).mockResolvedValue(userFixture)
  await useUserStore().ensureSession()
  // 每个团队一个品牌，siteId 带团队标识，便于断言请求归属。
  vi.mocked(brandApi.list).mockImplementation(async () => ({
    items: [brandFixture(`brand-${useUserStore().tenantId}`)],
    nextCursor: null,
  }))
})

/** 模拟 AppShell：随 contextKey 加载品牌列表，并持有一份角标资源。 */
function mountShell() {
  const user = useUserStore(),
    brand = useBrandStore()
  const scope = effectScope()
  const badge = scope.run(() => {
    watch(
      () => user.contextKey,
      () => {
        void brand.loadBrandList()
      },
      { immediate: true },
    )
    return usePromptBadge()
  })!
  return { badge, scope }
}

describe('用户提问角标', () => {
  it('切换团队后只对新品牌请求一次，旧品牌请求被取消', async () => {
    vi.mocked(promptsApi.summary).mockImplementation(
      async (siteId: string) => ({ siteId, enabledCount: 3 }) as never,
    )
    const { badge, scope } = mountShell()
    await settle()
    expect(vi.mocked(promptsApi.summary).mock.calls.map((call) => call[0])).toEqual([
      'brand-tenant-a',
    ])
    expect(badge.enabledCount.value).toBe(3)

    useUserStore().selectTenant('tenant-b')
    expect(badge.enabledCount.value).toBeUndefined()
    await nextTick()
    await settle()
    const calls = vi.mocked(promptsApi.summary).mock.calls
    expect(calls.map((call) => call[0])).toEqual(['brand-tenant-a', 'brand-tenant-b'])
    expect(calls[0]?.[1]?.aborted).toBe(true)
    expect(calls[1]?.[1]?.aborted).toBe(false)
    expect(badge.enabledCount.value).toBe(3)
    scope.stop()
  })
  it('摘要请求失败或数量为零时分别处理：失败不显示，零显示 0', async () => {
    vi.mocked(promptsApi.summary).mockRejectedValueOnce(new Error('boom'))
    const { badge, scope } = mountShell()
    await settle()
    expect(badge.enabledCount.value).toBeUndefined()
    vi.mocked(promptsApi.summary).mockResolvedValueOnce({ enabledCount: 0 } as never)
    await badge.reload()
    expect(badge.enabledCount.value).toBe(0)
    scope.stop()
  })
})
