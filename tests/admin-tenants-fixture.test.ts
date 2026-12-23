import { afterEach, describe, expect, it, vi } from 'vitest'

// 后台租户夹具的契约测试：校验先后、错误码、超限与无变化语义按 Jogeoai.Api 的 AdminTenantStore / AdminSiteDirectoryStore
// 与 docx/admin-tenant-directory.md 钉住，避免夹具与文档漂移。夹具是模块级内存状态，每个用例重新加载模块。

interface Reply {
  status: number
  body: any
}
const SELF = 'tenant-a'
const FREE_CHECK = 'e01a0590-0000-4000-8000-000000000059'
const VERIFICATION = 'e01a0710-0000-4000-8000-000000000071'
const DELETED = '7b000000-0000-4000-8000-000000000004'
const UNKNOWN_TENANT = '7b000000-0000-4000-8000-000000009999'
const UNKNOWN_USER = '5a000000-0000-4000-8000-000000009999'
const FROZEN_MESSAGE = '团队已被冻结，暂时无法进行修改，请联系客服'
const REASON = '夹具契约测试'

afterEach(() => {
  vi.unstubAllEnvs()
  vi.resetModules()
})

async function fixture(options: { admin?: boolean; frozen?: boolean } = {}) {
  vi.stubEnv('ADMIN_TENANTS_FIXTURE_FROZEN', options.frozen ? '1' : '')
  vi.resetModules()
  const tenants = await import('./admin-tenants-fixture.mjs')
  const users = await import('./admin-users-fixture.mjs')
  const raw = (
    method: string,
    target: string,
    body: unknown = {},
    isAdmin = options.admin ?? true,
  ) => {
    const url = new URL(`http://fixture.test${target}`)
    return tenants.handleAdminTenants(method, url.pathname, url, body, { isAdmin }) as Reply | null
  }
  const call = (method: string, target: string, body: unknown = {}) => {
    const reply = raw(method, target, body)
    if (!reply) throw new Error(`夹具没有处理 ${method} ${target}`)
    return reply
  }
  const get = (target: string) => call('GET', target)
  /** 跟着游标读完整个列表。 */
  const all = (target: string) => {
    const items: any[] = []
    let cursor: string | null = null
    do {
      const join = target.includes('?') ? '&' : '?'
      const page: Reply = get(cursor ? `${target}${join}cursor=${cursor}` : target)
      expect(page.status).toBe(200)
      items.push(...page.body.items)
      cursor = page.body.nextCursor
    } while (cursor)
    return items
  }
  const row = (tenantId: string) => get(`/admin/tenants?tenantId=${tenantId}`).body.items[0]
  const detail = (tenantId: string) => get(`/admin/tenants/${tenantId}`).body
  const tenantId = (name: string): string =>
    get(`/admin/tenants?q=${encodeURIComponent(name)}`).body.items[0].tenantId
  const userId = (email: string): string =>
    users.adminUserDirectory().find((item: { email: string }) => item.email === email).userId
  const setStatus = (id: string, status: string, reason = REASON) =>
    call('PUT', `/admin/tenants/${id}/status`, { status, reason })
  const patch = (id: string, user: string, change: Record<string, unknown>) =>
    call('PATCH', `/admin/tenants/${id}/members/${user}`, { reason: REASON, ...change })
  const add = (id: string, target: Record<string, unknown>) =>
    call('POST', `/admin/tenants/${id}/members`, { role: 'member', reason: REASON, ...target })
  return { tenants, raw, call, get, all, row, detail, tenantId, userId, setStatus, patch, add }
}
const code = (reply: Reply) => reply.body.error?.code
const names = (items: { name: string }[]) => items.map((item) => item.name)

describe('后台租户夹具：权限与路径', () => {
  it('非系统管理员的 6 个接口都是 403 ADMIN_REQUIRED，先于参数校验', async () => {
    const { raw } = await fixture({ admin: false })
    for (const [method, target] of [
      ['GET', '/admin/tenants'],
      ['GET', '/admin/tenants?limit=0'],
      ['GET', `/admin/tenants/${SELF}`],
      ['PUT', `/admin/tenants/${SELF}/status`],
      ['PATCH', `/admin/tenants/${SELF}/members/user-qa`],
      ['POST', `/admin/tenants/${SELF}/members`],
      ['GET', '/admin/sites'],
      ['GET', '/admin/sites?status=weird'],
    ]) {
      const reply = raw(method, target)
      expect([method, target, reply?.status, reply && code(reply)]).toEqual([
        method,
        target,
        403,
        'ADMIN_REQUIRED',
      ])
    }
  })
  it('不认识的路径和方法返回 null，留给后面的夹具；不是 GUID 的路径不匹配接口', async () => {
    const { raw } = await fixture()
    for (const [method, target] of [
      ['POST', `/admin/tenants/${SELF}/subscription`],
      ['GET', `/admin/tenants/${SELF}/subscription`],
      ['POST', `/admin/tenants/${SELF}/credits/grants`],
      ['GET', `/admin/tenants/${SELF}/status`],
      ['GET', `/admin/tenants/${SELF}/members`],
      ['PUT', `/admin/tenants/${SELF}/members/user-qa`],
      ['DELETE', `/admin/tenants/${SELF}`],
      ['POST', '/admin/tenants'],
      ['POST', '/admin/sites'],
      ['GET', '/admin/sites/abc'],
      ['GET', '/admin/users'],
      ['GET', '/admin/tenants/not-a-guid'],
      ['PUT', '/admin/tenants/not-a-guid/status'],
      ['PATCH', `/admin/tenants/${SELF}/members/not-a-guid`],
    ])
      expect([method, target, raw(method, target)]).toEqual([method, target, null])
  })
  it('夹具会话的非 GUID 标识 tenant-a / user-qa 在路径、查询和请求体里照常接受', async () => {
    const { get, patch, add } = await fixture()
    expect(get(`/admin/tenants/${SELF}`).status).toBe(200)
    expect(names(get(`/admin/tenants?tenantId=${SELF}`).body.items)).toEqual(['优联'])
    expect(get(`/admin/sites?tenantId=${SELF}`).body.items).toHaveLength(2)
    expect(patch(SELF, 'user-qa', { role: 'owner' }).body.changed).toBe(false)
    expect(code(add(SELF, { userId: 'user-qa' }))).toBe('MEMBER_ALREADY_EXISTS')
  })
})

describe('后台租户夹具：列表', () => {
  it('每页 50，翻到第二页为止；创建时间倒序，会话团队在第一页靠前', async () => {
    const { get, all } = await fixture()
    const first = get('/admin/tenants')
    expect(first.body.items).toHaveLength(50)
    expect(first.body.nextCursor).toEqual(expect.any(String))
    const second = get(`/admin/tenants?cursor=${first.body.nextCursor}`)
    expect(second.body.nextCursor).toBeNull()
    const items = [...first.body.items, ...second.body.items]
    expect(items.length).toBeGreaterThanOrEqual(60)
    expect(new Set(items.map((item) => item.tenantId)).size).toBe(items.length)
    const times = items.map((item) => Date.parse(item.createdAt))
    expect(times).toEqual([...times].sort((a, b) => b - a))
    expect(names(first.body.items).indexOf('优联')).toBeLessThan(5)
    expect(all('/admin/tenants?limit=7')).toHaveLength(items.length)
    expect(names(second.body.items).at(-1)).toBe('施罗德工业')
  })
  it('行里的口径：系统租户没有所有者、套餐和上限；不限显示为空上限；已到期未降级按免费体验版并如实超限', async () => {
    const { row, tenantId } = await fixture()
    expect(row(FREE_CHECK)).toMatchObject({
      isSystem: true,
      owner: null,
      plan: null,
      brands: { current: 0, limit: null },
      members: { current: 0, limit: null },
    })
    expect(row(VERIFICATION)).toMatchObject({ isSystem: true, plan: null })
    expect(row(SELF)).toMatchObject({
      name: '优联',
      status: 'active',
      isSystem: false,
      owner: { userId: 'user-qa', email: 'qa@example.test' },
      plan: { code: 'basic', name: '基础版', expiryState: 'none' },
      brands: { current: 2, limit: 3 },
      prompts: { current: 10, limit: null },
      members: { current: 4, limit: 10 },
      appChannelOpen: true,
    })
    expect(row(tenantId('施罗德工业')).members).toEqual({ current: 39, limit: null })
    expect(row(tenantId('南山医疗'))).toMatchObject({
      plan: { code: 'free_trial', expiresAt: null, expiryState: 'expired' },
      brands: { current: 2, limit: 1 },
      prompts: { current: 44, limit: 20 },
      members: { current: 2, limit: 1 },
    })
    expect(row(tenantId('武汉中仪'))).toMatchObject({ status: 'suspended', owner: null })
  })
  it('筛选：搜索、租户 ID、成员邮箱、状态、套餐、到期与天数窗口、App 渠道，可以组合', async () => {
    const { get, all, tenantId } = await fixture()
    const total = all('/admin/tenants').length
    expect(names(get('/admin/tenants?q=%20优联%20').body.items)).toEqual(['优联'])
    expect(get('/admin/tenants?q=JOGEO').body.items.map((item: any) => item.isSystem)).toEqual([
      true,
      true,
    ])
    const schroeder = tenantId('施罗德工业')
    expect(names(get(`/admin/tenants?tenantId=${schroeder.toUpperCase()}`).body.items)).toEqual([
      '施罗德工业',
    ])
    // 成员邮箱不区分大小写，已停用的成员关系（武汉中仪）也算；已删除的团队不出现。
    expect(names(get('/admin/tenants?memberEmail=WangFang@Example.com').body.items)).toEqual([
      '优联',
      '武汉中仪',
      '施罗德工业',
    ])
    // 格式合法但没有对应用户：空列表，不是错误。
    expect(get('/admin/tenants?memberEmail=nobody@example.com').body).toEqual({
      items: [],
      nextCursor: null,
    })
    expect(names(get('/admin/tenants?status=frozen').body.items)).toEqual([
      '北辰传媒（已冻结）',
      '远航贸易（冻结无审计记录）',
    ])
    // 历史状态值既不算 active 也不算 frozen。
    expect(all('/admin/tenants?status=active')).toHaveLength(total - 3)
    const free = names(all('/admin/tenants?planCode=free_trial'))
    expect(free).toEqual(
      expect.arrayContaining(['南山医疗（已到期·未降级）', '启明教育（已到期·已降级）']),
    )
    expect(free).not.toContain('Jogeo Free Check (system)')
    expect(names(get('/admin/tenants?planCode=pro').body.items)).toEqual(['正泰模具', '施罗德工业'])
    expect(names(get('/admin/tenants?expiry=expired').body.items)).toEqual([
      '启明教育（已到期·已降级）',
      '南山医疗（已到期·未降级）',
    ])
    expect(names(get('/admin/tenants?expiry=expiring').body.items)).toEqual([
      '云帆科技（3 天后到期）',
    ])
    const within30 = get('/admin/tenants?expiry=expiring&expiringWithinDays=30').body.items
    expect(names(within30)).toEqual(['云帆科技（3 天后到期）', '瀚海咨询（20 天后到期）'])
    expect(within30.map((item: any) => item.plan.expiryState)).toEqual(['expiring', 'expiring'])
    // 天数窗口只在 expiry=expiring 时生效：单独传时行里仍按默认 7 天。
    expect(
      get('/admin/tenants?q=瀚海咨询&expiringWithinDays=30').body.items[0].plan.expiryState,
    ).toBe('none')
    expect(all('/admin/tenants?expiry=expiring&expiringWithinDays=90').length).toBeGreaterThan(2)
    const open = all('/admin/tenants?appChannelOpen=true')
    const closed = all('/admin/tenants?appChannelOpen=FALSE')
    expect(open.length + closed.length).toBe(total)
    expect(open.every((item) => item.appChannelOpen)).toBe(true)
    expect(closed.some((item) => item.appChannelOpen)).toBe(false)
    expect(names(open)).toContain('优联')
    expect(names(get('/admin/tenants?status=frozen&appChannelOpen=true').body.items)).toEqual([
      '北辰传媒（已冻结）',
    ])
    expect(get('/admin/tenants?status=frozen&planCode=pro').body.items).toEqual([])
  })
  it('参数非法：INVALID_LIMIT / INVALID_QUERY / INVALID_CURSOR 各有触发条件，框架默认 400 不带错误码', async () => {
    const { get } = await fixture()
    for (const [query, expected] of [
      ['limit=0', 'INVALID_LIMIT'],
      ['limit=101', 'INVALID_LIMIT'],
      [`q=${'长'.repeat(201)}`, 'INVALID_QUERY'],
      ['status=suspended', 'INVALID_QUERY'],
      ['expiry=soon', 'INVALID_QUERY'],
      ['expiringWithinDays=0', 'INVALID_QUERY'],
      ['expiringWithinDays=91', 'INVALID_QUERY'],
      ['expiry=expired&expiringWithinDays=91', 'INVALID_QUERY'],
      ['memberEmail=not-an-email', 'INVALID_QUERY'],
      ['memberEmail=a@b', 'INVALID_QUERY'],
      ['planCode=enterprise', 'INVALID_QUERY'],
      [`planCode=${'x'.repeat(33)}`, 'INVALID_QUERY'],
      ['cursor=%21%21%21', 'INVALID_CURSOR'],
      ['cursor=bm90LWEtY3Vyc29y', 'INVALID_CURSOR'],
      [`cursor=${'A'.repeat(129)}`, 'INVALID_CURSOR'],
    ]) {
      const reply = get(`/admin/tenants?${query}`)
      expect([query, reply.status, code(reply)]).toEqual([query, 400, expected])
    }
    expect(get(`/admin/tenants?q=${'长'.repeat(200)}`).status).toBe(200)
    expect(get('/admin/tenants?expiringWithinDays=90&limit=100').status).toBe(200)
    for (const query of [
      'tenantId=abc',
      'appChannelOpen=yes',
      'limit=abc',
      'expiringWithinDays=x',
    ]) {
      const reply = get(`/admin/tenants?${query}`)
      expect([query, reply.status, reply.body.error]).toEqual([query, 400, undefined])
    }
    // 先后：limit 先于搜索词，搜索词先于状态。
    expect(code(get(`/admin/tenants?limit=0&q=${'长'.repeat(201)}`))).toBe('INVALID_LIMIT')
    expect(get('/admin/tenants?status=weird&cursor=%21').body.error.message).toContain('status')
  })
})

describe('后台租户夹具：详情', () => {
  it('会话团队：成员、品牌与列表行、品牌目录来自同一份种子', async () => {
    const { detail, row, get } = await fixture()
    const view = detail(SELF)
    expect(view.tenant).toMatchObject({
      tenantId: SELF,
      name: '优联',
      status: 'active',
      freeze: null,
    })
    expect(view.members.total).toBe(4)
    expect(view.members.items.map((item: any) => [item.email, item.role, item.status])).toEqual([
      ['qa@example.test', 'owner', 'active'],
      ['ops-admin@example.test', 'admin', 'active'],
      ['wangfang@example.com', 'member', 'active'],
      ['api-bot@example.com', 'member', 'active'],
    ])
    expect(row(SELF).members.current).toBe(view.members.total)
    expect(view.brands.total).toBe(2)
    expect(view.brands.items.map((item: any) => [item.name, item.host])).toEqual([
      ['优联科技', 'ulinktek.com'],
      ['云巡科技', 'yunxun-tech.com'],
    ])
    const directory = get(`/admin/sites?tenantId=${SELF}`).body.items
    expect(directory.map((item: any) => item.siteId).sort()).toEqual(
      view.brands.items.map((item: any) => item.siteId).sort(),
    )
    expect(view.subscription.subscription).toMatchObject({
      tenantId: SELF,
      plan: { code: 'basic', limits: { maxMembers: 10 } },
      usage: { brands: { current: 2, limit: 3 }, members: { current: 4, limit: 10 } },
    })
    expect(view.subscription.events.length).toBeGreaterThan(0)
    expect(view.credits.recentEntries.length).toBeLessThanOrEqual(10)
    expect(view.features).toEqual({
      planFeatures: {
        domainAnalysis: true,
        promptRecommendation: true,
        articleRecommendation: true,
        geoAgent: false,
      },
      appChannelOpen: true,
      isFreeCheckTenant: false,
      activeMcpTokenCount: 7,
    })
  })
  it('系统租户没有成员和订阅；冻结信息只在冻结且有记录时返回', async () => {
    const { detail, tenantId } = await fixture()
    const free = detail(FREE_CHECK)
    expect(free.tenant).toMatchObject({ isSystem: true, freeze: null })
    expect(free.members).toEqual({ items: [], total: 0 })
    expect(free.subscription).toBeNull()
    expect(free.features).toMatchObject({ planFeatures: null, isFreeCheckTenant: true })
    const verification = detail(VERIFICATION)
    expect(verification.features.isFreeCheckTenant).toBe(false)
    expect(verification.brands.items).toMatchObject([{ name: '网页采集验证（系统）', host: null }])
    expect(detail(tenantId('北辰传媒')).tenant).toMatchObject({
      status: 'frozen',
      freeze: {
        reason: '连续两期未付款，按合同约定暂停服务',
        actorEmail: 'ops-admin@example.test',
        actorDisplayName: '运营管理员',
      },
    })
    expect(detail(tenantId('远航贸易')).tenant).toMatchObject({ status: 'frozen', freeze: null })
  })
  it('大团队：成员不限、含账号已禁用的成员，订阅事件多于 10 条，账本只返回最近 10 条', async () => {
    const { detail, tenantId } = await fixture()
    const view = detail(tenantId('施罗德工业'))
    expect(view.members.total).toBe(39)
    expect(view.members.items).toHaveLength(39)
    expect(view.members.items[0]).toMatchObject({ email: 'wangfang@example.com', role: 'owner' })
    expect(view.members.items.some((item: any) => item.userStatus === 'disabled')).toBe(true)
    expect(view.subscription.subscription.plan.limits.maxMembers).toBeNull()
    expect(view.subscription.events).toHaveLength(12)
    expect(view.credits.recentEntries).toHaveLength(10)
    expect(view.brands.items.some((item: any) => item.status === 'archived')).toBe(true)
  })
  it('账本的记账后余额不会为负：最新一条等于当前可用余额，入账后的余额不小于入账数额', async () => {
    const { all, detail, tenantId } = await fixture()
    for (const tenant of all('/admin/tenants?limit=100')) {
      const view = detail(tenant.tenantId)
      const entries = view.credits.recentEntries
      if (entries.length)
        expect([tenant.name, entries[0].balanceAfter]).toEqual([
          tenant.name,
          view.credits.available,
        ])
      for (const entry of entries)
        expect([
          tenant.name,
          entry.entryType,
          entry.balanceAfter >= 0,
          entry.balanceAfter - entry.amount >= 0,
        ]).toEqual([tenant.name, entry.entryType, true, true])
    }
    // 种子没有逐条列出周期内的预占：周期清零之后余额为 0，再入账当期额度。
    const period = detail(tenantId('施罗德工业')).credits.recentEntries.filter(
      (item: any) => item.entryType === 'expire' || item.amount === 1250000,
    )
    expect(period.map((item: any) => [item.entryType, item.amount, item.balanceAfter])).toEqual([
      ['grant', 1250000, 1250000],
      ['expire', -40000, 0],
    ])
  })
  it('租户不存在或已删除：404 TENANT_NOT_FOUND', async () => {
    const { get } = await fixture()
    for (const id of [UNKNOWN_TENANT, DELETED]) {
      const reply = get(`/admin/tenants/${id}`)
      expect([reply.status, code(reply)]).toEqual([404, 'TENANT_NOT_FOUND'])
    }
  })
})

describe('后台租户夹具：写接口的校验先后', () => {
  it('原因 → 取值与参数组合 → 系统租户保护：对系统租户提交缺原因的请求得 400 而不是 409', async () => {
    const { call, userId } = await fixture()
    const status = `/admin/tenants/${FREE_CHECK}/status`
    const members = `/admin/tenants/${VERIFICATION}/members`
    const member = `${members}/${userId('wangfang@example.com')}`
    const email = 'mail-fail@example.test'
    for (const [method, target, body, expected] of [
      ['PUT', status, {}, [400, 'INVALID_REASON']],
      ['PUT', status, { status: 'frozen', reason: '   ' }, [400, 'INVALID_REASON']],
      ['PUT', status, { status: 'frozen', reason: '长'.repeat(501) }, [400, 'INVALID_REASON']],
      ['PUT', status, { reason: REASON }, [400, 'INVALID_STATUS']],
      ['PUT', status, { status: 'suspended', reason: REASON }, [400, 'INVALID_STATUS']],
      ['PUT', status, { status: 'frozen', reason: '长'.repeat(500) }, [409, 'TENANT_PROTECTED']],
      ['PATCH', member, { role: 'admin' }, [400, 'INVALID_REASON']],
      ['PATCH', member, { reason: REASON }, [400, 'INVALID_MEMBER_UPDATE']],
      [
        'PATCH',
        member,
        { role: 'admin', status: 'active', reason: REASON },
        [400, 'INVALID_MEMBER_UPDATE'],
      ],
      ['PATCH', member, { role: 'boss', reason: REASON }, [400, 'INVALID_ROLE']],
      ['PATCH', member, { status: 'frozen', reason: REASON }, [400, 'INVALID_STATUS']],
      ['PATCH', member, { status: 'suspended', reason: REASON }, [409, 'TENANT_PROTECTED']],
      ['POST', members, { email, role: 'member' }, [400, 'INVALID_REASON']],
      ['POST', members, { role: 'member', reason: REASON }, [400, 'INVALID_MEMBER_TARGET']],
      [
        'POST',
        members,
        { email, userId: UNKNOWN_USER, role: 'member', reason: REASON },
        [400, 'INVALID_MEMBER_TARGET'],
      ],
      ['POST', members, { email, reason: REASON }, [400, 'INVALID_ROLE']],
      ['POST', members, { email, role: 'boss', reason: REASON }, [400, 'INVALID_ROLE']],
      [
        'POST',
        members,
        { email: 'not-an-email', role: 'member', reason: REASON },
        [400, 'INVALID_MEMBER_TARGET'],
      ],
      ['POST', members, { email, role: 'member', reason: REASON }, [409, 'TENANT_PROTECTED']],
    ] as const) {
      const reply = call(method, target, body)
      expect([method, body, reply.status, code(reply)]).toEqual([method, body, ...expected])
    }
  })
  it('租户是否存在排在不读库的校验之后', async () => {
    const { call } = await fixture()
    for (const id of [UNKNOWN_TENANT, DELETED]) {
      const status = `/admin/tenants/${id}/status`
      expect(code(call('PUT', status, {}))).toBe('INVALID_REASON')
      expect(code(call('PUT', status, { status: 'x', reason: REASON }))).toBe('INVALID_STATUS')
      const reply = call('PUT', status, { status: 'frozen', reason: REASON })
      expect([reply.status, code(reply)]).toEqual([404, 'TENANT_NOT_FOUND'])
      const members = `/admin/tenants/${id}/members`
      expect(code(call('POST', members, { email: 'a@b.cn', role: 'member', reason: REASON }))).toBe(
        'TENANT_NOT_FOUND',
      )
      expect(
        code(call('PATCH', `${members}/${UNKNOWN_USER}`, { role: 'admin', reason: REASON })),
      ).toBe('TENANT_NOT_FOUND')
    }
  })
})

describe('后台租户夹具：冻结与恢复', () => {
  it('冻结写入冻结信息，恢复后清空；提交与当前相同的状态 changed=false', async () => {
    const { setStatus, row, detail, tenantId } = await fixture()
    const id = tenantId('瀚海咨询')
    expect(setStatus(id, 'active').body).toEqual({ tenantId: id, status: 'active', changed: false })
    expect(setStatus(id, 'frozen', '  欠费  ').body).toEqual({
      tenantId: id,
      status: 'frozen',
      changed: true,
    })
    expect(row(id).status).toBe('frozen')
    expect(detail(id).tenant.freeze).toMatchObject({
      reason: '欠费',
      actorUserId: 'user-qa',
      actorEmail: 'qa@example.test',
    })
    expect(setStatus(id, 'frozen').body).toMatchObject({ status: 'frozen', changed: false })
    // 无变化不写审计：冻结原因保持第一次的。
    expect(detail(id).tenant.freeze.reason).toBe('欠费')
    expect(setStatus(id, 'active').body).toMatchObject({ status: 'active', changed: true })
    expect(detail(id).tenant).toMatchObject({ status: 'active', freeze: null })
  })
  it('历史状态值不能切换：409 TENANT_STATUS_NOT_SWITCHABLE', async () => {
    const { setStatus, tenantId } = await fixture()
    const id = tenantId('武汉中仪')
    for (const target of ['frozen', 'active']) {
      const reply = setStatus(id, target)
      expect([reply.status, code(reply)]).toEqual([409, 'TENANT_STATUS_NOT_SWITCHABLE'])
    }
  })
  it('冻结会话团队后拦截租户侧写入，豁免清单与后台接口照常，恢复后放行', async () => {
    const { tenants, setStatus, get, add, tenantId } = await fixture()
    const guard = tenants.tenantFreezeGuard as (method: string, path: string) => Reply | null
    expect(tenants.sessionTenantStatus()).toBe('active')
    expect(guard('POST', '/sites/brand-a/prompts')).toBeNull()
    // 冻结别的团队不影响会话团队。
    setStatus(tenantId('瀚海咨询'), 'frozen')
    expect(guard('POST', '/sites/brand-a/prompts')).toBeNull()

    expect(setStatus(SELF, 'frozen').body.changed).toBe(true)
    expect(tenants.sessionTenantStatus()).toBe('frozen')
    for (const [method, path] of [
      ['POST', '/sites/brand-a/prompts'],
      ['PATCH', '/sites/brand-a'],
      ['PUT', '/onboarding/team'],
      ['DELETE', '/sites/brand-a/knowledge/items/1'],
      // 名字像只读、但有成本或会写临时行的 POST 不在豁免清单里。
      ['POST', '/sites/brand-a/prompts/import/preview'],
      ['POST', '/sites/brand-a/knowledge/context'],
      ['POST', '/brands/recognize'],
      // 与豁免前缀相邻的租户侧写入照常拦截。
      ['POST', '/sites/brand-a/brand-research'],
      ['PUT', '/sites/brand-a/targets'],
    ])
      expect([method, path, guard(method, path)]).toEqual([
        method,
        path,
        { status: 403, body: { error: { code: 'TENANT_FROZEN', message: FROZEN_MESSAGE } } },
      ])
    for (const [method, path] of [
      ['GET', '/sites/brand-a/prompts'],
      ['HEAD', '/sites'],
      ['OPTIONS', '/sites'],
      ['PUT', `/admin/tenants/${SELF}/status`],
      ['POST', '/admin/plan-codes/batches'],
      ['POST', `/admin/tenants/${SELF}/credits/grants`],
      // 不在 /admin 下的系统管理员接口（后端在 Controller 类上标了豁免）：模型配置、研究模型。
      ['PUT', '/providers/cloro/settings'],
      ['POST', '/providers/cloro/keys'],
      ['DELETE', '/providers/cloro/keys/8c000000-0000-4000-8000-000000000001'],
      ['POST', '/providers/deepseek/test'],
      ['PUT', '/providers/doubao/settings'],
      ['PUT', '/providers/packy/gpt/settings'],
      ['PUT', '/research/providers/luna'],
      ['POST', '/auth/logout'],
      ['POST', '/sites/brand-a/targets/estimate'],
      ['POST', '/sites/brand-a/prompt-monitoring/estimate'],
      ['POST', '/team/monitoring-config/estimate'],
      ['POST', '/sites/brand-a/knowledge/search'],
      ['POST', '/public/visibility-checks/some-token/claim'],
    ])
      expect([method, path, guard(method, path)]).toEqual([method, path, null])
    // 品牌目录里它的品牌带上冻结状态；冻结中的团队仍可以加成员。
    expect(
      get(`/admin/sites?tenantId=${SELF}`).body.items.map((item: any) => item.tenantStatus),
    ).toEqual(['frozen', 'frozen'])
    expect(add(SELF, { email: 'mail-fail@example.test' }).status).toBe(200)

    expect(setStatus(SELF, 'active').body.changed).toBe(true)
    expect(tenants.sessionTenantStatus()).toBe('active')
    expect(guard('POST', '/sites/brand-a/prompts')).toBeNull()
  })
  it('ADMIN_TENANTS_FIXTURE_FROZEN=1 让会话团队启动即冻结', async () => {
    const { tenants, detail } = await fixture({ frozen: true })
    expect(tenants.sessionTenantStatus()).toBe('frozen')
    expect(tenants.tenantFreezeGuard('POST', '/sites/brand-a/prompts')?.status).toBe(403)
    expect(detail(SELF).tenant).toMatchObject({
      status: 'frozen',
      freeze: { reason: expect.any(String) },
    })
  })
})

describe('后台租户夹具：调整成员', () => {
  it('用户不存在或不是成员：同一个 404 MEMBER_NOT_FOUND', async () => {
    const { patch, userId } = await fixture()
    for (const user of [UNKNOWN_USER, userId('mail-fail@example.test')]) {
      const reply = patch(SELF, user, { role: 'admin' })
      expect([reply.status, code(reply)]).toEqual([404, 'MEMBER_NOT_FOUND'])
    }
  })
  it('改角色：无变化 changed=false；最后一个所有者不能降级，有第二个所有者时可以', async () => {
    const { patch, userId, tenantId, row } = await fixture()
    const wang = userId('wangfang@example.com')
    expect(patch(SELF, wang, { role: 'admin' }).body).toEqual({
      tenantId: SELF,
      userId: wang,
      role: 'admin',
      status: 'active',
      changed: true,
      revokedMcpTokenCount: 0,
      memberLimitExceeded: false,
    })
    expect(patch(SELF, wang, { role: 'admin' }).body).toMatchObject({
      role: 'admin',
      changed: false,
    })
    const demoted = patch(SELF, 'user-qa', { role: 'admin' })
    expect([demoted.status, code(demoted)]).toEqual([409, 'LAST_TENANT_OWNER'])
    // 先把新人升为所有者，原所有者才能降级；列表行的所有者随之变化。
    expect(patch(SELF, wang, { role: 'owner' }).body.changed).toBe(true)
    expect(patch(SELF, 'user-qa', { role: 'member' }).body).toMatchObject({
      role: 'member',
      changed: true,
    })
    expect(row(SELF).owner.email).toBe('wangfang@example.com')

    const yunfan = tenantId('云帆科技')
    expect(patch(yunfan, userId('member29@example.org'), { role: 'viewer' }).body.changed).toBe(
      true,
    )
    expect(code(patch(yunfan, userId('member33@example.org'), { role: 'admin' }))).toBe(
      'LAST_TENANT_OWNER',
    )
  })
  it('停用：先查最后一个所有者，再查最后一条可用成员关系；成功时返回吊销的令牌数，恢复不还原', async () => {
    const { patch, userId, row, detail } = await fixture()
    // 夹具账号既是唯一所有者、又只有这一个团队：得到的是 LAST_TENANT_OWNER。
    expect(code(patch(SELF, 'user-qa', { status: 'suspended' }))).toBe('LAST_TENANT_OWNER')
    const only = patch(SELF, userId('api-bot@example.com'), { status: 'suspended' })
    expect([only.status, code(only)]).toEqual([409, 'LAST_ACTIVE_MEMBERSHIP'])

    const wang = userId('wangfang@example.com')
    expect(detail(SELF).features.activeMcpTokenCount).toBe(7)
    expect(patch(SELF, wang, { status: 'suspended' }).body).toEqual({
      tenantId: SELF,
      userId: wang,
      role: 'member',
      status: 'suspended',
      changed: true,
      revokedMcpTokenCount: 2,
      memberLimitExceeded: false,
    })
    expect(row(SELF).members.current).toBe(3)
    expect(detail(SELF).features.activeMcpTokenCount).toBe(5)
    expect(patch(SELF, wang, { status: 'suspended' }).body).toMatchObject({
      status: 'suspended',
      changed: false,
      revokedMcpTokenCount: 0,
    })
    expect(patch(SELF, wang, { status: 'active' }).body).toMatchObject({
      status: 'active',
      changed: true,
      memberLimitExceeded: false,
    })
    expect(patch(SELF, wang, { status: 'active' }).body.changed).toBe(false)
    expect(row(SELF).members.current).toBe(4)
    expect(detail(SELF).features.activeMcpTokenCount).toBe(5)
  })
  it('冻结的团队也算可用的成员关系；「已邀请」的成员停用不查、改角色保持状态', async () => {
    const { patch, userId, tenantId } = await fixture()
    // locked@ 同时在施罗德工业（正常）和北辰传媒（已冻结）。
    const locked = userId('locked@example.com')
    expect(patch(tenantId('施罗德工业'), locked, { status: 'suspended' }).body.changed).toBe(true)
    expect(code(patch(tenantId('北辰传媒'), locked, { status: 'suspended' }))).toBe(
      'LAST_ACTIVE_MEMBERSHIP',
    )
    const spark = tenantId('星火工作室')
    const invited = userId('member03@example.org')
    expect(patch(spark, invited, { role: 'viewer' }).body).toMatchObject({
      role: 'viewer',
      status: 'invited',
      changed: true,
    })
    expect(patch(spark, invited, { status: 'suspended' }).body).toMatchObject({
      status: 'suspended',
      changed: true,
    })
  })
})

describe('后台租户夹具：加入成员', () => {
  it('按邮箱（不区分大小写）或用户 ID 加入，直接是正常成员；列表行的成员用量随之变化', async () => {
    const { add, userId, row, detail } = await fixture()
    const target = userId('mail-fail@example.test')
    expect(add(SELF, { email: '  Mail-Fail@Example.TEST ', role: 'viewer' }).body).toEqual({
      tenantId: SELF,
      userId: target,
      role: 'viewer',
      status: 'active',
      changed: true,
      revokedMcpTokenCount: 0,
      memberLimitExceeded: false,
    })
    expect(row(SELF).members).toEqual({ current: 5, limit: 10 })
    expect(detail(SELF).members.items.at(-1)).toMatchObject({
      email: 'mail-fail@example.test',
      role: 'viewer',
      status: 'active',
    })
    const again = add(SELF, { userId: target })
    expect([again.status, code(again)]).toEqual([409, 'MEMBER_ALREADY_EXISTS'])
    expect(add(SELF, { userId: userId('reset-superseded@example.test') }).body.changed).toBe(true)
    expect(row(SELF).members.current).toBe(6)
  })
  it('先后：用户是否存在 → 账号是否启用 → 是否已是成员', async () => {
    const { add, call, userId, tenantId } = await fixture()
    for (const target of [{ email: 'nobody@example.com' }, { userId: UNKNOWN_USER }]) {
      const reply = add(SELF, target)
      expect([reply.status, code(reply)]).toEqual([404, 'USER_NOT_FOUND'])
    }
    for (const email of ['disabled@example.com', 'pending@example.com']) {
      const reply = add(SELF, { email })
      expect([email, reply.status, code(reply)]).toEqual([email, 409, 'USER_NOT_ACTIVE'])
    }
    // 已被禁用的账号即使已经是成员，得到的也是 USER_NOT_ACTIVE。
    expect(code(add(tenantId('施罗德工业'), { userId: userId('disabled@example.com') }))).toBe(
      'USER_NOT_ACTIVE',
    )
    expect(code(add(SELF, { email: 'wangfang@example.com' }))).toBe('MEMBER_ALREADY_EXISTS')
    // 请求体的 userId 不是 GUID：框架默认 400，先于原因校验。
    const malformed = call('POST', `/admin/tenants/${SELF}/members`, { userId: 'abc' })
    expect([malformed.status, malformed.body.error]).toEqual([400, undefined])
  })
  it('成员上限：超出时 409 并带结构化字段；声明允许超限后成功并标出超限', async () => {
    const { add, patch, userId, tenantId, row } = await fixture()
    const spark = tenantId('星火工作室')
    expect(row(spark).members).toEqual({ current: 3, limit: 3 })
    const refused = add(spark, { email: 'mail-fail@example.test' })
    expect(refused.status).toBe(409)
    expect(refused.body.error).toEqual({
      code: 'PLAN_LIMIT_EXCEEDED',
      message: '当前套餐（入门版）最多 3 名成员，已有 3；请升级套餐。',
      details: { planCode: 'starter', limit: 'members', limitValue: 3, currentValue: 3 },
    })
    const suspended = userId('member04@example.org')
    const restore = patch(spark, suspended, { status: 'active' })
    expect([restore.status, code(restore)]).toEqual([409, 'PLAN_LIMIT_EXCEEDED'])
    expect(row(spark).members.current).toBe(3)
    // 「已邀请」的成员本来就占着名额，改为正常不检查上限。
    expect(patch(spark, userId('member03@example.org'), { status: 'active' }).body).toMatchObject({
      status: 'active',
      changed: true,
      memberLimitExceeded: false,
    })
    expect(
      add(spark, { email: 'mail-fail@example.test', allowExceedMemberLimit: true }).body,
    ).toMatchObject({ changed: true, memberLimitExceeded: true })
    expect(row(spark).members).toEqual({ current: 4, limit: 3 })
    expect(
      patch(spark, suspended, { status: 'active', allowExceedMemberLimit: true }).body,
    ).toMatchObject({ status: 'active', changed: true, memberLimitExceeded: true })
    expect(row(spark).members).toEqual({ current: 5, limit: 3 })
    // 没有超出时声明了也不标超限；成员不限的团队不会超限。
    expect(
      add(SELF, { email: 'mail-fail@example.test', allowExceedMemberLimit: true }).body
        .memberLimitExceeded,
    ).toBe(false)
    const schroeder = tenantId('施罗德工业')
    expect(add(schroeder, { email: 'mail-fail@example.test' }).body.memberLimitExceeded).toBe(false)
    expect(row(schroeder).members).toEqual({ current: 40, limit: null })
    // 已到期未降级的套餐按免费体验版的上限。
    expect(
      add(tenantId('南山医疗'), { email: 'mail-fail@example.test' }).body.error.details,
    ).toEqual({
      planCode: 'free_trial',
      limit: 'members',
      limitValue: 1,
      currentValue: 2,
    })
  })
  it('缺迁移 024 的团队：加入和恢复在检查上限时 503，其余成员操作照常', async () => {
    const { add, patch, userId, tenantId } = await fixture()
    const id = tenantId('缺迁移 024')
    const suspended = userId('member08@example.org')
    for (const reply of [
      add(id, { email: 'mail-fail@example.test' }),
      add(id, { email: 'mail-fail@example.test', allowExceedMemberLimit: true }),
      patch(id, suspended, { status: 'active' }),
    ])
      expect([reply.status, code(reply)]).toEqual([503, 'SUBSCRIPTION_SCHEMA_NOT_MIGRATED'])
    expect(code(add(id, { email: 'nobody@example.com' }))).toBe('USER_NOT_FOUND')
    expect(patch(id, suspended, { role: 'viewer' }).body.changed).toBe(true)
  })
})

describe('后台租户夹具：品牌目录', () => {
  it('每页 50，能翻到第二页；创建时间倒序；覆盖各种状态', async () => {
    const { get, all } = await fixture()
    const first = get('/admin/sites')
    expect(first.body.items).toHaveLength(50)
    const second = get(`/admin/sites?cursor=${first.body.nextCursor}`)
    expect(second.body.nextCursor).toBeNull()
    const items = [...first.body.items, ...second.body.items]
    expect(items.length).toBeGreaterThanOrEqual(60)
    expect(new Set(items.map((item) => item.siteId)).size).toBe(items.length)
    const times = items.map((item) => Date.parse(item.createdAt))
    expect(times).toEqual([...times].sort((a, b) => b - a))
    expect(all('/admin/sites?limit=9')).toHaveLength(items.length)
    const some = (test: (item: any) => boolean) => items.some(test)
    expect(new Set(items.map((item) => item.monitoringState))).toEqual(
      new Set(['enabled', 'paused', 'none']),
    )
    expect(some((item) => item.status === 'archived')).toBe(true)
    expect(some((item) => item.host === null)).toBe(true)
    expect(some((item) => item.lastCollectedAt === null)).toBe(true)
    expect(some((item) => item.tenantStatus === 'frozen')).toBe(true)
    expect(some((item) => item.tenantStatus === 'suspended')).toBe(true)
    for (const key of ['completed', 'queued', 'running', 'failed', 'notCollected']) {
      expect([key, some((item) => item.today[key] > 0)]).toEqual([key, true])
      expect([key, some((item) => item.today[key] === 0)]).toEqual([key, true])
    }
    // 失败标记不等于今日数字：昨天的失败还在 24 小时内。
    expect(
      some((item) => item.hasFailure24h && item.today.failed + item.today.notCollected === 0),
    ).toBe(true)
    expect(some((item) => !item.hasFailure24h)).toBe(true)
    // 已归档的品牌仍可能有活跃提问数。
    expect(some((item) => item.status === 'archived' && item.activePrompts > 0)).toBe(true)
  })
  it('筛选：搜索品牌名或主域名、租户、状态、每日监控、近 24 小时失败', async () => {
    const { get, all, tenantId } = await fixture()
    expect(names(get('/admin/sites?q=ULINKTEK').body.items)).toEqual(['优联科技'])
    expect(names(get('/admin/sites?q=云巡').body.items)).toEqual(['云巡科技'])
    const frozen = tenantId('北辰传媒')
    const owned = get(`/admin/sites?tenantId=${frozen}`).body.items
    expect(owned).toHaveLength(3)
    expect(
      owned.every((item: any) => item.tenantId === frozen && item.tenantStatus === 'frozen'),
    ).toBe(true)
    expect(names(get(`/admin/sites?tenantId=${frozen}&status=archived`).body.items)).toEqual([
      '北辰公关',
    ])
    const total = all('/admin/sites').length
    const archived = all('/admin/sites?status=archived')
    expect(archived.length).toBeGreaterThan(0)
    expect(archived.every((item) => item.status === 'archived')).toBe(true)
    expect(all('/admin/sites?status=active')).toHaveLength(total - archived.length)
    const on = all('/admin/sites?monitoringEnabled=true')
    const off = all('/admin/sites?monitoringEnabled=false')
    expect(on.every((item) => item.monitoringState === 'enabled')).toBe(true)
    // false 返回已暂停和从未建立两种。
    expect(new Set(off.map((item) => item.monitoringState))).toEqual(new Set(['paused', 'none']))
    expect(on.length + off.length).toBe(total)
    const failing = all('/admin/sites?hasFailure24h=true')
    const healthy = all('/admin/sites?hasFailure24h=false')
    expect(failing.every((item) => item.hasFailure24h)).toBe(true)
    expect(healthy.some((item) => item.hasFailure24h)).toBe(false)
    expect(failing.length + healthy.length).toBe(total)
    expect(
      all('/admin/sites?monitoringEnabled=true&hasFailure24h=true&status=active').every(
        (item) =>
          item.monitoringState === 'enabled' && item.hasFailure24h && item.status === 'active',
      ),
    ).toBe(true)
    expect(get('/admin/sites?q=没有这个品牌').body).toEqual({ items: [], nextCursor: null })
  })
  it('参数非法：状态取值与搜索词是 INVALID_QUERY，布尔与租户 ID 格式是框架默认 400', async () => {
    const { get } = await fixture()
    for (const [query, expected] of [
      ['limit=0', 'INVALID_LIMIT'],
      ['limit=101', 'INVALID_LIMIT'],
      [`q=${'长'.repeat(201)}`, 'INVALID_QUERY'],
      ['status=frozen', 'INVALID_QUERY'],
      ['cursor=%21%21', 'INVALID_CURSOR'],
    ]) {
      const reply = get(`/admin/sites?${query}`)
      expect([query, reply.status, code(reply)]).toEqual([query, 400, expected])
    }
    for (const query of ['tenantId=abc', 'monitoringEnabled=yes', 'hasFailure24h=1', 'limit=x']) {
      const reply = get(`/admin/sites?${query}`)
      expect([query, reply.status, reply.body.error]).toEqual([query, 400, undefined])
    }
  })
  it('租户列表行的品牌与提问用量、详情的品牌列表与品牌目录对得上', async () => {
    const { all, detail } = await fixture()
    const sites = all('/admin/sites')
    for (const tenant of all('/admin/tenants')) {
      const owned = sites.filter((item) => item.tenantId === tenant.tenantId)
      const active = owned.filter((item) => item.status === 'active')
      expect([tenant.name, tenant.brands.current, tenant.prompts.current]).toEqual([
        tenant.name,
        active.length,
        active.reduce((sum, item) => sum + item.activePrompts, 0),
      ])
      expect(owned.every((item) => item.tenantName === tenant.name)).toBe(true)
    }
    for (const tenant of all('/admin/tenants?limit=100').slice(0, 14)) {
      const view = detail(tenant.tenantId)
      expect([tenant.name, view.brands.total]).toEqual([
        tenant.name,
        sites.filter((item) => item.tenantId === tenant.tenantId).length,
      ])
      const seated = view.members.items.filter((item: any) => item.status !== 'suspended').length
      expect([tenant.name, tenant.members.current]).toEqual([tenant.name, seated])
    }
  })
})

describe('后台租户夹具：文档错误码表', () => {
  it('每个错误码至少能触发一次，状态码与文档一致', async () => {
    const { tenants, get, call, setStatus, patch, add, userId, tenantId, raw } = await fixture()
    const seen: Record<string, number> = {}
    const note = (reply: Reply | null) => {
      if (reply?.body?.error?.code) seen[reply.body.error.code] = reply.status
    }
    note(get('/admin/tenants?limit=0'))
    note(get('/admin/sites?cursor=%21'))
    note(get('/admin/tenants?expiry=soon'))
    note(call('PUT', `/admin/tenants/${SELF}/status`, { status: 'frozen' }))
    note(setStatus(SELF, 'paused'))
    note(patch(SELF, 'user-qa', { role: 'boss' }))
    note(patch(SELF, 'user-qa', {}))
    note(call('POST', `/admin/tenants/${SELF}/members`, { role: 'member', reason: REASON }))
    note(get(`/admin/tenants/${UNKNOWN_TENANT}`))
    note(patch(SELF, UNKNOWN_USER, { role: 'admin' }))
    note(add(SELF, { email: 'nobody@example.com' }))
    note(setStatus(FREE_CHECK, 'frozen'))
    note(setStatus(tenantId('武汉中仪'), 'frozen'))
    note(patch(SELF, 'user-qa', { role: 'member' }))
    note(patch(SELF, userId('api-bot@example.com'), { status: 'suspended' }))
    note(add(SELF, { email: 'disabled@example.com' }))
    note(add(SELF, { email: 'ops-admin@example.test' }))
    note(add(tenantId('星火工作室'), { email: 'mail-fail@example.test' }))
    note(add(tenantId('缺迁移 024'), { email: 'mail-fail@example.test' }))
    note(raw('GET', '/admin/tenants', {}, false))
    setStatus(SELF, 'frozen')
    note(tenants.tenantFreezeGuard('POST', '/sites/brand-a/prompts'))
    expect(seen).toEqual({
      INVALID_LIMIT: 400,
      INVALID_CURSOR: 400,
      INVALID_QUERY: 400,
      INVALID_REASON: 400,
      INVALID_STATUS: 400,
      INVALID_ROLE: 400,
      INVALID_MEMBER_UPDATE: 400,
      INVALID_MEMBER_TARGET: 400,
      TENANT_NOT_FOUND: 404,
      MEMBER_NOT_FOUND: 404,
      USER_NOT_FOUND: 404,
      TENANT_PROTECTED: 409,
      TENANT_STATUS_NOT_SWITCHABLE: 409,
      LAST_TENANT_OWNER: 409,
      LAST_ACTIVE_MEMBERSHIP: 409,
      USER_NOT_ACTIVE: 409,
      MEMBER_ALREADY_EXISTS: 409,
      PLAN_LIMIT_EXCEEDED: 409,
      SUBSCRIPTION_SCHEMA_NOT_MIGRATED: 503,
      ADMIN_REQUIRED: 403,
      TENANT_FROZEN: 403,
    })
  })
})
