import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { authApi } from '../src/api/auth'
import { useUserStore } from '../src/stores/user'
import { ApiError } from '../src/utils/request'
import { ADMIN_VIEW_STORAGE_KEY, type AdminViewState } from '../src/utils/adminView'
import { deferred, storageFixture, userFixture } from './fixtures'
vi.mock('../src/api/auth', () => ({
  authApi: { me: vi.fn(), login: vi.fn(), register: vi.fn(), logout: vi.fn() },
}))
beforeEach(() => {
  vi.resetAllMocks()
  setActivePinia(createPinia())
  vi.stubGlobal('localStorage', storageFixture())
  vi.stubGlobal('sessionStorage', storageFixture())
})
describe('Cookie 会话与租户状态', () => {
  it('刷新恢复会话只调用一次 me，并复用有效的团队偏好', async () => {
    localStorage.setItem('jogeoai:tenant:user-a', 'tenant-b')
    const pending = deferred<typeof userFixture>()
    vi.mocked(authApi.me).mockReturnValue(pending.promise)
    const user = useUserStore()
    const a = user.ensureSession(),
      b = user.ensureSession()
    pending.resolve(userFixture)
    await Promise.all([a, b])
    expect(authApi.me).toHaveBeenCalledTimes(1)
    expect(user.tenantId).toBe('tenant-b')
    expect(user.initialized).toBe(true)
  })
  it('不接受无成员关系的团队或过期团队偏好', async () => {
    localStorage.setItem('jogeoai:tenant:user-a', 'not-a-member')
    vi.mocked(authApi.me).mockResolvedValue(userFixture)
    const user = useUserStore()
    await user.ensureSession()
    expect(user.tenantId).toBe('tenant-a')
    expect(() => user.selectTenant('not-a-member')).toThrow()
    user.selectTenant('tenant-b')
    expect(user.currentTenant?.role).toBe('member')
  })
  it('401 清空身份，网络错误允许下一次重试', async () => {
    vi.mocked(authApi.me).mockRejectedValueOnce(new ApiError('网络不可用', 0, 'NETWORK'))
    const user = useUserStore()
    await expect(user.ensureSession()).rejects.toThrow('网络不可用')
    expect(user.initialized).toBe(false)
    vi.mocked(authApi.me).mockRejectedValueOnce(
      new ApiError('过期', 401, 'AUTHENTICATION_REQUIRED'),
    )
    await user.ensureSession()
    expect(user.initialized).toBe(true)
    expect(user.userInfo).toBeNull()
  })
  it('业务接口 401 先经 me 确认：会话仍有效则保留登录，确已失效才清空', async () => {
    vi.mocked(authApi.login).mockResolvedValue({ user: userFixture } as never)
    const user = useUserStore()
    await user.login({ email: 'a@example.test', password: 'x' } as never)
    const pending = deferred<typeof userFixture>()
    vi.mocked(authApi.me).mockReturnValueOnce(pending.promise)
    const a = user.confirmSessionLost(),
      b = user.confirmSessionLost()
    pending.resolve(userFixture)
    expect(await Promise.all([a, b])).toEqual([false, false])
    expect(authApi.me).toHaveBeenCalledTimes(1)
    expect(user.userInfo?.userId).toBe('user-a')
    vi.mocked(authApi.me).mockRejectedValueOnce(new ApiError('网络不可用', 0, 'NETWORK'))
    expect(await user.confirmSessionLost()).toBe(false)
    expect(user.userInfo).not.toBeNull()
    vi.mocked(authApi.me).mockRejectedValueOnce(
      new ApiError('过期', 401, 'AUTHENTICATION_REQUIRED'),
    )
    expect(await user.confirmSessionLost()).toBe(true)
    expect(user.userInfo).toBeNull()
  })
  it('登录和注册不持久化返回的 sessionToken，退出撤销后清空上下文', async () => {
    const session = {
      user: userFixture,
      sessionToken: 'fixture-only-token',
      expiresAt: '2026-10-01T00:00:00Z',
    }
    vi.mocked(authApi.login).mockResolvedValue(session)
    vi.mocked(authApi.register).mockResolvedValue(session)
    const user = useUserStore()
    await user.login({ email: userFixture.email, password: 'fixture-only' })
    await user.register({ email: userFixture.email, password: 'fixture-only', emailCode: '123456' })
    expect(user.userInfo).toEqual(userFixture)
    expect(localStorage.getItem('token')).toBeNull()
    vi.mocked(authApi.logout).mockResolvedValue(undefined)
    await user.logout()
    expect(authApi.logout).toHaveBeenCalledOnce()
    expect(user.tenantId).toBe('')
    expect(user.userInfo).toBeNull()
  })
  it('撤销会话失败保留身份，让用户重试退出', async () => {
    vi.mocked(authApi.me).mockResolvedValue(userFixture)
    const user = useUserStore()
    await user.ensureSession()
    vi.mocked(authApi.logout).mockRejectedValue(new ApiError('服务不可用', 503, 'UNAVAILABLE'))
    await expect(user.logout()).rejects.toThrow()
    expect(user.userInfo?.userId).toBe(userFixture.userId)
  })
  it('过时的会话恢复响应不能覆盖新登录身份', async () => {
    const pending = deferred<typeof userFixture>()
    vi.mocked(authApi.me).mockReturnValue(pending.promise)
    const user = useUserStore()
    const restoring = user.ensureSession()
    vi.mocked(authApi.login).mockResolvedValue({
      user: { ...userFixture, userId: 'new-user' },
      sessionToken: '',
      expiresAt: '',
    })
    await user.login({ email: 'new@example.test', password: 'fixture-only' })
    pending.resolve(userFixture)
    await restoring
    expect(user.userInfo?.userId).toBe('new-user')
  })
})
/** 每次给一份新的会话用户（冻结状态会被原位改写，不能共用 userFixture）；statuses 按团队 ID 指定 tenantStatus，缺省即旧后端不返回该字段。 */
const sessionUser = (statuses: Record<string, string> = {}): typeof userFixture => ({
  ...userFixture,
  memberships: userFixture.memberships.map((item) => ({
    ...item,
    ...(statuses[item.tenantId] ? { tenantStatus: statuses[item.tenantId] } : {}),
  })),
})
describe('团队冻结状态', () => {
  it('markTenantFrozen 原位标记团队，不改变 contextKey', async () => {
    vi.mocked(authApi.me).mockResolvedValue(sessionUser())
    const user = useUserStore()
    await user.ensureSession()
    const key = user.contextKey
    expect(user.currentTenant?.tenantStatus).toBeUndefined()
    // 标记的是请求发出时所在的团队，不一定是当前团队；不是成员的团队直接忽略。
    user.markTenantFrozen('tenant-b')
    user.markTenantFrozen('not-a-member')
    expect(user.currentTenant?.tenantStatus).toBeUndefined()
    user.markTenantFrozen('tenant-a')
    expect(user.currentTenant?.tenantStatus).toBe('frozen')
    expect(user.memberships.map((item) => item.tenantStatus)).toEqual(['frozen', 'frozen'])
    expect(user.contextKey).toBe(key)
    expect(user.tenantId).toBe('tenant-a')
  })
  it('refreshTenantStatuses 原位更新且不改变 contextKey，读取失败时抛出并保持原状', async () => {
    vi.mocked(authApi.me).mockResolvedValueOnce(sessionUser())
    const user = useUserStore()
    await user.ensureSession()
    const key = user.contextKey
    vi.mocked(authApi.me).mockResolvedValueOnce(sessionUser({ 'tenant-a': 'frozen' }))
    expect(await user.refreshTenantStatuses()).toBe(true)
    expect(user.currentTenant?.tenantStatus).toBe('frozen')
    // 当前团队已恢复，另一个团队被冻结。
    vi.mocked(authApi.me).mockResolvedValueOnce(
      sessionUser({ 'tenant-a': 'active', 'tenant-b': 'frozen' }),
    )
    expect(await user.refreshTenantStatuses()).toBe(false)
    expect(user.memberships.map((item) => item.tenantStatus)).toEqual(['active', 'frozen'])
    // 旧后端不返回 tenantStatus：按正常团队处理。
    user.markTenantFrozen('tenant-a')
    vi.mocked(authApi.me).mockResolvedValueOnce(sessionUser())
    expect(await user.refreshTenantStatuses()).toBe(false)
    expect(user.memberships.map((item) => item.tenantStatus)).toEqual(['active', 'active'])
    user.markTenantFrozen('tenant-a')
    vi.mocked(authApi.me).mockRejectedValueOnce(new ApiError('网络不可用', 0, 'NETWORK'))
    await expect(user.refreshTenantStatuses()).rejects.toThrow('网络不可用')
    expect(user.currentTenant?.tenantStatus).toBe('frozen')
    expect(user.contextKey).toBe(key)
    expect(user.tenantId).toBe('tenant-a')
  })
  it('refreshTenantStatuses 发现可用团队集合变化时走完整刷新', async () => {
    localStorage.setItem('jogeoai:tenant:user-a', 'tenant-b')
    vi.mocked(authApi.me).mockResolvedValueOnce(sessionUser({ 'tenant-b': 'frozen' }))
    const user = useUserStore()
    await user.ensureSession()
    expect(user.currentTenant).toMatchObject({ tenantId: 'tenant-b', tenantStatus: 'frozen' })
    const key = user.contextKey
    // 被移出冻结的团队：当前团队换成剩下的那个，上下文重建。
    const remaining = sessionUser()
    remaining.memberships = remaining.memberships.filter((item) => item.tenantId !== 'tenant-b')
    vi.mocked(authApi.me).mockResolvedValueOnce(remaining)
    expect(await user.refreshTenantStatuses()).toBe(false)
    expect(user.tenantId).toBe('tenant-a')
    expect(user.memberships).toHaveLength(1)
    expect(user.contextKey).not.toBe(key)
  })
  it('重新检查期间会话已更换：迟到的结果不覆盖新会话', async () => {
    vi.mocked(authApi.me).mockResolvedValueOnce(sessionUser())
    const user = useUserStore()
    await user.ensureSession()
    const pending = deferred<typeof userFixture>()
    vi.mocked(authApi.me).mockReturnValueOnce(pending.promise)
    const checking = user.refreshTenantStatuses()
    vi.mocked(authApi.login).mockResolvedValue({
      user: { ...sessionUser(), userId: 'new-user' },
      sessionToken: '',
      expiresAt: '',
    })
    await user.login({ email: 'new@example.test', password: 'fixture-only' })
    const key = user.contextKey
    pending.resolve(sessionUser({ 'tenant-a': 'frozen' }))
    expect(await checking).toBe(false)
    expect(user.userInfo?.userId).toBe('new-user')
    expect(user.currentTenant?.tenantStatus).toBeUndefined()
    expect(user.contextKey).toBe(key)
  })
})

const adminUser = (patch: Partial<typeof userFixture> = {}): typeof userFixture => ({
  ...userFixture,
  isSystemAdmin: true,
  ...patch,
})
const viewState = (patch: Partial<AdminViewState> = {}): AdminViewState => ({
  viewSessionId: 'vs-1',
  tenantId: 'tenant-x',
  tenantName: '优联科技',
  tenantStatus: 'frozen',
  isSystemTenant: false,
  expiresAt: '2026-12-12T09:00:00Z',
  siteId: 'site-x',
  reason: '例行巡检',
  adminUserId: 'user-a',
  ...patch,
})
const localKeys = () => {
  const keys: string[] = []
  const storage = localStorage as unknown as { getItem: (key: string) => string | null }
  for (const key of ['jogeoai:tenant:user-a', 'jogeoai:brand:user-a:tenant-x'])
    if (storage.getItem(key) !== null) keys.push(key)
  return keys
}
describe('系统管理员只读视角', () => {
  it('有只读状态时：tenantId、合成的 viewer 成员关系、contextKey；自己的团队不变', async () => {
    sessionStorage.setItem(ADMIN_VIEW_STORAGE_KEY, JSON.stringify(viewState()))
    vi.mocked(authApi.me).mockResolvedValue(adminUser())
    const user = useUserStore()
    await user.ensureSession()
    expect(user.adminView).toEqual(viewState())
    expect(user.tenantId).toBe('tenant-x')
    expect(user.ownTenantId).toBe('tenant-a')
    expect(user.currentTenant).toEqual({
      tenantId: 'tenant-x',
      tenantName: '优联科技',
      role: 'viewer',
      status: 'active',
      tenantStatus: 'frozen',
    })
    expect(user.contextKey).toMatch(/:user-a:view:tenant-x$/)
    expect(user.memberships.map((item) => item.tenantId)).toEqual(['tenant-a', 'tenant-b'])
    expect(localKeys()).toEqual([])
  })
  it('管理员本人是目标租户的 owner 时角色仍是 viewer，contextKey 与普通上下文不同', async () => {
    vi.mocked(authApi.me).mockResolvedValue(adminUser())
    const user = useUserStore()
    await user.ensureSession()
    const ownKey = user.contextKey
    expect(user.currentTenant?.role).toBe('owner')
    expect(user.enterAdminView(viewState({ tenantId: 'tenant-a', tenantName: '测试团队 A' }))).toBe(
      true,
    )
    expect(user.currentTenant?.role).toBe('viewer')
    expect(user.tenantId).toBe('tenant-a')
    expect(user.contextKey).not.toBe(ownKey)
    expect(user.contextKey).toMatch(/:view:tenant-a$/)
    expect(JSON.parse(sessionStorage.getItem(ADMIN_VIEW_STORAGE_KEY)!)).toMatchObject({
      tenantId: 'tenant-a',
    })
  })
  it('/auth/me 还没返回时 currentTenant 也不为空（合成 viewer）', () => {
    vi.mocked(authApi.me).mockReturnValue(deferred<typeof userFixture>().promise)
    const user = useUserStore()
    expect(user.enterAdminView(viewState())).toBe(true)
    void user.ensureSession()
    expect(user.userInfo).toBeNull()
    expect(user.currentTenant).toMatchObject({ tenantId: 'tenant-x', role: 'viewer' })
  })
  it('只读视角下 selectTenant 抛错，全程不写 jogeoai:tenant:*', async () => {
    sessionStorage.setItem(ADMIN_VIEW_STORAGE_KEY, JSON.stringify(viewState()))
    vi.mocked(authApi.me).mockResolvedValue(adminUser())
    const user = useUserStore()
    await user.ensureSession()
    expect(() => user.selectTenant('tenant-b')).toThrow('只读视角下不能切换团队。')
    expect(user.ownTenantId).toBe('tenant-a')
    user.setAdminViewSite('site-y')
    user.updateAdminView({ viewSessionId: 'vs-2' })
    user.renameCurrentTenant('改名')
    expect(user.memberships[0].tenantName).toBe('测试团队 A')
    expect(localKeys()).toEqual([])
  })
  it('reset 清掉只读状态（内存与 sessionStorage）', async () => {
    sessionStorage.setItem(ADMIN_VIEW_STORAGE_KEY, JSON.stringify(viewState()))
    vi.mocked(authApi.me).mockResolvedValue(adminUser())
    const user = useUserStore()
    await user.ensureSession()
    vi.mocked(authApi.logout).mockResolvedValue(undefined)
    await user.logout()
    expect(user.adminView).toBeNull()
    expect(sessionStorage.getItem(ADMIN_VIEW_STORAGE_KEY)).toBeNull()
    expect(user.currentTenant).toBeUndefined()
  })
  it.each([
    ['不是系统管理员', { isSystemAdmin: false }],
    ['adminUserId 与当前用户不符', { userId: 'other-admin' }],
  ])('%s 时清掉只读状态', async (_name, patch) => {
    sessionStorage.setItem(ADMIN_VIEW_STORAGE_KEY, JSON.stringify(viewState()))
    vi.mocked(authApi.me).mockResolvedValue(adminUser(patch))
    const user = useUserStore()
    expect(user.adminView).not.toBeNull()
    await user.ensureSession()
    expect(user.adminView).toBeNull()
    expect(sessionStorage.getItem(ADMIN_VIEW_STORAGE_KEY)).toBeNull()
    expect(user.currentTenant?.role).not.toBe('viewer')
  })
  it('会话已读过时 enterAdminView 当场核对：不是本人创建的会话不进入', async () => {
    vi.mocked(authApi.me).mockResolvedValue(adminUser())
    const user = useUserStore()
    await user.ensureSession()
    expect(user.enterAdminView(viewState({ adminUserId: 'someone-else' }))).toBe(false)
    expect(user.adminView).toBeNull()
    expect(sessionStorage.getItem(ADMIN_VIEW_STORAGE_KEY)).toBeNull()
  })
  it('续期让 contextKey 变化；切品牌不变且写进 sessionStorage', async () => {
    sessionStorage.setItem(ADMIN_VIEW_STORAGE_KEY, JSON.stringify(viewState()))
    vi.mocked(authApi.me).mockResolvedValue(adminUser())
    const user = useUserStore()
    await user.ensureSession()
    const key = user.contextKey
    user.setAdminViewSite('site-y')
    expect(user.contextKey).toBe(key)
    expect(JSON.parse(sessionStorage.getItem(ADMIN_VIEW_STORAGE_KEY)!).siteId).toBe('site-y')
    user.updateAdminView({ viewSessionId: 'vs-2', expiresAt: '2026-12-12T10:00:00Z' })
    expect(user.contextKey).not.toBe(key)
    expect(user.adminView).toMatchObject({ viewSessionId: 'vs-2', siteId: 'site-y' })
    expect(JSON.parse(sessionStorage.getItem(ADMIN_VIEW_STORAGE_KEY)!).viewSessionId).toBe('vs-2')
  })
})
