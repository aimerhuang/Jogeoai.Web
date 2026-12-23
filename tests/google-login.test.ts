import { createSSRApp } from 'vue'
import { renderToString } from 'vue/server-renderer'
import { createPinia } from 'pinia'
import { createMemoryHistory, createRouter } from 'vue-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import Login from '@/views/Login.vue'
import { authApi, googleStartUrl } from '@/api/auth'
import request, { ApiError } from '@/utils/request'
import { setGoogleProviderState } from '@/composables/useAuthProviders'
import {
  GOOGLE_ERROR_MESSAGES,
  googleActionFailure,
  googleErrorMessage,
  isGoogleEnabled,
  linkResultFromQuery,
  loginErrorFromQuery,
  withoutQueryKey,
} from '@/utils/googleLogin'

const CODES = [
  'GOOGLE_LOGIN_UNAVAILABLE',
  'GOOGLE_LOGIN_EXPIRED',
  'GOOGLE_LOGIN_CANCELLED',
  'GOOGLE_LOGIN_FAILED',
  'GOOGLE_EMAIL_UNVERIFIED',
  'GOOGLE_ADMIN_LINK_REQUIRED',
  'ACCOUNT_UNAVAILABLE',
  'GOOGLE_ALREADY_LINKED_OTHER',
  'GOOGLE_ALREADY_LINKED',
  'GOOGLE_NOT_LINKED',
  'GOOGLE_UNLINK_REQUIRES_PASSWORD',
  'EXTERNAL_IDENTITY_SCHEMA_NOT_MIGRATED',
]

describe('谷歌登录错误码映射', () => {
  it('后端 ExternalLoginCodes 的 12 个错误码都有中文提示，且不直接显示代码', () => {
    expect(Object.keys(GOOGLE_ERROR_MESSAGES).sort()).toEqual([...CODES].sort())
    for (const code of CODES) {
      const message = googleErrorMessage(code)
      expect(message).toMatch(/[一-龥]/)
      expect(message).not.toContain(code)
    }
    expect(googleErrorMessage('GOOGLE_ADMIN_LINK_REQUIRED')).toBe(
      '请先用密码登录，再到「账号与安全」绑定谷歌账号。',
    )
    expect(googleErrorMessage('GOOGLE_EMAIL_UNVERIFIED')).toContain('改用邮箱注册')
    expect(googleErrorMessage('GOOGLE_LOGIN_FAILED')).toContain('访问谷歌')
  })
  it('未知代码与非字符串给通用提示', () => {
    expect(googleErrorMessage('SOMETHING_NEW')).toBe('谷歌登录没有成功，请重试或改用邮箱登录。')
    expect(googleErrorMessage(undefined)).toBe('谷歌登录没有成功，请重试或改用邮箱登录。')
  })
  it('登录页读取 authError（数组取第一个），没有时为空', () => {
    expect(loginErrorFromQuery({ authError: 'GOOGLE_LOGIN_CANCELLED' })).toBe(
      GOOGLE_ERROR_MESSAGES.GOOGLE_LOGIN_CANCELLED,
    )
    expect(loginErrorFromQuery({ authError: ['GOOGLE_LOGIN_EXPIRED', 'x'] })).toBe(
      GOOGLE_ERROR_MESSAGES.GOOGLE_LOGIN_EXPIRED,
    )
    expect(loginErrorFromQuery({ redirect: '/content' })).toBe('')
  })
  it('账号与安全页读取 google：linked 为成功，其余为错误', () => {
    expect(linkResultFromQuery({ google: 'linked' })).toEqual({
      kind: 'success',
      message: '已绑定谷歌账号，之后可以用它登录。',
    })
    expect(linkResultFromQuery({ google: 'GOOGLE_ALREADY_LINKED_OTHER' })).toEqual({
      kind: 'error',
      message: GOOGLE_ERROR_MESSAGES.GOOGLE_ALREADY_LINKED_OTHER,
    })
    expect(linkResultFromQuery({})).toBeNull()
  })
  it('清理地址栏时只去掉指定参数，其余保留', () => {
    expect(
      withoutQueryKey(
        { authError: 'GOOGLE_LOGIN_FAILED', redirect: '/content', invite: 'AB' },
        'authError',
      ),
    ).toEqual({ redirect: '/content', invite: 'AB' })
  })
  it('绑定 / 解绑接口失败：已知代码用固定文案，其他 503 视为暂不可用，其余沿用请求层文案', () => {
    expect(googleActionFailure(new ApiError('原文', 409, 'GOOGLE_UNLINK_REQUIRES_PASSWORD'))).toBe(
      GOOGLE_ERROR_MESSAGES.GOOGLE_UNLINK_REQUIRES_PASSWORD,
    )
    expect(googleActionFailure(new ApiError('原文', 503, 'HTTP_503'))).toBe(
      GOOGLE_ERROR_MESSAGES.GOOGLE_LOGIN_UNAVAILABLE,
    )
    expect(googleActionFailure(new ApiError('只读视角不能修改', 403, 'ADMIN_VIEW_READ_ONLY'))).toBe(
      '只读视角不能修改',
    )
  })
})

describe('谷歌登录发起地址', () => {
  it('带上站内回跳地址与规范化后的邀请码，并做 URL 编码', () => {
    expect(googleStartUrl('/content?tab=a&b=1#x', 'abcd-2345')).toBe(
      '/api/v1/auth/google/start?returnTo=%2Fcontent%3Ftab%3Da%26b%3D1%23x&inviteCode=ABCD2345',
    )
    expect(googleStartUrl('/check/token', undefined)).toBe(
      '/api/v1/auth/google/start?returnTo=%2Fcheck%2Ftoken',
    )
  })
  it('不合法的回跳地址与邀请码直接省略（与 safeRedirect 同一规则），没有参数时不带问号', () => {
    for (const bad of [
      'https://evil.example',
      '//evil.example',
      '/\\evil',
      '/login',
      '/register?x=1',
      '/forgot-password',
      '/a b',
      `/${'x'.repeat(512)}`,
      ['/content'],
      undefined,
    ])
      expect(googleStartUrl(bad, 'bad!')).toBe('/api/v1/auth/google/start')
    expect(googleStartUrl(undefined, 'abcdef')).toBe('/api/v1/auth/google/start?inviteCode=ABCDEF')
  })
  it('自定义 API 前缀时去掉结尾斜杠', () => {
    expect(googleStartUrl('/overview', undefined, 'https://api.example/api/v1/')).toBe(
      'https://api.example/api/v1/auth/google/start?returnTo=%2Foverview',
    )
  })
})

describe('谷歌登录可用性与接口', () => {
  beforeEach(() => vi.restoreAllMocks())
  it('只有 google.enabled 严格为 true 才显示按钮', () => {
    expect(isGoogleEnabled({ google: { enabled: true } })).toBe(true)
    expect(isGoogleEnabled({ google: { enabled: false } })).toBe(false)
    expect(isGoogleEnabled({ google: { enabled: 'true' } })).toBe(false)
    expect(isGoogleEnabled({})).toBe(false)
    expect(isGoogleEnabled(null)).toBe(false)
  })
  it('providers 免登录、不带团队头；绑定用 POST，解绑用 DELETE', async () => {
    const get = vi.spyOn(request, 'get').mockResolvedValue({ google: { enabled: true } })
    const post = vi.spyOn(request, 'post').mockResolvedValue({ authorizationUrl: 'https://g' })
    const del = vi.spyOn(request, 'delete').mockResolvedValue(undefined)
    await authApi.providers()
    expect(get).toHaveBeenCalledWith('/auth/providers', {
      skipTenant: true,
      handleUnauthorized: false,
    })
    await expect(authApi.startGoogleLink()).resolves.toEqual({ authorizationUrl: 'https://g' })
    expect(post).toHaveBeenCalledWith('/auth/google/link')
    await authApi.unlinkGoogle()
    expect(del).toHaveBeenCalledWith('/auth/google/link')
  })
})

function makeRouter() {
  const stub = { render: () => null }
  return createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/', name: 'Home', component: stub },
      { path: '/login', name: 'Login', component: Login },
      { path: '/register', name: 'Register', component: Login },
      { path: '/overview', name: 'Overview', component: stub },
      { path: '/forgot-password', name: 'ForgotPassword', component: stub },
    ],
  })
}
async function renderLogin(path: string) {
  const router = makeRouter()
  await router.push(path)
  const html = await renderToString(createSSRApp(Login).use(createPinia()).use(router))
  return { html, router }
}

describe('登录与注册页的谷歌按钮', () => {
  afterEach(() => setGoogleProviderState('loading'))
  it('可用时登录页显示「使用谷歌账号登录」与网络提示，注册页显示「使用谷歌账号注册」', async () => {
    setGoogleProviderState('enabled')
    const login = (await renderLogin('/login')).html
    expect(login).toContain('使用谷歌账号登录')
    expect(login).toContain('需要能访问谷歌的网络')
    const register = (await renderLogin('/register?invite=abcd-2345')).html
    expect(register).toContain('使用谷歌账号注册')
    expect(register).not.toContain('使用谷歌账号登录')
  })
  it.each(['loading', 'disabled', 'unknown'] as const)('%s 时不显示按钮', async (state) => {
    setGoogleProviderState(state)
    const { html } = await renderLogin('/login')
    expect(html).not.toContain('使用谷歌账号')
    expect(html).not.toContain('需要能访问谷歌的网络')
  })
  it('authError：显示中文提示，并从地址栏移除，其他参数保留', async () => {
    const { html, router } = await renderLogin(
      '/login?authError=GOOGLE_ADMIN_LINK_REQUIRED&redirect=/content',
    )
    expect(html).toContain('请先用密码登录，再到「账号与安全」绑定谷歌账号。')
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(router.currentRoute.value.query).toEqual({ redirect: '/content' })
  })
})
