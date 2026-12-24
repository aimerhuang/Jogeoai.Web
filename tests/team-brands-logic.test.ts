import { createSSRApp, h } from 'vue'
import { renderToString } from 'vue/server-renderer'
import { describe, expect, it } from 'vitest'
import type { SiteTargets } from '@/api/collection'
import type { Brand, Schema } from '@/types'
import MonitoringSection from '@/views/Team/Brands/components/MonitoringSection.vue'
import {
  brandInitial,
  brandLimit,
  competitorLimit,
  enabledPlatforms,
  filterBrands,
  localeLabel,
  normalizeDomain,
  parseAliases,
  patchHasChanges,
  REANALYSIS_NOTICE,
  subjectConfigChanged,
  toCompetitorWrite,
  toForm,
  toPatch,
  validateCompetitor,
  validateForm,
  websiteUrl,
  type EnabledPlatform,
} from '@/views/Team/Brands/logic'

type PlanUsage = Schema<'PlanUsageView'>

const brand = (overrides: Partial<Brand> = {}): Brand => ({
  siteId: 'site-a',
  name: '优联科技',
  aliases: ['ulinktek'],
  primaryDomain: 'szulink.com.cn',
  additionalDomains: [],
  defaultLocale: 'zh-CN',
  defaultCountry: 'CN',
  timeZone: 'Asia/Shanghai',
  includeSubdomains: true,
  reportTitle: null,
  remark: '优联',
  description: '专注管道内窥镜',
  status: 'active',
  subjectConfigVersion: 7,
  targetConfigVersion: 2,
  createdAt: '2026-10-01T00:00:00Z',
  updatedAt: '2026-10-02T00:00:00Z',
  ...overrides,
})

const usage = (overrides: Partial<PlanUsage> = {}): PlanUsage => ({
  brands: { current: 1, limit: 1 },
  members: { current: 2, limit: 3 },
  prompts: { current: 7, limit: 20 },
  competitors: [{ siteId: 'site-a', brandName: '优联科技', current: 2, limit: 2 }],
  signupCredits: 500,
  signupUsed: 0,
  availableCredits: 500,
  reservedCredits: 0,
  ...overrides,
})

describe('品牌信息表单 ↔ BrandPatch', () => {
  it('toForm 把别名拼成逗号串、空备注 / 描述转空串', () => {
    const form = toForm(brand({ aliases: ['a', 'b'], remark: null, description: undefined }))
    expect(form.aliases).toBe('a, b')
    expect(form.remark).toBe('')
    expect(form.description).toBe('')
    expect(form.includeSubdomains).toBe(true)
    expect(form.defaultLocale).toBe('zh-CN')
  })

  it('未改动时只带 expectedVersion', () => {
    const source = brand()
    const patch = toPatch(toForm(source), source)
    expect(patch).toEqual({ expectedVersion: 7 })
    expect(patchHasChanges(patch)).toBe(false)
  })

  it('别名按逗号 / 换行解析去重，域名去协议与路径并小写', () => {
    expect(parseAliases('a, b，c\n d；a、e')).toEqual(['a', 'b', 'c', 'd', 'e'])
    expect(normalizeDomain('HTTPS://www.Example.com/path?x=1#h')).toBe('www.example.com')
    expect(normalizeDomain('example.com:8443/')).toBe('example.com')
    expect(normalizeDomain('  ')).toBe('')
    const source = brand()
    const patch = toPatch(
      {
        ...toForm(source),
        aliases: 'ulinktek\n优联',
        primaryDomain: 'https://www.szulink.com.cn/about',
      },
      source,
    )
    expect(patch.aliases).toEqual(['ulinktek', '优联'])
    expect(patch.primaryDomain).toBe('www.szulink.com.cn')
    expect(patch.expectedVersion).toBe(7)
    expect(patch.name).toBeUndefined()
  })

  it('清空备注 / 描述时发送空串，名称与语言、开关按改动带入', () => {
    const source = brand()
    const patch = toPatch(
      {
        ...toForm(source),
        name: '  优联  ',
        remark: '',
        description: '   ',
        defaultLocale: 'en-US',
        includeSubdomains: false,
      },
      source,
    )
    expect(patch).toEqual({
      expectedVersion: 7,
      name: '优联',
      remark: '',
      description: '',
      defaultLocale: 'en-US',
      includeSubdomains: false,
    })
    expect(patchHasChanges(patch)).toBe(true)
  })

  it('validateForm：名称与官网必填、长度上限、语言枚举', () => {
    const form = toForm(brand())
    expect(validateForm(form)).toEqual({})
    expect(validateForm({ ...form, name: ' ', primaryDomain: 'http://' })).toEqual({
      name: '请输入品牌名称',
      primaryDomain: '官网域名格式不正确',
    })
    expect(validateForm({ ...form, primaryDomain: 'not a domain' }).primaryDomain).toBe(
      '官网域名格式不正确',
    )
    expect(validateForm({ ...form, name: 'x'.repeat(201) }).name).toContain('200')
    expect(validateForm({ ...form, remark: '备'.repeat(201) }).remark).toContain('200')
    expect(validateForm({ ...form, description: 'd'.repeat(2001) }).description).toContain('2000')
    expect(validateForm({ ...form, defaultLocale: 'fr-FR' }).defaultLocale).toBe('请选择品牌语言')
  })

  it('localeLabel 带国旗，未知语言原样显示', () => {
    expect(localeLabel('zh-CN')).toEqual({ label: '简体中文', flag: '🇨🇳' })
    expect(localeLabel('en-US')).toEqual({ label: 'English', flag: '🇺🇸' })
    expect(localeLabel('ja-JP')).toEqual({ label: 'ja-JP', flag: '' })
    expect(localeLabel(null)).toEqual({ label: '—', flag: '' })
  })

  it('websiteUrl 与 brandInitial', () => {
    expect(websiteUrl('https://szulink.com.cn/x')).toBe('https://szulink.com.cn/')
    expect(websiteUrl('')).toBe('')
    expect(brandInitial('优联科技')).toBe('优')
    expect(brandInitial('ulink')).toBe('U')
    expect(brandInitial('')).toBe('品')
  })
})

describe('限额', () => {
  it('brandLimit：达到上限 reached，null 上限视为不限', () => {
    expect(brandLimit(usage())).toEqual({ current: 1, limit: 1, reached: true })
    expect(brandLimit(usage({ brands: { current: 1, limit: '5' } }))).toEqual({
      current: 1,
      limit: 5,
      reached: false,
    })
    expect(brandLimit(usage({ brands: { current: 3, limit: null } }))).toEqual({
      current: 3,
      limit: null,
      reached: false,
    })
    expect(brandLimit(null)).toEqual({ current: 0, limit: null, reached: false })
  })

  it('competitorLimit：按品牌取用量，本地 current 优先；不在列表时不限', () => {
    expect(competitorLimit(usage(), 'site-a')).toEqual({ current: 2, limit: 2, reached: true })
    expect(competitorLimit(usage(), 'site-a', 1)).toEqual({ current: 1, limit: 2, reached: false })
    expect(competitorLimit(usage(), 'site-b')).toEqual({ current: 0, limit: null, reached: false })
    expect(competitorLimit(undefined, 'site-a', 3)).toEqual({
      current: 3,
      limit: null,
      reached: false,
    })
  })
})

describe('竞品表单', () => {
  it('名称必填、域名规范化、别名解析', () => {
    expect(validateCompetitor({ name: '', aliases: '', domains: '' }).name).toBe('请输入竞品名称')
    expect(
      validateCompetitor({ name: '施罗德', aliases: '', domains: 'ok.com, http://' }).domains,
    ).toBe('域名格式不正确')
    expect(
      toCompetitorWrite(
        {
          name: ' 施罗德工业 ',
          aliases: '施罗德，Schroeder',
          domains: 'https://Schroeder.cn/x, schroeder.cn',
        },
        7,
      ),
    ).toEqual({
      name: '施罗德工业',
      aliases: ['施罗德', 'Schroeder'],
      domains: ['schroeder.cn'],
      expectedVersion: 7,
    })
  })
})

describe('已启用平台', () => {
  const site = (platformKey: string, enabled: boolean, available = true) => ({
    platformKey,
    displayName: platformKey,
    group: 'domestic' as const,
    available,
    unavailableMessage: null,
    creditsPerAnswer: 10,
    enabled,
    frequency: 'daily' as const,
    frequencyAnchor: null,
    checksPerPrompt: 1,
  })
  const targets: SiteTargets = {
    configVersion: 1,
    followsTeamDefault: false,
    platforms: [site('doubao', true), site('kimi', false), site('ernie', true, false)],
  }
  const render = (platforms: EnabledPlatform[]) => {
    const app = createSSRApp({
      render: () =>
        h(MonitoringSection, {
          siteId: 'site-a',
          brandName: '优联科技',
          followsTeamDefault: false,
          platforms,
          dailyLimit: 1,
          loading: false,
          error: '',
          canEdit: true,
        }),
    })
    app.component('RouterLink', (_props: unknown, { slots }) => h('a', slots.default?.()))
    return renderToString(app)
  }

  it('只列已启用的平台，每个一项，暂不可用的保留并标记', () => {
    expect(enabledPlatforms(targets)).toEqual([
      { platformKey: 'doubao', label: '豆包', available: true },
      { platformKey: 'ernie', label: '文心一言', available: false },
    ])
    expect(enabledPlatforms(undefined)).toEqual([])
  })

  it('有已启用平台时不显示「尚未启用任何监控引擎」；全部可用时没有不可用提示', async () => {
    const html = await render(enabledPlatforms(targets).slice(0, 1))
    expect(html).not.toContain('尚未启用任何监控引擎')
    expect(html).not.toContain('暂不可用')
    expect(html).not.toMatch(/手机 App|网页|渠道/)
  })

  it('不可用的平台置灰并汇总条数；没有已启用平台时才显示空提示', async () => {
    const html = await render(enabledPlatforms(targets))
    expect(html).toContain('title="文心一言（暂不可用）"')
    expect(html).toContain('1 个平台暂不可用，恢复后自动采集')
    expect(html).not.toContain('尚未启用任何监控引擎')
    expect(await render([])).toContain('尚未启用任何监控引擎')
  })
})

describe('品牌列表', () => {
  const list = [
    brand({ siteId: 'a', name: '优联科技', primaryDomain: 'szulink.com.cn' }),
    brand({ siteId: 'b', name: 'Acme', primaryDomain: 'acme.io' }),
  ]
  it('filterBrands 按名称 / 官网不区分大小写过滤，空查询返回全部', () => {
    expect(filterBrands(list, '').map((b) => b.siteId)).toEqual(['a', 'b'])
    expect(filterBrands(list, ' ACME ').map((b) => b.siteId)).toEqual(['b'])
    expect(filterBrands(list, 'szulink').map((b) => b.siteId)).toEqual(['a'])
    expect(filterBrands(list, '无')).toEqual([])
  })
})

describe('识别配置变化提示', () => {
  it('版本变大才提示自动重新分析，接受字符串数值', () => {
    expect(subjectConfigChanged(4, 5)).toBe(true)
    expect(subjectConfigChanged('4', '5')).toBe(true)
    expect(subjectConfigChanged(5, 5)).toBe(false)
    expect(subjectConfigChanged(undefined, 5)).toBe(false)
    expect(REANALYSIS_NOTICE).toContain('自动重新分析')
  })
})
