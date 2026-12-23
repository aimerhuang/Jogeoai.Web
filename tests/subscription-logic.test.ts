import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import type { SubscriptionPlan, TenantSubscription } from '@/api/subscription'
import {
  buttonState,
  formatLimit,
  isCodeComplete,
  limitRows,
  limitTone,
  normalizeCode,
  periodProgress,
  planEngines,
  planModelScope,
  planOrder,
  priceView,
  redeemErrorMessage,
  redeemOutcome,
} from '@/views/Subscription/logic'
import { ApiError } from '@/utils/request'
import { competitorLimit, competitorLimitMessage } from '@/views/Onboarding/logic'
import { planLimitDetails, planLimitMessage, showPlanLimit } from '@/utils/planLimit'

const plan = (
  code: string,
  sortOrder: number,
  overrides: Partial<SubscriptionPlan> = {},
): SubscriptionPlan => ({
  code,
  name:
    { free_trial: '免费体验版', starter: '入门版', basic: '基础版', pro: '专业版' }[code] ?? code,
  tagline: '',
  sortOrder,
  limits: { maxBrands: 1, maxMembers: 3, maxPrompts: 100, maxCompetitorsPerBrand: 2 },
  signupCredits: 0,
  monthlyCredits: 6400,
  dailyMonitoringLimit: 1,
  engineCount: 3,
  features: {
    domainAnalysis: true,
    promptRecommendation: true,
    articleRecommendation: true,
    geoAgent: false,
  },
  recommended: false,
  enabled: true,
  isCurrent: false,
  pricing: { monthlyPrice: null, quarterlyDiscount: null, yearlyDiscount: null },
  ...overrides,
})
const subscription = (
  current: SubscriptionPlan,
  period: TenantSubscription['period'],
  usage: Partial<TenantSubscription['usage']> = {},
): TenantSubscription => ({
  subscriptionId: 'sub-1',
  tenantId: 'tenant-a',
  plan: { ...current, isCurrent: true },
  source: 'registration',
  startedAt: '2026-10-01T00:00:00Z',
  expiresAt: null,
  period,
  usage: {
    brands: { current: 1, limit: 1 },
    members: { current: 1, limit: 1 },
    prompts: { current: 7, limit: 20 },
    competitors: [
      { siteId: 'a', brandName: 'A', current: 2, limit: 2 },
      { siteId: 'b', brandName: 'B', current: 1, limit: 2 },
    ],
    availableCredits: 420,
    reservedCredits: 0,
    signupCredits: 500,
    signupUsed: 80,
    ...usage,
  },
})

describe('套餐目录与卡片', () => {
  it('按 sortOrder 排序含体验版；停用套餐不展示，除非是当前套餐', () => {
    const plans = [
      plan('pro', 40),
      plan('free_trial', 0),
      plan('basic', 20),
      plan('starter', 10, { enabled: false }),
      plan('standard', 30, { enabled: false }),
    ]
    expect(planOrder(plans).map((item) => item.code)).toEqual(['free_trial', 'basic', 'pro'])
    expect(planOrder(plans, 'starter').map((item) => item.code)).toEqual([
      'free_trial',
      'starter',
      'basic',
      'pro',
    ])
  })
  it('当前套餐「当前版本」；体验版非当前时「注册即享」不可点；其他「升级到 X」', () => {
    expect(buttonState(plan('basic', 20), 'basic')).toEqual({
      kind: 'current',
      label: '当前版本',
      disabled: true,
    })
    expect(buttonState(plan('basic', 20), 'free_trial')).toEqual({
      kind: 'upgrade',
      label: '升级到 基础版',
      disabled: false,
    })
    expect(buttonState(plan('free_trial', 0), 'free_trial').kind).toBe('current')
    expect(buttonState(plan('free_trial', 0), 'basic')).toEqual({
      kind: 'included',
      label: '注册即享',
      disabled: true,
    })
    expect(buttonState(plan('pro', 40), null).kind).toBe('upgrade')
  })
  it('价格只显示月付；未定价与免费分别显示，忽略季付 / 年付折扣', () => {
    const basic = plan('basic', 20, {
      pricing: { monthlyPrice: 88, quarterlyDiscount: 0.88, yearlyDiscount: 0.78 },
    })
    expect(priceView(basic)).toEqual({ amount: '¥88', unit: '/月' })
    // 生成类型允许字符串数字（DECIMAL 序列化）。
    const pro = plan('pro', 40, {
      pricing: { monthlyPrice: '189.00', quarterlyDiscount: '0.880', yearlyDiscount: null },
    })
    expect(priceView(pro)).toEqual({ amount: '¥189', unit: '/月' })
    const unpriced = plan('pro', 40, {
      pricing: { monthlyPrice: null, quarterlyDiscount: 0.88, yearlyDiscount: 0.78 },
    })
    expect(priceView(unpriced)).toEqual({ amount: '价格待定', unit: '' })
    const free = plan('free_trial', 0, {
      pricing: { monthlyPrice: 0, quarterlyDiscount: null, yearlyDiscount: null },
    })
    expect(priceView(free)).toEqual({ amount: '免费', unit: '' })
    const card = readFileSync(
      new URL('../src/views/Subscription/components/PlanCard.vue', import.meta.url),
      'utf8',
    )
    expect(card).not.toContain('季付')
    expect(card).not.toContain('年付')
  })
  it('额度行：体验版红字无箭头；付费套餐绿字，非当前带上升箭头', () => {
    expect(limitTone(plan('free_trial', 0), false)).toEqual({ tone: 'bad', arrow: false })
    expect(limitTone(plan('free_trial', 0), true)).toEqual({ tone: 'bad', arrow: false })
    expect(limitTone(plan('basic', 20), false)).toEqual({ tone: 'good', arrow: true })
    expect(limitTone(plan('pro', 40), true)).toEqual({ tone: 'good', arrow: false })
  })
  it('体验版只列国内大模型，付费套餐列国内与国外全部大模型', () => {
    expect(planModelScope(plan('free_trial', 0))).toEqual({
      groups: ['domestic'],
      label: '国内大模型',
    })
    expect(planModelScope(plan('pro', 40)).label).toBe('全部大模型')
    expect(planEngines(plan('free_trial', 0)).map((item) => item.key)).toEqual([
      'doubao',
      'deepseek',
      'qwen',
      'zhipu_qingyan',
      'kimi',
      'tencent_yuanbao',
      'ernie',
    ])
    const all = planEngines(plan('basic', 20)).map((item) => item.key)
    expect(all).toHaveLength(13)
    expect(all).toContain('chatgpt')
    expect(all).toContain('doubao')
    expect(planEngines(plan('pro', 40))).toEqual(planEngines(plan('basic', 20)))
  })
  it('只显示采集目录中仍有的模型（全系统停用的不再出现）；目录未读到时用完整名单', () => {
    const catalog = ['chatgpt', 'doubao', 'kimi', 'gemini']
    expect(planEngines(plan('free_trial', 0), catalog).map((item) => item.key)).toEqual([
      'doubao',
      'kimi',
    ])
    expect(planEngines(plan('pro', 40), catalog).map((item) => item.key)).toEqual([
      'doubao',
      'kimi',
      'chatgpt',
      'gemini',
    ])
    expect(planEngines(plan('free_trial', 0), null)).toHaveLength(7)
    expect(planEngines(plan('free_trial', 0), undefined)).toHaveLength(7)
    expect(planEngines(plan('pro', 40), [])).toEqual([])
  })
  it('套餐页读取采集目录并传给引擎图标；图标按套餐范围列出、没有不含的灰色槽位', () => {
    const page = readFileSync(
      new URL('../src/views/Subscription/useSubscriptionPage.ts', import.meta.url),
      'utf8',
    )
    expect(page).toContain('collectionApi.catalog(')
    expect(page).toContain('if (!user.tenantId) return')
    const icons = readFileSync(
      new URL('../src/views/Subscription/components/EngineIcons.vue', import.meta.url),
      'utf8',
    )
    expect(icons).toContain('planEngines(props.plan, props.engines)')
    expect(icons).toContain('AI 引擎检测（{{ scope.label }}） ·')
    expect(icons).not.toContain('grayscale')
    expect(icons).not.toContain('Web UI')
  })
  it('上限 null 显示 ∞，数字千分位', () => {
    expect(formatLimit(null)).toBe('∞')
    expect(formatLimit(undefined)).toBe('—')
    expect(formatLimit('unknown')).toBe('—')
    expect(formatLimit(0)).toBe('0')
    expect(formatLimit('1250000')).toBe('1,250,000')
    expect(formatLimit(3)).toBe('3')
  })
  it('卡片只显示套餐上限，不显示当前用量；自定义上限照实显示', () => {
    const current = plan('starter', 10)
    expect(limitRows(current).map((row) => row.text)).toEqual([
      '1 个品牌',
      '3 位成员',
      '100 条提问',
      '2 个竞品/品牌',
    ])
    const basic = plan('basic', 20, {
      limits: { maxBrands: 3, maxMembers: 10, maxPrompts: null, maxCompetitorsPerBrand: 3 },
    })
    expect(limitRows(basic).map((row) => row.text)).toEqual([
      '3 个品牌',
      '10 位成员',
      '∞ 条提问',
      '3 个竞品/品牌',
    ])
    expect(limitRows(basic).every((row) => !('usageText' in row))).toBe(true)
  })
  it('卡片模板不绑定用量与积分进度，对比表使用目录上限', () => {
    const card = readFileSync(
      new URL('../src/views/Subscription/components/PlanCard.vue', import.meta.url),
      'utf8',
    )
    expect(card).toContain('{{ row.text }}')
    expect(card).not.toContain('usageText')
    expect(card).not.toContain('periodProgress')
    expect(card).not.toContain('CreditRing')
    const table = readFileSync(
      new URL('../src/views/Subscription/components/PlanComparisonTable.vue', import.meta.url),
      'utf8',
    )
    expect(table).toContain('formatLimit(plan.limits.maxBrands)')
    expect(table).toContain('formatLimit(plan.limits.maxMembers)')
    expect(table).toContain('planModelScope(plan).label')
    expect(table).not.toContain('usage.brands')
  })
})

describe('周期进度', () => {
  it('付费套餐取周期 used / quota', () => {
    const sub = subscription(plan('starter', 10), {
      index: 1,
      startedAt: '2026-10-01T00:00:00Z',
      endsAt: '2026-11-01T00:00:00Z',
      quota: 6400,
      used: 6390,
      availableCredits: 10,
      reservedCredits: 0,
    })
    expect(periodProgress(sub)).toEqual({
      used: 6390,
      quota: 6400,
      ratio: 6390 / 6400,
      oneTime: false,
    })
  })
  it('免费体验版取一次性 500 的已用 / 额度；额度 0 时比例为 0；无订阅为 null', () => {
    expect(periodProgress(subscription(plan('free_trial', 0), null))).toEqual({
      used: 80,
      quota: 500,
      ratio: 0.16,
      oneTime: true,
    })
    expect(
      periodProgress(
        subscription(plan('free_trial', 0), null, { signupCredits: 0, signupUsed: 0 }),
      ),
    ).toEqual({ used: 0, quota: 0, ratio: 0, oneTime: true })
    expect(periodProgress(null)).toBeNull()
  })
})

describe('卡密输入与兑换', () => {
  it('大写、去空白、补 JG- 前缀并按 4 位分组', () => {
    expect(normalizeCode('jg-abcd-efgh-jklm-npqr')).toBe('JG-ABCD-EFGH-JKLM-NPQR')
    expect(normalizeCode(' abcd efgh jklm npqr ')).toBe('JG-ABCD-EFGH-JKLM-NPQR')
    expect(normalizeCode('ABCDEFGHJKLMNPQR')).toBe('JG-ABCD-EFGH-JKLM-NPQR')
    expect(normalizeCode('')).toBe('')
    expect(normalizeCode('jg')).toBe('')
  })
  it('完整性：16 位且不含 I / O / 0 / 1', () => {
    expect(isCodeComplete('ABCD-EFGH-JKLM-NPQR')).toBe(true)
    expect(isCodeComplete('ABCD-EFGH-JKLM-NPQ')).toBe(false)
    expect(isCodeComplete('ABCD-EFGH-JKLM-NP01')).toBe(false)
  })
  it.each([
    ['PLAN_CODE_INVALID', 404, '卡密无效，请核对后重新输入。'],
    ['PLAN_CODE_USED', 409, '该卡密已被使用。'],
    ['PLAN_CODE_REVOKED', 409, '该卡密已作废。'],
    ['PLAN_CODE_EXPIRED', 409, '该卡密已过期。'],
    ['PLAN_DOWNGRADE_NOT_ALLOWED', 409, '卡密对应的套餐低于当前套餐，不能降级。'],
    ['PLAN_REDEEM_RATE_LIMITED', 429, '尝试次数过多，请稍后再试。'],
    ['CONTENT_FORBIDDEN', 403, '仅团队所有者或管理员可兑换卡密。'],
  ])('%s → 固定文案', (code, status, message) => {
    expect(redeemErrorMessage(new ApiError('后端消息', status, code))).toBe(message)
  })
  it('未知错误沿用消息', () => {
    expect(redeemErrorMessage(new ApiError('服务暂时不可用', 503, 'HTTP_503'))).toBe(
      '服务暂时不可用',
    )
    expect(redeemErrorMessage('x')).toBe('兑换失败，请重试。')
  })
  it('兑换结果：切换套餐发放新周期额度；同套餐续期不发放', () => {
    const period = {
      index: 1,
      startedAt: '2026-10-19T00:00:00Z',
      endsAt: '2026-11-19T00:00:00Z',
      quota: 42000,
      used: 0,
      availableCredits: 42420,
      reservedCredits: 0,
    }
    const before = subscription(plan('free_trial', 0), null)
    const after = { ...subscription(plan('basic', 20), period), expiresAt: '2027-01-19T00:00:00Z' }
    expect(redeemOutcome(before, after)).toEqual({
      planName: '基础版',
      planCode: 'basic',
      expiresAt: '2027-01-19T00:00:00Z',
      grantedCredits: 42000,
      extended: false,
    })
    const renewed = { ...after, expiresAt: '2027-04-19T00:00:00Z' }
    expect(redeemOutcome(after, renewed)).toMatchObject({ grantedCredits: 0, extended: true })
  })
})

describe('PLAN_LIMIT_EXCEEDED 提示', () => {
  const limitError = (details: Record<string, unknown>) =>
    new ApiError('当前套餐品牌数量已达上限。', 409, 'PLAN_LIMIT_EXCEEDED', {}, details)
  it('解析 details 并生成「当前套餐「X」最多 N 个Y（已有 M）」，量词随限制项变化', () => {
    const error = limitError({
      planCode: 'free_trial',
      limit: 'brands',
      limitValue: 1,
      currentValue: 1,
    })
    expect(planLimitDetails(error)).toEqual({
      planCode: 'free_trial',
      limit: 'brands',
      limitValue: 1,
      currentValue: 1,
    })
    expect(planLimitMessage(error)).toBe('当前套餐「体验版」最多 1 个品牌（已有 1）')
    expect(planLimitMessage(error, () => '目录中的名称')).toBe(
      '当前套餐「目录中的名称」最多 1 个品牌（已有 1）',
    )
    const prompts = limitError({
      planCode: 'free_trial',
      limit: 'prompts',
      limitValue: 20,
      currentValue: 20,
    })
    expect(planLimitMessage(prompts)).toBe('当前套餐「体验版」最多 20 条监控提问（已有 20）')
    const members = limitError({
      planCode: 'free_trial',
      limit: 'members',
      limitValue: 1,
      currentValue: 1,
    })
    expect(planLimitMessage(members)).toBe('当前套餐「体验版」最多 1 位成员（已有 1）')
    expect(
      planLimitMessage(
        limitError({
          planCode: 'starter',
          limit: 'prompts',
          limitValue: '100',
          currentValue: '100',
        }),
      ),
    ).toBe('当前套餐「入门版」最多 100 条监控提问（已有 100）')
  })
  it('非限额错误或缺少 limit 字段返回 null，不弹提示', () => {
    expect(planLimitMessage(new ApiError('冲突', 409, 'VERSION_CONFLICT'))).toBeNull()
    expect(planLimitMessage(limitError({ planCode: 'basic' }))).toBeNull()
    expect(showPlanLimit(new Error('x'))).toBe(false)
  })
  it('ApiError 透传 details，不影响无 details 的旧调用', () => {
    expect(new ApiError('x', 409, 'CODE').details).toEqual({})
    expect(new ApiError('x', 409, 'CODE', { a: ['b'] }).fields).toEqual({ a: ['b'] })
  })
})

describe('引导第 4 步竞品可选数', () => {
  it('取套餐每品牌竞品上限与引导上限 10 的较小值；未加载或不限时为 10', () => {
    expect(competitorLimit(2)).toBe(2)
    expect(competitorLimit('5')).toBe(5)
    expect(competitorLimit(20)).toBe(10)
    expect(competitorLimit(null)).toBe(10)
    expect(competitorLimit(undefined)).toBe(10)
    expect(competitorLimit('abc')).toBe(10)
  })
  it('受套餐限制时提示带套餐名', () => {
    expect(competitorLimitMessage(2, '免费体验版')).toBe(
      '当前套餐「免费体验版」每个品牌最多 2 个竞品',
    )
    expect(competitorLimitMessage(10, '专业版')).toBe('最多选择 10 个竞品')
    expect(competitorLimitMessage(2, null)).toBe('最多选择 2 个竞品')
  })
})
