import { describe, expect, it } from 'vitest'
import { ApiError } from '@/utils/request'
import type { AdminUser, AdminUserDetail } from '@/api/adminUsers'
import {
  actionBlocker,
  actionSpec,
  buildQuery,
  EMPTY_FILTERS,
  ERROR_MESSAGES,
  filtersFromQuery,
  filtersToQuery,
  formatTime,
  hasFilters,
  patchRow,
  resetStatus,
  resetToast,
  revokeToast,
  selectedFromQuery,
  statusLabel,
  loginMethodLabels,
  statusToast,
  systemAdminToast,
  tenantStatusLabel,
  unlockToast,
  userErrorMessage,
  validateReason,
} from '@/views/Admin/Users/logic'

const ME = '3f2b9c1e-0000-4000-8000-000000000001'
const OTHER = '3f2b9c1e-0000-4000-8000-000000000002'
const detail = (overrides: Partial<AdminUserDetail> = {}): AdminUserDetail => ({
  userId: OTHER,
  email: 'li@example.com',
  displayName: '李雷',
  status: 'active',
  isSystemAdmin: false,
  emailVerifiedAt: '2026-11-01T00:00:00Z',
  createdAt: '2026-11-01T00:00:00Z',
  updatedAt: '2026-12-01T00:00:00Z',
  activeMcpTokenCount: 2,
  activeSessionCount: '3',
  loginThrottle: { consecutiveFailures: 0, isLocked: false, lockedUntil: null },
  memberships: [],
  passwordReset: null,
  sessions: [],
  ...overrides,
})
const row = (overrides: Partial<AdminUser> = {}): AdminUser => ({
  userId: OTHER,
  email: 'li@example.com',
  displayName: '李雷',
  status: 'active',
  isSystemAdmin: false,
  isLoginLocked: false,
  tenantCount: 1,
  createdAt: '2026-11-01T00:00:00Z',
  lastActiveAt: '2026-12-10T01:00:00Z',
  ...overrides,
})

describe('筛选与 URL', () => {
  it('默认值不写进 URL，admin 用 1 / 0，搜索词去首尾空白', () => {
    expect(filtersToQuery(EMPTY_FILTERS)).toEqual({})
    expect(hasFilters(EMPTY_FILTERS)).toBe(false)
    expect(filtersToQuery({ q: '  li ', status: 'disabled', admin: 'no' })).toEqual({
      q: 'li',
      status: 'disabled',
      admin: '0',
    })
  })
  it('从 URL 还原时丢弃未知状态和非法 admin，搜索词按字符截到 200', () => {
    expect(filtersFromQuery({ q: 'a', status: 'deleted', admin: 'true' })).toEqual({
      q: 'a',
      status: null,
      admin: null,
    })
    expect(filtersFromQuery({ status: 'pending', admin: '1' })).toMatchObject({
      status: 'pending',
      admin: 'yes',
    })
    expect([...filtersFromQuery({ q: '用'.repeat(250) }).q]).toHaveLength(200)
  })
  it('请求参数：isSystemAdmin 为布尔值，空条件不发送', () => {
    expect(buildQuery(EMPTY_FILTERS)).toEqual({})
    expect(buildQuery({ q: ' x ', status: 'active', admin: 'yes' })).toEqual({
      q: 'x',
      status: 'active',
      isSystemAdmin: true,
    })
    expect(buildQuery({ ...EMPTY_FILTERS, admin: 'no' })).toEqual({ isSystemAdmin: false })
  })
  it('抽屉深链只接受 GUID', () => {
    expect(selectedFromQuery({ user: OTHER })).toBe(OTHER)
    expect(selectedFromQuery({ user: 'user-qa' })).toBeNull()
    expect(selectedFromQuery({})).toBeNull()
  })
})

describe('展示', () => {
  it('时间按北京时间显示，空值为「—」', () => {
    expect(formatTime('2026-12-10T16:30:00Z')).toContain('2026年12月11日')
    expect(formatTime('2026-12-10T16:30:00Z')).toContain('00:30:00')
    expect(formatTime(null)).toBe('—')
  })
  it('状态、团队与重置请求的中文名，未知值显示原文', () => {
    expect(statusLabel('pending')).toBe('待激活')
    expect(statusLabel('weird')).toBe('weird')
    expect(tenantStatusLabel('active', true)).toBe('已删除')
    expect(tenantStatusLabel('frozen', false)).toBe('已冻结')
    expect(tenantStatusLabel('frozen', true)).toBe('已删除')
    expect(resetStatus('voided')).toEqual({ label: '已作废', tone: 'neutral' })
    expect(resetStatus('used').label).toBe('已使用')
  })
  it('详情刷新后同步列表行：团队数不含已删除团队，最近活跃保持原值', () => {
    const items = [row(), row({ userId: ME, email: 'me@example.com' })]
    const next = patchRow(
      items,
      detail({
        status: 'disabled',
        isSystemAdmin: true,
        loginThrottle: {
          consecutiveFailures: 5,
          isLocked: true,
          lockedUntil: '2026-12-11T00:00:00Z',
        },
        memberships: [membership('t1', false), membership('t2', true), membership('t3', false)],
      }),
    )
    expect(next[0]).toMatchObject({
      status: 'disabled',
      isSystemAdmin: true,
      isLoginLocked: true,
      tenantCount: 2,
      lastActiveAt: '2026-12-10T01:00:00Z',
    })
    expect(next[1]).toBe(items[1])
  })
})

function membership(tenantId: string, tenantDeleted: boolean) {
  return {
    tenantId,
    tenantName: tenantId,
    tenantStatus: 'active',
    tenantDeleted,
    role: 'member',
    memberStatus: 'active',
    joinedAt: '2026-11-01T00:00:00Z',
  }
}

describe('登录方式', () => {
  it('按「密码、谷歌」固定顺序显示中文，未知值显示原文并去重；旧后端没有该字段时为 null', () => {
    expect(loginMethodLabels(['google', 'password'])).toEqual(['密码', '谷歌'])
    expect(loginMethodLabels(['google'])).toEqual(['谷歌'])
    expect(loginMethodLabels(['password', 'password', 'wechat'])).toEqual(['密码', 'wechat'])
    expect(loginMethodLabels([])).toEqual([])
    expect(loginMethodLabels(null)).toBeNull()
    expect(loginMethodLabels(undefined)).toBeNull()
  })
})

describe('操作的预判与确认文案', () => {
  it('不能禁用自己、不能撤销自己的系统管理员，文案与 CANNOT_MODIFY_SELF 一致', () => {
    const mine = detail({ userId: ME.toUpperCase(), isSystemAdmin: true })
    expect(actionBlocker('disable', mine, ME)).toBe(ERROR_MESSAGES.CANNOT_MODIFY_SELF)
    expect(actionBlocker('revokeAdmin', mine, ME)).toBe(ERROR_MESSAGES.CANNOT_MODIFY_SELF)
    // 管理员可以踢自己下线、解锁自己、给自己发重置邮件。
    expect(actionBlocker('revokeAll', mine, ME)).toBeNull()
    expect(actionBlocker('unlock', mine, ME)).toBeNull()
    expect(actionBlocker('reset', mine, ME)).toBeNull()
  })
  it('待激活账号不能切换状态；非启用账号不能授予管理员或发重置邮件', () => {
    const pending = detail({ status: 'pending' })
    expect(actionBlocker('disable', pending, ME)).toBe(ERROR_MESSAGES.USER_STATUS_NOT_SWITCHABLE)
    const disabled = detail({ status: 'disabled' })
    expect(actionBlocker('enable', disabled, ME)).toBeNull()
    expect(actionBlocker('grant', disabled, ME)).toBe(ERROR_MESSAGES.USER_NOT_ACTIVE)
    expect(actionBlocker('reset', pending, ME)).toBe(ERROR_MESSAGES.USER_NOT_ACTIVE)
    expect(actionBlocker('grant', detail(), ME)).toBeNull()
  })
  it('禁用提示会同时吊销会话和 MCP 令牌，原因必填', () => {
    const spec = actionSpec({ kind: 'disable' }, detail(), ME)
    expect(spec.reasonRequired).toBe(true)
    expect(spec.destructive).toBe(true)
    expect(spec.notes.join('')).toContain('全部有效会话（当前 3 个）')
    expect(spec.notes.join('')).toContain('MCP 令牌（当前 2 个）')
  })
  it('授予 / 撤销系统管理员原因必填；踢下线、解锁、重置原因可选', () => {
    expect(actionSpec({ kind: 'grant' }, detail(), ME).reasonRequired).toBe(true)
    expect(actionSpec({ kind: 'revokeAdmin' }, detail(), ME).reasonRequired).toBe(true)
    expect(actionSpec({ kind: 'enable' }, detail(), ME).reasonRequired).toBe(true)
    for (const kind of ['revokeAll', 'unlock', 'reset'] as const)
      expect(actionSpec({ kind }, detail(), ME).reasonRequired).toBe(false)
  })
  it('重置邮件提示 30 分钟有效、60 秒内不能重发', () => {
    const notes = actionSpec({ kind: 'reset' }, detail(), ME).notes.join('')
    expect(notes).toContain('30 分钟内有效')
    expect(notes).toContain('60 秒内不能重复发送')
  })
  it('踢下线当前会话或自己的全部会话时提醒会退出登录', () => {
    const sessions = [
      {
        sessionId: 's1',
        isCurrent: true,
        createdAt: '2026-12-10T00:00:00Z',
        createdIp: '10.0.0.1',
        expiresAt: '2026-12-24T00:00:00Z',
        lastSeenAt: null,
        userAgent: null,
      },
    ]
    const mine = detail({ userId: ME, sessions })
    expect(actionSpec({ kind: 'revokeSession', sessionId: 's1' }, mine, ME).notes[0]).toContain(
      '当前正在使用的会话',
    )
    expect(actionSpec({ kind: 'revokeAll' }, mine, ME).notes[0]).toContain('需要重新登录')
    expect(actionSpec({ kind: 'revokeAll' }, detail(), ME).notes).toEqual([
      '不改变账号状态，用户可以立即重新登录。',
    ])
  })
})

describe('原因校验', () => {
  it('必填时不能为空白，按字符计最多 500 字', () => {
    expect(validateReason('   ', true).error).toBe('请填写操作原因')
    expect(validateReason('   ', false)).toEqual({ value: '' })
    expect(validateReason(' 违规 ', true)).toEqual({ value: '违规' })
    expect(validateReason('😀'.repeat(500), true).error).toBeUndefined()
    expect(validateReason('字'.repeat(501), false).error).toBe('原因最多 500 字')
  })
})

describe('错误码与提示', () => {
  it.each([
    ['CANNOT_MODIFY_SELF', 409, '不能对自己的账号'],
    ['LAST_SYSTEM_ADMIN', 409, '至少保留一个启用状态的系统管理员'],
    ['USER_STATUS_NOT_SWITCHABLE', 409, '待激活的账号不能禁用或启用'],
    ['USER_NOT_ACTIVE', 409, '不是启用状态'],
    ['PASSWORD_RESET_RATE_LIMITED', 429, '60 秒内已向该用户发送过'],
    ['PASSWORD_RESET_SUPERSEDED', 409, '可以立即重新发送'],
    ['PASSWORD_RESET_NOT_CONFIGURED', 503, 'Auth:PasswordReset:SiteUrl'],
    ['EMAIL_SEND_FAILED', 503, '此前发出的链接仍然有效'],
  ])('%s → 中文提示', (code, status, text) => {
    expect(userErrorMessage(new ApiError('server text', status, code))).toContain(text)
  })
  it('未知错误码使用后端消息', () => {
    expect(userErrorMessage(new ApiError('后端说明', 400, 'SOMETHING_NEW'))).toBe('后端说明')
  })
})

describe('成功提示', () => {
  it('区分实际变更与无变化', () => {
    expect(
      statusToast('disabled', { changed: true, revokedSessionCount: '2', revokedMcpTokenCount: 1 }),
    ).toBe('账号已禁用，吊销 2 个会话、1 个 MCP 令牌')
    expect(
      statusToast('active', { changed: false, revokedSessionCount: 0, revokedMcpTokenCount: 0 }),
    ).toBe('账号已是启用状态，未做改动')
    expect(revokeToast(0)).toBe('没有需要吊销的有效会话')
    expect(revokeToast('3')).toBe('已踢下线 3 个会话')
    expect(unlockToast(false)).toContain('未做改动')
    expect(systemAdminToast(true, true)).toBe('已授予系统管理员')
    expect(systemAdminToast(false, false)).toContain('未做改动')
    expect(resetToast('2026-12-10T16:30:00Z')).toContain('00:30:00（北京时间）过期')
  })
})
