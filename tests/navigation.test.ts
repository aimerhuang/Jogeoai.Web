import { describe, expect, it } from 'vitest'
import { createMemoryHistory, createRouter } from 'vue-router'
import { navigation, visibleNavigation } from '@/router/navigation'
import { routes } from '@/router/routes'
import { avatarInitial, roleLabel } from '@/utils/role'

function collectNames(records: typeof routes): string[] {
  return records.flatMap((record) => [
    ...(record.name ? [String(record.name)] : []),
    ...(record.children ? collectNames(record.children as typeof routes) : []),
  ])
}

describe('navigation', () => {
  it('按截图顺序分组，每一项都有对应路由', () => {
    expect(navigation.map((group) => group.title)).toEqual(['品牌', '数据', '优化', '工作空间'])
    const names = collectNames(routes)
    const items = navigation.flatMap((group) => group.items)
    expect(items.map((item) => item.title)).toEqual([
      '概览',
      '用户提问',
      '可见度分析',
      '品牌口碑',
      '回答记录',
      '品牌信息',
      '内容管理',
      '信源管理',
      '团队管理',
      '套餐与积分',
      '后台管理',
    ])
    for (const item of items) {
      expect(names).toContain(item.name)
      expect(item.path.startsWith('/')).toBe(true)
    }
  })
  it('用户提问与后台管理显示角标；团队管理已启用，主导航不再有占位项', () => {
    const items = navigation.flatMap((group) => group.items)
    expect(items.filter((item) => item.badge).map((item) => [item.name, item.badge])).toEqual([
      ['Prompts', 'enabledPrompts'],
      ['Admin', 'systemAlerts'],
    ])
    expect(items.filter((item) => item.disabled)).toEqual([])
    expect(items.find((item) => item.name === 'Team')).toMatchObject({ path: '/team' })
  })
  it('后台管理只对系统管理员可见', () => {
    const titles = (admin: boolean) =>
      visibleNavigation(admin).flatMap((group) => group.items.map((item) => item.title))
    expect(titles(false)).not.toContain('后台管理')
    expect(titles(false)).toContain('套餐与积分')
    expect(titles(true)).toContain('后台管理')
    expect(titles(true)).not.toContain('兑换码管理')
  })
  it('只读视角下没有「优化」组和「后台管理」，其余顺序不变', () => {
    for (const admin of [true, false]) {
      const groups = visibleNavigation(admin, true)
      expect(groups.map((group) => group.title)).toEqual(['品牌', '数据', '工作空间'])
      expect(groups.flatMap((group) => group.items.map((item) => item.title))).toEqual([
        '概览',
        '用户提问',
        '可见度分析',
        '品牌口碑',
        '回答记录',
        '团队管理',
        '套餐与积分',
      ])
    }
    // 不传第二个参数时与原来一致。
    expect(visibleNavigation(true)).toEqual(visibleNavigation(true, false))
  })
})

describe('品牌信息路由', () => {
  const shell = routes.find((record) => record.path === '/' && record.meta?.requiresAuth)!
  const knowledge = (shell.children as typeof routes).find((record) => record.path === 'knowledge')!
  it('只保留品牌知识库单页；旧产品子路由改为重定向，侧边栏名称仍为「品牌信息」', () => {
    expect(knowledge.name).toBeUndefined()
    expect(knowledge.component).toBeUndefined()
    expect(knowledge.meta).toMatchObject({ requiresAuth: true, requiresBrand: true, group: '优化' })
    const children = knowledge.children as typeof routes
    expect(children.map((record) => [record.path, record.name, record.redirect])).toEqual([
      ['', 'Knowledge', undefined],
      ['products/new', undefined, { name: 'Knowledge', params: {}, query: {}, hash: '' }],
      ['products/:productId', undefined, { name: 'Knowledge', params: {}, query: {}, hash: '' }],
    ])
    expect(children[0]!.meta?.title).toBe('品牌信息')
    expect(children[0]!.meta?.description).not.toContain('上传')
    const item = navigation
      .flatMap((group) => group.items)
      .find((entry) => entry.name === 'Knowledge')
    expect(item).toMatchObject({ path: '/knowledge', title: '品牌信息' })
  })
})

describe('role helpers', () => {
  it('角色映射为中文', () => {
    expect(roleLabel('owner')).toBe('管理员')
    expect(roleLabel('admin')).toBe('管理员')
    expect(roleLabel('member')).toBe('成员')
    expect(roleLabel('viewer')).toBe('只读')
    expect(roleLabel(undefined)).toBe('成员')
  })
  it('头像首字优先显示名', () => {
    expect(avatarInitial('优联', 'a@b.c')).toBe('优')
    expect(avatarInitial(null, 'abc@b.c')).toBe('A')
    expect(avatarInitial('', '')).toBe('?')
  })
})

describe('免费体检公开入口', () => {
  const router = createRouter({ history: createMemoryHistory(), routes })
  it('首页和报告独立于工作空间，未完成引导也能返回报告', () => {
    const home = router.resolve('/')
    expect(home.name).toBe('Home')
    expect(home.meta.guestOnly).toBe(true)
    expect(home.meta.requiresAuth).toBeUndefined()
    const report = router.resolve('/check/sample')
    expect(report.name).toBe('FreeCheckReport')
    expect(report.meta.allowDuringOnboarding).toBe(true)
    expect(report.meta.requiresAuth).toBeUndefined()
    expect(report.params.token).toBe('sample')
  })
})
