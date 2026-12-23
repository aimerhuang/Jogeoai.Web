import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { effectScope, ref } from 'vue'
import { createPinia, setActivePinia } from 'pinia'
import { toast } from 'vue-sonner'
import request, { ApiError, TENANT_FROZEN_MESSAGE } from '@/utils/request'
import type { AdminTenant, AdminTenantDetail, AdminTenantMember } from '@/api/adminTenants'
import { useUserStore } from '@/stores/user'
import { useTenantDetail } from '@/views/Admin/Tenants/useTenantDetail'
import { useTenantsPage } from '@/views/Admin/Tenants/useTenantsPage'
import { userFixture } from './fixtures'
import {
  actionBlocker,
  actionSpec,
  buildQuery,
  EMPTY_FILTERS,
  ERROR_MESSAGES,
  exceedDecision,
  expiryTag,
  filtersFromQuery,
  filtersToQuery,
  formatCredits,
  freezeActorText,
  hasFilters,
  ledgerTypeLabel,
  memberToast,
  memberUserLink,
  monitoringState,
  overLimitText,
  pageQuery,
  parseDays,
  parseMemberTarget,
  planChangeText,
  REFRESH_ON_ERROR,
  replaceRow,
  selectedFromQuery,
  statusLabel,
  statusToast,
  subscriptionEventLabel,
  subscriptionSourceLabel,
  tenantErrorMessage,
  tenantSitesLink,
  usageExceeded,
  usageText,
  validateMemberEmail,
  type TenantFilters,
} from '@/views/Admin/Tenants/logic'

// 组合函数的用例走真实的接口封装，只把请求层换成桩：可以直接断言发出的地址和请求体。
vi.mock('vue-sonner', () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }))
vi.mock('@/utils/request', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/utils/request')>()),
  default: { get: vi.fn(), post: vi.fn(), put: vi.fn(), patch: vi.fn(), delete: vi.fn() },
}))
const routing = vi.hoisted(() => ({
  route: { query: {} as Record<string, unknown> },
  replace: vi.fn(),
}))
vi.mock('vue-router', () => ({
  useRoute: () => routing.route,
  useRouter: () => ({ replace: routing.replace }),
}))

const TENANT = '7b000000-0000-4000-8000-000000000002'
const OTHER_TENANT = '7b000000-0000-4000-8000-000000000003'
const USER = '5a000000-0000-4000-8000-000000000001'
const filters = (overrides: Partial<TenantFilters> = {}): TenantFilters => ({
  ...EMPTY_FILTERS,
  ...overrides,
})
const member = (overrides: Partial<AdminTenantMember> = {}): AdminTenantMember => ({
  userId: USER,
  email: 'li@example.com',
  displayName: '李雷',
  role: 'member',
  status: 'active',
  userStatus: 'active',
  joinedAt: '2026-11-01T00:00:00Z',
  ...overrides,
})
const detail = (
  tenant: Partial<AdminTenantDetail['tenant']> = {},
  members: AdminTenantMember[] = [member()],
): AdminTenantDetail => ({
  tenant: {
    tenantId: TENANT,
    name: '施罗德工业',
    status: 'active',
    isSystem: false,
    createdAt: '2026-11-01T00:00:00Z',
    updatedAt: '2026-12-01T00:00:00Z',
    freeze: null,
    ...tenant,
  },
  members: { items: members, total: members.length },
  subscription: null,
  credits: {
    available: 0,
    reserved: 0,
    lifetimeGranted: 0,
    lifetimeCaptured: 0,
    recentEntries: [],
  },
  brands: { items: [], total: 0 },
  features: {
    activeMcpTokenCount: 0,
    appChannelOpen: false,
    isFreeCheckTenant: false,
    planFeatures: null,
  },
})
const row = (overrides: Partial<AdminTenant> = {}): AdminTenant => ({
  tenantId: TENANT,
  name: '施罗德工业',
  status: 'active',
  isSystem: false,
  appChannelOpen: false,
  availableCredits: 100,
  reservedCredits: 0,
  brands: { current: 1, limit: 3 },
  prompts: { current: 10, limit: null },
  members: { current: 3, limit: 3 },
  checksLast7Days: 12,
  createdAt: '2026-11-01T00:00:00Z',
  owner: { userId: USER, email: 'li@example.com', displayName: '李雷' },
  plan: { code: 'starter', name: '入门版', expiresAt: '2026-12-31T00:00:00Z', expiryState: 'none' },
  ...overrides,
})

describe('筛选与 URL', () => {
  it('默认值不写进 URL；app 用 1 / 0；搜索词去首尾空白', () => {
    expect(filtersToQuery(EMPTY_FILTERS)).toEqual({})
    expect(hasFilters(EMPTY_FILTERS)).toBe(false)
    expect(
      filtersToQuery(
        filters({
          q: '  优联 ',
          status: 'frozen',
          planCode: 'pro',
          expiry: 'expired',
          memberEmail: 'li@example.com',
          app: 'no',
        }),
      ),
    ).toEqual({
      q: '优联',
      status: 'frozen',
      plan: 'pro',
      expiry: 'expired',
      member: 'li@example.com',
      app: '0',
    })
  })
  it('days 只在「即将到期」时写入，且默认值 7 不写', () => {
    expect(filtersToQuery(filters({ expiry: 'expiring' }))).toEqual({ expiry: 'expiring' })
    expect(filtersToQuery(filters({ expiry: 'expiring', days: 30 }))).toEqual({
      expiry: 'expiring',
      days: '30',
    })
    expect(filtersToQuery(filters({ expiry: 'expired', days: 30 }))).toEqual({ expiry: 'expired' })
    expect(filtersToQuery(filters({ days: 30 }))).toEqual({})
    expect(hasFilters(filters({ days: 30 }))).toBe(false)
  })
  it('从 URL 还原时丢弃未知取值、非法邮箱和超范围天数，搜索词按字符截到 200', () => {
    expect(
      filtersFromQuery({
        q: 'a',
        status: 'suspended',
        plan: 'Pro Max',
        expiry: 'soon',
        days: '30',
        member: 'not-an-email',
        app: 'true',
      }),
    ).toEqual(filters({ q: 'a' }))
    expect(filtersFromQuery({ expiry: 'expiring', days: '91' }).days).toBe(7)
    expect(filtersFromQuery({ expiry: 'expiring', days: '0' }).days).toBe(7)
    expect(filtersFromQuery({ expiry: 'expiring', days: '1.5' }).days).toBe(7)
    expect(filtersFromQuery({ expiry: 'expiring', days: '90' }).days).toBe(90)
    expect(
      filtersFromQuery({ status: 'frozen', plan: 'free_trial', member: 'A@b.co', app: '1' }),
    ).toEqual(
      filters({ status: 'frozen', planCode: 'free_trial', memberEmail: 'A@b.co', app: 'yes' }),
    )
    expect([...filtersFromQuery({ q: '租'.repeat(250) }).q]).toHaveLength(200)
  })
  it('请求参数：搜索词整串是 GUID 时发 tenantId 而不是 q', () => {
    expect(buildQuery(EMPTY_FILTERS)).toEqual({})
    expect(buildQuery(filters({ q: ` ${TENANT.toUpperCase()} ` }))).toEqual({
      tenantId: TENANT.toUpperCase(),
    })
    expect(buildQuery(filters({ q: TENANT.slice(0, 20) }))).toEqual({ q: TENANT.slice(0, 20) })
    expect(buildQuery(filters({ q: 'tenant-a' }))).toEqual({ q: 'tenant-a' })
  })
  it('请求参数：expiringWithinDays 只随「即将到期」发送，默认 7 不发；appChannelOpen 为布尔值', () => {
    expect(buildQuery(filters({ expiry: 'expiring' }))).toEqual({ expiry: 'expiring' })
    expect(buildQuery(filters({ expiry: 'expiring', days: 14 }))).toEqual({
      expiry: 'expiring',
      expiringWithinDays: 14,
    })
    expect(buildQuery(filters({ expiry: 'expired', days: 14 }))).toEqual({ expiry: 'expired' })
    expect(
      buildQuery(
        filters({ status: 'active', planCode: 'basic', memberEmail: 'a@b.co', app: 'yes' }),
      ),
    ).toEqual({
      status: 'active',
      planCode: 'basic',
      memberEmail: 'a@b.co',
      appChannelOpen: true,
    })
    expect(buildQuery(filters({ app: 'no' }))).toEqual({ appChannelOpen: false })
  })
  it('天数只接受 1–90 的整数', () => {
    expect(parseDays('1')).toBe(1)
    expect(parseDays(90)).toBe(90)
    for (const value of ['', '0', '91', '7.5', '-3', 'abc', '007', null, undefined])
      expect(parseDays(value)).toBeNull()
  })
  it('成员邮箱：空串清除条件，格式不合法给出提示', () => {
    expect(validateMemberEmail('  ')).toEqual({ value: '' })
    expect(validateMemberEmail(' li@example.com ')).toEqual({ value: 'li@example.com' })
    for (const value of ['li', 'li@', '@example.com', 'li@example', 'a b@example.com', 'a@b.co.'])
      expect(validateMemberEmail(value).error).toBe('请输入完整的邮箱地址')
  })
  it('抽屉深链只接受 GUID；筛选变化时 tenant 保留，非 GUID 只留在内存里', () => {
    expect(selectedFromQuery({ tenant: TENANT })).toBe(TENANT)
    expect(selectedFromQuery({ tenant: 'tenant-a' })).toBeNull()
    expect(selectedFromQuery({})).toBeNull()
    expect(pageQuery(EMPTY_FILTERS, TENANT)).toEqual({ tenant: TENANT })
    expect(pageQuery(filters({ status: 'frozen' }), TENANT)).toEqual({
      status: 'frozen',
      tenant: TENANT,
    })
    expect(pageQuery(filters({ status: 'frozen' }), 'tenant-a')).toEqual({ status: 'frozen' })
    expect(pageQuery(filters({ q: 'x' }), null)).toEqual({ q: 'x' })
  })
})

describe('展示', () => {
  it('用量 / 上限：上限为空显示「不限」，字符串数字照常比较，超过上限才算超限', () => {
    expect(usageText({ current: '4', limit: '3' })).toBe('4 / 3')
    expect(usageText({ current: 12, limit: null })).toBe('12 / 不限')
    expect(usageExceeded({ current: '4', limit: '3' })).toBe(true)
    expect(usageExceeded({ current: '10', limit: '9' })).toBe(true)
    expect(usageExceeded({ current: 3, limit: 3 })).toBe(false)
    expect(usageExceeded({ current: 999, limit: null })).toBe(false)
  })
  it('状态、到期、监控、账本、订阅来源与事件的中文名，未知值显示原文', () => {
    expect(statusLabel('frozen')).toBe('已冻结')
    expect(statusLabel('suspended')).toBe('suspended')
    expect(expiryTag('expired')).toEqual({ label: '已到期', tone: 'bad' })
    expect(expiryTag('expiring')).toEqual({ label: '即将到期', tone: 'warn' })
    expect(expiryTag('none')).toBeNull()
    expect(monitoringState('paused').label).toBe('已暂停')
    expect(monitoringState('none').label).toBe('未建立')
    expect(monitoringState('weird')).toEqual({ label: 'weird', tone: 'neutral' })
    expect(ledgerTypeLabel('expire')).toBe('周期清零')
    expect(ledgerTypeLabel('bonus')).toBe('bonus')
    expect(subscriptionSourceLabel('admin')).toBe('管理员指派')
    expect(subscriptionSourceLabel('gift')).toBe('gift')
    expect(subscriptionEventLabel('expire_downgrade')).toBe('到期降级')
    expect(subscriptionEventLabel('new_type')).toBe('new_type')
  })
  it('积分最多两位小数；套餐变化用目录名', () => {
    expect(formatCredits('1234.567')).toBe('1,234.57')
    expect(formatCredits(null)).toBe('0')
    expect(planChangeText({ fromPlanCode: 'free_trial', toPlanCode: 'pro' })).toBe(
      '体验版 → 专业版',
    )
    expect(planChangeText({ fromPlanCode: null, toPlanCode: 'starter' })).toBe('入门版')
    expect(planChangeText({ fromPlanCode: 'pro', toPlanCode: 'pro' })).toBe('专业版')
    expect(planChangeText({ fromPlanCode: null, toPlanCode: null })).toBe('—')
    expect(
      planChangeText({ fromPlanCode: 'pro', toPlanCode: 'basic' }, (code) =>
        code === 'pro' ? '旗舰版' : undefined,
      ),
    ).toBe('旗舰版 → 基础版')
  })
  it('冻结操作人：显示名（邮箱），用户已删除时注明', () => {
    const freeze = {
      actorUserId: USER,
      frozenAt: '2026-12-10T00:00:00Z',
      reason: '欠费',
      actorDisplayName: '管理员',
      actorEmail: 'admin@example.com',
    }
    expect(freezeActorText(freeze)).toBe('管理员（admin@example.com）')
    expect(freezeActorText({ ...freeze, actorDisplayName: null })).toBe('admin@example.com')
    expect(freezeActorText({ ...freeze, actorDisplayName: null, actorEmail: null })).toBe(
      '已删除用户',
    )
  })
  it('跳转：成员 → 用户详情（非 GUID 改为按邮箱搜索）；品牌目录入口只给 GUID 租户', () => {
    expect(memberUserLink(member())).toEqual({ path: '/admin/users', query: { user: USER } })
    expect(memberUserLink(member({ userId: 'user-qa', email: 'qa@example.com' }))).toEqual({
      path: '/admin/users',
      query: { q: 'qa@example.com' },
    })
    expect(tenantSitesLink(TENANT)).toEqual({ path: '/admin/sites', query: { tenantId: TENANT } })
    expect(tenantSitesLink('tenant-a')).toBeNull()
  })
  it('单行刷新原位替换；不在列表里时不变；非 GUID 的租户 ID 照常工作', () => {
    const items = [row(), row({ tenantId: OTHER_TENANT }), row({ tenantId: 'tenant-a' })]
    const next = replaceRow(items, row({ status: 'frozen', members: { current: 4, limit: 3 } }))
    expect(next[0]).toMatchObject({ status: 'frozen', members: { current: 4, limit: 3 } })
    expect(next[1]).toBe(items[1])
    expect(replaceRow(items, row({ tenantId: 'tenant-a', status: 'frozen' }))[2]?.status).toBe(
      'frozen',
    )
    const untouched = replaceRow(items, row({ tenantId: 'missing' }))
    expect(untouched.map((item, index) => item === items[index])).toEqual([true, true, true])
  })
  it('按自定义天数筛「即将到期」时，套餐没变的行沿用原来的到期状态', () => {
    const plan = { code: 'pro', name: '专业版', expiresAt: '2026-12-31T00:00:00Z' }
    const items = [row({ plan: { ...plan, expiryState: 'expiring' } })]
    const fresh = row({ status: 'frozen', plan: { ...plan, expiryState: 'none' } })
    expect(replaceRow(items, fresh, true)[0]).toMatchObject({
      status: 'frozen',
      plan: { expiryState: 'expiring' },
    })
    expect(replaceRow(items, fresh)[0]?.plan?.expiryState).toBe('none')
    // 套餐或到期时间变了：以后端新值为准。
    const renewed = row({
      plan: { ...plan, expiresAt: '2027-01-31T00:00:00Z', expiryState: 'none' },
    })
    expect(replaceRow(items, renewed, true)[0]?.plan?.expiryState).toBe('none')
  })
})

describe('操作的预判与确认文案', () => {
  it('系统租户禁用冻结 / 恢复和全部成员操作，文案与 TENANT_PROTECTED 一致', () => {
    const system = detail({ isSystem: true })
    for (const kind of ['freeze', 'unfreeze', 'role', 'suspend', 'restore', 'add'] as const)
      expect(actionBlocker(kind, system)).toBe(ERROR_MESSAGES.TENANT_PROTECTED)
    expect(ERROR_MESSAGES.TENANT_PROTECTED).toBe('系统租户不能冻结，也不能做成员操作。')
  })
  it('历史状态值的租户不能冻结 / 恢复，成员操作不受影响', () => {
    const legacy = detail({ status: 'suspended' })
    expect(actionBlocker('freeze', legacy)).toBe(ERROR_MESSAGES.TENANT_STATUS_NOT_SWITCHABLE)
    expect(actionBlocker('unfreeze', legacy)).toBe(ERROR_MESSAGES.TENANT_STATUS_NOT_SWITCHABLE)
    expect(actionBlocker('add', legacy)).toBeNull()
    expect(actionBlocker('suspend', legacy)).toBeNull()
    expect(actionBlocker('freeze', detail())).toBeNull()
    expect(actionBlocker('unfreeze', detail({ status: 'frozen' }))).toBeNull()
  })
  it('冻结说明写全影响；冻结自己所在的团队时多一条提示', () => {
    const spec = actionSpec({ kind: 'freeze' }, detail(), OTHER_TENANT)
    const text = spec.notes.join('')
    expect(spec.destructive).toBe(true)
    expect(spec.description).toContain('施罗德工业')
    for (const part of [
      '成员照常登录和查看',
      '写操作会被拒绝',
      '自动监控时隙被跳过，不扣积分',
      '在途任务跑完并正常结算',
      'MCP 令牌在冻结期间不可用（不吊销',
      '不通知成员，冻结原因不向成员展示',
    ])
      expect(text).toContain(part)
    expect(text).not.toContain('你自己在该团队的写操作')
    const own = actionSpec({ kind: 'freeze' }, detail(), TENANT.toUpperCase())
    expect(own.notes.at(-1)).toContain('你自己在该团队的写操作也会被拒绝，后台管理不受影响')
    // 夹具会话团队的非 GUID ID 同样识别。
    expect(
      actionSpec({ kind: 'freeze' }, detail({ tenantId: 'tenant-a' }), 'tenant-a').notes,
    ).toHaveLength(5)
  })
  it('恢复团队说明不自动补采，低频 App 目标补采一次', () => {
    const text = actionSpec({ kind: 'unfreeze' }, detail({ status: 'frozen' }), null).notes.join('')
    expect(text).toContain('从下一个到期的时隙起自动继续')
    expect(text).toContain('不自动补采冻结期间错过的时隙')
    expect(text).toContain('频率低于每天的 App 目标会补采一次当前周期')
  })
  it('改角色写明新旧角色和转移所有权的做法', () => {
    const spec = actionSpec({ kind: 'role', userId: USER, role: 'owner' }, detail(), null)
    expect(spec.description).toContain('李雷（li@example.com）')
    expect(spec.description).toContain('从「成员」改为「所有者」')
    expect(spec.notes.join('')).toContain('一个团队可以有多个所有者')
    expect(spec.notes.join('')).toContain('先把新人升为所有者，再把原所有者降级')
  })
  it('停用说明吊销 MCP 令牌且不还原、不吊销会话', () => {
    const spec = actionSpec({ kind: 'suspend', userId: USER }, detail(), null)
    const text = spec.notes.join('')
    expect(spec.destructive).toBe(true)
    expect(text).toContain('从下一次请求起看不到这个团队')
    expect(text).toContain('不吊销他的登录会话')
    expect(text).toContain('吊销他在这个团队创建的全部有效 MCP 令牌')
    expect(text).toContain('恢复成员也不会还原')
  })
  it('恢复成员受成员上限约束；「已邀请」改为正常不再检查上限', () => {
    const suspended = detail({}, [member({ status: 'suspended' })])
    const restore = actionSpec({ kind: 'restore', userId: USER }, suspended, null)
    expect(restore.title).toBe('恢复成员')
    expect(restore.notes.join('')).toContain('重新占用一个成员名额，受套餐成员上限约束')
    const invited = detail({}, [member({ status: 'invited' })])
    const activate = actionSpec({ kind: 'restore', userId: USER }, invited, null)
    expect(activate.title).toBe('改为正常成员')
    expect(activate.notes.join('')).toContain('不再检查成员上限')
  })
  it('加入成员说明目标要求、不发邀请邮件，以及多团队后必须带 X-Tenant-Id', () => {
    const text = actionSpec({ kind: 'add' }, detail(), null).notes.join('')
    expect(text).toContain('已注册且启用的账号')
    expect(text).toContain('不发邀请邮件，也不创建账号')
    expect(text).toContain('X-Tenant-Id')
    expect(text).toContain('400 TENANT_REQUIRED')
  })
  it('成员已不在列表里时确认文案不报错', () => {
    const spec = actionSpec({ kind: 'suspend', userId: 'gone' }, detail(), null)
    expect(spec.description).toContain('该成员')
  })
})

describe('加入成员的目标', () => {
  it('整串是 GUID 当作用户 ID，像邮箱当作邮箱，两者都不是时本地提示', () => {
    expect(parseMemberTarget(` ${USER} `)).toEqual({ target: { userId: USER } })
    expect(parseMemberTarget('Li@Example.com')).toEqual({ target: { email: 'Li@Example.com' } })
    expect(parseMemberTarget('').error).toBe('请填写目标用户的注册邮箱或用户 ID')
    expect(parseMemberTarget(undefined).target).toBeUndefined()
    for (const value of ['user-qa', 'li@example', USER.slice(0, 30)]) {
      const parsed = parseMemberTarget(value)
      expect(parsed.target).toBeUndefined()
      expect(parsed.error).toBe('请填写完整的注册邮箱，或完整的用户 ID')
    }
  })
})

describe('成员超限的二次确认', () => {
  it('第一次提交永远不带允许超限，即使传入了勾选', () => {
    expect(exceedDecision('add', null, false)).toEqual({ allow: false })
    expect(exceedDecision('add', null, true)).toEqual({ allow: false })
    expect(exceedDecision('restore', null, true)).toEqual({ allow: false })
  })
  it('收到超限之后：未勾选本地拦下，勾选才带', () => {
    const blocked = exceedDecision('add', '当前套餐最多 3 位成员', false)
    expect(blocked.allow).toBe(false)
    expect(blocked.error).toContain('我确认允许该团队超出成员上限')
    expect(exceedDecision('add', '当前套餐最多 3 位成员', true)).toEqual({ allow: true })
    expect(exceedDecision('restore', '超限', true)).toEqual({ allow: true })
  })
  it('只有加入和恢复成员可以声明超限', () => {
    for (const kind of ['freeze', 'unfreeze', 'role', 'suspend'] as const)
      expect(exceedDecision(kind, '超限', true)).toEqual({ allow: false })
  })
  it('超限说明取结构化字段，缺失时显示后端原文', () => {
    const structured = new ApiError(
      '后端原文',
      409,
      'PLAN_LIMIT_EXCEEDED',
      {},
      {
        planCode: 'starter',
        limit: 'members',
        limitValue: '3',
        currentValue: 3,
      },
    )
    expect(overLimitText(structured)).toBe('当前套餐「入门版」最多 3 位成员（已有 3）')
    expect(overLimitText(structured, () => '轻量版')).toContain('「轻量版」')
    expect(overLimitText(new ApiError('后端原文', 409, 'PLAN_LIMIT_EXCEEDED'))).toBe('后端原文')
  })
})

describe('错误码与提示', () => {
  // 抄自 Jogeoai.Api/docx/admin-tenant-directory.md「错误码」表，外加同一份文档「接口」一节的未登录 401 与非管理员 403、
  // 租户侧冻结和框架默认 400。
  const DOCUMENTED_CODES = [
    'INVALID_LIMIT',
    'INVALID_CURSOR',
    'INVALID_QUERY',
    'INVALID_REASON',
    'INVALID_STATUS',
    'INVALID_ROLE',
    'INVALID_MEMBER_UPDATE',
    'INVALID_MEMBER_TARGET',
    'TENANT_NOT_FOUND',
    'MEMBER_NOT_FOUND',
    'USER_NOT_FOUND',
    'TENANT_PROTECTED',
    'TENANT_STATUS_NOT_SWITCHABLE',
    'LAST_TENANT_OWNER',
    'LAST_ACTIVE_MEMBERSHIP',
    'USER_NOT_ACTIVE',
    'MEMBER_ALREADY_EXISTS',
    'PLAN_LIMIT_EXCEEDED',
    'SUBSCRIPTION_SCHEMA_NOT_MIGRATED',
    'AUTHENTICATION_REQUIRED',
    'ADMIN_REQUIRED',
    'TENANT_FROZEN',
    'HTTP_400',
  ]
  it.each(DOCUMENTED_CODES)('%s 有中文提示', (code) => {
    const text = ERROR_MESSAGES[code]
    expect(text, code).toBeTruthy()
    expect(text).toMatch(/[一-鿿]/)
    expect(tenantErrorMessage(new ApiError('server text', 400, code))).toBe(text)
  })
  it('错误码表不多不少，就是文档里的这些', () => {
    expect(Object.keys(ERROR_MESSAGES).sort()).toEqual([...DOCUMENTED_CODES].sort())
  })
  it('关键提示的内容', () => {
    expect(ERROR_MESSAGES.LAST_ACTIVE_MEMBERSHIP).toContain('到「用户管理」禁用账号')
    expect(ERROR_MESSAGES.TENANT_NOT_FOUND).toBe('租户不存在或已删除。')
    expect(ERROR_MESSAGES.HTTP_400).toBe('筛选条件格式不正确。')
    expect(ERROR_MESSAGES.AUTHENTICATION_REQUIRED).toBe('登录已过期，请重新登录。')
    // 与请求层补的固定文案是同一个常量，不会各写各的。
    expect(ERROR_MESSAGES.TENANT_FROZEN).toBe(TENANT_FROZEN_MESSAGE)
    expect(ERROR_MESSAGES.TENANT_FROZEN).toBe('团队已被冻结，暂时无法进行修改，请联系客服')
    expect(ERROR_MESSAGES.SUBSCRIPTION_SCHEMA_NOT_MIGRATED).toContain('024')
  })
  it('框架默认的 400 显示通用提示；未知错误码使用后端消息', () => {
    expect(tenantErrorMessage(new ApiError('The value is not valid.', 400, 'HTTP_400'))).toBe(
      '筛选条件格式不正确。',
    )
    expect(tenantErrorMessage(new ApiError('后端说明', 400, 'SOMETHING_NEW'))).toBe('后端说明')
  })
  it('数据已变化的 404 / 409 需要刷新详情；TENANT_NOT_FOUND、400、401 / 403 和 503 不在其中', () => {
    // PRD R4.5 的口径是「404、409」：加入成员时的 USER_NOT_FOUND / USER_NOT_ACTIVE 也算（已是成员的禁用账号刷新后能看到账号状态）。
    const refreshing = [
      'TENANT_PROTECTED',
      'TENANT_STATUS_NOT_SWITCHABLE',
      'LAST_TENANT_OWNER',
      'LAST_ACTIVE_MEMBERSHIP',
      'MEMBER_NOT_FOUND',
      'MEMBER_ALREADY_EXISTS',
      'USER_NOT_FOUND',
      'USER_NOT_ACTIVE',
      'PLAN_LIMIT_EXCEEDED',
    ]
    expect([...REFRESH_ON_ERROR].sort()).toEqual([...refreshing].sort())
    for (const code of [
      'TENANT_NOT_FOUND',
      'INVALID_REASON',
      'INVALID_ROLE',
      'HTTP_400',
      'AUTHENTICATION_REQUIRED',
      'ADMIN_REQUIRED',
      'SUBSCRIPTION_SCHEMA_NOT_MIGRATED',
    ])
      expect(REFRESH_ON_ERROR.has(code), code).toBe(false)
  })
})

describe('成功提示', () => {
  it('冻结 / 恢复区分实际变更与无变化', () => {
    expect(statusToast('frozen', true)).toBe('团队已冻结')
    expect(statusToast('active', true)).toBe('团队已恢复')
    expect(statusToast('frozen', false)).toBe('团队已是该状态，未做改动')
    expect(statusToast('active', false)).toBe('团队已是该状态，未做改动')
  })
  it('成员操作写明结果；停用带吊销的 MCP 令牌数；超限时注明', () => {
    const result = {
      changed: true,
      role: 'admin',
      status: 'active',
      revokedMcpTokenCount: 0,
      memberLimitExceeded: false,
    }
    expect(memberToast('role', '李雷', result)).toBe('已把 李雷 的角色改为「管理员」')
    expect(
      memberToast('suspend', '李雷', { ...result, status: 'suspended', revokedMcpTokenCount: '2' }),
    ).toBe('已停用 李雷，吊销 2 个 MCP 令牌')
    expect(memberToast('restore', '李雷', result)).toBe('已恢复 李雷')
    expect(memberToast('restore', '李雷', { ...result, memberLimitExceeded: true })).toBe(
      '已恢复 李雷；成员数已超过套餐上限',
    )
    expect(memberToast('add', 'li@example.com', { ...result, role: 'member' })).toBe(
      '已把 li@example.com 加入团队（成员）',
    )
    expect(
      memberToast('add', 'li@example.com', {
        ...result,
        role: 'member',
        memberLimitExceeded: true,
      }),
    ).toContain('成员数已超过套餐上限')
  })
  it('提交与当前相同的值时提示未做改动', () => {
    const same = {
      changed: false,
      role: 'member',
      status: 'active',
      revokedMcpTokenCount: 0,
      memberLimitExceeded: false,
    }
    expect(memberToast('role', '李雷', same)).toBe('李雷 已是「成员」，未做改动')
    expect(memberToast('suspend', '李雷', same)).toContain('未做改动')
    expect(memberToast('restore', '李雷', same)).toContain('未做改动')
  })
})

describe('详情抽屉的读取与写操作（useTenantDetail）', () => {
  const scopes: ReturnType<typeof effectScope>[] = []
  const flush = () => new Promise((resolve) => setTimeout(resolve, 0))
  const memberResult = (overrides: Record<string, unknown> = {}) => ({
    tenantId: TENANT,
    userId: USER,
    role: 'member',
    status: 'active',
    changed: true,
    revokedMcpTokenCount: 0,
    memberLimitExceeded: false,
    ...overrides,
  })
  const overLimitError = () =>
    new ApiError(
      '后端原文',
      409,
      'PLAN_LIMIT_EXCEEDED',
      {},
      { planCode: 'starter', limit: 'members', limitValue: 3, currentValue: 3 },
    )
  async function mount(initial: AdminTenantDetail = detail()) {
    vi.mocked(request.get).mockResolvedValue(initial)
    const tenantId = ref<string | null>(initial.tenant.tenantId)
    const onChanged = vi.fn()
    const onMissing = vi.fn()
    const scope = effectScope()
    scopes.push(scope)
    const state = scope.run(() => useTenantDetail(tenantId, onChanged, onMissing))!
    await flush()
    return { state, tenantId, onChanged, onMissing }
  }
  beforeEach(() => {
    vi.resetAllMocks()
    setActivePinia(createPinia())
  })
  afterEach(() => scopes.splice(0).forEach((scope) => scope.stop()))

  it('加入成员超限：第一次不带允许超限，未勾选不能继续，勾选后才带，成功后清空状态', async () => {
    const { state, onChanged } = await mount()
    state.open('add')
    vi.mocked(request.post).mockRejectedValueOnce(overLimitError())
    // 第一次提交即使传入了勾选也不带 allowExceedMemberLimit。
    await state.confirm({
      reason: ' 客户要求 ',
      target: 'new@example.com',
      role: 'admin',
      allowExceed: true,
    })
    expect(request.post).toHaveBeenCalledTimes(1)
    expect(request.post).toHaveBeenLastCalledWith(`/admin/tenants/${TENANT}/members`, {
      email: 'new@example.com',
      role: 'admin',
      reason: '客户要求',
    })
    // 弹窗不关闭，显示超限说明；错误区不重复显示。
    expect(state.pending.value).toMatchObject({ kind: 'add' })
    expect(state.overLimit.value).toBe('当前套餐「入门版」最多 3 位成员（已有 3）')
    expect(state.actionError.value).toBe('')
    expect(onChanged).toHaveBeenCalledWith(TENANT)

    // 未勾选：本地拦下，不发请求。
    await state.confirm({ reason: '客户要求', target: 'new@example.com', role: 'admin' })
    expect(request.post).toHaveBeenCalledTimes(1)
    expect(state.actionError.value).toContain('我确认允许该团队超出成员上限')

    vi.mocked(request.post).mockResolvedValueOnce(
      memberResult({ role: 'admin', memberLimitExceeded: true }),
    )
    await state.confirm({
      reason: '客户要求',
      target: 'new@example.com',
      role: 'admin',
      allowExceed: true,
    })
    expect(request.post).toHaveBeenLastCalledWith(`/admin/tenants/${TENANT}/members`, {
      email: 'new@example.com',
      role: 'admin',
      reason: '客户要求',
      allowExceedMemberLimit: true,
    })
    expect(vi.mocked(toast.success).mock.calls.at(-1)?.[0]).toContain('成员数已超过套餐上限')
    expect(state.pending.value).toBeNull()
    expect(state.overLimit.value).toBeNull()
  })
  it('超限状态在关闭弹窗、换操作后清空：重新打开后的第一次提交仍然不带允许超限', async () => {
    const suspended = detail({}, [member({ status: 'suspended' })])
    const { state } = await mount(suspended)
    state.open('restore', USER)
    vi.mocked(request.patch).mockRejectedValueOnce(overLimitError())
    await state.confirm({ reason: '恢复' })
    expect(request.patch).toHaveBeenLastCalledWith(`/admin/tenants/${TENANT}/members/${USER}`, {
      status: 'active',
      reason: '恢复',
    })
    expect(state.overLimit.value).toBeTruthy()

    state.close()
    expect(state.pending.value).toBeNull()
    expect(state.overLimit.value).toBeNull()

    state.open('restore', USER)
    vi.mocked(request.patch).mockResolvedValueOnce(memberResult())
    await state.confirm({ reason: '恢复', allowExceed: true })
    expect(request.patch).toHaveBeenLastCalledWith(`/admin/tenants/${TENANT}/members/${USER}`, {
      status: 'active',
      reason: '恢复',
    })

    // 换成另一个操作同样清空。
    state.open('restore', USER)
    vi.mocked(request.patch).mockRejectedValueOnce(overLimitError())
    await state.confirm({ reason: '恢复' })
    expect(state.overLimit.value).toBeTruthy()
    state.close()
    state.open('add')
    expect(state.overLimit.value).toBeNull()
  })
  it('改角色与停用的请求体恰好给一项，永远不带允许超限', async () => {
    const { state } = await mount()
    state.open('role', USER, 'owner')
    vi.mocked(request.patch).mockResolvedValueOnce(memberResult({ role: 'owner' }))
    await state.confirm({ reason: '转移所有权', allowExceed: true })
    expect(request.patch).toHaveBeenLastCalledWith(`/admin/tenants/${TENANT}/members/${USER}`, {
      role: 'owner',
      reason: '转移所有权',
    })
    state.open('suspend', USER)
    vi.mocked(request.patch).mockResolvedValueOnce(
      memberResult({ status: 'suspended', revokedMcpTokenCount: '2' }),
    )
    await state.confirm({ reason: '离职', allowExceed: true })
    expect(request.patch).toHaveBeenLastCalledWith(`/admin/tenants/${TENANT}/members/${USER}`, {
      status: 'suspended',
      reason: '离职',
    })
    expect(vi.mocked(toast.success).mock.calls.at(-1)?.[0]).toContain('吊销 2 个 MCP 令牌')
  })
  it('本地校验不通过不发请求：原因为空或超长、目标既不是邮箱也不是用户 ID', async () => {
    const { state } = await mount()
    state.open('freeze')
    await state.confirm({ reason: '   ' })
    expect(state.reasonError.value).toBe('请填写操作原因')
    await state.confirm({ reason: '字'.repeat(501) })
    expect(state.reasonError.value).toBe('原因最多 500 字')
    expect(request.put).not.toHaveBeenCalled()
    state.close()

    state.open('add')
    await state.confirm({ reason: '原因', target: 'user-qa', role: 'member' })
    expect(state.targetError.value).toBe('请填写完整的注册邮箱，或完整的用户 ID')
    expect(request.post).not.toHaveBeenCalled()
    vi.mocked(request.post).mockResolvedValueOnce(memberResult())
    await state.confirm({ reason: '原因', target: ` ${USER} `, role: 'viewer' })
    expect(request.post).toHaveBeenLastCalledWith(`/admin/tenants/${TENANT}/members`, {
      userId: USER,
      role: 'viewer',
      reason: '原因',
    })
  })
  it('非 GUID 的租户 ID（夹具会话团队）照常读取、冻结并通知列表刷新该行', async () => {
    const { state, onChanged } = await mount(detail({ tenantId: 'tenant-a' }))
    expect(request.get).toHaveBeenLastCalledWith('/admin/tenants/tenant-a', expect.anything())
    state.open('freeze')
    vi.mocked(request.put).mockResolvedValueOnce({
      tenantId: 'tenant-a',
      status: 'frozen',
      changed: true,
    })
    await state.confirm({ reason: '欠费' })
    expect(request.put).toHaveBeenLastCalledWith('/admin/tenants/tenant-a/status', {
      status: 'frozen',
      reason: '欠费',
    })
    expect(toast.success).toHaveBeenLastCalledWith('团队已冻结')
    expect(onChanged).toHaveBeenCalledWith('tenant-a')
    await flush()
    // 成功后重新读取详情。
    expect(request.get).toHaveBeenCalledTimes(2)
  })
  it('写操作的错误留在弹窗里；数据已变化的错误刷新详情，校验类错误不刷新', async () => {
    const { state, onChanged } = await mount()
    state.open('suspend', USER)
    vi.mocked(request.patch).mockRejectedValueOnce(new ApiError('x', 409, 'LAST_ACTIVE_MEMBERSHIP'))
    await state.confirm({ reason: '离职' })
    expect(state.pending.value).toMatchObject({ kind: 'suspend' })
    expect(state.actionError.value).toBe(ERROR_MESSAGES.LAST_ACTIVE_MEMBERSHIP)
    expect(onChanged).toHaveBeenCalledTimes(1)
    await flush()
    expect(request.get).toHaveBeenCalledTimes(2)

    vi.mocked(request.patch).mockRejectedValueOnce(new ApiError('x', 400, 'INVALID_REASON'))
    await state.confirm({ reason: '离职' })
    expect(state.actionError.value).toBe(ERROR_MESSAGES.INVALID_REASON)
    expect(onChanged).toHaveBeenCalledTimes(1)
    await flush()
    expect(request.get).toHaveBeenCalledTimes(2)
  })
  it('TENANT_NOT_FOUND：提示、关闭弹窗并交给页面关抽屉、刷新列表', async () => {
    const { state, onMissing } = await mount()
    state.open('freeze')
    vi.mocked(request.put).mockRejectedValueOnce(new ApiError('x', 404, 'TENANT_NOT_FOUND'))
    await state.confirm({ reason: '欠费' })
    expect(state.pending.value).toBeNull()
    expect(toast.error).toHaveBeenLastCalledWith('租户不存在或已删除。')
    expect(onMissing).toHaveBeenCalledTimes(1)
  })
  it('系统租户的操作打不开', async () => {
    const { state } = await mount(detail({ isSystem: true }))
    for (const kind of ['freeze', 'add', 'suspend'] as const) {
      state.open(kind, USER)
      expect(state.pending.value).toBeNull()
    }
  })
  it('切换到另一个租户时丢弃前一个租户迟到的响应', async () => {
    let resolveFirst: (value: AdminTenantDetail) => void = () => {}
    vi.mocked(request.get).mockImplementationOnce(
      () => new Promise((resolve) => (resolveFirst = resolve as typeof resolveFirst)),
    )
    const tenantId = ref<string | null>(TENANT)
    const scope = effectScope()
    scopes.push(scope)
    const state = scope.run(() => useTenantDetail(tenantId, vi.fn(), vi.fn()))!
    vi.mocked(request.get).mockResolvedValueOnce(
      detail({ tenantId: OTHER_TENANT, name: '武汉中仪' }),
    )
    tenantId.value = OTHER_TENANT
    await flush()
    expect(state.detail.value?.tenant.name).toBe('武汉中仪')
    resolveFirst(detail())
    await flush()
    expect(state.detail.value?.tenant.tenantId).toBe(OTHER_TENANT)
    expect(state.loading.value).toBe(false)
  })
  it('切换租户时清空待确认的操作和超限状态：新租户上的第一次提交不带允许超限', async () => {
    const { state, tenantId } = await mount()
    state.open('add')
    vi.mocked(request.post).mockRejectedValueOnce(overLimitError())
    await state.confirm({ reason: '客户要求', target: 'new@example.com', role: 'member' })
    expect(state.pending.value).toMatchObject({ kind: 'add' })
    expect(state.overLimit.value).toBeTruthy()

    vi.mocked(request.get).mockResolvedValue(detail({ tenantId: OTHER_TENANT, name: '武汉中仪' }))
    tenantId.value = OTHER_TENANT
    await flush()
    expect(state.detail.value?.tenant.tenantId).toBe(OTHER_TENANT)
    expect(state.pending.value).toBeNull()
    expect(state.overLimit.value).toBeNull()

    state.open('add')
    vi.mocked(request.post).mockResolvedValueOnce(memberResult({ tenantId: OTHER_TENANT }))
    await state.confirm({
      reason: '客户要求',
      target: 'new@example.com',
      role: 'member',
      allowExceed: true,
    })
    expect(request.post).toHaveBeenLastCalledWith(`/admin/tenants/${OTHER_TENANT}/members`, {
      email: 'new@example.com',
      role: 'member',
      reason: '客户要求',
    })
  })
  it('写操作还没返回就切换了租户：迟到的超限只通知刷新原租户那一行，不带到新租户的操作上', async () => {
    const { state, tenantId, onChanged } = await mount()
    state.open('add')
    let rejectWrite: (reason: unknown) => void = () => {}
    vi.mocked(request.post).mockImplementationOnce(
      () => new Promise((_, reject) => (rejectWrite = reject)),
    )
    const submitting = state.confirm({
      reason: '客户要求',
      target: 'new@example.com',
      role: 'member',
    })
    vi.mocked(request.get).mockResolvedValue(detail({ tenantId: OTHER_TENANT, name: '武汉中仪' }))
    tenantId.value = OTHER_TENANT
    await flush()
    const reads = vi.mocked(request.get).mock.calls.length

    rejectWrite(overLimitError())
    await submitting
    await flush()
    // 弹窗没有被重新打开，详情仍是新租户的，也没有为旧租户再读一次详情。
    expect(state.pending.value).toBeNull()
    expect(state.detail.value?.tenant.tenantId).toBe(OTHER_TENANT)
    expect(request.get).toHaveBeenCalledTimes(reads)
    expect(onChanged).toHaveBeenCalledTimes(1)
    expect(onChanged).toHaveBeenCalledWith(TENANT)

    state.open('add')
    expect(state.overLimit.value).toBeNull()
    vi.mocked(request.post).mockResolvedValueOnce(memberResult({ tenantId: OTHER_TENANT }))
    await state.confirm({
      reason: '客户要求',
      target: 'new@example.com',
      role: 'member',
      allowExceed: true,
    })
    expect(request.post).toHaveBeenLastCalledWith(`/admin/tenants/${OTHER_TENANT}/members`, {
      email: 'new@example.com',
      role: 'member',
      reason: '客户要求',
    })
  })
})

describe('列表页的 URL 同步与单行刷新（useTenantsPage）', () => {
  const scopes: ReturnType<typeof effectScope>[] = []
  const flush = () => new Promise((resolve) => setTimeout(resolve, 0))
  /** 列表请求的参数（不含套餐目录）。 */
  const listParams = () =>
    vi
      .mocked(request.get)
      .mock.calls.filter(([url]) => url === '/admin/tenants')
      .map(([, options]) => options?.params)
  async function mount(query: Record<string, unknown>, rows: AdminTenant[]) {
    routing.route.query = query
    vi.mocked(request.get).mockImplementation(async (url) =>
      url === '/plans' ? [] : { items: rows, nextCursor: null },
    )
    const scope = effectScope()
    scopes.push(scope)
    const page = scope.run(() => useTenantsPage())!
    await flush()
    return page
  }
  beforeEach(() => {
    vi.resetAllMocks()
    setActivePinia(createPinia())
    useUserStore().userInfo = userFixture
  })
  afterEach(() => scopes.splice(0).forEach((scope) => scope.stop()))

  it('从 URL 还原筛选和抽屉；筛选变化时 tenant 保留，非 GUID 的抽屉只留在内存里', async () => {
    const page = await mount({ status: 'frozen', tenant: TENANT }, [row()])
    expect(page.filters.value.status).toBe('frozen')
    expect(page.selectedId.value).toBe(TENANT)
    expect(listParams()).toEqual([{ status: 'frozen', cursor: undefined, limit: 50 }])

    page.update({ ...page.filters.value, q: '施罗德' })
    await flush()
    expect(routing.replace).toHaveBeenLastCalledWith({
      query: { q: '施罗德', status: 'frozen', tenant: TENANT },
    })
    expect(page.selectedId.value).toBe(TENANT)

    page.selectedId.value = 'tenant-a'
    await flush()
    expect(routing.replace).toHaveBeenLastCalledWith({ query: { q: '施罗德', status: 'frozen' } })
    expect(page.selectedId.value).toBe('tenant-a')
  })
  it('单行刷新按租户 ID 取回一行并原位替换，不套用当前筛选；不在列表里时不发请求', async () => {
    const rows = [row(), row({ tenantId: OTHER_TENANT }), row({ tenantId: 'tenant-a' })]
    const page = await mount({ status: 'active', plan: 'starter' }, rows)
    expect(page.list.items.value).toHaveLength(3)
    const before = listParams().length

    vi.mocked(request.get).mockImplementation(async () => ({
      items: [row({ status: 'frozen', members: { current: 4, limit: 3 } })],
      nextCursor: null,
    }))
    await page.refreshRow(TENANT)
    expect(listParams().at(-1)).toEqual({ tenantId: TENANT, limit: 1 })
    // 刚被冻结的行不再符合「正常」筛选，但留在原位。
    expect(page.list.items.value.map((item) => item.status)).toEqual(['frozen', 'active', 'active'])
    expect(page.list.items.value[0]?.members).toEqual({ current: 4, limit: 3 })

    vi.mocked(request.get).mockImplementation(async () => ({
      items: [row({ tenantId: 'tenant-a', status: 'frozen' })],
      nextCursor: null,
    }))
    await page.refreshRow('tenant-a')
    expect(listParams().at(-1)).toEqual({ tenantId: 'tenant-a', limit: 1 })
    expect(page.list.items.value[2]?.status).toBe('frozen')

    const count = listParams().length
    await page.refreshRow('7b000000-0000-4000-8000-000000000099')
    expect(listParams()).toHaveLength(count)
    expect(count).toBe(before + 2)
  })
  it('单行刷新失败时保留原来的行，不报错', async () => {
    const page = await mount({}, [row()])
    vi.mocked(request.get).mockRejectedValue(new ApiError('x', 500, 'HTTP_500'))
    await expect(page.refreshRow(TENANT)).resolves.toBeUndefined()
    expect(page.list.items.value[0]?.status).toBe('active')
  })
  it('同一租户接连两次单行刷新：先发后到的旧结果不覆盖后发的；别的租户不受影响', async () => {
    const page = await mount({}, [row(), row({ tenantId: OTHER_TENANT })])
    const waiting: ((members: number, tenantId?: string) => void)[] = []
    vi.mocked(request.get).mockImplementation(
      () =>
        new Promise((resolve) =>
          waiting.push((current, tenantId = TENANT) =>
            resolve({
              items: [row({ tenantId, members: { current, limit: 3 } })],
              nextCursor: null,
            }),
          ),
        ),
    )
    // 超限提示后的刷新（3 人）还没回来，确认成功后的刷新（4 人）已经发出。
    const first = page.refreshRow(TENANT)
    const second = page.refreshRow(TENANT)
    const other = page.refreshRow(OTHER_TENANT)
    waiting[1]?.(4)
    await second
    expect(page.list.items.value[0]?.members.current).toBe(4)
    waiting[0]?.(3)
    await first
    expect(page.list.items.value[0]?.members.current).toBe(4)
    waiting[2]?.(5, OTHER_TENANT)
    await other
    expect(page.list.items.value[1]?.members.current).toBe(5)
  })
  it('套餐下拉用套餐目录；URL 带来的套餐不在目录里时丢弃', async () => {
    routing.route.query = { plan: 'legacy_plan' }
    vi.mocked(request.get).mockImplementation(async (url) =>
      url === '/plans'
        ? [
            { code: 'free_trial', name: '免费体验版' },
            { code: 'pro', name: '旗舰版' },
          ]
        : { items: [], nextCursor: null },
    )
    const scope = effectScope()
    scopes.push(scope)
    const page = scope.run(() => useTenantsPage())!
    expect(page.filters.value.planCode).toBe('legacy_plan')
    await flush()
    expect(page.planOptions.value).toEqual([
      { value: 'free_trial', label: '免费体验版' },
      { value: 'pro', label: '旗舰版' },
    ])
    expect(page.filters.value.planCode).toBeNull()
  })
  it('套餐目录读取失败时退回固定对照，不影响列表', async () => {
    routing.route.query = {}
    vi.mocked(request.get).mockImplementation(async (url) => {
      if (url === '/plans') throw new ApiError('x', 500, 'HTTP_500')
      return { items: [row()], nextCursor: null }
    })
    const scope = effectScope()
    scopes.push(scope)
    const page = scope.run(() => useTenantsPage())!
    await flush()
    expect(page.planOptions.value.map((item) => item.label)).toEqual([
      '体验版',
      '入门版',
      '基础版',
      '标准版',
      '专业版',
    ])
    expect(page.list.items.value).toHaveLength(1)
  })
})
