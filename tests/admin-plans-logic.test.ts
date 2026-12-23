import { afterEach, describe, expect, it, vi } from 'vitest'
import type { SubscriptionPlan } from '@/api/subscription'
import {
  configurablePlans,
  formFromPlan,
  planUpdate,
  validatePlanForm,
} from '@/views/Admin/Plans/logic'
import { handleSubscription } from './subscription-fixture.mjs'

const plan = (overrides: Partial<SubscriptionPlan> = {}): SubscriptionPlan => ({
  code: 'basic',
  name: '基础版',
  tagline: '',
  sortOrder: 20,
  limits: { maxBrands: 1, maxMembers: 10, maxPrompts: 20, maxCompetitorsPerBrand: 3 },
  signupCredits: 0,
  monthlyCredits: 6400,
  dailyMonitoringLimit: 3,
  engineCount: 6,
  features: {
    domainAnalysis: true,
    promptRecommendation: true,
    articleRecommendation: true,
    geoAgent: false,
  },
  recommended: true,
  enabled: true,
  isCurrent: false,
  pricing: { monthlyPrice: 88, quarterlyDiscount: 0.88, yearlyDiscount: 0.78 },
  ...overrides,
})

afterEach(() => vi.unstubAllEnvs())

describe('套餐配置', () => {
  it('只列启用中的付费套餐，按目录排序', () => {
    const items = [
      plan({ code: 'pro', sortOrder: 40 }),
      plan({ code: 'free_trial', sortOrder: 0 }),
      plan({ code: 'standard', sortOrder: 30, enabled: false }),
      plan(),
    ]
    expect(configurablePlans(items).map((item) => item.code)).toEqual(['basic', 'pro'])
  })

  it('没有变化时不生成请求；88.00 与 88 相同，只改原因不算修改', () => {
    const form = formFromPlan(plan())
    expect(form).toEqual({ price: '88', monthlyCredits: '6400', reason: '' })
    expect(planUpdate(plan(), { ...form, price: '88.00', reason: '只写原因' }).body).toBeNull()
  })

  it('改价格时带回原折扣，不发送没改的积分', () => {
    const { body, changes } = planUpdate(plan(), {
      ...formFromPlan(plan()),
      price: ' 99.5 ',
      reason: ' 调价 ',
    })
    expect(body).toEqual({
      pricing: { monthlyPrice: 99.5, quarterlyDiscount: 0.88, yearlyDiscount: 0.78 },
      reason: '调价',
    })
    expect(changes).toEqual([{ label: '月付金额', from: '¥88/月', to: '¥99.50/月' }])
  })

  it('只改积分时不发送价格；价格留空表示未定价，0 表示免费', () => {
    const form = formFromPlan(plan())
    expect(planUpdate(plan(), { ...form, monthlyCredits: '8000' })).toEqual({
      body: { monthlyCredits: 8000 },
      changes: [{ label: '每月积分额度', from: '6,400', to: '8,000' }],
    })
    expect(planUpdate(plan(), { ...form, price: '' }).body?.pricing?.monthlyPrice).toBeNull()
    expect(planUpdate(plan(), { ...form, price: '' }).changes[0]?.to).toBe('价格待定')
    expect(planUpdate(plan(), { ...form, price: '0' }).changes[0]?.to).toBe('免费')
  })

  it('校验范围与格式：价格最多两位小数，积分为正整数，原因 500 字', () => {
    const form = formFromPlan(plan())
    expect(validatePlanForm(form)).toEqual({})
    for (const price of ['', '0', '1000000', '88.50'])
      expect(validatePlanForm({ ...form, price }).price, price).toBeUndefined()
    for (const price of ['-1', '88.555', '1000000.01', '1,000', '1e3', 'abc'])
      expect(validatePlanForm({ ...form, price }).price, price).toBeDefined()
    for (const monthlyCredits of ['1', '100000000'])
      expect(validatePlanForm({ ...form, monthlyCredits }).monthlyCredits).toBeUndefined()
    for (const monthlyCredits of ['', '0', '-5', '1.5', '16,800', '100000001'])
      expect(validatePlanForm({ ...form, monthlyCredits }).monthlyCredits).toBeDefined()
    expect(validatePlanForm({ ...form, reason: 'a'.repeat(500) }).reason).toBeUndefined()
    expect(validatePlanForm({ ...form, reason: 'a'.repeat(501) }).reason).toBeDefined()
  })

  it('请求 PUT /admin/plans/{code}', async () => {
    const { default: request } = await import('@/utils/request')
    const put = vi.spyOn(request, 'put').mockResolvedValue({} as never)
    const { adminPlansApi } = await import('@/api/adminPlans')
    await adminPlansApi.update('basic', { monthlyCredits: 8000 })
    expect(put).toHaveBeenLastCalledWith('/admin/plans/basic', { monthlyCredits: 8000 })
    put.mockRestore()
  })

  it('夹具与后端一致：非系统管理员改套餐返回 403', () => {
    const url = new URL('http://fixture.test/')
    expect(handleSubscription('PUT', '/admin/plans/basic', url, {})?.status).toBe(403)
  })

  it('夹具与后端一致：校验原因、金额与折扣，实际变化写一条 plan.update 审计', async () => {
    vi.stubEnv('SUBSCRIPTION_FIXTURE_ADMIN', '1')
    vi.resetModules()
    const fixture = await import('./subscription-fixture.mjs')
    const url = new URL('http://fixture.test/?action=plan.update&limit=1')
    const put = (body: unknown) =>
      fixture.handleSubscription('PUT', '/admin/plans/basic', url, body as never)
    expect(put({ reason: 'a'.repeat(501) })?.status).toBe(400)
    expect(put({ pricing: { monthlyPrice: 88.555 } })?.status).toBe(400)
    expect(put({ pricing: { monthlyPrice: 88, quarterlyDiscount: 2 } })?.status).toBe(400)
    const latest = () =>
      (
        fixture.handleSubscription('GET', '/admin/audit-logs', url, undefined as never)?.body as {
          items: { id: string; targetId: string; reason: string; before: unknown; after: unknown }[]
        }
      ).items[0]
    expect(put({ monthlyCredits: 8000, reason: '调整额度' })?.status).toBe(200)
    const row = latest()
    expect(row).toMatchObject({
      targetId: 'basic',
      reason: '调整额度',
      before: { monthlyCredits: 6400 },
      after: { monthlyCredits: 8000 },
    })
    put({ monthlyCredits: 8000, reason: '没有变化' })
    expect(latest()?.id).toBe(row?.id)
  })
})
