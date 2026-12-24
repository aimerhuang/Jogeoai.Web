import { expect, it } from 'vitest'
import { createMemoryHistory, createRouter } from 'vue-router'
import { routes } from '@/router/routes'
import { adminNavigation, ADMIN_ENTRY_FALLBACK } from '@/router/adminNavigation'

it('后台管理默认打开兑换码管理，所有运营入口继承系统管理员权限', () => {
  const router = createRouter({ history: createMemoryHistory(), routes })
  expect(router.resolve('/admin').matched.at(-1)?.redirect).toEqual({ name: 'AdminPlanCodes' })
  expect(ADMIN_ENTRY_FALLBACK).toBe('/overview')
  expect(adminNavigation.flatMap((group) => group.items.map((item) => item.name))).toEqual([
    'AdminPlanCodes',
    'AdminPlans',
    'AdminDevices',
    'AdminModelConfig',
    'AdminArticles',
    'AdminRankings',
    'AdminUsers',
    'AdminLoginProviders',
    'AdminSystemSettings',
    'AdminTenants',
    'AdminSites',
    'AdminMonitoring',
    'AdminSystemAlerts',
    'AdminCitationDomains',
    'AdminAuditLogs',
  ])
  for (const item of adminNavigation.flatMap((group) => group.items)) {
    const route = router.resolve(item.path)
    expect(route.name).toBe(item.name)
    expect(route.meta).toMatchObject({
      title: item.title,
      sidebar: 'admin',
      requiresSystemAdmin: true,
    })
  }
})

it('文章管理的新建与编辑页挂在同一父路由下，同样要求系统管理员', () => {
  const router = createRouter({ history: createMemoryHistory(), routes })
  for (const path of [
    '/admin/articles/new',
    '/admin/articles/3f2b9c1e-0000-4000-8000-000000000001',
  ]) {
    const route = router.resolve(path)
    expect(route.matched.some((record) => record.path === '/admin/articles')).toBe(true)
    expect(route.meta).toMatchObject({ sidebar: 'admin', requiresSystemAdmin: true })
  }
  expect(router.resolve('/admin/articles/new').name).toBe('AdminArticleNew')
  expect(router.resolve('/admin/articles/abc').name).toBe('AdminArticleEdit')
  const categories = router.resolve('/admin/articles/categories')
  expect(categories.name).toBe('AdminArticleCategories')
  expect(categories.meta).toMatchObject({ sidebar: 'admin', requiresSystemAdmin: true })
  // 文章列表与分类页共用一组 Tab；编辑页不显示 Tab。
  const tabs = (path: string) =>
    [...router.resolve(path).matched].reverse().find((record) => record.meta.tabs)?.meta.tabs
  expect(tabs('/admin/articles')?.map((tab) => tab.name)).toEqual([
    'AdminArticles',
    'AdminArticleCategories',
  ])
  expect(tabs('/admin/articles/categories')).toEqual(tabs('/admin/articles'))
  expect(tabs('/admin/articles/new')).toBeUndefined()
})

it('模型配置按模块分 Tab：子路由共用布局与 meta，深链可直接选中国内大模型', () => {
  const router = createRouter({ history: createMemoryHistory(), routes })
  const tabs = router.resolve('/admin/models').meta.tabs
  expect(tabs?.map((tab) => tab.title)).toEqual([
    '总控',
    '国内大模型',
    '国外大模型',
    '文章写作',
    '功能模型',
  ])
  for (const tab of tabs ?? []) {
    const route = router.resolve({ name: tab.name })
    expect(route.matched.some((record) => record.path === '/admin/models')).toBe(true)
    expect(route.meta).toMatchObject({
      title: '模型配置',
      sidebar: 'admin',
      requiresSystemAdmin: true,
    })
  }
  const deep = router.resolve('/admin/models/domestic/kimi')
  expect(deep.name).toBe('AdminModelDomestic')
  expect(deep.params.engine).toBe('kimi')
  expect(router.resolve('/admin/models/domestic').name).toBe('AdminModelDomestic')
})

it('任务监控按页签分三个子路由：共用外壳与 meta，深链可直接打开轮次与计划时隙', () => {
  const router = createRouter({ history: createMemoryHistory(), routes })
  const tabs = router.resolve('/admin/monitoring').meta.tabs
  expect(tabs?.map((tab) => tab.title)).toEqual(['任务大盘', '轮次', '计划时隙'])
  for (const tab of tabs ?? []) {
    const route = router.resolve({ name: tab.name })
    expect(route.matched.some((record) => record.path === '/admin/monitoring')).toBe(true)
    expect(route.meta).toMatchObject({
      title: '任务监控',
      sidebar: 'admin',
      requiresSystemAdmin: true,
    })
  }
  expect(router.resolve('/admin/monitoring/runs').name).toBe('AdminMonitoringRuns')
  expect(router.resolve('/admin/monitoring/slots').name).toBe('AdminMonitoringSlots')
})

it('榜单管理的配置页与一期详情挂在同一父路由下，同样要求系统管理员', () => {
  const router = createRouter({ history: createMemoryHistory(), routes })
  const ranking = 'e01a0760-0000-4000-8000-000000000078'
  const edition = 'e01a0760-0000-4000-8000-0000000000e1'
  const detail = router.resolve(`/admin/rankings/${ranking}`)
  expect(detail.name).toBe('AdminRankingDetail')
  expect(detail.params.rankingId).toBe(ranking)
  const one = router.resolve(`/admin/rankings/${ranking}/editions/${edition}`)
  expect(one.name).toBe('AdminRankingEdition')
  expect(one.params).toMatchObject({ rankingId: ranking, editionId: edition })
  for (const route of [detail, one]) {
    expect(route.matched.some((record) => record.path === '/admin/rankings')).toBe(true)
    expect(route.meta).toMatchObject({ sidebar: 'admin', requiresSystemAdmin: true })
  }
})
