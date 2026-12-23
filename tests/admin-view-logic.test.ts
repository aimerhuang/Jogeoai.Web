import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  ADMIN_VIEW_HANDOFF_CLOCK_SKEW_MS,
  ADMIN_VIEW_QUICK_REASONS,
  ADMIN_VIEW_START_ERRORS,
  ADMIN_VIEW_STORAGE_KEY,
  ADMIN_VIEW_UNAVAILABLE_REASONS,
  adminViewExitUrl,
  adminViewHandoffUrl,
  adminViewStartErrorMessage,
  adminViewUnavailableReason,
  encodeAdminViewHandoff,
  formatRemaining,
  isAdminViewExpired,
  isAdminViewHandoffExpired,
  normalizeAdminViewState,
  parseAdminViewHandoff,
  readAdminViewState,
  remainingMs,
  stateFromSession,
  validateViewReason,
  writeAdminViewState,
  clearAdminViewState,
  type AdminViewState,
} from '../src/utils/adminView'
import { ApiError } from '../src/utils/request'
import {
  ADMIN_VIEW_ROUTES,
  captureAdminViewHandoff,
  isAdminViewRoute,
} from '../src/router/adminView'
import { routes } from '../src/router/routes'
import type { RouteRecordRaw } from 'vue-router'
import { storageFixture } from './fixtures'

const viewState = (patch: Partial<AdminViewState> = {}): AdminViewState => ({
  viewSessionId: '4d3c2b1a-0000-4000-8000-000000000001',
  tenantId: '11111111-2222-4333-8444-555555555555',
  tenantName: '优联科技',
  tenantStatus: 'active',
  isSystemTenant: false,
  expiresAt: '2026-12-12T08:00:00Z',
  siteId: 'site-x',
  reason: '排查采集异常 & 100% 复核 + 空格',
  adminUserId: 'user-a',
  ...patch,
})

describe('只读视角：交接片段', () => {
  it('编码后能原样解析；原因里的 &、%、+、中文不受路由解码影响', () => {
    const state = viewState()
    const hash = encodeAdminViewHandoff(state)
    expect(hash.startsWith('av=')).toBe(true)
    // 片段只含 base64url 字符：Vue Router 对 to.hash 的一次解码不会改变它。
    expect(/^av=[A-Za-z0-9_-]+$/.test(hash)).toBe(true)
    expect(decodeURIComponent(hash)).toBe(hash)
    expect(parseAdminViewHandoff(`#${hash}`)).toEqual(state)
    expect(parseAdminViewHandoff(hash)).toEqual(state)
    expect(adminViewHandoffUrl(state)).toBe(`/admin-view/enter#${hash}`)
    // 没有品牌时 siteId 为空串。
    expect(parseAdminViewHandoff(encodeAdminViewHandoff(viewState({ siteId: '' })))).toMatchObject({
      siteId: '',
    })
  })
  it('缺字段、时间无效、超长、版本不符或格式不对的片段被丢弃', () => {
    const encode = (value: unknown) =>
      'av=' +
      Buffer.from(JSON.stringify(value), 'utf8')
        .toString('base64')
        .replace(/\+/g, '-')
        .replace(/\//g, '_')
        .replace(/=+$/, '')
    const base = { v: 1, ...viewState() }
    expect(parseAdminViewHandoff(encode(base))).toEqual(viewState())
    expect(parseAdminViewHandoff(encode({ ...base, v: 2 }))).toBeNull()
    for (const field of [
      'viewSessionId',
      'tenantId',
      'adminUserId',
      'expiresAt',
      'isSystemTenant',
    ]) {
      const copy: Record<string, unknown> = { ...base }
      delete copy[field]
      expect(parseAdminViewHandoff(encode(copy)), field).toBeNull()
    }
    expect(parseAdminViewHandoff(encode({ ...base, tenantId: '  ' }))).toBeNull()
    expect(parseAdminViewHandoff(encode({ ...base, expiresAt: 'not a time' }))).toBeNull()
    expect(parseAdminViewHandoff(encode({ ...base, isSystemTenant: 'false' }))).toBeNull()
    expect(parseAdminViewHandoff(encode({ ...base, reason: '因'.repeat(501) }))).toBeNull()
    expect(parseAdminViewHandoff(`av=${'A'.repeat(20_000)}`)).toBeNull()
    expect(parseAdminViewHandoff('av=***')).toBeNull()
    expect(parseAdminViewHandoff('av=')).toBeNull()
    expect(parseAdminViewHandoff('')).toBeNull()
    expect(parseAdminViewHandoff('#token=abc')).toBeNull()
    // 旧的明文格式不接受。
    expect(parseAdminViewHandoff('#v=1&tenant=t&session=s')).toBeNull()
  })
  describe('过期的片段（允许 30 秒时钟误差）', () => {
    const expiresAt = '2026-12-12T08:00:00Z'
    const end = Date.parse(expiresAt)
    const route = (hash: string) =>
      ({ name: 'AdminViewEnter', path: '/admin-view/enter', hash }) as unknown as Parameters<
        typeof captureAdminViewHandoff
      >[0]
    const hash = `#${encodeAdminViewHandoff(viewState({ expiresAt }))}`

    it('已过期超过 30 秒：不进入、不调用 enter，落地页带 expired=1 且去掉片段', () => {
      const now = end + ADMIN_VIEW_HANDOFF_CLOCK_SKEW_MS + 1
      expect(isAdminViewHandoffExpired({ expiresAt }, now)).toBe(true)
      expect(isAdminViewHandoffExpired({ expiresAt }, end + 3_600_000)).toBe(true)
      const enter = vi.fn(() => true)
      expect(captureAdminViewHandoff(route(hash), enter, now)).toEqual({
        path: '/admin-view/enter',
        query: { expired: '1' },
        hash: '',
        replace: true,
      })
      expect(enter).not.toHaveBeenCalled()
    })
    it('过期 30 秒以内（时钟误差）：照常进入', () => {
      for (const now of [end, end + 1, end + ADMIN_VIEW_HANDOFF_CLOCK_SKEW_MS]) {
        expect(isAdminViewHandoffExpired({ expiresAt }, now), String(now)).toBe(false)
        const enter = vi.fn(() => true)
        expect(captureAdminViewHandoff(route(hash), enter, now)).toEqual({
          path: '/overview',
          replace: true,
        })
        expect(enter).toHaveBeenCalledWith(viewState({ expiresAt }))
      }
    })
    it('未过期：照常进入', () => {
      const now = end - 3_600_000
      expect(isAdminViewHandoffExpired({ expiresAt }, now)).toBe(false)
      const enter = vi.fn(() => true)
      expect(captureAdminViewHandoff(route(hash), enter, now)).toEqual({
        path: '/overview',
        replace: true,
      })
      expect(enter).toHaveBeenCalledOnce()
      // 未过期但 enter 核对不通过（不是本人的会话）仍按无效链接处理，不带 expired。
      expect(captureAdminViewHandoff(route(hash), () => false, now)).toEqual({
        path: '/admin-view/enter',
        hash: '',
        replace: true,
      })
    })
  })
})

describe('只读视角：sessionStorage', () => {
  beforeEach(() => {
    vi.stubGlobal('sessionStorage', storageFixture())
  })
  afterEach(() => {
    vi.unstubAllGlobals()
  })
  it('读写清；存储里的坏数据当作没有状态', () => {
    expect(readAdminViewState()).toBeNull()
    writeAdminViewState(viewState())
    expect(readAdminViewState()).toEqual(viewState())
    clearAdminViewState()
    expect(readAdminViewState()).toBeNull()
    sessionStorage.setItem(ADMIN_VIEW_STORAGE_KEY, '{not json')
    expect(readAdminViewState()).toBeNull()
    sessionStorage.setItem(
      ADMIN_VIEW_STORAGE_KEY,
      JSON.stringify({ ...viewState(), viewSessionId: 1 }),
    )
    expect(readAdminViewState()).toBeNull()
    sessionStorage.setItem(ADMIN_VIEW_STORAGE_KEY, JSON.stringify([]))
    expect(readAdminViewState()).toBeNull()
  })
  it('没有 sessionStorage 时不报错', () => {
    vi.stubGlobal('sessionStorage', undefined)
    expect(readAdminViewState()).toBeNull()
    expect(() => writeAdminViewState(viewState())).not.toThrow()
    expect(() => clearAdminViewState()).not.toThrow()
  })
  it('状态缺省值：租户状态为空按 active，siteId 为 null 按空串', () => {
    expect(
      normalizeAdminViewState({ ...viewState(), tenantStatus: '', siteId: null }),
    ).toMatchObject({ tenantStatus: 'active', siteId: '' })
    expect(normalizeAdminViewState(null)).toBeNull()
  })
})

describe('只读视角：响应、时间、原因与错误说明', () => {
  it('创建 / 续期响应生成状态：品牌取请求时的选择', () => {
    const session = {
      viewSessionId: 'vs-2',
      tenant: { tenantId: 't-1', name: '北辰传媒', status: 'frozen', isSystemTenant: false },
      siteId: null,
      expiresAt: '2026-12-12T09:00:00Z',
    }
    expect(
      stateFromSession(session, { adminUserId: 'u', reason: '客户咨询', siteId: 's-1' }),
    ).toEqual({
      viewSessionId: 'vs-2',
      tenantId: 't-1',
      tenantName: '北辰传媒',
      tenantStatus: 'frozen',
      isSystemTenant: false,
      expiresAt: '2026-12-12T09:00:00Z',
      siteId: 's-1',
      reason: '客户咨询',
      adminUserId: 'u',
    })
    expect(
      stateFromSession({ ...session, siteId: 's-9' }, { adminUserId: 'u', reason: 'r' }).siteId,
    ).toBe('s-9')
  })
  it('剩余时间格式化与到期判断', () => {
    const now = Date.parse('2026-12-12T08:00:00Z')
    expect(remainingMs('2026-12-12T09:00:00Z', now)).toBe(3_600_000)
    expect(formatRemaining(3_600_000)).toBe('60:00')
    expect(formatRemaining(61_001)).toBe('01:02')
    expect(formatRemaining(59_000)).toBe('00:59')
    expect(formatRemaining(0)).toBe('00:00')
    expect(formatRemaining(-5)).toBe('00:00')
    expect(isAdminViewExpired('2026-12-12T08:00:00Z', now)).toBe(true)
    expect(isAdminViewExpired('2026-12-12T08:00:01Z', now)).toBe(false)
    expect(remainingMs('bad', now)).toBe(0)
  })
  it('快捷原因与原因校验（必填，1–500 字）', () => {
    expect(ADMIN_VIEW_QUICK_REASONS).toEqual(['排查采集异常', '客户咨询', '例行巡检'])
    expect(validateViewReason('   ')).toEqual({ value: '', error: '请填写查看原因' })
    expect(validateViewReason(undefined).error).toBe('请填写查看原因')
    expect(validateViewReason(' 例行巡检 ')).toEqual({ value: '例行巡检' })
    expect(validateViewReason('因'.repeat(500)).error).toBeUndefined()
    expect(validateViewReason('因'.repeat(501)).error).toBe('原因最多 500 字')
  })
  it('进入 / 续期的每个错误码都有中文说明，其余沿用响应文案', () => {
    expect(Object.keys(ADMIN_VIEW_START_ERRORS).sort()).toEqual(
      [
        'ADMIN_VIEW_SCHEMA_NOT_MIGRATED',
        'INVALID_ADMIN_VIEW_TENANT',
        'INVALID_REASON',
        'RESOURCE_NOT_FOUND',
        'TENANT_NOT_FOUND',
      ].sort(),
    )
    for (const [code, message] of Object.entries(ADMIN_VIEW_START_ERRORS)) {
      expect(message).toMatch(/[一-龥]/)
      expect(adminViewStartErrorMessage(new ApiError('后端文案', 400, code))).toBe(message)
    }
    expect(ADMIN_VIEW_START_ERRORS.ADMIN_VIEW_SCHEMA_NOT_MIGRATED).toBe(
      '只读视角尚未启用：服务端缺少视图会话表的迁移。',
    )
    expect(
      adminViewStartErrorMessage(new ApiError('需要系统管理员权限。', 403, 'ADMIN_REQUIRED')),
    ).toBe('需要系统管理员权限。')
    expect(adminViewStartErrorMessage(new Error('网络'))).toBe('网络')
  })
  it('「无法继续」的三个码各有说明，未知码有兜底', () => {
    expect(Object.keys(ADMIN_VIEW_UNAVAILABLE_REASONS).sort()).toEqual(
      ['ADMIN_REQUIRED', 'ADMIN_VIEW_SCHEMA_NOT_MIGRATED', 'TENANT_NOT_FOUND'].sort(),
    )
    expect(adminViewUnavailableReason('ADMIN_REQUIRED')).toContain('系统管理员身份已被撤销')
    expect(adminViewUnavailableReason(null)).toContain('退出')
  })
  it('退出地址：GUID 租户带 ?tenant=，否则回租户列表', () => {
    expect(adminViewExitUrl('11111111-2222-4333-8444-555555555555')).toBe(
      '/admin/tenants?tenant=11111111-2222-4333-8444-555555555555',
    )
    expect(adminViewExitUrl('tenant-a')).toBe('/admin/tenants')
  })
})

describe('只读视角：可进入的路由集合', () => {
  function flatten(
    records: RouteRecordRaw[],
    inherited: Record<string, unknown> = {},
  ): { name: string; meta: Record<string, unknown> }[] {
    return records.flatMap((record) => {
      const meta = { ...inherited, ...(record.meta ?? {}) }
      return [
        ...(record.name ? [{ name: String(record.name), meta }] : []),
        ...(record.children ? flatten(record.children, meta) : []),
      ]
    })
  }
  const all = flatten(routes)
  it('每个名字都是 routes.ts 里存在的路由，且没有 requiresSystemAdmin 的路由', () => {
    const names = new Set(all.map((item) => item.name))
    for (const name of ADMIN_VIEW_ROUTES) {
      expect(names.has(name), name).toBe(true)
      expect(all.find((item) => item.name === name)?.meta.requiresSystemAdmin, name).not.toBe(true)
    }
  })
  it('二期页面、引导、免费体检、添加品牌、交接页不可进入', () => {
    for (const name of [
      'Knowledge',
      'Content',
      'ContentStudio',
      'ContentDetail',
      'Sources',
      'Onboarding',
      'FreeCheckEntry',
      'FreeCheckReport',
      'TeamBrandCreate',
      'AdminViewEnter',
      'Admin',
      'AdminTenants',
    ])
      expect(isAdminViewRoute({ name }), name).toBe(false)
    expect(isAdminViewRoute({ name: 'Overview' })).toBe(true)
    expect(isAdminViewRoute({ name: undefined })).toBe(false)
    // 后台路由（含其他会话新增的榜单管理、任务监控）一个都不在集合里。
    for (const item of all.filter((route) => route.meta.requiresSystemAdmin))
      expect(ADMIN_VIEW_ROUTES.has(item.name), item.name).toBe(false)
  })
})
