import { describe, expect, it, vi } from 'vitest'
import type { PlanCode } from '@/api/planCodes'
import type { SubscriptionPlan } from '@/api/subscription'
import {
  batchPlanOptions,
  canRevoke,
  codesCsv,
  csvFileName,
  derivedStatus,
  EMPTY_BATCH_FORM,
  filterParams,
  filtersKey,
  reasonError,
  replaceCode,
  statusLabel,
  validateBatch,
} from '@/views/Admin/PlanCodes/logic'

const NOW = Date.parse('2026-10-19T12:00:00Z')
const code = (overrides: Partial<PlanCode> = {}): PlanCode => ({
  codeId: 'c1',
  batchId: 'b1',
  codeHint: 'NPQR',
  planCode: 'basic',
  months: 3,
  status: 'unused',
  expiresAt: null,
  redeemedTenantId: null,
  redeemedBy: null,
  redeemedAt: null,
  revokedAt: null,
  createdAt: '2026-10-10T00:00:00Z',
  ...overrides,
})
const plan = (code: string, sortOrder: number, enabled = true): SubscriptionPlan => ({
  code,
  name: code,
  tagline: '',
  sortOrder,
  limits: { maxBrands: 1, maxMembers: 1, maxPrompts: 1, maxCompetitorsPerBrand: 1 },
  signupCredits: 0,
  monthlyCredits: 0,
  dailyMonitoringLimit: 1,
  engineCount: 3,
  features: {
    domainAnalysis: true,
    promptRecommendation: true,
    articleRecommendation: true,
    geoAgent: false,
  },
  recommended: false,
  enabled,
  isCurrent: false,
})

describe('批次表单', () => {
  it('校验套餐、月数 1–36、数量 1–500、有效期晚于现在、备注长度', () => {
    const { errors, body } = validateBatch(
      {
        ...EMPTY_BATCH_FORM,
        planCode: '',
        months: '0',
        quantity: '501',
        expiresAt: '2020-01-01T00:00',
        note: 'x'.repeat(201),
      },
      NOW,
    )
    expect(body).toBeNull()
    expect(Object.keys(errors).sort()).toEqual([
      'expiresAt',
      'months',
      'note',
      'planCode',
      'quantity',
    ])
    expect(
      validateBatch({ ...EMPTY_BATCH_FORM, planCode: 'basic', months: '1.5' }, NOW).errors.months,
    ).toBeDefined()
  })
  it('accepts numeric months and quantity produced by type="number" inputs', () => {
    const form = { ...EMPTY_BATCH_FORM, planCode: 'basic', months: 12, quantity: 2 } as never
    const { errors, body } = validateBatch(form, NOW)
    expect(errors).toEqual({})
    expect(body).toMatchObject({ planCode: 'basic', months: 12, quantity: 2 })
  })
  it('合法表单生成请求体：expiresAt 转 ISO，空备注与空有效期不发送', () => {
    const { errors, body } = validateBatch(
      { planCode: 'basic', months: '12', quantity: '50', expiresAt: '', note: '  ', reason: '   ' },
      NOW,
    )
    expect(errors).toEqual({})
    expect(body).toEqual({ planCode: 'basic', months: 12, quantity: 50 })
    const withExpiry = validateBatch(
      {
        planCode: 'pro',
        months: '36',
        quantity: '500',
        expiresAt: '2099-01-01T00:00',
        note: ' 活动 ',
        reason: ' 补发 ',
      },
      NOW,
    ).body!
    expect(withExpiry.note).toBe('活动')
    expect(withExpiry.reason).toBe('补发')
    expect(withExpiry.expiresAt).toMatch(/^2098-12-31T|^2099-01-01T/)
  })
  it('操作原因按字符数限制 500：恰好 500 通过，501 拦截，emoji 按一个字符计，空白不发送', () => {
    const base = { ...EMPTY_BATCH_FORM, planCode: 'basic' }
    expect(validateBatch({ ...base, reason: 'a'.repeat(500) }, NOW).body?.reason).toHaveLength(500)
    expect(validateBatch({ ...base, reason: '😀'.repeat(500) }, NOW).errors.reason).toBeUndefined()
    const over = validateBatch({ ...base, reason: 'a'.repeat(501) }, NOW)
    expect(over.body).toBeNull()
    expect(over.errors.reason).toBeDefined()
    expect(validateBatch({ ...base, reason: '' }, NOW).body).not.toHaveProperty('reason')
    expect(reasonError('  ')).toEqual({ value: '' })
  })
  it('可生成的套餐只含启用的付费套餐，按排序', () => {
    const plans = [
      plan('pro', 40),
      plan('free_trial', 0),
      plan('standard', 30, false),
      plan('basic', 20),
    ]
    expect(batchPlanOptions(plans).map((item) => item.code)).toEqual(['basic', 'pro'])
  })
})

describe('卡密状态与作废', () => {
  it('unused 且已过有效期派生为 expired；只有 unused 可作废', () => {
    expect(derivedStatus(code(), NOW)).toBe('unused')
    expect(derivedStatus(code({ expiresAt: '2026-10-19T11:00:00Z' }), NOW)).toBe('expired')
    expect(derivedStatus(code({ expiresAt: '2026-10-19T13:00:00Z' }), NOW)).toBe('unused')
    expect(
      derivedStatus(code({ status: 'redeemed', expiresAt: '2020-01-01T00:00:00Z' }), NOW),
    ).toBe('redeemed')
    expect(canRevoke(code(), NOW)).toBe(true)
    expect(canRevoke(code({ status: 'revoked' }), NOW)).toBe(false)
    expect(canRevoke(code({ expiresAt: '2026-10-19T11:00:00Z' }), NOW)).toBe(false)
  })
  it('状态中文；作废后局部替换行', () => {
    expect(['unused', 'redeemed', 'revoked', 'expired'].map(statusLabel)).toEqual([
      '未使用',
      '已使用',
      '已作废',
      '已过期',
    ])
    expect(statusLabel('other')).toBe('other')
    const items = [code(), code({ codeId: 'c2' })]
    const updated = code({ codeId: 'c2', status: 'revoked', revokedAt: '2026-10-19T12:00:00Z' })
    expect(replaceCode(items, updated).map((item) => item.status)).toEqual(['unused', 'revoked'])
  })
})

describe('筛选参数与 CSV', () => {
  it('空筛选不发送；批次 ID 去空白；key 随筛选变化', () => {
    expect(filterParams({ batchId: '', status: '', planCode: '' })).toEqual({})
    expect(filterParams({ batchId: ' b1 ', status: 'expired', planCode: 'pro' })).toEqual({
      batchId: 'b1',
      status: 'expired',
      planCode: 'pro',
    })
    expect(filtersKey({ batchId: '', status: '', planCode: '' })).not.toBe(
      filtersKey({ batchId: '', status: 'unused', planCode: '' }),
    )
  })
  it('CSV 带 BOM 与表头，每张卡密一行，引号转义', () => {
    const csv = codesCsv(['JG-AAAA-BBBB-CCCC-DDDD', 'JG-EEEE-FFFF-GGGG-HHHH'], {
      batchId: 'batch-1',
      planCode: 'basic',
      months: 3,
      expiresAt: null,
    })
    const lines = csv.split('\n')
    expect(lines[0]).toBe('﻿code,planCode,months,expiresAt,batchId')
    expect(lines[1]).toBe('"JG-AAAA-BBBB-CCCC-DDDD","basic","3","","batch-1"')
    expect(lines).toHaveLength(4)
    expect(csvFileName('0123456789abcdef', new Date(NOW))).toBe('plan-codes-20261019-01234567.csv')
  })
})

describe('作废请求体', () => {
  it('有原因发送 { reason }，没有原因不带请求体', async () => {
    const { default: request } = await import('@/utils/request')
    const post = vi.spyOn(request, 'post').mockResolvedValue({} as never)
    const { planCodesApi } = await import('@/api/planCodes')
    await planCodesApi.revoke('c1', '重复发放')
    expect(post).toHaveBeenLastCalledWith('/admin/plan-codes/c1/revoke', { reason: '重复发放' })
    await planCodesApi.revoke('c1')
    expect(post).toHaveBeenLastCalledWith('/admin/plan-codes/c1/revoke')
    await planCodesApi.revoke('c1', '')
    expect(post).toHaveBeenLastCalledWith('/admin/plan-codes/c1/revoke')
    post.mockRestore()
  })
})
