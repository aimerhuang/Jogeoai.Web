import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { createRouter, createMemoryHistory } from 'vue-router'
import { installGuards } from '../src/router/guards'
import { authApi } from '../src/api/auth'
import { onboardingApi } from '../src/api/onboarding'
import { useAppStore } from '../src/stores/app'
import { useUserStore } from '../src/stores/user'
import { ApiError } from '../src/utils/request'
import { safeRedirect } from '../src/utils/format'
import { routes, stripLegacyKnowledgeTab } from '../src/router/routes'
import { clearResetToken, resetToken } from '../src/views/ResetPassword/token'
import { navigation } from '../src/router/navigation'
import { ADMIN_ENTRY_FALLBACK, adminNavigation } from '../src/router/adminNavigation'
import {
  ADMIN_VIEW_STORAGE_KEY,
  adminViewHandoffUrl,
  type AdminViewState,
} from '../src/utils/adminView'
import type { RouteRecordRaw } from 'vue-router'
import { storageFixture, userFixture } from './fixtures'
vi.mock('../src/api/auth', () => ({ authApi: { me: vi.fn() } }))
vi.mock('../src/api/onboarding', () => ({ onboardingApi: { summary: vi.fn() } }))
beforeEach(() => {
  vi.resetAllMocks()
  vi.stubGlobal('localStorage', storageFixture())
  vi.stubGlobal('sessionStorage', storageFixture())
  vi.stubGlobal('document', { title: '' })
  vi.mocked(onboardingApi.summary).mockResolvedValue({
    tenantId: 'tenant-a',
    tenant: null,
    brand: null,
    progress: null,
    teamConfigured: true,
    required: false,
  })
})
function setup() {
  const pinia = createPinia()
  setActivePinia(pinia)
  const component = { render: () => null }
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      ...routes
        .filter((route) =>
          [
            'Home',
            'FreeCheckEntry',
            'FreeCheckReport',
            'Register',
            'ResetPassword',
            'ForgotPassword',
          ].includes(String(route.name)),
        )
        .map((record) => ({ ...record, component })),
      { path: '/login', name: 'Login', component, meta: { guestOnly: true } },
      { path: '/overview', component, meta: { requiresAuth: true, title: '概览' } },
      {
        path: '/overview/citations',
        name: 'OverviewCitations',
        component,
        meta: { requiresAuth: true, requiresBrand: true, title: '引用来源' },
      },
      { path: '/content', name: 'Content', component, meta: { requiresAuth: true } },
      {
        path: '/team/overview',
        name: 'TeamOverview',
        component,
        meta: { requiresAuth: true, requiresBrand: false, sidebar: 'team' },
      },
      {
        path: '/team/metering',
        name: 'TeamMetering',
        component,
        meta: { requiresAuth: true, requiresBrand: false, sidebar: 'team' },
      },
      { path: '/onboarding', name: 'Onboarding', component, meta: { requiresAuth: true } },
      { path: '/subscription', name: 'Subscription', component, meta: { requiresAuth: true } },
      ...adminNavigation
        .flatMap((group) => group.items)
        .map(({ path, name }) => ({
          path,
          name,
          component,
          meta: { requiresAuth: true, requiresSystemAdmin: true, sidebar: 'admin' as const },
        })),
      { path: '/forbidden', name: 'Forbidden', component, meta: { requiresAuth: true } },
      {
        path: '/session-unavailable',
        name: 'SessionUnavailable',
        component,
        meta: { skipSession: true },
      },
    ],
  })
  installGuards(router, pinia)
  return router
}
describe('会话路由守卫', () => {
  it('访客保留首页与报告，已有工作空间从首页进入概览', async () => {
    vi.mocked(authApi.me).mockRejectedValue(new ApiError('未登录', 401, 'AUTH_REQUIRED'))
    const guest = setup()
    await guest.push('/')
    expect(guest.currentRoute.value.name).toBe('Home')
    await guest.push('/check/link')
    expect(guest.currentRoute.value.name).toBe('FreeCheckReport')
    vi.mocked(authApi.me).mockResolvedValue(userFixture)
    const signedIn = setup()
    await signedIn.push('/?redirect=/')
    expect(signedIn.currentRoute.value.path).toBe('/overview')
    await signedIn.push('/free-check')
    expect(signedIn.currentRoute.value.name).toBe('FreeCheckEntry')
  })
  it('新账号可从注册回到同份报告；进入工作空间时继续引导', async () => {
    vi.mocked(authApi.me).mockRejectedValue(new ApiError('未登录', 401, 'AUTH_REQUIRED'))
    const router = setup()
    await router.push({ name: 'Register', query: { redirect: '/check/link' } })
    expect(router.currentRoute.value.name).toBe('Register')
    useUserStore().$patch({ userInfo: userFixture, ownTenantId: 'tenant-a' })
    vi.mocked(onboardingApi.summary).mockResolvedValue({
      tenantId: 'tenant-a',
      required: true,
      teamConfigured: false,
    })
    await router.replace(safeRedirect(router.currentRoute.value.query.redirect))
    expect(router.currentRoute.value.fullPath).toBe('/check/link')
    expect(onboardingApi.summary).not.toHaveBeenCalled()
    await router.push({ name: 'Register', query: { redirect: '/check/again' } })
    expect(router.currentRoute.value.fullPath).toBe('/check/again')
    await router.push('/')
    expect(router.currentRoute.value.name).toBe('Onboarding')
  })
  it('读取引导过程中会话过期时回到登录页', async () => {
    vi.mocked(authApi.me).mockResolvedValue(userFixture)
    const router = setup()
    vi.mocked(onboardingApi.summary).mockImplementation(async () => {
      useUserStore().reset()
      throw new ApiError('登录过期', 401, 'AUTH_REQUIRED')
    })
    await router.push('/content')
    expect(router.currentRoute.value.name).toBe('Login')
  })
  it('未完成注册引导不能通过深链绕过品牌必填页', async () => {
    vi.mocked(authApi.me).mockResolvedValue(userFixture)
    vi.mocked(onboardingApi.summary).mockResolvedValue({
      tenantId: 'tenant-a',
      tenant: null,
      brand: null,
      progress: null,
      teamConfigured: false,
      required: true,
    })
    const router = setup()
    await router.push('/content')
    expect(router.currentRoute.value.name).toBe('Onboarding')
    await router.push('/login?redirect=/overview')
    expect(router.currentRoute.value.name).toBe('Onboarding')
  })
  it('无法读取引导状态时保留重试入口', async () => {
    vi.mocked(authApi.me).mockResolvedValue(userFixture)
    vi.mocked(onboardingApi.summary).mockRejectedValue(new ApiError('网络故障', 0, 'NETWORK'))
    const router = setup()
    await router.push('/overview')
    expect(router.currentRoute.value.name).toBe('SessionUnavailable')
  })
  it('未登录深链跳转登录并保留站内目的地', async () => {
    vi.mocked(authApi.me).mockRejectedValue(new ApiError('登录过期', 401, 'AUTH_REQUIRED'))
    const router = setup()
    await router.push('/content?status=active')
    expect(router.currentRoute.value.name).toBe('Login')
    expect(router.currentRoute.value.query.redirect).toBe('/content?status=active')
  })
  it('已登录恢复目标页，服务不可用转可重试页面', async () => {
    vi.mocked(authApi.me).mockResolvedValueOnce(userFixture)
    const router = setup()
    await router.push('/login?redirect=/content')
    expect(router.currentRoute.value.path).toBe('/content')
    vi.mocked(authApi.me).mockRejectedValueOnce(new ApiError('网络故障', 0, 'NETWORK'))
    const failingRouter = setup()
    await failingRouter.push('/overview')
    expect(failingRouter.currentRoute.value.name).toBe('SessionUnavailable')
  })
  it.each([
    'https://example.test',
    '//example.test',
    '/\\example.test',
    '/login',
    '/register',
    '/session-unavailable',
    '/LOGIN/',
    '/register/',
    '/reset-password',
    '/reset-password#token=abc',
    '/forgot-password',
  ])('拒绝不安全或循环跳转 %s', (path) => {
    expect(safeRedirect(path)).toBe('/overview')
  })
})

describe('设置新密码页路由', () => {
  beforeEach(() => clearResetToken())
  it('令牌收进内存并从地址里清掉；访客不读会话', async () => {
    const router = setup()
    await router.push('/reset-password#token=abc%2Bdef')
    expect(router.currentRoute.value.name).toBe('ResetPassword')
    expect(router.currentRoute.value.fullPath).toBe('/reset-password')
    expect(router.currentRoute.value.hash).toBe('')
    expect(resetToken.value).toBe('abc+def')
    expect(authApi.me).not.toHaveBeenCalled()
  })
  it('已登录且引导未完成的用户也停留在本页，不转首页或引导页', async () => {
    vi.mocked(authApi.me).mockResolvedValue(userFixture)
    const router = setup()
    await router.push('/overview')
    expect(router.currentRoute.value.path).toBe('/overview')
    vi.mocked(onboardingApi.summary).mockResolvedValue({
      tenantId: 'tenant-a',
      required: true,
      teamConfigured: false,
    })
    vi.mocked(onboardingApi.summary).mockClear()
    await router.push('/reset-password#token=signed-in')
    expect(router.currentRoute.value.fullPath).toBe('/reset-password')
    expect(resetToken.value).toBe('signed-in')
    expect(onboardingApi.summary).not.toHaveBeenCalled()
  })
  it('页面打开后只改片段：换成新令牌；片段里没有令牌时清空并同样清掉片段', async () => {
    const router = setup()
    await router.push('/reset-password#token=first')
    await router.push('/reset-password#token=second')
    expect(router.currentRoute.value.fullPath).toBe('/reset-password')
    expect(resetToken.value).toBe('second')
    await router.push('/reset-password#other=1')
    expect(router.currentRoute.value.fullPath).toBe('/reset-password')
    expect(resetToken.value).toBeNull()
  })
  it('其他页面的片段不受影响', async () => {
    vi.mocked(authApi.me).mockRejectedValue(new ApiError('未登录', 401, 'AUTH_REQUIRED'))
    const router = setup()
    await router.push('/free-check#token=abc')
    expect(router.currentRoute.value.fullPath).toBe('/free-check#token=abc')
    expect(resetToken.value).toBeNull()
  })
})

describe('忘记密码页路由', () => {
  beforeEach(() => clearResetToken())
  it('访客直接进入，不读会话；history state 里的邮箱不进地址栏', async () => {
    const router = setup()
    await router.push({ name: 'ForgotPassword', state: { email: 'qa@example.test' } })
    expect(router.currentRoute.value.name).toBe('ForgotPassword')
    expect(router.currentRoute.value.fullPath).toBe('/forgot-password')
    expect(authApi.me).not.toHaveBeenCalled()
  })
  it('已登录且引导未完成的用户也停留在本页，不转概览或引导页', async () => {
    vi.mocked(authApi.me).mockResolvedValue(userFixture)
    const router = setup()
    await router.push('/overview')
    vi.mocked(onboardingApi.summary).mockResolvedValue({
      tenantId: 'tenant-a',
      required: true,
      teamConfigured: false,
    })
    vi.mocked(onboardingApi.summary).mockClear()
    await router.push('/forgot-password')
    expect(router.currentRoute.value.name).toBe('ForgotPassword')
    expect(onboardingApi.summary).not.toHaveBeenCalled()
  })
  it('片段不会被当作重置令牌收走', async () => {
    const router = setup()
    await router.push('/forgot-password#token=abc')
    expect(router.currentRoute.value.fullPath).toBe('/forgot-password#token=abc')
    expect(resetToken.value).toBeNull()
  })
})

describe('套餐路由与管理员守卫', () => {
  const shell = routes.find((record) => record.path === '/' && record.meta?.requiresAuth)!
  const children = shell.children as typeof routes
  it('升级页、兑换页、兑换码管理页挂在 AppShell 下，不要求品牌；管理页要求系统管理员', () => {
    const byName = (name: string) => children.find((record) => record.name === name)!
    expect(byName('Subscription')).toMatchObject({ path: 'subscription' })
    expect(byName('Subscription').meta).toMatchObject({
      title: '套餐与积分',
      requiresAuth: true,
      requiresBrand: false,
      group: '工作空间',
    })
    expect(byName('SubscriptionRedeem')).toMatchObject({ path: 'subscription/redeem' })
    expect(byName('SubscriptionRedeem').meta).toMatchObject({
      title: '卡密兑换',
      requiresAuth: true,
      requiresBrand: false,
    })
    const real = createRouter({ history: createMemoryHistory(), routes })
    expect(real.resolve('/admin/devices').name).toBe('AdminDevices')
    expect(real.resolve('/admin/devices').meta).toMatchObject({
      sidebar: 'admin',
      requiresSystemAdmin: true,
    })
    expect(real.resolve('/admin/plan-codes').name).toBe('AdminPlanCodes')
    expect(real.resolve('/admin/plan-codes').meta).toMatchObject({
      sidebar: 'admin',
      title: '兑换码管理',
      requiresAuth: true,
      requiresBrand: false,
      requiresSystemAdmin: true,
    })
    expect(byName('Forbidden')).toMatchObject({ path: 'forbidden' })
  })
  it.each(['/admin/plan-codes?status=unused', '/admin/models'])(
    '非管理员访问 %s 转无权限视图并保留来源',
    async (path) => {
      vi.mocked(authApi.me).mockResolvedValue({ ...userFixture, isSystemAdmin: false })
      const router = setup()
      await router.push(path)
      expect(router.currentRoute.value.name).toBe('Forbidden')
      expect(router.currentRoute.value.query.from).toBe(path)
    },
  )
  it('系统管理员可进入管理页；普通用户可进入升级页', async () => {
    vi.mocked(authApi.me).mockResolvedValue({ ...userFixture, isSystemAdmin: true })
    const admin = setup()
    await admin.push('/admin/plan-codes')
    expect(admin.currentRoute.value.name).toBe('AdminPlanCodes')
    vi.mocked(authApi.me).mockResolvedValue(userFixture)
    const member = setup()
    await member.push('/subscription')
    expect(member.currentRoute.value.name).toBe('Subscription')
  })
  it('后台管理记住进入前的业务页面，独立于团队侧栏', async () => {
    vi.mocked(authApi.me).mockResolvedValue({ ...userFixture, isSystemAdmin: true })
    const router = setup()
    await router.push('/content?tab=mine')
    await router.push('/team/overview')
    await router.push('/admin/plan-codes')
    expect(useAppStore().sectionEntryFrom).toEqual({
      team: '/content?tab=mine',
      admin: '/content?tab=mine',
    })
  })
  it('两个二级区的返回项都回到业务页，不会互相指向对方', async () => {
    vi.mocked(authApi.me).mockResolvedValue({ ...userFixture, isSystemAdmin: true })
    const router = setup()
    const app = useAppStore()
    await router.push('/content?tab=mine')
    await router.push('/admin/plan-codes')
    // 后台页顶栏的「计量中心」直接进入团队管理。
    await router.push('/team/metering')
    expect(app.sectionEntryFrom).toEqual({ team: '/content?tab=mine', admin: '/content?tab=mine' })
    // 团队返回项回到业务页；之后在两个二级区之间来回切换，来源仍是业务页。
    await router.push(app.sectionEntryFrom.team!)
    expect(router.currentRoute.value.fullPath).toBe('/content?tab=mine')
    await router.push('/admin/plan-codes')
    await router.push('/team/metering')
    await router.push('/admin/plan-codes')
    expect(app.sectionEntryFrom).toEqual({ team: '/content?tab=mine', admin: '/content?tab=mine' })
  })
  it('直接打开后台再进入团队管理时没有来源，返回项使用默认页', async () => {
    vi.mocked(authApi.me).mockResolvedValue({ ...userFixture, isSystemAdmin: true })
    const router = setup()
    await router.push('/admin/plan-codes')
    await router.push('/team/metering')
    expect(useAppStore().sectionEntryFrom).toEqual({ team: null, admin: null })
  })
  it.each([
    [401, 'Login'],
    [503, 'SessionUnavailable'],
  ] as const)('模型配置深链经 %i 中转后，点击后台返回项进入概览', async (status, intermediate) => {
    const admin = { ...userFixture, isSystemAdmin: true }
    vi.mocked(authApi.me).mockRejectedValueOnce(new ApiError('会话不可用', status, 'SESSION_ERROR'))
    const router = setup()
    await router.push('/admin/models')
    expect(router.currentRoute.value.name).toBe(intermediate)
    const destination = safeRedirect(router.currentRoute.value.query.redirect)

    vi.mocked(authApi.me).mockResolvedValue(admin)
    await useUserStore().ensureSession(true)
    await router.replace(destination)
    expect(router.currentRoute.value.name).toBe('AdminModelConfig')
    await router.push(useAppStore().sectionEntryFrom.admin ?? ADMIN_ENTRY_FALLBACK)
    expect(router.currentRoute.value.fullPath).toBe('/overview')
  })
  it('未登录访问管理页仍先跳登录', async () => {
    vi.mocked(authApi.me).mockRejectedValue(new ApiError('登录过期', 401, 'AUTH_REQUIRED'))
    const router = setup()
    await router.push('/admin/plan-codes')
    expect(router.currentRoute.value.name).toBe('Login')
  })
})

describe('引用来源页路由', () => {
  const real = createRouter({ history: createMemoryHistory(), routes })
  it('挂在概览下，需要登录与品牌，标题「引用来源」', () => {
    const target = real.resolve('/overview/citations?tab=articles&range=30d')
    expect(target.name).toBe('OverviewCitations')
    expect(target.meta).toMatchObject({
      title: '引用来源',
      requiresAuth: true,
      requiresBrand: true,
      group: '品牌',
    })
    expect(target.query).toEqual({ tab: 'articles', range: '30d' })
    expect(real.resolve({ name: 'OverviewCitations', query: { tab: 'domains' } }).fullPath).toBe(
      '/overview/citations?tab=domains',
    )
    expect(real.resolve('/overview').meta).toMatchObject({
      title: '概览',
      requiresAuth: true,
      requiresBrand: true,
    })
  })
  it('不进侧边栏；与概览共用父路由，侧边栏「概览」在该页仍高亮', () => {
    const items = navigation.flatMap((group) => group.items)
    expect(items.map((item) => item.name as string)).not.toContain('OverviewCitations')
    expect(items.some((item) => item.path.startsWith('/overview/'))).toBe(false)
    const overview = real.resolve('/overview')
    const citations = real.resolve('/overview/citations')
    expect(overview.name).toBe('Overview')
    // 空路径子路由的激活规则：链接 /overview 的父记录出现在引用来源页的 matched 中
    expect(citations.matched[1]).toBe(overview.matched[1])
    expect(overview.matched.at(-1)!.path).toBe(overview.matched[1]!.path)
  })
  it('未登录深链跳登录并保留 tab 与筛选；未完成引导转引导页', async () => {
    vi.mocked(authApi.me).mockRejectedValue(new ApiError('登录过期', 401, 'AUTH_REQUIRED'))
    const router = setup()
    await router.push('/overview/citations?tab=articles&range=30d')
    expect(router.currentRoute.value.name).toBe('Login')
    expect(router.currentRoute.value.query.redirect).toBe(
      '/overview/citations?tab=articles&range=30d',
    )
    vi.mocked(authApi.me).mockResolvedValue(userFixture)
    const signedIn = setup()
    await signedIn.push('/overview/citations?tab=articles')
    expect(signedIn.currentRoute.value.name).toBe('OverviewCitations')
    vi.mocked(onboardingApi.summary).mockResolvedValue({
      tenantId: 'tenant-a',
      tenant: null,
      brand: null,
      progress: null,
      teamConfigured: false,
      required: true,
    })
    const onboarding = setup()
    await onboarding.push('/overview/citations')
    expect(onboarding.currentRoute.value.name).toBe('Onboarding')
  })
})

describe('团队管理路由', () => {
  const shell = routes.find((record) => record.path === '/' && record.meta?.requiresAuth)!
  const children = shell.children as typeof routes
  const team = children.find((record) => record.path === 'team')!
  const real = createRouter({ history: createMemoryHistory(), routes })
  it('父记录声明二级侧栏且不要求品牌；空路径子路由承担 Team 名并重定向到团队视图', () => {
    expect(team.name).toBeUndefined()
    expect(team.meta).toMatchObject({
      title: '团队管理',
      requiresAuth: true,
      requiresBrand: false,
      group: '工作空间',
      sidebar: 'team',
    })
    const index = (team.children as typeof routes).find((record) => record.path === '')!
    expect(index.name).toBe('Team')
    expect(index.redirect).toEqual({ name: 'TeamOverview' })
    expect(real.resolve({ name: 'Team' }).fullPath).toBe('/team')
  })
  it('子路由继承 sidebar / requiresBrand，自带标题与描述', () => {
    const cases: [string, string, string][] = [
      ['/team/overview', 'TeamOverview', '团队视图'],
      ['/team/metering', 'TeamMetering', '计量中心'],
      ['/team/settings', 'TeamSettings', '团队设置'],
      ['/team/brands', 'TeamBrands', '品牌管理'],
      ['/team/brands/new', 'TeamBrandCreate', '添加品牌'],
      ['/team/brands/site-1', 'TeamBrandDetail', '品牌管理'],
      ['/team/monitoring', 'TeamMonitoring', '大模型监控配置'],
      ['/team/api-keys', 'TeamApiKeys', 'OpenAPI Key'],
      ['/team/members', 'TeamMembers', '成员&邀请'],
      ['/team/logs', 'TeamLogs', '团队日志'],
    ]
    for (const [path, name, title] of cases) {
      const target = real.resolve(path)
      expect(target.name, path).toBe(name)
      expect(target.meta, path).toMatchObject({
        title,
        requiresAuth: true,
        requiresBrand: false,
        group: '工作空间',
        sidebar: 'team',
      })
    }
    expect(real.resolve('/team/brands/site-1').params).toEqual({ siteId: 'site-1' })
    // 品牌详情与品牌列表共用组件，侧栏「品牌管理」在详情页仍按前缀高亮
    expect(real.resolve('/team/brands/site-1').matched[1]).toBe(
      real.resolve('/team/brands').matched[1],
    )
  })
  it('大模型监控配置是独立页面（不再复用占位页），带副标题；其余三个占位项共用 Placeholder', () => {
    const records = team.children as typeof routes
    const byName = (name: string) => records.find((record) => record.name === name)!
    const placeholder = byName('TeamApiKeys').component
    expect(byName('TeamMembers').component).toBe(placeholder)
    expect(byName('TeamLogs').component).toBe(placeholder)
    const monitoring = byName('TeamMonitoring')
    expect(monitoring.component).not.toBe(placeholder)
    expect(monitoring.meta).toMatchObject({
      title: '大模型监控配置',
      description: '为团队默认或单个品牌配置监测模型、频率与积分预估',
    })
  })
  it('/credits 重定向到计量中心', () => {
    const credits = children.find((record) => record.path === 'credits')!
    expect(credits.name).toBe('Credits')
    expect(credits.redirect).toEqual({ name: 'TeamMetering' })
    expect(real.resolve({ name: 'TeamMetering' }).fullPath).toBe('/team/metering')
  })
  it('从业务页进入团队管理时记录来源；团队内跳转与直接深链不覆盖', async () => {
    vi.mocked(authApi.me).mockResolvedValue(userFixture)
    const router = setup()
    const app = useAppStore()
    await router.push('/team/overview')
    expect(router.currentRoute.value.name).toBe('TeamOverview')
    expect(app.teamEntryFrom).toBeNull()
    await router.push('/content?status=active')
    await router.push('/team/overview')
    expect(app.teamEntryFrom).toBe('/content?status=active')
    await router.push('/team/metering')
    expect(app.teamEntryFrom).toBe('/content?status=active')
    await router.push('/subscription')
    await router.push('/team/metering')
    expect(app.teamEntryFrom).toBe('/subscription')
  })
})

describe('品牌口碑路由', () => {
  const real = createRouter({ history: createMemoryHistory(), routes })
  it('挂在 AppShell 下，需要登录与品牌，导航在「可见度分析」之后', () => {
    const target = real.resolve('/reputation?view=day&platform=doubao_api%7Cdoubao%7Capi')
    expect(target.name).toBe('Reputation')
    expect(target.meta).toMatchObject({
      title: '品牌口碑',
      requiresAuth: true,
      requiresBrand: true,
      group: '数据',
    })
    expect(target.query).toEqual({ view: 'day', platform: 'doubao_api|doubao|api' })
    const items = navigation.flatMap((group) => group.items)
    const index = items.findIndex((item) => item.name === 'Reputation')
    expect(items[index - 1]?.name).toBe('Insights')
    expect(items[index]).toMatchObject({ path: '/reputation', title: '品牌口碑' })
  })
  it('未登录深链跳登录并保留筛选', async () => {
    vi.mocked(authApi.me).mockRejectedValue(new ApiError('登录过期', 401, 'AUTH_REQUIRED'))
    const router = setup()
    router.addRoute({
      path: '/reputation',
      name: 'Reputation',
      component: { render: () => null },
      meta: { requiresAuth: true, requiresBrand: true },
    })
    await router.push('/reputation?range=30d')
    expect(router.currentRoute.value.name).toBe('Login')
    expect(router.currentRoute.value.query.redirect).toBe('/reputation?range=30d')
  })
})

describe('品牌信息旧路由', () => {
  function realRouter() {
    const component = { render: () => null }
    // 只替换懒加载组件，保留真实的路由结构、重定向与 beforeEnter。
    const stub = (records: typeof routes): typeof routes =>
      records.map((record) => ({
        ...record,
        ...('component' in record && record.component ? { component } : {}),
        ...(record.children ? { children: stub(record.children as typeof routes) } : {}),
      })) as typeof routes
    return createRouter({ history: createMemoryHistory(), routes: stub(routes) })
  }
  it('/knowledge/products/new 与 /knowledge/products/:id 重定向到品牌知识库，丢弃产品参数', async () => {
    const router = realRouter()
    for (const path of ['/knowledge/products/new', '/knowledge/products/0d4e2c1a?tab=review']) {
      await router.push(path)
      expect(router.currentRoute.value.name).toBe('Knowledge')
      expect(router.currentRoute.value.fullPath).toBe('/knowledge')
    }
  })
  it('去掉遗留的 ?tab=，保留维度筛选等其他查询', async () => {
    const router = realRouter()
    await router.push('/knowledge?tab=products')
    expect(router.currentRoute.value.fullPath).toBe('/knowledge')
    await router.push('/overview')
    await router.push('/knowledge?tab=files&dimension=faq')
    expect(router.currentRoute.value.name).toBe('Knowledge')
    expect(router.currentRoute.value.query).toEqual({ dimension: 'faq' })
    await router.push('/overview')
    await router.push('/knowledge?dimension=audience')
    expect(router.currentRoute.value.fullPath).toBe('/knowledge?dimension=audience')
  })
  it('stripLegacyKnowledgeTab 只在带 tab 时改写', () => {
    const route = (query: Record<string, string>) =>
      ({ query, hash: '', name: 'Knowledge' }) as unknown as Parameters<
        typeof stripLegacyKnowledgeTab
      >[0]
    expect(stripLegacyKnowledgeTab(route({ dimension: 'faq' }))).toBe(true)
    expect(stripLegacyKnowledgeTab(route({ tab: 'files', dimension: 'faq' }))).toEqual({
      name: 'Knowledge',
      query: { dimension: 'faq' },
      hash: '',
      replace: true,
    })
  })
})

describe('网页采集记录路由（已下线）', () => {
  it('不再注册列表与详情路由，提问管理仍可进入', () => {
    const real = createRouter({ history: createMemoryHistory(), routes })
    const names = real.getRoutes().map((route) => route.name)
    expect(names).not.toContain('PromptWebRuns')
    expect(names).not.toContain('PromptWebRunDetail')
    expect(real.resolve('/prompts').name).toBe('Prompts')
    expect(real.resolve('/prompts/web-runs').name).not.toBe('Prompts')
  })
})

describe('跨租户只读视角路由', () => {
  const stub = { render: () => null }
  /** 真实路由表，组件换成空组件（保留重定向与 meta）。 */
  function stubRoutes(records: RouteRecordRaw[]): RouteRecordRaw[] {
    return records.map((record) => {
      const copy = { ...record } as RouteRecordRaw & {
        component?: unknown
        children?: RouteRecordRaw[]
      }
      if ('component' in record && record.component) copy.component = stub
      if (record.children) copy.children = stubRoutes(record.children)
      return copy as RouteRecordRaw
    })
  }
  function setupFull() {
    const pinia = createPinia()
    setActivePinia(pinia)
    const router = createRouter({ history: createMemoryHistory(), routes: stubRoutes(routes) })
    installGuards(router, pinia)
    return router
  }
  const admin = { ...userFixture, isSystemAdmin: true }
  // 交接守卫按浏览器时钟拒绝过期片段，这里用一个不会过期的时间，测试不随日期失效。
  const state = (patch: Partial<AdminViewState> = {}): AdminViewState => ({
    viewSessionId: 'vs-1',
    tenantId: 'tenant-x',
    tenantName: '优联科技',
    tenantStatus: 'active',
    isSystemTenant: false,
    expiresAt: '2099-12-31T00:00:00Z',
    siteId: 'site-x',
    reason: '客户咨询 & 复核',
    adminUserId: 'user-a',
    ...patch,
  })
  it('交接地址写入状态并转到 /overview，片段不留在地址里；不读引导状态', async () => {
    vi.mocked(authApi.me).mockResolvedValue(admin)
    vi.mocked(onboardingApi.summary).mockResolvedValue({
      tenantId: 'tenant-x',
      tenant: null,
      brand: null,
      progress: null,
      required: true,
      teamConfigured: false,
    })
    const router = setupFull()
    await router.push(adminViewHandoffUrl(state()))
    expect(router.currentRoute.value.name).toBe('Overview')
    expect(router.currentRoute.value.fullPath).toBe('/overview')
    expect(router.currentRoute.value.hash).toBe('')
    expect(useUserStore().adminView).toEqual(state())
    expect(JSON.parse(sessionStorage.getItem(ADMIN_VIEW_STORAGE_KEY)!)).toEqual(state())
    // 引导未完成也能进概览，且不调用 GET /onboarding（不在放行清单内）。
    expect(onboardingApi.summary).not.toHaveBeenCalled()
    expect(localStorage.getItem('jogeoai:tenant:user-a')).toBeNull()
  })
  it('无效片段不写状态，去掉片段停在落地页', async () => {
    vi.mocked(authApi.me).mockResolvedValue(admin)
    const router = setupFull()
    await router.push('/admin-view/enter#av=broken')
    expect(router.currentRoute.value.name).toBe('AdminViewEnter')
    expect(router.currentRoute.value.hash).toBe('')
    expect(router.currentRoute.value.query).toEqual({})
    expect(useUserStore().adminView).toBeNull()
    expect(sessionStorage.getItem(ADMIN_VIEW_STORAGE_KEY)).toBeNull()
  })
  it('过期的交接片段不写状态，停在落地页并带 expired=1', async () => {
    vi.mocked(authApi.me).mockResolvedValue(admin)
    const router = setupFull()
    await router.push(adminViewHandoffUrl(state({ expiresAt: '2020-01-01T00:00:00Z' })))
    expect(router.currentRoute.value.name).toBe('AdminViewEnter')
    expect(router.currentRoute.value.fullPath).toBe('/admin-view/enter?expired=1')
    expect(useUserStore().adminView).toBeNull()
    expect(sessionStorage.getItem(ADMIN_VIEW_STORAGE_KEY)).toBeNull()
    expect(localStorage.getItem('jogeoai:tenant:user-a')).toBeNull()
  })
  it('普通用户打开交接地址：状态在读会话后被清掉，按自己的团队进入', async () => {
    vi.mocked(authApi.me).mockResolvedValue(userFixture)
    const router = setupFull()
    await router.push(adminViewHandoffUrl(state()))
    expect(useUserStore().adminView).toBeNull()
    expect(sessionStorage.getItem(ADMIN_VIEW_STORAGE_KEY)).toBeNull()
    expect(useUserStore().tenantId).toBe('tenant-a')
    expect(router.currentRoute.value.name).toBe('Overview')
    // 普通标签页的守卫照常读引导状态。
    expect(onboardingApi.summary).toHaveBeenCalled()
    await router.push('/admin-view/enter')
    expect(router.currentRoute.value.name).toBe('Forbidden')
  })
  it.each([
    '/content',
    '/content/studio',
    '/sources',
    '/sources?tab=domains',
    '/knowledge',
    '/onboarding',
    '/admin/tenants',
    '/admin/plan-codes',
    '/admin/rankings',
    '/admin/monitoring',
    '/admin/alerts',
    '/admin/login-providers',
    '/team/brands/new',
    '/free-check',
    '/check/link',
    '/admin-view/enter',
    '/account/security',
  ])('只读视角下 %s 转回概览', async (path) => {
    sessionStorage.setItem(ADMIN_VIEW_STORAGE_KEY, JSON.stringify(state()))
    vi.mocked(authApi.me).mockResolvedValue(admin)
    const router = setupFull()
    await router.push(path)
    expect(router.currentRoute.value.name).toBe('Overview')
    expect(onboardingApi.summary).not.toHaveBeenCalled()
  })
  it.each([
    ['/overview/citations', 'OverviewCitations'],
    ['/prompts', 'Prompts'],
    ['/insights', 'Insights'],
    ['/reputation', 'Reputation'],
    ['/model-answer', 'ModelAnswer'],
    ['/team', 'TeamOverview'],
    ['/team/metering', 'TeamMetering'],
    ['/credits', 'TeamMetering'],
    ['/team/settings', 'TeamSettings'],
    ['/team/brands', 'TeamBrands'],
    ['/team/brands/site-x', 'TeamBrandDetail'],
    ['/team/monitoring', 'TeamMonitoring'],
    ['/team/members', 'TeamMembers'],
    ['/subscription', 'Subscription'],
    ['/subscription/redeem', 'SubscriptionRedeem'],
    ['/no-such-page', 'NotFound'],
  ])('只读视角下 %s 可进入', async (path, name) => {
    sessionStorage.setItem(ADMIN_VIEW_STORAGE_KEY, JSON.stringify(state()))
    vi.mocked(authApi.me).mockResolvedValue(admin)
    const router = setupFull()
    await router.push(path)
    expect(router.currentRoute.value.name).toBe(name)
  })
  it('账号与安全：未登录转登录页并保留目的地；引导未完成也可进入', async () => {
    vi.mocked(authApi.me).mockRejectedValue(new ApiError('未登录', 401, 'AUTH_REQUIRED'))
    const guest = setupFull()
    await guest.push('/account/security')
    expect(guest.currentRoute.value.name).toBe('Login')
    expect(guest.currentRoute.value.query.redirect).toBe('/account/security')
    vi.mocked(authApi.me).mockResolvedValue(userFixture)
    vi.mocked(onboardingApi.summary).mockResolvedValue({
      tenantId: 'tenant-a',
      tenant: null,
      brand: null,
      progress: null,
      required: true,
      teamConfigured: false,
    })
    const member = setupFull()
    await member.push('/account/security')
    expect(member.currentRoute.value.name).toBe('AccountSecurity')
  })
  it('普通标签页的守卫行为不变：后台路由要求管理员，内容页照常可进', async () => {
    vi.mocked(authApi.me).mockResolvedValue(userFixture)
    const router = setupFull()
    await router.push('/content')
    expect(router.currentRoute.value.name).toBe('Content')
    await router.push('/admin/tenants')
    expect(router.currentRoute.value.name).toBe('Forbidden')
    vi.mocked(authApi.me).mockResolvedValue(admin)
    const adminRouter = setupFull()
    await adminRouter.push('/admin/tenants')
    expect(adminRouter.currentRoute.value.name).toBe('AdminTenants')
  })
  it('后台「登录方式」：非管理员转无权限页，系统管理员可进入', async () => {
    vi.mocked(authApi.me).mockResolvedValue(userFixture)
    const member = setupFull()
    await member.push('/admin/login-providers')
    expect(member.currentRoute.value.name).toBe('Forbidden')
    vi.mocked(authApi.me).mockResolvedValue(admin)
    const adminRouter = setupFull()
    await adminRouter.push('/admin/login-providers')
    expect(adminRouter.currentRoute.value.name).toBe('AdminLoginProviders')
  })
  it('谷歌登录失败落到 /login?authError=…：未登录照常进入登录页，参数保留给页面读取', async () => {
    vi.mocked(authApi.me).mockRejectedValue(new ApiError('未登录', 401, 'AUTH_REQUIRED'))
    const router = setupFull()
    await router.push('/login?authError=GOOGLE_LOGIN_CANCELLED&redirect=/content')
    expect(router.currentRoute.value.name).toBe('Login')
    expect(router.currentRoute.value.query).toEqual({
      authError: 'GOOGLE_LOGIN_CANCELLED',
      redirect: '/content',
    })
  })
})
