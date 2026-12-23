import { describe, expect, it } from 'vitest'
import type { SubscriptionPlan, TenantSubscription } from '@/api/subscription'
import type { TeamSummary } from '@/api/team'
import {
  brandCard,
  memberCard,
  meteringCard,
  monitoringCard,
  promptGroupCard,
  quotaTone,
  subscriptionStartedText,
  teamInitial,
  uniqueEngines,
  type TeamSummaryTotals,
} from '@/views/Team/Settings/logic'

const plan = (code: string, overrides: Partial<SubscriptionPlan> = {}): SubscriptionPlan => ({
  code,
  name: { free_trial: '免费体验版', starter: '入门版', basic: '基础版' }[code] ?? code,
  tagline: '',
  sortOrder: 10,
  limits: { maxBrands: 1, maxMembers: 3, maxPrompts: 100, maxCompetitorsPerBrand: 2 },
  signupCredits: 500,
  monthlyCredits: 6400,
  dailyMonitoringLimit: 3,
  engineCount: 3,
  features: {
    domainAnalysis: true,
    promptRecommendation: true,
    articleRecommendation: true,
    geoAgent: false,
  },
  recommended: false,
  enabled: true,
  isCurrent: true,
  ...overrides,
})
const subscription = (
  current: SubscriptionPlan,
  period: TenantSubscription['period'],
  usage: Partial<TenantSubscription['usage']> = {},
  startedAt: string = '2026-10-01T12:00:00Z',
): TenantSubscription => ({
  subscriptionId: 'sub-1',
  tenantId: 'tenant-a',
  plan: current,
  source: 'registration',
  startedAt,
  expiresAt: null,
  period,
  usage: {
    brands: { current: 1, limit: 1 },
    members: { current: 0, limit: 3 },
    prompts: { current: 7, limit: 100 },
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
const period = (quota: number, used: number): NonNullable<TenantSubscription['period']> => ({
  index: 1,
  startedAt: '2026-10-01T00:00:00Z',
  endsAt: '2026-11-01T00:00:00Z',
  quota,
  used,
  availableCredits: quota - used,
  reservedCredits: 0,
})
const totals = (overrides: Partial<TeamSummaryTotals> = {}): TeamSummaryTotals => ({
  brands: 1,
  competitorCount: 2,
  enabledEngineCount: 3,
  promptGroupCount: 0,
  ...overrides,
})
const summary = (
  enabledEngines: TeamSummary['enabledEngines'],
  overrides: Partial<TeamSummaryTotals> = {},
): TeamSummary => ({
  brands: [],
  enabledEngines,
  range: {
    from: '2026-09-20T16:00:00Z',
    to: '2026-10-20T16:00:00Z',
    previousFrom: '2026-08-21T16:00:00Z',
    previousTo: '2026-09-20T16:00:00Z',
    timeZone: 'Asia/Shanghai',
  },
  totals: totals(overrides),
})

describe('配额颜色阈值', () => {
  it('占用 ≥ 100% 红色、≥ 80% 橙色、其余品牌色；不限额为品牌色', () => {
    expect(quotaTone(1)).toBe('rose')
    expect(quotaTone(1.5)).toBe('rose')
    expect(quotaTone(0.8)).toBe('amber')
    expect(quotaTone(0.79)).toBe('primary')
    expect(quotaTone(null)).toBe('primary')
  })
  it('品牌卡满额红色，竞品合计优先取团队汇总', () => {
    const card = brandCard(subscription(plan('starter'), period(6400, 0)).usage, totals())
    expect(card).toEqual({
      value: '1 / 1 个品牌',
      ratio: 1,
      tone: 'rose',
      foot: '已配置 2 个竞品 · 前往管理',
    })
  })
  it('品牌卡无汇总时按订阅用量各品牌竞品求和；不限额显示 ∞ 且进度为 0', () => {
    const usage = subscription(plan('starter'), null, { brands: { current: 2, limit: null } }).usage
    expect(brandCard(usage, null)).toEqual({
      value: '2 / ∞ 个品牌',
      ratio: 0,
      tone: 'primary',
      foot: '已配置 3 个竞品 · 前往管理',
    })
    expect(brandCard(null, totals())).toEqual({ value: '—', foot: '前往管理' })
  })
  it('成员卡 4/5 为橙色，0/3 为品牌色', () => {
    const amber = memberCard(
      subscription(plan('basic'), null, { members: { current: 4, limit: 5 } }).usage,
    )
    expect(amber.value).toBe('4 / 5 名成员')
    expect(amber.tone).toBe('amber')
    expect(amber.ratio).toBeCloseTo(0.8)
    const base = memberCard(subscription(plan('basic'), null).usage)
    expect(base).toEqual({
      value: '0 / 3 名成员',
      ratio: 0,
      tone: 'primary',
      foot: '查看成员角色与品牌权限',
    })
  })
})

describe('提问分组卡', () => {
  it('无分组显示引导文案，有分组显示计数，未加载显示「—」', () => {
    expect(promptGroupCard(totals({ promptGroupCount: 0 }))).toEqual({
      value: '尚未创建分组',
      foot: '创建分组，便于筛选与管理用户提问',
    })
    expect(promptGroupCard(totals({ promptGroupCount: '4' }))).toEqual({
      value: '4 个分组',
      foot: '前往管理',
    })
    expect(promptGroupCard(null)).toEqual({ value: '—', foot: '前往管理' })
  })
})

describe('计量中心卡', () => {
  it('付费周期 ≥ 90% 转红且余额 < 10% 时追加「余额偏低」', () => {
    const card = meteringCard(
      subscription(plan('starter'), period(6400, 5900), { availableCredits: 500 }),
    )
    expect(card.value).toBe('入门版')
    expect(card.tone).toBe('rose')
    expect(card.ratio).toBeCloseTo(5900 / 6400)
    expect(card.lowBalance).toBe(true)
    expect(card.foot).toBe('提问 7/100 · 积分已用 92%，余额偏低')
  })
  it('付费周期用量正常时品牌色且无余额提示', () => {
    const card = meteringCard(
      subscription(plan('starter'), period(6400, 1200), { availableCredits: 5200 }),
    )
    expect(card.tone).toBe('primary')
    expect(card.lowBalance).toBe(false)
    expect(card.foot).toBe('提问 7/100 · 积分已用 19%')
  })
  it('免费体验无周期时按一次性赠送口径计算', () => {
    const normal = meteringCard(
      subscription(plan('free_trial'), null, { signupUsed: 100, availableCredits: 400 }),
    )
    expect(normal.value).toBe('免费体验版')
    expect(normal.ratio).toBeCloseTo(0.2)
    expect(normal.tone).toBe('primary')
    expect(normal.foot).toBe('提问 7/100 · 积分已用 20%')
    const low = meteringCard(
      subscription(plan('free_trial'), null, { signupUsed: 480, availableCredits: 20 }),
    )
    expect(low.tone).toBe('rose')
    expect(low.lowBalance).toBe(true)
    expect(low.foot).toBe('提问 7/100 · 积分已用 96%，余额偏低')
  })
  it('无订阅时为「—」', () => {
    expect(meteringCard(null)).toEqual({ value: '—', foot: '', lowBalance: false })
  })
})

describe('大模型监控配置卡', () => {
  const targets = [
    { provider: 'cloro', engine: 'chatgpt', displayName: 'ChatGPT' },
    { provider: 'domestic_collector', engine: 'chatgpt', displayName: 'ChatGPT（国内）' },
    { provider: 'cloro', engine: 'doubao', displayName: '豆包' },
    { provider: 'cloro', engine: 'DeepSeek', displayName: 'DeepSeek' },
    { provider: 'cloro', engine: 'deepseek', displayName: 'DeepSeek' },
  ]
  it('按引擎去重（忽略 provider 与大小写），保留首次出现顺序', () => {
    expect(uniqueEngines(targets).map((item) => item.engine)).toEqual([
      'chatgpt',
      'doubao',
      'DeepSeek',
    ])
    expect(uniqueEngines(undefined)).toEqual([])
  })
  it('平台数为去重引擎数，频次来自套餐 dailyMonitoringLimit', () => {
    const card = monitoringCard(summary(targets), plan('basic'))
    expect(card.value).toBe('3 个平台已启用')
    expect(card.engines).toHaveLength(3)
    expect(card.foot).toBe('3 次/天 · 前往配置')
  })
  it('无汇总为「—」；无套餐只显示「前往配置」', () => {
    expect(monitoringCard(null, plan('basic')).value).toBe('—')
    expect(monitoringCard(summary([]), null)).toEqual({
      value: '0 个平台已启用',
      engines: [],
      foot: '前往配置',
    })
  })
})

describe('页头', () => {
  it('订阅起始文案来自 startedAt，无订阅或日期无效时为空', () => {
    expect(subscriptionStartedText(subscription(plan('starter'), null))).toBe(
      '订阅起始于 2026-10-01',
    )
    expect(subscriptionStartedText(null)).toBe('')
    expect(subscriptionStartedText(subscription(plan('starter'), null, {}, 'not-a-date'))).toBe('')
  })
  it('团队首字取首个非空白字符，空名为「?」', () => {
    expect(teamInitial('优联科技（深圳）有限公司')).toBe('优')
    expect(teamInitial('  jogeo ai')).toBe('J')
    expect(teamInitial('')).toBe('?')
    expect(teamInitial(undefined)).toBe('?')
  })
})
