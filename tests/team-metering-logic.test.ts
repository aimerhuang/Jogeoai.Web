import { createSSRApp, h } from 'vue'
import { renderToString } from 'vue/server-renderer'
import { describe, expect, it } from 'vitest'
import type { CreditUsage } from '@/api/credits'
import type { SubscriptionPlan, TenantSubscription } from '@/api/subscription'
import UsageBreakdown from '@/views/Team/Metering/components/UsageBreakdown.vue'
import {
  breakdownRows,
  creditProgress,
  dayRange,
  formatDateTime,
  latestText,
  localDay,
  lowBalance,
  nextPlan,
  periodWindow,
  planStatus,
  quotaCards,
  relativeTime,
  typeChips,
  unlockEngines,
  usageSeries,
  usageStats,
} from '@/views/Team/Metering/logic'

const plan = (
  code: string,
  sortOrder: number,
  overrides: Partial<SubscriptionPlan> = {},
): SubscriptionPlan => ({
  code,
  name:
    {
      free_trial: '免费体验版',
      starter: '入门版',
      basic: '基础版',
      standard: '标准版',
      pro: '专业版',
    }[code] ?? code,
  tagline: '',
  sortOrder,
  limits: { maxBrands: 1, maxMembers: 3, maxPrompts: 100, maxCompetitorsPerBrand: 2 },
  signupCredits: 0,
  monthlyCredits: 6400,
  pricing: { monthlyPrice: null, quarterlyDiscount: null, yearlyDiscount: null },
  dailyMonitoringLimit: 1,
  engineCount: 1,
  features: {
    domainAnalysis: true,
    promptRecommendation: true,
    articleRecommendation: true,
    geoAgent: false,
  },
  recommended: false,
  enabled: true,
  isCurrent: false,
  ...overrides,
})

const subscription = (
  current: SubscriptionPlan,
  overrides: Partial<TenantSubscription> = {},
  usage: Partial<TenantSubscription['usage']> = {},
): TenantSubscription => ({
  subscriptionId: 'sub-1',
  tenantId: 'tenant-a',
  plan: { ...current, isCurrent: true },
  source: 'redeem',
  startedAt: '2026-09-10T00:00:00Z',
  expiresAt: '2026-12-10T00:00:00Z',
  period: {
    index: 2,
    startedAt: '2026-10-09T16:00:00Z',
    endsAt: '2026-11-09T16:00:00Z',
    quota: 6400,
    used: 530,
    availableCredits: 5870,
    reservedCredits: 0,
  },
  usage: {
    brands: { current: 1, limit: 1 },
    members: { current: 1, limit: 3 },
    prompts: { current: 7, limit: 100 },
    competitors: [
      { siteId: 'a', brandName: 'A', current: 2, limit: 2 },
      { siteId: 'b', brandName: 'B', current: 1, limit: 2 },
    ],
    availableCredits: 5870,
    reservedCredits: 0,
    signupCredits: 500,
    signupUsed: 80,
    ...usage,
  },
  ...overrides,
})

const usageView = (overrides: Partial<CreditUsage> = {}): CreditUsage => ({
  from: '2026-10-07',
  to: '2026-10-10',
  timeZone: 'Asia/Shanghai',
  days: [
    {
      date: '2026-10-08',
      items: [
        { type: 'article_generation', platformKey: null, credits: 200, count: 2 },
        { type: 'prompt_monitoring', platformKey: 'doubao', credits: 20, count: 2 },
        { type: 'prompt_monitoring', platformKey: 'kimi', credits: 10, count: 1 },
      ],
      total: 230,
    },
    {
      date: '2026-10-10',
      items: [
        { type: 'prompt_monitoring', platformKey: 'kimi', credits: 60, count: 6 },
        { type: 'prompt_monitoring', platformKey: null, credits: 40, count: 4 },
      ],
      total: 100,
    },
  ],
  totals: [
    { type: 'article_generation', platformKey: null, credits: 200, count: 2 },
    { type: 'prompt_monitoring', platformKey: 'kimi', credits: 70, count: 7 },
    { type: 'prompt_monitoring', platformKey: null, credits: 40, count: 4 },
    { type: 'prompt_monitoring', platformKey: 'doubao', credits: 20, count: 2 },
  ],
  totalCredits: 330,
  activeDays: 2,
  latest: {
    type: 'prompt_monitoring',
    platformKey: 'kimi',
    credits: 10,
    occurredAt: '2026-10-10T08:00:00Z',
  },
  ...overrides,
})

const NOW = new Date('2026-10-20T04:00:00Z')

describe('套餐状态', () => {
  it('到期时间晚于当前为生效中', () => {
    expect(planStatus(subscription(plan('starter', 10)), NOW)).toEqual({
      label: '生效中',
      tone: 'active',
    })
  })
  it('到期时间早于当前为订阅已到期', () => {
    const expired = subscription(plan('starter', 10), { expiresAt: '2026-10-09T15:59:59Z' })
    expect(planStatus(expired, NOW)).toEqual({ label: '订阅已到期', tone: 'expired' })
  })
  it('free_trial 为免费体验，忽略到期时间', () => {
    const trial = subscription(plan('free_trial', 0), { expiresAt: null, period: null })
    expect(planStatus(trial, NOW)).toEqual({ label: '免费体验', tone: 'trial' })
  })
})

describe('周期窗口', () => {
  it('有周期时取团队时区的当地日期，终点截到今天', () => {
    // 2026-10-09T16:00Z 在东八区为 10-10 00:00；结束 11-09T16:00Z 为 11-10 00:00（开区间 → 11-09）。
    const window = periodWindow(subscription(plan('starter', 10)), NOW, 'Asia/Shanghai')
    expect(window).toEqual({
      from: '2026-10-10',
      to: '2026-10-20',
      label: '当前周期',
      preset: 'period',
    })
  })
  it('周期已结束时终点为周期最后一天', () => {
    const later = new Date('2026-12-01T00:00:00Z')
    const window = periodWindow(subscription(plan('starter', 10)), later, 'Asia/Shanghai')
    expect(window.from).toBe('2026-10-10')
    expect(window.to).toBe('2026-11-09')
  })
  it('时区边界：同一瞬间在 UTC 与东八区落在不同日期', () => {
    const instant = '2026-10-09T16:00:00Z'
    expect(localDay(instant, 'UTC')).toBe('2026-10-09')
    expect(localDay(instant, 'Asia/Shanghai')).toBe('2026-10-10')
    const utc = periodWindow(subscription(plan('starter', 10)), NOW, 'UTC')
    expect(utc.from).toBe('2026-10-09')
  })
  it('无周期（免费体验）或选择近 30 天时取今天往前 30 个自然日', () => {
    const trial = subscription(plan('free_trial', 0), { expiresAt: null, period: null })
    expect(periodWindow(trial, NOW, 'Asia/Shanghai')).toEqual({
      from: '2026-09-21',
      to: '2026-10-20',
      label: '近30天',
      preset: 'last30',
    })
    const last30 = periodWindow(subscription(plan('starter', 10)), NOW, 'Asia/Shanghai', 'last30')
    expect(last30.label).toBe('近30天')
    expect(dayRange(last30.from, last30.to)).toHaveLength(30)
  })
  it('到期时刻按团队时区格式化为 yyyy-MM-dd HH:mm:ss', () => {
    expect(formatDateTime('2026-10-09T15:59:59Z', 'Asia/Shanghai')).toBe('2026-10-09 23:59:59')
    expect(formatDateTime('2026-10-09T16:00:00Z', 'Asia/Shanghai')).toBe('2026-10-10 00:00:00')
    expect(formatDateTime(null, 'Asia/Shanghai')).toBe('—')
  })
})

describe('下一档套餐与解锁引擎', () => {
  const plans = [
    plan('pro', 40, { engineCount: 9, monthlyCredits: 1250000 }),
    plan('free_trial', 0, { engineCount: 1 }),
    plan('basic', 20, { engineCount: 3, monthlyCredits: 42000 }),
    plan('starter', 10, { engineCount: 1 }),
    plan('standard', 30, { engineCount: 6, enabled: false }),
  ]
  it('按 sortOrder 取紧邻的下一档，跳过停用套餐', () => {
    expect(nextPlan(plans, 'free_trial')?.code).toBe('starter')
    expect(nextPlan(plans, 'starter')?.code).toBe('basic')
    expect(nextPlan(plans, 'basic')?.code).toBe('pro')
  })
  it('最高档或未知编码为 null', () => {
    expect(nextPlan(plans, 'pro')).toBeNull()
    expect(nextPlan(plans, 'unknown')).toBeNull()
    expect(nextPlan(plans, null)).toBeNull()
  })
  it('解锁引擎数 = 下一档 − 当前，最小 0', () => {
    const starter = plans.find((p) => p.code === 'starter')!
    expect(unlockEngines(starter, nextPlan(plans, 'starter'))).toBe(2)
    expect(unlockEngines(starter, null)).toBe(0)
    expect(unlockEngines(plans[0]!, starter)).toBe(0)
  })
})

describe('配额卡', () => {
  it('四张卡的数值、单位与跳转目标，竞品为团队合计', () => {
    const cards = quotaCards(subscription(plan('starter', 10)).usage)
    expect(cards.map((c) => [c.key, c.current, c.limit, c.unit, c.to])).toEqual([
      ['brands', 1, 1, '个', '/team/brands'],
      ['members', 1, 3, '位', '/team/members'],
      ['prompts', 7, 100, '条', '/prompts'],
      ['competitors', 3, 4, '个', '/team/brands'],
    ])
  })
  it('色调：≥100% 红、≥80% 橙，其余默认', () => {
    const cards = quotaCards(
      subscription(plan('starter', 10), {}, { prompts: { current: 85, limit: 100 } }).usage,
    )
    expect(cards.find((c) => c.key === 'brands')).toMatchObject({ ratio: 1, tone: 'full' })
    expect(cards.find((c) => c.key === 'prompts')).toMatchObject({ ratio: 0.85, tone: 'warn' })
    expect(cards.find((c) => c.key === 'members')).toMatchObject({ tone: 'normal' })
  })
  it('任一品牌竞品不限 → 合计不限，环为 0', () => {
    const cards = quotaCards(
      subscription(
        plan('pro', 40),
        {},
        {
          competitors: [
            { siteId: 'a', brandName: 'A', current: 4, limit: null },
            { siteId: 'b', brandName: 'B', current: 1, limit: 5 },
          ],
        },
      ).usage,
    )
    expect(cards.find((c) => c.key === 'competitors')).toMatchObject({
      current: 5,
      limit: null,
      ratio: 0,
      tone: 'normal',
    })
  })
  it('无用量返回空数组', () => {
    expect(quotaCards(null)).toEqual([])
  })
})

describe('类型切片与堆叠序列', () => {
  it('「全部」始终存在，只列有消耗的类型', () => {
    expect(typeChips(usageView()).map((c) => c.value)).toEqual([
      'all',
      'article_generation',
      'prompt_monitoring',
    ])
    expect(typeChips(usageView({ totals: [], days: [] })).map((c) => c.value)).toEqual(['all'])
    expect(typeChips(null)).toHaveLength(1)
  })
  it('X 轴补齐区间内所有自然日，每日各类型之和等于当日 total', () => {
    const view = usageView()
    const { dates, series } = usageSeries(view, 'all')
    expect(dates).toEqual(['2026-10-07', '2026-10-08', '2026-10-09', '2026-10-10'])
    expect(series.map((s) => s.type)).toEqual(['article_generation', 'prompt_monitoring'])
    const totals = dates.map((_, i) => series.reduce((sum, s) => sum + s.values[i]!, 0))
    expect(totals).toEqual([0, 230, 0, 100])
    expect(series[0]!.color).toBe('#637D21')
    expect(series[1]!.color).toBe('#2A78D6')
  })
  it('单一类型切片只含该类型', () => {
    const { series } = usageSeries(usageView(), 'prompt_monitoring')
    expect(series).toHaveLength(1)
    expect(series[0]!.values).toEqual([0, 30, 0, 100])
  })
  it('统计：全部取后端合计；单类型按日重算活跃日', () => {
    expect(usageStats(usageView(), 'all')).toEqual({ total: 330, activeDays: 2, average: 165 })
    expect(usageStats(usageView(), 'article_generation')).toEqual({
      total: 200,
      activeDays: 1,
      average: 200,
    })
    expect(
      usageStats(usageView({ days: [], totals: [], totalCredits: 0, activeDays: 0 }), 'all'),
    ).toEqual({ total: 0, activeDays: 0, average: null })
  })
})

describe('用量明细', () => {
  it('按积分降序，占比之和约 100%，量词与均价正确', () => {
    const rows = breakdownRows(usageView())
    expect(rows.map((r) => r.type)).toEqual(['article_generation', 'prompt_monitoring'])
    expect(rows.reduce((sum, r) => sum + r.share, 0)).toBeCloseTo(100, 5)
    expect(rows[0]).toMatchObject({ label: 'AI 文章生成', unit: '篇', perUnit: 100 })
    expect(rows[0]!.detail).toBe('2 篇 · 约 100 积分/篇')
    expect(rows[1]!.detail).toBe('13 条 · 约 10 积分/条')
    expect(Math.round(rows[0]!.share)).toBe(61)
    expect(Math.round(rows[1]!.share)).toBe(39)
  })
  it('按平台分条时「AI 回答采集」在筛选、图例、柱图和明细中各只有一行，合计正确；展开列出各平台，取不到平台的为「其他」', () => {
    const view = usageView()
    const label = 'AI 回答采集'
    expect(typeChips(view).filter((chip) => chip.label === label)).toHaveLength(1)
    const series = usageSeries(view, 'all').series.filter((item) => item.label === label)
    expect(series.map((item) => item.values)).toEqual([[0, 30, 0, 100]])
    const rows = breakdownRows(view).filter((item) => item.label === label)
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ credits: 130, count: 13 })
    expect(rows[0]!.platforms.map((item) => [item.label, item.credits, item.detail])).toEqual([
      ['Kimi', 70, '7 条'],
      ['豆包', 20, '2 条'],
      ['其他', 40, '4 条'],
    ])
    expect(breakdownRows(view)[0]!.platforms).toEqual([])
  })
  it('明细组件：只有带平台的类型可以展开', async () => {
    const rows = breakdownRows(usageView())
    const html = await renderToString(
      createSSRApp({ render: () => h(UsageBreakdown, { rows, total: 330 }) }),
    )
    expect(html.match(/<details/g)).toHaveLength(1)
    expect(html).toContain('aria-label="AI 回答采集按平台"')
    expect(html).toMatch(/其他<\/span>[^]*40 积分 · 4 条/)
  })
  it('其他类型使用兜底文案，无数据返回空', () => {
    const rows = breakdownRows(
      usageView({
        totals: [{ type: 'other', platformKey: null, credits: 5, count: 0 }],
        totalCredits: 5,
      }),
    )
    expect(rows[0]).toMatchObject({ label: '其他', detail: '0 条', perUnit: null, share: 100 })
    expect(breakdownRows(null)).toEqual([])
  })
})

describe('最新消耗与相对时间', () => {
  it('刚刚 / 分钟 / 小时 / 天', () => {
    expect(relativeTime('2026-10-20T03:59:30Z', NOW)).toBe('刚刚')
    expect(relativeTime('2026-10-20T03:45:00Z', NOW)).toBe('15 分钟前')
    expect(relativeTime('2026-10-19T20:00:00Z', NOW)).toBe('8 小时前')
    expect(relativeTime('2026-10-09T04:00:00Z', NOW)).toBe('11 天前')
    expect(relativeTime('2026-10-21T04:00:00Z', NOW)).toBe('刚刚')
  })
  it('最新消耗文案包含负号金额、类型与相对时间', () => {
    expect(latestText(usageView().latest, NOW)).toEqual({
      amount: '-10',
      caption: 'AI 回答采集 · 9 天前',
    })
    expect(latestText(null, NOW)).toBeNull()
  })
})

describe('积分进度与余额偏低', () => {
  it('付费周期：周期发放与已用百分比，重置时刻为 period.endsAt', () => {
    const progress = creditProgress(subscription(plan('starter', 10)))
    expect(progress).toMatchObject({
      used: 530,
      quota: 6400,
      oneTime: false,
      available: 5870,
      resetAt: '2026-11-09T16:00:00Z',
    })
    expect(progress!.caption).toBe('周期发放 6,400 · 已用 8.28%')
  })
  it('免费体验：一次性赠送口径，无重置时刻', () => {
    const trial = subscription(plan('free_trial', 0), { expiresAt: null, period: null })
    const progress = creditProgress(trial)
    expect(progress).toMatchObject({ used: 80, quota: 500, oneTime: true, resetAt: null })
    expect(progress!.caption).toBe('一次性赠送 500 · 已用 16%')
    expect(creditProgress(null)).toBeNull()
  })
  it('可用积分 / 发放额度 < 10% 为余额偏低', () => {
    expect(lowBalance(subscription(plan('starter', 10)))).toBe(false)
    expect(lowBalance(subscription(plan('starter', 10), {}, { availableCredits: 600 }))).toBe(true)
    expect(lowBalance(subscription(plan('starter', 10), {}, { availableCredits: 640 }))).toBe(false)
    const zeroQuota = subscription(
      plan('free_trial', 0),
      { period: null },
      { signupCredits: 0, availableCredits: 0 },
    )
    expect(lowBalance(zeroQuota)).toBe(false)
    expect(lowBalance(null)).toBe(false)
  })
})
