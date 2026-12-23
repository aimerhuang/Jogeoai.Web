import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { authApi } from '../src/api/auth'
import { brandApi } from '../src/api/brand'
import { useUserStore } from '../src/stores/user'
import { useBrandStore } from '../src/stores/brand'
import type { Brand, CursorPage } from '../src/types'
import { ADMIN_VIEW_STORAGE_KEY } from '../src/utils/adminView'
import { brandFixture, deferred, storageFixture, userFixture } from './fixtures'
vi.mock('../src/api/auth', () => ({ authApi: { me: vi.fn() } }))
vi.mock('../src/api/brand', () => ({ brandApi: { list: vi.fn() } }))
beforeEach(async () => {
  vi.resetAllMocks()
  vi.stubGlobal('localStorage', storageFixture())
  vi.stubGlobal('sessionStorage', storageFixture())
  setActivePinia(createPinia())
  vi.mocked(authApi.me).mockResolvedValue(userFixture)
  await useUserStore().ensureSession()
})
describe('品牌上下文', () => {
  it('遍历全部游标页，恢复第二页的品牌偏好', async () => {
    localStorage.setItem('jogeoai:brand:user-a:tenant-a', 'second')
    vi.mocked(brandApi.list)
      .mockResolvedValueOnce({ items: [brandFixture('first')], nextCursor: 'next' })
      .mockResolvedValueOnce({ items: [brandFixture('second')], nextCursor: null })
    const store = useBrandStore()
    await store.loadBrandList()
    expect(store.brandList).toHaveLength(2)
    expect(store.currentBrandId).toBe('second')
    expect(brandApi.list).toHaveBeenLastCalledWith(
      { limit: 100, cursor: 'next' },
      expect.any(AbortSignal),
    )
  })
  it('切换团队同步清空旧品牌，旧请求返回也不会污染新团队', async () => {
    const pending = deferred<CursorPage<Brand>>()
    vi.mocked(brandApi.list)
      .mockReturnValueOnce(pending.promise)
      .mockResolvedValueOnce({ items: [brandFixture('new')], nextCursor: null })
    const store = useBrandStore(),
      user = useUserStore()
    const old = store.loadBrandList()
    user.selectTenant('tenant-b')
    expect(store.brandList).toEqual([])
    expect(store.currentBrandId).toBe('')
    await store.loadBrandList()
    pending.resolve({ items: [brandFixture('old')], nextCursor: null })
    await old
    expect(store.currentBrandId).toBe('new')
    expect(store.brandList.map((item) => item.siteId)).toEqual(['new'])
    expect(vi.mocked(brandApi.list).mock.calls[0]?.[1]?.aborted).toBe(true)
  })
  it('无效品牌偏好回退，退出立即清空品牌状态', async () => {
    localStorage.setItem('jogeoai:brand:user-a:tenant-a', 'missing')
    vi.mocked(brandApi.list).mockResolvedValue({ items: [brandFixture('first')], nextCursor: null })
    const store = useBrandStore()
    await store.loadBrandList()
    expect(store.currentBrandId).toBe('first')
    useUserStore().reset()
    expect(store.brandList).toEqual([])
    expect(store.currentBrand).toBeNull()
  })
})

describe('只读视角下的品牌上下文', () => {
  async function enter(siteId: string) {
    vi.mocked(authApi.me).mockResolvedValue({ ...userFixture, isSystemAdmin: true })
    const user = useUserStore()
    await user.ensureSession(true)
    expect(
      user.enterAdminView({
        viewSessionId: 'vs-1',
        tenantId: 'tenant-x',
        tenantName: '优联科技',
        tenantStatus: 'active',
        isSystemTenant: false,
        expiresAt: '2026-12-12T09:00:00Z',
        siteId,
        reason: '例行巡检',
        adminUserId: 'user-a',
      }),
    ).toBe(true)
    return user
  }
  it('首选品牌取只读状态的 siteId，不读 localStorage；选品牌只写 sessionStorage', async () => {
    // 管理员自己在同一租户下的偏好（假设存在）不能被只读视角读取或改写。
    localStorage.setItem('jogeoai:brand:user-a:tenant-x', 'first')
    const user = await enter('second')
    vi.mocked(brandApi.list).mockResolvedValue({
      items: [brandFixture('first'), brandFixture('second')],
      nextCursor: null,
    })
    const store = useBrandStore()
    await store.loadBrandList()
    expect(store.currentBrandId).toBe('second')
    store.setCurrentBrand('first')
    expect(store.currentBrandId).toBe('first')
    expect(user.adminView?.siteId).toBe('first')
    expect(JSON.parse(sessionStorage.getItem(ADMIN_VIEW_STORAGE_KEY)!).siteId).toBe('first')
    expect(localStorage.getItem('jogeoai:brand:user-a:tenant-x')).toBe('first')
    store.setCurrentBrand('second')
    expect(localStorage.getItem('jogeoai:brand:user-a:tenant-x')).toBe('first')
  })
  it('只读状态的品牌找不到时回退第一个，且不写 localStorage', async () => {
    await enter('archived')
    vi.mocked(brandApi.list).mockResolvedValue({
      items: [brandFixture('first'), brandFixture('second')],
      nextCursor: null,
    })
    const store = useBrandStore()
    await store.loadBrandList()
    expect(store.currentBrandId).toBe('first')
    expect(localStorage.getItem('jogeoai:brand:user-a:tenant-x')).toBeNull()
    expect(useUserStore().adminView?.siteId).toBe('first')
  })
})
