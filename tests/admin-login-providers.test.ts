import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createMemoryHistory, createRouter } from 'vue-router'
import { adminAuthProvidersApi, type GoogleLoginAdmin } from '@/api/adminAuthProviders'
import request, { ApiError } from '@/utils/request'
import { routes } from '@/router/routes'
import { actionLabel } from '@/views/Admin/AuditLogs/logic'
import {
  GOOGLE_CALLBACK_PATH,
  NOT_MIGRATED_MESSAGE,
  buildUpdateRequest,
  currentSiteRedirectUri,
  describeSaveFailure,
  formFromView,
  isDirty,
  redirectOriginMismatch,
  sourceLabel,
  validateClientId,
  validateClientSecret,
  validateForm,
  validateRedirectUri,
  type GoogleLoginForm,
} from '@/views/Admin/LoginProviders/logic'

const effective = {
  enabled: true,
  enabledSource: 'admin',
  clientIdConfigured: true,
  clientIdSource: 'admin',
  credentialConfigured: true,
  credentialSource: 'config',
  redirectUri: 'https://app.example.com/api/v1/auth/google/callback',
  redirectUriSource: 'admin',
  usable: true,
  problems: [],
}
const savedView: GoogleLoginAdmin = {
  saved: {
    enabled: true,
    clientId: 'abc.apps.googleusercontent.com',
    credentialHint: '****1234',
    redirectUri: 'https://app.example.com/api/v1/auth/google/callback',
    updatedAt: '2026-12-15T02:00:00Z',
  },
  effective,
  expectedCallbackPath: GOOGLE_CALLBACK_PATH,
}
const neverSaved: GoogleLoginAdmin = {
  saved: null,
  effective: { ...effective, enabled: false, enabledSource: 'config', usable: false },
  expectedCallbackPath: GOOGLE_CALLBACK_PATH,
}
const form = (patch: Partial<GoogleLoginForm> = {}): GoogleLoginForm => ({
  ...formFromView(savedView),
  ...patch,
})

describe('表单 → PUT 请求体', () => {
  it('回填后台保存的值；从未保存时开关取生效值、文本留空（沿用配置文件），密钥输入框总是空的', () => {
    expect(formFromView(savedView)).toEqual({
      enabled: true,
      clientId: 'abc.apps.googleusercontent.com',
      clientSecret: '',
      clearSecret: false,
      redirectUri: 'https://app.example.com/api/v1/auth/google/callback',
      reason: '',
    })
    expect(formFromView(neverSaved)).toMatchObject({
      enabled: false,
      clientId: '',
      redirectUri: '',
    })
  })
  it('密钥留空 = 省略（保留原值）；输入新密钥 = 发送新值；「清除密钥」= 发送空字符串', () => {
    expect(buildUpdateRequest(form())).toEqual({
      enabled: true,
      clientId: 'abc.apps.googleusercontent.com',
      redirectUri: 'https://app.example.com/api/v1/auth/google/callback',
    })
    expect(buildUpdateRequest(form()).clientSecret).toBeUndefined()
    expect(buildUpdateRequest(form({ clientSecret: '  new-secret  ' })).clientSecret).toBe(
      'new-secret',
    )
    expect(
      buildUpdateRequest(form({ clientSecret: 'ignored', clearSecret: true })).clientSecret,
    ).toBe('')
  })
  it('客户端 ID 与回调地址清空时发送空字符串（清除后台的值，回落到配置文件）；原因可选，空白不发送', () => {
    const body = buildUpdateRequest(
      form({ clientId: '  ', redirectUri: '', reason: ' 切换测试域名 ' }),
    )
    expect(body).toEqual({ enabled: true, clientId: '', redirectUri: '', reason: '切换测试域名' })
    expect(buildUpdateRequest(form({ reason: '   ' }))).not.toHaveProperty('reason')
  })
  it('有无修改：开关、ID、回调地址、新密钥、清除密钥任一变化都算修改；只改原因不算', () => {
    expect(isDirty(form(), savedView)).toBe(false)
    expect(isDirty(form({ reason: '仅原因' }), savedView)).toBe(false)
    expect(isDirty(form({ enabled: false }), savedView)).toBe(true)
    expect(isDirty(form({ clientSecret: 'x' }), savedView)).toBe(true)
    expect(isDirty(form({ clearSecret: true }), savedView)).toBe(true)
    expect(
      isDirty(
        form({ redirectUri: 'http://localhost:3000/api/v1/auth/google/callback' }),
        savedView,
      ),
    ).toBe(true)
    expect(isDirty(form(), null)).toBe(false)
  })
})

describe('本地校验（与后端 GoogleLoginRules 一致）', () => {
  it('回调地址：绝对地址、路径固定、无查询和片段；只有 localhost / 127.0.0.1 允许 http；留空合法', () => {
    for (const ok of [
      '',
      'https://app.example.com/api/v1/auth/google/callback',
      'https://app.example.com:8443/api/v1/auth/google/callback',
      'http://localhost:3000/api/v1/auth/google/callback',
      'http://127.0.0.1:5260/api/v1/auth/google/callback',
    ])
      expect(validateRedirectUri(ok)).toBe('')
    for (const bad of [
      'http://app.example.com/api/v1/auth/google/callback',
      'https://app.example.com/api/v1/auth/google/callback/',
      'https://app.example.com/api/v1/auth/google/callback?x=1',
      'https://app.example.com/api/v1/auth/google/callback#x',
      'https://user:pass@app.example.com/api/v1/auth/google/callback',
      'https://app.example.com/other',
      '/api/v1/auth/google/callback',
      'ftp://localhost/api/v1/auth/google/callback',
      'https://app.example.com/api/v1/auth/google/%63allback',
    ])
      expect(validateRedirectUri(bad)).toContain('/api/v1/auth/google/callback')
    expect(validateRedirectUri(`https://a.example/${'x'.repeat(520)}`)).toContain('512')
  })
  it('客户端 ID 与密钥：可见 ASCII、长度上限；留空合法', () => {
    expect(validateClientId('')).toBe('')
    expect(validateClientId('abc.apps.googleusercontent.com')).toBe('')
    expect(validateClientId('含中文')).not.toBe('')
    expect(validateClientId('a b')).not.toBe('')
    expect(validateClientId('x'.repeat(256))).not.toBe('')
    expect(validateClientSecret('x'.repeat(512))).toBe('')
    expect(validateClientSecret('x'.repeat(513))).not.toBe('')
  })
  it('整表校验：清除密钥时不校验密钥输入；原因最多 500 字', () => {
    expect(validateForm(form({ clientSecret: 'a b', clearSecret: true })).clientSecret).toBe('')
    expect(validateForm(form({ clientSecret: 'a b' })).clientSecret).not.toBe('')
    expect(validateForm(form({ reason: 'x'.repeat(501) })).reason).toBe('原因最多 500 个字符。')
  })
})

describe('回调地址与当前站点', () => {
  it('「填入当前站点」= 当前站点 + 期望路径', () => {
    expect(currentSiteRedirectUri('https://test.example.com')).toBe(
      'https://test.example.com/api/v1/auth/google/callback',
    )
    expect(currentSiteRedirectUri('http://localhost:3000/', '/custom/callback')).toBe(
      'http://localhost:3000/custom/callback',
    )
  })
  it('站点（协议 + 主机 + 端口）不同才提示；空值或无法解析时不提示', () => {
    const uri = 'https://test.example.com/api/v1/auth/google/callback'
    expect(redirectOriginMismatch(uri, 'https://test.example.com')).toBe(false)
    expect(redirectOriginMismatch(uri, 'https://www.example.com')).toBe(true)
    expect(redirectOriginMismatch(uri, 'http://test.example.com')).toBe(true)
    expect(
      redirectOriginMismatch(
        'http://localhost:3000/api/v1/auth/google/callback',
        'http://localhost:3003',
      ),
    ).toBe(true)
    expect(redirectOriginMismatch('', 'https://test.example.com')).toBe(false)
    expect(redirectOriginMismatch('not a url', 'https://test.example.com')).toBe(false)
  })
  it('来源标签：后台 / 配置文件 / 未配置', () => {
    expect(sourceLabel('admin')).toBe('后台')
    expect(sourceLabel('config')).toBe('配置文件')
    expect(sourceLabel('none')).toBe('未配置')
    expect(sourceLabel('other')).toBe('other')
  })
})

describe('错误映射', () => {
  const error = (status: number, code: string) => new ApiError('后端原文', status, code)
  it('400 落到对应字段；客户端凭据按请求里实际带了什么判断', () => {
    expect(describeSaveFailure(error(400, 'INVALID_REDIRECT_URI'))).toEqual({
      kind: 'field',
      field: 'redirectUri',
      message: '后端原文',
    })
    expect(
      describeSaveFailure(error(400, 'INVALID_CLIENT_CREDENTIAL'), {
        clientId: 'abc.apps.googleusercontent.com',
        clientSecret: 'secret',
      }),
    ).toMatchObject({ field: 'clientSecret' })
    expect(
      describeSaveFailure(error(400, 'INVALID_CLIENT_CREDENTIAL'), { clientId: 'a b' }),
    ).toMatchObject({ field: 'clientId' })
    expect(describeSaveFailure(error(400, 'INVALID_REASON'))).toMatchObject({ field: 'reason' })
  })
  it('503 视为未迁移；其他错误沿用请求层文案', () => {
    expect(describeSaveFailure(error(503, 'EXTERNAL_IDENTITY_SCHEMA_NOT_MIGRATED'))).toEqual({
      kind: 'notMigrated',
      message: NOT_MIGRATED_MESSAGE,
    })
    expect(describeSaveFailure(error(403, 'ADMIN_REQUIRED'))).toEqual({
      kind: 'alert',
      message: '后端原文',
    })
  })
})

describe('接口与路由', () => {
  beforeEach(() => vi.restoreAllMocks())
  it('GET / PUT /admin/auth-providers/google', async () => {
    const get = vi.spyOn(request, 'get').mockResolvedValue(savedView)
    const put = vi.spyOn(request, 'put').mockResolvedValue(savedView)
    await adminAuthProvidersApi.getGoogle()
    expect(get).toHaveBeenCalledWith('/admin/auth-providers/google', { signal: undefined })
    await adminAuthProvidersApi.saveGoogle({ enabled: false, clientSecret: '' })
    expect(put).toHaveBeenCalledWith('/admin/auth-providers/google', {
      enabled: false,
      clientSecret: '',
    })
  })
  it('/admin/login-providers 挂在后台下，要求系统管理员；审计动作有中文名', () => {
    const router = createRouter({ history: createMemoryHistory(), routes })
    const route = router.resolve('/admin/login-providers')
    expect(route.name).toBe('AdminLoginProviders')
    expect(route.meta).toMatchObject({
      title: '登录方式',
      sidebar: 'admin',
      requiresSystemAdmin: true,
    })
    expect(actionLabel('auth_provider.google.update')).toBe('谷歌登录配置')
  })
})
