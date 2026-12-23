import { createSSRApp } from 'vue'
import { renderToString } from 'vue/server-renderer'
import { createPinia } from 'pinia'
import { createMemoryHistory, createRouter } from 'vue-router'
import { describe, expect, it } from 'vitest'
import FreeCheckEntry from '@/views/FreeCheck/Entry.vue'
import Login from '@/views/Login.vue'

function makeRouter(initialPath: string) {
  return createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/', name: 'Home', component: { render: () => null } },
      { path: '/login', name: 'Login', component: Login },
      { path: '/register', name: 'Register', component: Login },
      { path: '/free-check', name: 'FreeCheckEntry', component: FreeCheckEntry },
      { path: '/overview', name: 'Overview', component: { render: () => null } },
      { path: '/forgot-password', name: 'ForgotPassword', component: { render: () => null } },
    ],
  })
}

describe('登录注册页与独立体检页渲染', () => {
  it('登录页包含返回首页链接与忘记密码说明入口', async () => {
    const router = makeRouter('/login')
    await router.push('/login')
    const html = await renderToString(createSSRApp(Login).use(createPinia()).use(router))
    expect(html).toContain('href="/"')
    expect(html).toContain('返回首页')
    expect(html).toContain('忘记密码？')
    // 「忘记密码？」直接去 /forgot-password，不再展开「联系管理员」的提示。
    expect(html).not.toContain('暂不支持自助找回密码')
    expect(html).not.toContain('aria-expanded')
    // 还没读到 /auth/providers 时不显示谷歌登录按钮（显示条件见 tests/google-login.test.ts）。
    expect(html).not.toContain('使用谷歌账号')
  })

  it('从体检报告跳到注册页时展示解锁提示并常驻密码长度规则', async () => {
    const token = 'b'.repeat(64)
    const router = makeRouter(`/register?redirect=/check/${token}`)
    await router.push(`/register?redirect=/check/${token}`)
    const html = await renderToString(createSSRApp(Login).use(createPinia()).use(router))
    expect(html).toContain('自动为你解锁刚才的体检简报')
    expect(html).toContain('密码长度为 8–128 个字符')
  })

  it('通过邀请链接注册时提示邀请码，格式不合法或在登录页时不提示', async () => {
    const render = async (path: string) => {
      const router = makeRouter(path)
      await router.push(path)
      return renderToString(createSSRApp(Login).use(createPinia()).use(router))
    }
    const invited = await render('/register?invite=abcd-2345')
    expect(invited).toContain('通过好友的邀请链接注册')
    expect(invited).toContain('ABCD2345')
    expect(await render('/register?invite=bad!')).not.toContain('邀请链接注册')
    expect(await render('/login?invite=ABCD2345')).not.toContain('邀请链接注册')
  })

  it('独立体检页输入框默认不被 disabled 锁死且没有等待时长承诺', async () => {
    const router = makeRouter('/free-check')
    await router.push('/free-check')
    const html = await renderToString(createSSRApp(FreeCheckEntry).use(createPinia()).use(router))
    expect(html).toContain('id="check-brandName"')
    expect(html).toContain('填入示例')
    expect(html).not.toMatch(/<fieldset[^>]*disabled/)
    expect(html.replace(/<[^>]*>/g, '')).not.toMatch(
      /(?:\d+|几|数)\s*(?:秒|分钟|小时)|客户评价|客户见证/,
    )
  })
})
