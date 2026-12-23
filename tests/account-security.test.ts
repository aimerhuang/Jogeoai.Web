import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { createSSRApp } from 'vue'
import { renderToString } from 'vue/server-renderer'
import { createPinia, setActivePinia } from 'pinia'
import { createMemoryHistory, createRouter } from 'vue-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import Security from '@/views/Account/Security.vue'
import {
  INVALID_CURRENT_PASSWORD_MESSAGE,
  PASSWORD_CHANGED_CONCURRENTLY_MESSAGE,
  PASSWORD_CHANGED_MESSAGE,
  PASSWORD_CHANGE_UNAVAILABLE,
  PASSWORD_UNCHANGED_MESSAGE,
  describePasswordChangeFailure,
  validateChangedPassword,
  validateCurrentPassword,
  validatePasswordChange,
} from '@/views/Account/logic'
import { authApi } from '@/api/auth'
import request, { ApiError, parseRetryAfter } from '@/utils/request'
import { useUserStore } from '@/stores/user'
import { routes } from '@/router/routes'
import { userFixture } from './fixtures'
import type { User } from '@/types'
import { setGoogleProviderState } from '@/composables/useAuthProviders'
import {
  UNLINK_REQUIRES_PASSWORD_REASON,
  googleCardState,
  hasPassword,
} from '@/views/Account/google'

describe('修改密码：本地校验', () => {
  it('当前密码必填，不限制长度（旧密码可能早于现行规则）', () => {
    expect(validateCurrentPassword('')).toBe('请输入当前密码')
    expect(validateCurrentPassword('x')).toBe('')
  })
  it('新密码 8–128 个字符，且不能与当前密码相同', () => {
    expect(validateChangedPassword('', 'old-password')).toBe('请输入新密码')
    expect(validateChangedPassword('1234567', 'old-password')).toBe('密码长度为 8–128 个字符')
    expect(validateChangedPassword('x'.repeat(129), 'old')).toBe('密码长度为 8–128 个字符')
    expect(validateChangedPassword('old-password', 'old-password')).toBe(PASSWORD_UNCHANGED_MESSAGE)
    expect(validateChangedPassword('new-password', 'old-password')).toBe('')
    // 当前密码还没填时不提示「相同」，只看长度。
    expect(validateChangedPassword('new-password', '')).toBe('')
  })
  it('整表校验：确认密码必须与新密码一致', () => {
    expect(validatePasswordChange({ current: '', next: 'short', confirm: 'other' })).toEqual({
      current: '请输入当前密码',
      next: '密码长度为 8–128 个字符',
      confirm: '两次输入的密码不一致',
    })
    expect(
      validatePasswordChange({ current: 'old-password', next: 'new-password', confirm: '' }),
    ).toEqual({ current: '', next: '', confirm: '请再次输入新密码' })
    expect(
      validatePasswordChange({
        current: 'old-password',
        next: 'new-password',
        confirm: 'new-password',
      }),
    ).toEqual({ current: '', next: '', confirm: '' })
  })
})

describe('修改密码：错误码映射', () => {
  const failure = (status: number, code: string, retryAfter: number | null = null) =>
    describePasswordChangeFailure(new ApiError('后端原文', status, code, {}, {}, retryAfter))
  it('当前密码错误标在当前密码字段', () => {
    expect(failure(400, 'INVALID_CURRENT_PASSWORD')).toEqual({
      kind: 'current',
      message: INVALID_CURRENT_PASSWORD_MESSAGE,
    })
  })
  it('新密码不合规或与当前相同标在新密码字段', () => {
    expect(failure(400, 'INVALID_PASSWORD')).toEqual({
      kind: 'next',
      message: '密码长度为 8–128 个字符，请修改后重试。',
    })
    expect(failure(400, 'PASSWORD_UNCHANGED')).toEqual({
      kind: 'next',
      message: PASSWORD_UNCHANGED_MESSAGE,
    })
  })
  it('429 显示等待时间并带秒数；没有 Retry-After 时只提示稍后再试', () => {
    expect(failure(429, 'RATE_LIMITED', 300)).toEqual({
      kind: 'wait',
      seconds: 300,
      message: '当前密码输错次数过多，请 5 分钟后再试。',
    })
    expect(failure(429, 'RATE_LIMITED', 45)).toEqual({
      kind: 'wait',
      seconds: 45,
      message: '当前密码输错次数过多，请 45 秒后再试。',
    })
    expect(failure(429, 'RATE_LIMITED')).toEqual({
      kind: 'wait',
      seconds: null,
      message: '当前密码输错次数过多，请稍后再试。',
    })
  })
  it('409 并发修改提示重新确认密码', () => {
    expect(failure(409, 'PASSWORD_CHANGED_CONCURRENTLY')).toEqual({
      kind: 'alert',
      message: PASSWORD_CHANGED_CONCURRENTLY_MESSAGE,
    })
  })
  it.each(['PASSWORD_SELF_SERVICE_SCHEMA_NOT_MIGRATED', 'AUTH_THROTTLE_SCHEMA_NOT_MIGRATED'])(
    '503 %s 统一为暂不可用',
    (code) => {
      expect(failure(503, code)).toEqual({ kind: 'alert', message: PASSWORD_CHANGE_UNAVAILABLE })
    },
  )
  it('401 提示重新登录；其他错误沿用请求层文案', () => {
    expect(failure(401, 'AUTHENTICATION_REQUIRED')).toEqual({
      kind: 'alert',
      message: '登录已过期，请重新登录后再修改密码。',
    })
    expect(failure(403, 'ADMIN_VIEW_READ_ONLY')).toEqual({ kind: 'alert', message: '后端原文' })
    expect(describePasswordChangeFailure(new Error('网络故障'))).toEqual({
      kind: 'alert',
      message: '网络故障',
    })
  })
  it('成功提示说明其他设备已退出', () => {
    expect(PASSWORD_CHANGED_MESSAGE).toBe('密码已修改，其他设备已退出登录。')
  })
})

describe('Retry-After 解析', () => {
  it('整数秒原样返回，HTTP 日期换算成剩余秒数，其他值为 null', () => {
    const now = Date.parse('2026-12-15T00:00:00Z')
    expect(parseRetryAfter('120', now)).toBe(120)
    expect(parseRetryAfter(' 0 ', now)).toBe(0)
    expect(parseRetryAfter(30, now)).toBe(30)
    expect(parseRetryAfter('Tue, 15 Dec 2026 00:01:30 GMT', now)).toBe(90)
    expect(parseRetryAfter('Mon, 14 Dec 2026 00:00:00 GMT', now)).toBe(0)
    expect(parseRetryAfter('-5', now)).toBeNull()
    expect(parseRetryAfter('soon', now)).toBeNull()
    expect(parseRetryAfter('', now)).toBeNull()
    expect(parseRetryAfter(undefined, now)).toBeNull()
  })
})

describe('修改密码请求', () => {
  beforeEach(() => vi.restoreAllMocks())
  it('POST /auth/password/change 只带当前密码与新密码', async () => {
    const post = vi.spyOn(request, 'post').mockResolvedValue(undefined)
    await authApi.changePassword({ currentPassword: 'old-password', newPassword: 'new-password' })
    expect(post).toHaveBeenCalledWith('/auth/password/change', {
      currentPassword: 'old-password',
      newPassword: 'new-password',
    })
  })
  it('忘记密码申请免登录、不带团队头，也不触发全局 401 处理', async () => {
    const post = vi.spyOn(request, 'post').mockResolvedValue({ resendAfterSeconds: 60 })
    await expect(authApi.requestPasswordReset('qa@example.test')).resolves.toEqual({
      resendAfterSeconds: 60,
    })
    expect(post).toHaveBeenCalledWith(
      '/auth/password-reset/request',
      { email: 'qa@example.test' },
      { skipTenant: true, handleUnauthorized: false },
    )
  })
})

describe('账号与安全入口', () => {
  it('路由挂在 AppShell 下：需要登录、不要求品牌、引导未完成也可进入', () => {
    const router = createRouter({ history: createMemoryHistory(), routes })
    const resolved = router.resolve('/account/security')
    expect(resolved.name).toBe('AccountSecurity')
    expect(resolved.meta).toMatchObject({
      title: '账号与安全',
      requiresAuth: true,
      requiresBrand: false,
      allowDuringOnboarding: true,
    })
    expect(resolved.matched[0]?.path).toBe('/')
    expect(router.resolve('/forgot-password').meta).toMatchObject({
      title: '忘记密码',
      skipSession: true,
    })
  })
  it('用户菜单的「账号与安全」只在普通标签页提供（只读视角分支里没有）', () => {
    const source = readFileSync(
      fileURLToPath(new URL('../src/components/layout/UserCard.vue', import.meta.url)),
      'utf8',
    )
    const template = source.slice(source.indexOf('<template>'))
    const adminBranch = template.slice(
      template.indexOf('v-if="user.adminView"'),
      template.indexOf('<template v-else>'),
    )
    const normalBranch = template.slice(template.indexOf('<template v-else>'))
    expect(adminBranch).not.toContain('账号与安全')
    expect(normalBranch).toContain('账号与安全')
    expect(normalBranch).toContain("name: 'AccountSecurity'")
  })
})

describe('账号与安全页渲染', () => {
  it('显示登录邮箱与三个密码框；当前密码用 current-password 自动填充', async () => {
    const pinia = createPinia()
    setActivePinia(pinia)
    useUserStore().$patch({ userInfo: userFixture })
    const stub = { render: () => null }
    const router = createRouter({
      history: createMemoryHistory(),
      routes: [
        { path: '/', component: stub },
        { path: '/forgot-password', name: 'ForgotPassword', component: stub },
        { path: '/account/security', name: 'AccountSecurity', component: Security },
      ],
    })
    await router.push('/account/security')
    const html = await renderToString(createSSRApp(Security).use(pinia).use(router))
    expect(html).toContain('qa@example.test')
    expect(html).toContain('当前密码')
    expect(html).toContain('确认新密码')
    expect(html).toContain('autocomplete="current-password"')
    expect(html).toContain('autocomplete="new-password"')
    expect(html).toContain('密码长度为 8–128 个字符')
    expect(html).toContain('href="/forgot-password"')
    // 邮箱只经 history state 带到忘记密码页，不进地址。
    expect(html).not.toContain('forgot-password?')
  })
})

describe('账号与安全页：谷歌账号', () => {
  afterEach(() => setGoogleProviderState('loading'))
  async function render(user: User, path = '/account/security') {
    const pinia = createPinia()
    setActivePinia(pinia)
    useUserStore().$patch({ userInfo: user })
    const stub = { render: () => null }
    const router = createRouter({
      history: createMemoryHistory(),
      routes: [
        { path: '/', component: stub },
        { path: '/forgot-password', name: 'ForgotPassword', component: stub },
        { path: '/account/security', name: 'AccountSecurity', component: Security },
      ],
    })
    await router.push(path)
    const html = await renderToString(createSSRApp(Security).use(pinia).use(router))
    return { html, router }
  }

  it('卡片状态：已绑定且有密码可解绑；没有密码时不能解绑；未绑定时按 providers 决定能否绑定', () => {
    const linked = {
      ...userFixture,
      hasPassword: true,
      google: { linked: true, email: 'a***@gmail.com' },
    }
    expect(googleCardState(linked, 'disabled')).toEqual({
      linked: true,
      email: 'a***@gmail.com',
      canUnlink: true,
      canLink: false,
    })
    expect(googleCardState({ ...linked, hasPassword: false }, 'enabled').canUnlink).toBe(false)
    const unlinked = { ...userFixture, hasPassword: true, google: { linked: false, email: null } }
    expect(googleCardState(unlinked, 'enabled').canLink).toBe(true)
    // 读取失败时仍提供绑定入口，由接口给出结果；明确关闭或尚未读到时不提供。
    expect(googleCardState(unlinked, 'unknown').canLink).toBe(true)
    expect(googleCardState(unlinked, 'disabled').canLink).toBe(false)
    expect(googleCardState(unlinked, 'loading').canLink).toBe(false)
    // 旧后端不返回 hasPassword / google：按有密码、未绑定处理。
    expect(hasPassword(userFixture)).toBe(true)
    expect(googleCardState(userFixture, 'enabled')).toMatchObject({ linked: false, canLink: true })
  })

  it('已绑定：显示脱敏邮箱与解绑按钮', async () => {
    const { html } = await render({
      ...userFixture,
      hasPassword: true,
      google: { linked: true, email: 'a***@gmail.com' },
    })
    expect(html).toContain('谷歌账号')
    expect(html).toContain('已绑定')
    expect(html).toContain('a***@gmail.com')
    expect(html).toContain('解绑')
    expect(html).not.toContain(UNLINK_REQUIRES_PASSWORD_REASON)
    // 有密码：照常显示修改密码表单。
    expect(html).toContain('确认新密码')
  })

  it('没有密码：解绑禁用并说明原因，修改密码表单换成「设置密码」说明，经 history state 带邮箱去忘记密码页', async () => {
    const { html } = await render({
      ...userFixture,
      hasPassword: false,
      google: { linked: true, email: 'a***@gmail.com' },
    })
    expect(html).toContain(UNLINK_REQUIRES_PASSWORD_REASON)
    expect(html).toMatch(/<button[^>]*disabled[^>]*>(?:<!--\[-->)?\s*解绑/)
    expect(html).toContain('设置密码')
    expect(html).toContain('通过邮件设置密码')
    expect(html).toContain('href="/forgot-password"')
    expect(html).not.toContain('forgot-password?')
    expect(html).not.toContain('确认新密码')
    expect(html).not.toContain('autocomplete="current-password"')
  })

  it('未绑定：谷歌登录可用时显示「绑定谷歌账号」，关闭时说明暂未开放', async () => {
    const user = { ...userFixture, hasPassword: true, google: { linked: false, email: null } }
    setGoogleProviderState('enabled')
    const enabled = (await render(user)).html
    expect(enabled).toContain('绑定谷歌账号')
    expect(enabled).toContain('需要能访问谷歌的网络')
    setGoogleProviderState('disabled')
    const disabled = (await render(user)).html
    expect(disabled).not.toContain('绑定谷歌账号')
    expect(disabled).toContain('谷歌登录暂未开放')
  })

  it('绑定结果：google=linked 显示成功，错误码显示中文；随后从地址栏移除，其他参数保留', async () => {
    const user = {
      ...userFixture,
      hasPassword: true,
      google: { linked: true, email: 'a***@gmail.com' },
    }
    const ok = await render(user, '/account/security?google=linked&from=mail')
    expect(ok.html).toContain('已绑定谷歌账号，之后可以用它登录。')
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(ok.router.currentRoute.value.query).toEqual({ from: 'mail' })
    const failed = await render(
      { ...user, google: { linked: false, email: null } },
      '/account/security?google=GOOGLE_ALREADY_LINKED_OTHER',
    )
    expect(failed.html).toContain('这个谷歌账号已经绑定了其他账号')
    expect(failed.html).not.toContain('GOOGLE_ALREADY_LINKED_OTHER')
  })

  it('解绑后重新读取 /auth/me：只原位更新登录方式，不重建页面', async () => {
    setActivePinia(createPinia())
    const store = useUserStore()
    store.$patch({
      userInfo: {
        ...userFixture,
        hasPassword: true,
        google: { linked: true, email: 'a***@gmail.com' },
      },
    })
    const revision = store.sessionRevision
    vi.spyOn(authApi, 'me').mockResolvedValue({
      ...userFixture,
      hasPassword: true,
      google: { linked: false, email: null },
    })
    await store.refreshAccount()
    expect(store.userInfo?.google).toEqual({ linked: false, email: null })
    expect(store.sessionRevision).toBe(revision)
  })
})
