import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { authApi } from '../src/api/auth'
import { adminViewApi } from '../src/api/adminView'
import { useUserStore } from '../src/stores/user'
import { useAdminViewStore } from '../src/stores/adminView'
import { ApiError } from '../src/utils/request'
import {
  ADMIN_VIEW_STORAGE_KEY,
  parseAdminViewHandoff,
  type AdminViewState,
} from '../src/utils/adminView'
import { useAdminViewEntry } from '../src/composables/useAdminViewEntry'
import { deferred, storageFixture, userFixture } from './fixtures'
vi.mock('../src/api/auth', () => ({ authApi: { me: vi.fn() } }))
vi.mock('../src/api/adminView', () => ({ adminViewApi: { start: vi.fn(), end: vi.fn() } }))

const TENANT = '11111111-2222-4333-8444-555555555555'
const state = (patch: Partial<AdminViewState> = {}): AdminViewState => ({
  viewSessionId: 'vs-1',
  tenantId: TENANT,
  tenantName: '优联科技',
  tenantStatus: 'active',
  isSystemTenant: false,
  expiresAt: '2026-12-12T09:00:00Z',
  siteId: 'site-x',
  reason: '例行巡检',
  adminUserId: 'user-a',
  ...patch,
})
const session = (patch: Record<string, unknown> = {}) => ({
  viewSessionId: 'vs-2',
  tenant: { tenantId: TENANT, name: '优联科技（改名）', status: 'frozen', isSystemTenant: false },
  siteId: 'site-x',
  expiresAt: '2026-12-12T10:00:00Z',
  ...patch,
})

async function setup() {
  sessionStorage.setItem(ADMIN_VIEW_STORAGE_KEY, JSON.stringify(state()))
  vi.mocked(authApi.me).mockResolvedValue({ ...userFixture, isSystemAdmin: true })
  const user = useUserStore()
  await user.ensureSession()
  const store = useAdminViewStore()
  const navigate = vi.fn()
  store.setNavigator(navigate)
  return { user, store, navigate }
}

beforeEach(() => {
  vi.resetAllMocks()
  vi.stubGlobal('localStorage', storageFixture())
  vi.stubGlobal('sessionStorage', storageFixture())
  setActivePinia(createPinia())
})

describe('只读视角：退出', () => {
  it.each([
    [
      '200 changed=true',
      () => Promise.resolve({ viewSessionId: 'vs-1', changed: true, endedAt: 'x' }),
    ],
    [
      '200 changed=false',
      () => Promise.resolve({ viewSessionId: 'vs-1', changed: false, endedAt: 'x' }),
    ],
    [
      '404 ADMIN_VIEW_SESSION_NOT_FOUND',
      () => Promise.reject(new ApiError('视图会话不存在。', 404, 'ADMIN_VIEW_SESSION_NOT_FOUND')),
    ],
    [
      '503 ADMIN_VIEW_SCHEMA_NOT_MIGRATED',
      () => Promise.reject(new ApiError('未迁移', 503, 'ADMIN_VIEW_SCHEMA_NOT_MIGRATED')),
    ],
    ['网络失败', () => Promise.reject(new ApiError('无法连接', 0, 'UNKNOWN_ERROR'))],
  ])('%s：照常清状态并整页跳回后台', async (name, result) => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const { store, navigate } = await setup()
    vi.mocked(adminViewApi.end).mockImplementation(result as never)
    await store.exit()
    expect(adminViewApi.end).toHaveBeenCalledWith('vs-1')
    expect(sessionStorage.getItem(ADMIN_VIEW_STORAGE_KEY)).toBeNull()
    expect(navigate).toHaveBeenCalledWith(`/admin/tenants?tenant=${TENANT}`)
    // 只有真正的失败记一条警告；已结束（changed=false、404）不提示。
    expect(warn).toHaveBeenCalledTimes(name.startsWith('503') || name === '网络失败' ? 1 : 0)
    warn.mockRestore()
  })
  it('重复点击只发一次结束请求', async () => {
    const { store, navigate } = await setup()
    vi.mocked(adminViewApi.end).mockResolvedValue({
      viewSessionId: 'vs-1',
      changed: true,
      endedAt: 'x',
    })
    await Promise.all([store.exit(), store.exit()])
    expect(adminViewApi.end).toHaveBeenCalledTimes(1)
    expect(navigate).toHaveBeenCalledTimes(1)
  })
})

describe('只读视角：到期与续期', () => {
  it('unavailable 不被 expired 覆盖', async () => {
    const { store } = await setup()
    store.requireSession()
    expect(store.blocked).toBe('expired')
    store.markUnavailable('TENANT_NOT_FOUND')
    store.requireSession()
    expect(store.blocked).toBe('unavailable')
    expect(store.unavailableCode).toBe('TENANT_NOT_FOUND')
  })
  it('不在只读视角时回调不改变状态', () => {
    const store = useAdminViewStore()
    store.requireSession()
    store.markUnavailable('ADMIN_REQUIRED')
    expect(store.blocked).toBeNull()
  })
  it('续期成功：用响应更新状态（品牌保持当前选择）、contextKey 变化、对话框关闭', async () => {
    const { user, store } = await setup()
    user.setAdminViewSite('site-y')
    store.requireSession()
    const key = user.contextKey
    vi.mocked(adminViewApi.start).mockResolvedValue(session({ siteId: 'site-y' }) as never)
    expect(await store.renew('  客户咨询  ')).toBe(true)
    expect(adminViewApi.start).toHaveBeenCalledWith({
      tenantId: TENANT,
      siteId: 'site-y',
      reason: '客户咨询',
    })
    expect(user.adminView).toMatchObject({
      viewSessionId: 'vs-2',
      tenantName: '优联科技（改名）',
      tenantStatus: 'frozen',
      expiresAt: '2026-12-12T10:00:00Z',
      siteId: 'site-y',
      reason: '客户咨询',
      adminUserId: 'user-a',
    })
    expect(user.contextKey).not.toBe(key)
    expect(store.blocked).toBeNull()
    expect(JSON.parse(sessionStorage.getItem(ADMIN_VIEW_STORAGE_KEY)!).viewSessionId).toBe('vs-2')
  })
  it('原因为空：提示在原因下方，不发请求', async () => {
    const { store } = await setup()
    store.requireSession()
    expect(await store.renew('   ')).toBe(false)
    expect(store.reasonError).toBe('请填写查看原因')
    expect(adminViewApi.start).not.toHaveBeenCalled()
    expect(store.blocked).toBe('expired')
  })
  it('503 ADMIN_VIEW_SCHEMA_NOT_MIGRATED 留在续期对话框里，可重试，不转为「无法继续」', async () => {
    const { store, user } = await setup()
    store.requireSession()
    vi.mocked(adminViewApi.start).mockRejectedValueOnce(
      new ApiError('未迁移', 503, 'ADMIN_VIEW_SCHEMA_NOT_MIGRATED'),
    )
    expect(await store.renew('例行巡检')).toBe(false)
    expect(store.blocked).toBe('expired')
    expect(store.renewError).toBe('只读视角尚未启用：服务端缺少视图会话表的迁移。')
    expect(user.adminView?.viewSessionId).toBe('vs-1')
    vi.mocked(adminViewApi.start).mockResolvedValueOnce(session() as never)
    expect(await store.renew('例行巡检')).toBe(true)
    expect(store.renewError).toBe('')
    expect(store.blocked).toBeNull()
  })
  it('INVALID_REASON 显示在原因下方', async () => {
    const { store } = await setup()
    store.requireSession()
    vi.mocked(adminViewApi.start).mockRejectedValue(new ApiError('x', 400, 'INVALID_REASON'))
    expect(await store.renew('例行巡检')).toBe(false)
    expect(store.reasonError).toContain('原因无效')
    expect(store.renewError).toBe('')
  })
  it.each([
    [403, 'ADMIN_REQUIRED'],
    [404, 'TENANT_NOT_FOUND'],
  ])('续期收到 %s %s 转为只能退出', async (status, code) => {
    const { store } = await setup()
    store.requireSession()
    vi.mocked(adminViewApi.start).mockRejectedValue(new ApiError('x', status, code))
    expect(await store.renew('例行巡检')).toBe(false)
    expect(store.blocked).toBe('unavailable')
    expect(store.unavailableCode).toBe(code)
  })
  it('当前品牌已不属于该团队（404 RESOURCE_NOT_FOUND）：不带品牌再试一次', async () => {
    const { store, user } = await setup()
    store.requireSession()
    vi.mocked(adminViewApi.start)
      .mockRejectedValueOnce(new ApiError('x', 404, 'RESOURCE_NOT_FOUND'))
      .mockResolvedValueOnce(session({ siteId: null }) as never)
    expect(await store.renew('例行巡检')).toBe(true)
    expect(vi.mocked(adminViewApi.start).mock.calls.map(([body]) => body.siteId)).toEqual([
      'site-x',
      null,
    ])
    expect(user.adminView?.siteId).toBe('')
  })
})

describe('只读视角：后台入口（useAdminViewEntry）', () => {
  /** 预开的空白标签页替身。 */
  function fakeTab() {
    return {
      closed: false,
      opener: {} as unknown,
      location: { href: '' },
      close: vi.fn(),
    }
  }
  async function entrySetup(tab: ReturnType<typeof fakeTab> | null) {
    vi.mocked(authApi.me).mockResolvedValue({ ...userFixture, isSystemAdmin: true })
    const user = useUserStore()
    await user.ensureSession()
    const open = vi.fn(() => tab as unknown as Window | null)
    const entry = useAdminViewEntry(() => ({ open, origin: 'https://app.example.test' }))
    entry.open({ tenantId: TENANT, tenantName: '优联科技', siteId: 'site-x', siteName: '优联' })
    return { user, entry, open }
  }
  it('原因为空：提示在原因下方，不开标签页、不发请求', async () => {
    const { entry, open } = await entrySetup(fakeTab())
    entry.reason.value = '   '
    expect(await entry.submit()).toBe(false)
    expect(entry.reasonError.value).toBe('请填写查看原因')
    expect(open).not.toHaveBeenCalled()
    expect(adminViewApi.start).not.toHaveBeenCalled()
    expect(entry.target.value).not.toBeNull()
  })
  it('成功：在请求返回之前同步预开标签页，断开 opener 后跳到交接地址；本标签页不写任何只读状态', async () => {
    const tab = fakeTab()
    const { user, entry, open } = await entrySetup(tab)
    const pending = deferred<never>()
    vi.mocked(adminViewApi.start).mockReturnValue(pending.promise)
    entry.reason.value = '  客户咨询  '
    const submitted = entry.submit()
    // 点击事件里同步打开，等接口返回后再开会被浏览器拦截。
    expect(open).toHaveBeenCalledWith('', '_blank')
    expect(adminViewApi.start).toHaveBeenCalledWith({
      tenantId: TENANT,
      siteId: 'site-x',
      reason: '客户咨询',
    })
    pending.resolve(session() as never)
    expect(await submitted).toBe(true)
    expect(tab.opener).toBeNull()
    expect(tab.close).not.toHaveBeenCalled()
    const url = new URL(tab.location.href)
    expect(url.origin).toBe('https://app.example.test')
    expect(url.pathname).toBe('/admin-view/enter')
    expect(parseAdminViewHandoff(url.hash)).toMatchObject({
      viewSessionId: 'vs-2',
      tenantId: TENANT,
      siteId: 'site-x',
      reason: '客户咨询',
      adminUserId: 'user-a',
    })
    expect(entry.target.value).toBeNull()
    // 原标签页停在后台：不进入只读视角，不写 sessionStorage / localStorage 的团队与品牌偏好。
    expect(user.adminView).toBeNull()
    expect(sessionStorage.getItem(ADMIN_VIEW_STORAGE_KEY)).toBeNull()
    expect(localStorage.getItem('jogeoai:tenant:user-a')).toBeNull()
    expect(user.ownTenantId).toBe('tenant-a')
  })
  it('创建失败（503 未迁移）：关掉预开的标签页，错误留在对话框里，可重试', async () => {
    const tab = fakeTab()
    const { entry } = await entrySetup(tab)
    vi.mocked(adminViewApi.start).mockRejectedValue(
      new ApiError('未迁移', 503, 'ADMIN_VIEW_SCHEMA_NOT_MIGRATED'),
    )
    entry.reason.value = '例行巡检'
    expect(await entry.submit()).toBe(false)
    expect(tab.close).toHaveBeenCalled()
    expect(tab.location.href).toBe('')
    expect(entry.error.value).toBe('只读视角尚未启用：服务端缺少视图会话表的迁移。')
    expect(entry.target.value).not.toBeNull()
    expect(entry.submitting.value).toBe(false)
  })
  it('INVALID_REASON 显示在原因下方', async () => {
    const { entry } = await entrySetup(fakeTab())
    vi.mocked(adminViewApi.start).mockRejectedValue(new ApiError('x', 400, 'INVALID_REASON'))
    entry.reason.value = '例行巡检'
    expect(await entry.submit()).toBe(false)
    expect(entry.reasonError.value).toContain('原因无效')
    expect(entry.error.value).toBe('')
  })
  it('标签页被拦截：成功后给出「在新标签页打开」的链接，对话框不关', async () => {
    const { entry } = await entrySetup(null)
    vi.mocked(adminViewApi.start).mockResolvedValue(session() as never)
    entry.reason.value = '例行巡检'
    expect(await entry.submit()).toBe(false)
    expect(entry.blockedUrl.value).toMatch(/^https:\/\/app\.example\.test\/admin-view\/enter#av=/)
    expect(entry.target.value).not.toBeNull()
    expect(sessionStorage.getItem(ADMIN_VIEW_STORAGE_KEY)).toBeNull()
  })
})
