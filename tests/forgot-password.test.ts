import { createSSRApp } from 'vue'
import { renderToString } from 'vue/server-renderer'
import { createPinia } from 'pinia'
import { createMemoryHistory, createRouter } from 'vue-router'
import { describe, expect, it } from 'vitest'
import ForgotPassword from '@/views/ForgotPassword/index.vue'
import {
  DEFAULT_RESEND_SECONDS,
  RESET_REQUEST_NOTICE,
  RESET_REQUEST_UNAVAILABLE,
  describeResetRequestFailure,
  readPrefillEmail,
  resendDelaySeconds,
  secondsUntil,
  submitLabel,
  validateEmail,
} from '@/views/ForgotPassword/logic'
import { ApiError } from '@/utils/request'
import { formatWaitDuration, safeRedirect } from '@/utils/format'

describe('忘记密码：统一提示与倒计时', () => {
  it('提示不透露邮箱是否注册，并说明 30 分钟有效', () => {
    expect(RESET_REQUEST_NOTICE).toBe(
      '如果该邮箱已注册，你会收到一封重置密码邮件，请在 30 分钟内打开链接。',
    )
  })
  it('resendAfterSeconds 按后端给的秒数；缺失、非正数或无法解析时退回 60 秒', () => {
    expect(resendDelaySeconds(60)).toBe(60)
    expect(resendDelaySeconds('45')).toBe(45)
    expect(resendDelaySeconds(12.2)).toBe(13)
    expect(resendDelaySeconds(0)).toBe(DEFAULT_RESEND_SECONDS)
    expect(resendDelaySeconds(-5)).toBe(60)
    expect(resendDelaySeconds('abc')).toBe(60)
    expect(resendDelaySeconds(undefined)).toBe(60)
    expect(resendDelaySeconds(null)).toBe(60)
  })
  it('剩余秒数向上取整，到点后为 0', () => {
    const start = 1_000_000
    expect(secondsUntil(start + 60_000, start)).toBe(60)
    expect(secondsUntil(start + 60_000, start + 100)).toBe(60)
    expect(secondsUntil(start + 60_000, start + 59_001)).toBe(1)
    expect(secondsUntil(start + 60_000, start + 60_000)).toBe(0)
    expect(secondsUntil(0, start)).toBe(0)
  })
  it('按钮文案：冷却中显示剩余时间，否则区分首次发送与重新发送', () => {
    expect(submitLabel(0, false)).toBe('发送重置邮件')
    expect(submitLabel(0, true)).toBe('重新发送')
    expect(submitLabel(60, true)).toBe('60 秒后可重新发送')
    expect(submitLabel(1, true)).toBe('1 秒后可重新发送')
    expect(submitLabel(90, false)).toBe('2 分钟后可重新发送')
  })
  it('等待时长 60 秒以内按秒，更长按分钟向上取整', () => {
    expect(formatWaitDuration(0)).toBe('1 秒')
    expect(formatWaitDuration(59.2)).toBe('60 秒')
    expect(formatWaitDuration(60)).toBe('60 秒')
    expect(formatWaitDuration(61)).toBe('2 分钟')
    expect(formatWaitDuration(600)).toBe('10 分钟')
  })
})

describe('忘记密码：邮箱校验与预填', () => {
  it('空值与明显格式错误在本地拦下', () => {
    expect(validateEmail('')).toBe('请输入邮箱')
    expect(validateEmail('   ')).toBe('请输入邮箱')
    expect(validateEmail('foo')).toBe('请输入有效的邮箱地址')
    expect(validateEmail('foo@bar')).toBe('请输入有效的邮箱地址')
    expect(validateEmail(`${'a'.repeat(250)}@b.cn`)).toBe('请输入有效的邮箱地址')
    expect(validateEmail(' qa@example.test ')).toBe('')
  })
  it('只从 history state 的 email 字段预填，去掉空格；其他形状一律为空', () => {
    expect(readPrefillEmail({ email: ' qa@example.test ' })).toBe('qa@example.test')
    expect(readPrefillEmail({ email: 'not-an-email' })).toBe('not-an-email')
    expect(readPrefillEmail({ email: 'x'.repeat(255) })).toBe('')
    expect(readPrefillEmail({ email: 42 })).toBe('')
    expect(readPrefillEmail({ back: '/login' })).toBe('')
    expect(readPrefillEmail(null)).toBe('')
    expect(readPrefillEmail('qa@example.test')).toBe('')
  })
  it('登录后不会被回跳到忘记密码页', () => {
    expect(safeRedirect('/forgot-password')).toBe('/overview')
    expect(safeRedirect('/forgot-password?x=1')).toBe('/overview')
  })
})

describe('忘记密码：错误码映射', () => {
  it('400 INVALID_EMAIL 标在邮箱字段', () => {
    expect(describeResetRequestFailure(new ApiError('x', 400, 'INVALID_EMAIL'))).toEqual({
      kind: 'email',
      message: '请输入有效的邮箱地址',
    })
  })
  it('429 按 Retry-After 等待；没有该头时按 60 秒', () => {
    expect(describeResetRequestFailure(new ApiError('x', 429, 'RATE_LIMITED', {}, {}, 90))).toEqual(
      { kind: 'wait', seconds: 90, message: '申请过于频繁，请 2 分钟后再试。' },
    )
    expect(describeResetRequestFailure(new ApiError('x', 429, 'RATE_LIMITED', {}, {}, 30))).toEqual(
      { kind: 'wait', seconds: 30, message: '申请过于频繁，请 30 秒后再试。' },
    )
    expect(describeResetRequestFailure(new ApiError('x', 429, 'RATE_LIMITED'))).toEqual({
      kind: 'wait',
      seconds: 60,
      message: '申请过于频繁，请 60 秒后再试。',
    })
  })
  it.each([
    'PASSWORD_RESET_NOT_CONFIGURED',
    'EMAIL_NOT_CONFIGURED',
    'PASSWORD_SELF_SERVICE_SCHEMA_NOT_MIGRATED',
  ])('503 %s 统一提示联系管理员', (code) => {
    expect(describeResetRequestFailure(new ApiError('后端原文', 503, code))).toEqual({
      kind: 'alert',
      message: RESET_REQUEST_UNAVAILABLE,
    })
    expect(RESET_REQUEST_UNAVAILABLE).toBe('暂时无法发送重置邮件，请联系管理员。')
  })
  it('网络等其他错误沿用请求层文案', () => {
    expect(describeResetRequestFailure(new ApiError('无法连接', 0, 'HTTP_0'))).toEqual({
      kind: 'alert',
      message: '无法连接',
    })
  })
})

describe('忘记密码页渲染', () => {
  async function render(state?: Record<string, unknown>) {
    const stub = { render: () => null }
    const router = createRouter({
      history: createMemoryHistory(),
      routes: [
        { path: '/', name: 'Home', component: stub },
        { path: '/login', name: 'Login', component: stub },
        { path: '/forgot-password', name: 'ForgotPassword', component: ForgotPassword },
      ],
    })
    await router.push({ name: 'ForgotPassword', state })
    return renderToString(createSSRApp(ForgotPassword).use(createPinia()).use(router))
  }
  it('显示邮箱输入、发送按钮与返回登录链接；不提前显示提示', async () => {
    const html = await render()
    expect(html).toContain('忘记密码')
    expect(html).toContain('type="email"')
    expect(html).toContain('发送重置邮件')
    expect(html).toContain('href="/login"')
    expect(html).not.toContain('如果该邮箱已注册')
  })
  it('从登录页带来的邮箱经 history state 预填，地址栏不出现邮箱', async () => {
    const html = await render({ email: 'qa@example.test' })
    expect(html).toContain('value="qa@example.test"')
  })
})
