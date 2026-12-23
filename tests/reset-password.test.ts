import { createSSRApp } from 'vue'
import { renderToString } from 'vue/server-renderer'
import { createPinia } from 'pinia'
import { createMemoryHistory, createRouter } from 'vue-router'
import { beforeEach, describe, expect, it } from 'vitest'
import ResetPassword from '@/views/ResetPassword/index.vue'
import {
  describeResetFailure,
  validateConfirmPassword,
  validateNewPassword,
} from '@/views/ResetPassword/logic'
import { captureResetToken, clearResetToken, parseResetToken } from '@/views/ResetPassword/token'
import { ApiError } from '@/utils/request'

describe('重置令牌解析', () => {
  it('从已解码的 #token= 片段按原样取值；缺失、为空或超过 128 个字符按无效处理', () => {
    expect(parseResetToken('#token=abc')).toBe('abc')
    expect(parseResetToken('#token=Ab-_9')).toBe('Ab-_9')
    expect(parseResetToken('#token=a+b/c')).toBe('a+b/c')
    expect(parseResetToken('#other=1&token=abc')).toBe('abc')
    expect(parseResetToken('#xtoken=abc')).toBeNull()
    expect(parseResetToken('token=abc')).toBe('abc')
    expect(parseResetToken('#token=' + 'x'.repeat(128))).toHaveLength(128)
    expect(parseResetToken('#token=' + 'x'.repeat(129))).toBeNull()
    expect(parseResetToken('#token=')).toBeNull()
    expect(parseResetToken('#other=abc')).toBeNull()
    expect(parseResetToken('')).toBeNull()
  })
})

describe('新密码校验', () => {
  it('8–128 个字符，不去空格', () => {
    expect(validateNewPassword('')).toBe('请输入新密码')
    expect(validateNewPassword('1234567')).toBe('密码长度为 8–128 个字符')
    expect(validateNewPassword('12345678')).toBe('')
    expect(validateNewPassword('        ')).toBe('')
    expect(validateNewPassword('x'.repeat(128))).toBe('')
    expect(validateNewPassword('x'.repeat(129))).toBe('密码长度为 8–128 个字符')
  })
  it('两次输入必须一致', () => {
    expect(validateConfirmPassword('12345678', '')).toBe('请再次输入新密码')
    expect(validateConfirmPassword('12345678', '12345679')).toBe('两次输入的密码不一致')
    expect(validateConfirmPassword('12345678', '12345678')).toBe('')
  })
})

describe('确认接口失败分类', () => {
  it('令牌无效作废表单；密码不合规只标字段；限流、服务不可用与网络故障保留表单', () => {
    expect(describeResetFailure(new ApiError('x', 400, 'PASSWORD_RESET_TOKEN_INVALID'))).toEqual({
      kind: 'token',
    })
    expect(describeResetFailure(new ApiError('x', 400, 'INVALID_PASSWORD'))).toEqual({
      kind: 'password',
      message: '密码长度为 8–128 个字符，请修改后重试。',
    })
    expect(describeResetFailure(new ApiError('x', 429, 'RATE_LIMITED'))).toEqual({
      kind: 'alert',
      message: '尝试次数过多，请稍后再试。',
    })
    expect(
      describeResetFailure(new ApiError('x', 503, 'PASSWORD_RESET_SCHEMA_NOT_MIGRATED')),
    ).toEqual({ kind: 'alert', message: '服务暂不可用，请稍后再试。' })
    expect(describeResetFailure(new ApiError('无法连接', 0, 'HTTP_0'))).toEqual({
      kind: 'alert',
      message: '无法连接',
    })
  })
})

describe('设置新密码页渲染', () => {
  beforeEach(() => clearResetToken())
  async function render(path: string) {
    const stub = { render: () => null }
    const router = createRouter({
      history: createMemoryHistory(),
      routes: [
        { path: '/', name: 'Home', component: stub },
        { path: '/login', name: 'Login', component: stub },
        { path: '/forgot-password', name: 'ForgotPassword', component: stub },
        { path: '/reset-password', name: 'ResetPassword', component: ResetPassword },
      ],
    })
    router.beforeEach(captureResetToken)
    await router.push(path)
    return renderToString(createSSRApp(ResetPassword).use(createPinia()).use(router))
  }
  it('带令牌时显示新密码与确认密码表单，不在页面中输出令牌', async () => {
    const html = await render('/reset-password#token=secret-token')
    expect(html).toContain('设置新密码')
    expect(html).toContain('确认新密码')
    expect(html).toContain('密码长度为 8–128 个字符')
    expect(html).toContain('autocomplete="new-password"')
    expect(html).not.toContain('secret-token')
  })
  it('没有令牌时显示「链接无效」并引导到忘记密码页重新申请，不再要求联系管理员', async () => {
    const html = await render('/reset-password')
    expect(html).toContain('链接无效')
    expect(html).toContain('重新申请')
    expect(html).toContain('href="/forgot-password"')
    expect(html).toContain('href="/login"')
    expect(html).not.toContain('联系管理员')
    expect(html).not.toContain('确认新密码')
  })
})
