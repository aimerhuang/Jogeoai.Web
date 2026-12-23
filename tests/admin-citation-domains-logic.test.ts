import { describe, expect, it } from 'vitest'
import type { CitationDomainCandidate } from '@/api/adminCitationDomains'
import {
  approveChange,
  CATEGORY_OPTIONS,
  confidenceText,
  defaultSiteType,
  filtersFromQuery,
  filtersToQuery,
  formProblem,
  initialForm,
  isHighConfidence,
  normalizeRuleDomain,
  ruleDomainOptions,
  ruleProblem,
  runSummary,
  siteTypeCompatible,
} from '@/views/Admin/CitationDomains/logic'

const row = (overrides: Partial<CitationDomainCandidate> = {}): CitationDomainCandidate => ({
  domain: 'tbc.yiwugo.com',
  status: 'pending_review',
  citationAnswers: '4',
  firstSeenAt: '2026-12-12T19:00:00Z',
  lastSeenAt: '2026-12-12T19:00:00Z',
  attempts: 1,
  existingRuleDomain: null,
  suggestion: {
    ruleDomain: 'yiwugo.com',
    includeSubdomains: true,
    siteType: 'ecommerce_b2b',
    websiteCategory: 'ecommerce',
    confidence: '0.92',
    reason: '小商品批发平台',
    model: 'gpt-test',
    classifiedAt: '2026-12-12T19:01:00Z',
  },
  evidence: { pageTitle: '义乌购', citedTitles: [] },
  review: null,
  version: 2,
  updatedAt: '2026-12-12T19:01:00Z',
  ...overrides,
})

describe('规则域名（与后端 RuleProblem 一致）', () => {
  it('只接受本域名或覆盖子域的上级域名，拒绝公共后缀与无关域名', () => {
    expect(ruleProblem('tbc.yiwugo.com', 'yiwugo.com', true)).toBe('')
    expect(ruleProblem('tbc.yiwugo.com', 'tbc.yiwugo.com', false)).toBe('')
    expect(ruleProblem('tbc.yiwugo.com', 'yiwugo.com', false)).toBe(
      '规则域名是上级域名时必须覆盖子域。',
    )
    expect(ruleProblem('tbc.yiwugo.com', 'ugo.com', true)).toBe(
      '规则域名必须是该域名本身或它的上级域名。',
    )
    expect(ruleProblem('a.example.com.cn', 'com.cn', true)).toBe('规则域名不能是顶级域或公共后缀。')
    expect(ruleProblem('insize.cn', 'cn', true)).toBe('规则域名不能是顶级域或公共后缀。')
    expect(ruleProblem('insize.cn', 'in size.cn', true)).toBe('规则域名不是有效的主机域名。')
  })

  it('规范化与快捷选项', () => {
    expect(normalizeRuleDomain('  WWW.Yiwugo.com. ')).toBe('yiwugo.com')
    expect(ruleDomainOptions('m.shop.example.com.cn')).toEqual([
      'm.shop.example.com.cn',
      'shop.example.com.cn',
      'example.com.cn',
    ])
  })
})

describe('审核表单', () => {
  it('初始值取建议；命中无类别字典行时规则固定为该行', () => {
    expect(initialForm(row())).toEqual({
      ruleDomain: 'yiwugo.com',
      includeSubdomains: true,
      category: 'ecommerce',
      siteType: 'ecommerce_b2b',
    })
    const fixed = row({ existingRuleDomain: 'yiwugo.com', suggestion: null, status: 'unresolved' })
    expect(initialForm(fixed)).toEqual({
      ruleDomain: 'yiwugo.com',
      includeSubdomains: true,
      category: '',
      siteType: '',
    })
  })

  it('没有类别、粗类不匹配或规则无效时不能提交', () => {
    const candidate = row({ suggestion: null, status: 'unresolved' })
    expect(formProblem(candidate, initialForm(candidate))).toBe('请选择类别。')
    expect(
      formProblem(row(), {
        ruleDomain: 'yiwugo.com',
        includeSubdomains: true,
        category: 'news_media',
        siteType: 'brand_site',
      }),
    ).toContain('站点粗类与类别不匹配')
    expect(
      formProblem(row(), {
        ruleDomain: 'other.com',
        includeSubdomains: true,
        category: 'ecommerce',
        siteType: 'ecommerce_b2b',
      }),
    ).toBe('规则域名必须是该域名本身或它的上级域名。')
    expect(formProblem(row(), initialForm(row()))).toBe('')
  })

  it('只提交与建议不同的字段；无类别字典行只提交类别', () => {
    expect(approveChange(row(), initialForm(row()))).toEqual({})
    expect(
      approveChange(row(), {
        ruleDomain: ' TBC.yiwugo.com ',
        includeSubdomains: false,
        category: 'ecommerce',
        siteType: 'ecommerce_b2b',
      }),
    ).toEqual({ ruleDomain: 'tbc.yiwugo.com', includeSubdomains: false })
    const fixed = row({ existingRuleDomain: 'yiwugo.com', suggestion: null })
    expect(
      approveChange(fixed, {
        ruleDomain: 'x.com',
        includeSubdomains: false,
        category: 'reference',
        siteType: 'media_platform',
      }),
    ).toEqual({ websiteCategory: 'reference' })
  })

  it('类别与站点粗类', () => {
    expect(CATEGORY_OPTIONS).toHaveLength(11)
    expect(CATEGORY_OPTIONS.some((item) => (item.value as string) === 'unclassified')).toBe(false)
    expect(defaultSiteType('corporate')).toBe('brand_site')
    expect(defaultSiteType('video')).toBe('media_platform')
    expect(defaultSiteType('education')).toBe('other')
    expect(siteTypeCompatible('ecommerce_b2b', 'corporate')).toBe(false)
    expect(siteTypeCompatible('other', 'reference')).toBe(true)
  })
})

describe('显示', () => {
  it('置信度与高置信度', () => {
    expect(confidenceText('0.925')).toBe('93%')
    expect(confidenceText(0)).toBe('0%')
    expect(confidenceText(null)).toBe('—')
    expect(isHighConfidence(row())).toBe(true)
    expect(isHighConfidence(row({ status: 'approved' }))).toBe(false)
    expect(isHighConfidence(row({ suggestion: { ...row().suggestion!, confidence: 0.5 } }))).toBe(
      false,
    )
  })

  it('运行摘要区分未运行、运行中、失败、未配置模型与正常完成', () => {
    expect(runSummary(null)).toContain('尚未运行')
    const base = {
      runDate: '2026-12-13',
      startedAt: '2026-12-12T19:00:00Z',
      finishedAt: '2026-12-12T19:05:00Z',
      providerConfigured: true,
      discovered: 12,
      newlyQueued: 5,
      superseded: 0,
      classified: 4,
      failed: 1,
      unresolved: 0,
      errorCode: null,
    }
    expect(runSummary({ ...base, status: 'running' })).toBe('2026-12-13 的识别正在运行。')
    expect(runSummary({ ...base, status: 'failed', errorCode: 'RUN_FAILED' })).toContain(
      '失败（RUN_FAILED）',
    )
    expect(runSummary({ ...base, status: 'completed', providerConfigured: false })).toContain(
      '通用模型未配置',
    )
    expect(runSummary({ ...base, status: 'completed' })).toBe(
      '2026-12-13 已运行：发现 12 个、新入队 5 个、识别 4 个、失败 1 个。',
    )
  })
})

describe('筛选与 URL', () => {
  it('默认待审核；all 表示全部；未知状态回到默认', () => {
    expect(filtersFromQuery({})).toEqual({ status: 'pending_review', q: '' })
    expect(filtersFromQuery({ status: 'all', q: ' qq ' })).toEqual({ status: null, q: 'qq' })
    expect(filtersFromQuery({ status: 'bogus' })).toEqual({ status: 'pending_review', q: '' })
    expect(filtersToQuery({ status: 'pending_review', q: '' })).toEqual({})
    expect(filtersToQuery({ status: null, q: 'qq' })).toEqual({ status: 'all', q: 'qq' })
    expect(filtersToQuery({ status: 'approved', q: '' })).toEqual({ status: 'approved' })
  })
})
