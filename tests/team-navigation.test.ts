import { describe, expect, it } from 'vitest'
import { createMemoryHistory, createRouter } from 'vue-router'
import { TEAM_BACK_TITLE, TEAM_ENTRY_FALLBACK, teamNavigation } from '@/router/teamNavigation'
import { routes } from '@/router/routes'

describe('团队管理二级侧栏', () => {
  const items = teamNavigation.flatMap((group) => group.items)
  const router = createRouter({ history: createMemoryHistory(), routes })
  it('精简为概览与配置两组五项，不保留空的成员分组', () => {
    expect(teamNavigation.map((group) => group.title)).toEqual(['概览', '配置'])
    expect(teamNavigation.map((group) => group.items.map((item) => item.title))).toEqual([
      ['团队视图', '计量中心'],
      ['团队设置', '品牌管理', '大模型监控配置'],
    ])
    expect(items).toHaveLength(5)
    expect(TEAM_BACK_TITLE).toBe('团队管理')
    expect(TEAM_ENTRY_FALLBACK).toBe('/overview')
  })
  it('保留品牌角标，不再展示三个即将上线入口', () => {
    expect(items.filter((item) => item.badge).map((item) => [item.name, item.badge])).toEqual([
      ['TeamBrands', 'brands'],
    ])
    expect(items.filter((item) => item.placeholder)).toEqual([])
    expect(
      items.some((item) => ['TeamApiKeys', 'TeamMembers', 'TeamLogs'].includes(item.name)),
    ).toBe(false)
  })
  it('每一项的路径解析到 routes.ts 中同名的团队子路由，且都在二级侧栏下', () => {
    for (const item of items) {
      expect(item.path.startsWith('/team/')).toBe(true)
      const target = router.resolve(item.path)
      expect(target.name, item.path).toBe(item.name)
      expect(target.meta.sidebar, item.path).toBe('team')
      expect(target.meta.title, item.path).toBe(item.title)
      expect(router.resolve({ name: item.name }).fullPath).toBe(item.path)
    }
  })
})
