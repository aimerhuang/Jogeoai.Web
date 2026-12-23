import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import type { Article } from '@/api/content'
import type { Schema } from '@/types'
import {
  articleDisplayTitle,
  buildListParams,
  citationCells,
  DEFAULT_FILTERS,
  filtersFromQuery,
  filtersToQuery,
  primaryLinkHost,
  primaryLinkHref,
  rowMenuActions,
  type ArticleFilters,
} from '@/views/Content/logic'

const NOW = Date.parse('2026-11-04T08:00:00Z')

function article(id: string, overrides: Partial<Article> = {}): Article {
  return {
    articleId: id,
    siteId: 'site-1',
    tenantId: 'tenant-1',
    title: `文章 ${id}`,
    sourceKind: 'ai_generated',
    status: 'active',
    stage: 'tracking',
    language: 'zh-CN',
    monitorStatus: 'active',
    currentVersionNo: 1,
    publicationLinkCount: 1,
    tags: [],
    createdBy: 'user-1',
    createdAt: '2026-10-18T00:00:00Z',
    updatedAt: '2026-10-18T00:00:00Z',
    citationSummary: {
      citationCount: null,
      lastObservedAt: null,
      quality: 'NO_ARTICLE_MONITOR_DATA',
      trend: [],
      engines: [],
      firstObservedAt: null,
    },
    primaryLink: null,
    ...overrides,
  }
}
const link = (
  overrides: Partial<Schema<'ArticlePrimaryLinkView'>> = {},
): Schema<'ArticlePrimaryLinkView'> => ({
  linkId: 'link-1',
  url: 'https://www.Ulinktek.com/news/a?utm_source=x',
  publishedAt: '2026-10-20T02:00:00Z',
  ownershipMatch: true,
  ...overrides,
})
const summary = (
  overrides: Partial<Schema<'ArticleCitationSummary'>> = {},
): Schema<'ArticleCitationSummary'> => ({
  citationCount: '8',
  lastObservedAt: '2026-11-03T09:00:00Z',
  quality: 'READY',
  trend: [],
  engines: ['doubao', 'kimi', 'deepseek', 'chatgpt', 'gemini', 'kimi'],
  firstObservedAt: '2026-10-21T09:00:00Z',
  ...overrides,
})
const filters = (overrides: Partial<ArticleFilters> = {}): ArticleFilters => ({
  ...DEFAULT_FILTERS,
  ...overrides,
})

describe('URL 往返', () => {
  it('非默认值完整往返，键为 q / cited / engine / days / ownership / sort / tagId', () => {
    const value = filters({
      q: '降噪',
      cited: 'no',
      engine: 'doubao',
      days: 90,
      ownership: 'external',
      sort: 'first_cited_desc',
      tagId: 'tag-3',
    })
    const query = filtersToQuery(value)
    expect(query).toEqual({
      q: '降噪',
      cited: 'no',
      engine: 'doubao',
      days: '90',
      ownership: 'external',
      sort: 'first_cited_desc',
      tagId: 'tag-3',
    })
    expect(filtersFromQuery(query as Record<string, unknown>)).toEqual(value)
  })
  it('默认值（30 天、引用次数排序、全部）不写入；旧的 created_desc 回退默认', () => {
    expect(filtersToQuery(filters({ days: 30, sort: 'citation_desc' }))).toEqual({})
    expect(filtersFromQuery({ sort: 'created_desc' }).sort).toBe('citation_desc')
  })
  it('未知值与改版前的旧参数回退默认，搜索截断到 200 字，重复参数取第一个', () => {
    const parsed = filtersFromQuery({
      stage: 'tracking',
      source: 'owned',
      range: '30d',
      targetId: 't1',
      mine: '1',
      cited: 'maybe',
      days: '14',
      ownership: 'mine',
      sort: 'updated_desc',
      engine: 'Bad Engine!',
      q: `  ${'字'.repeat(250)}  `,
    })
    expect(parsed).toEqual(filters({ q: '字'.repeat(200) }))
    expect(filtersFromQuery({ cited: ['yes', 'no'], days: ['7', '90'] })).toMatchObject({
      cited: 'yes',
      days: 7,
    })
    expect(filtersFromQuery({ engine: ' DouBao ' }).engine).toBe('doubao')
  })
})

describe('请求参数映射', () => {
  it.each([
    [filters(), {}],
    [filters({ cited: 'yes' }), { cited: true }],
    [filters({ cited: 'no' }), { cited: false }],
    [filters({ engine: 'kimi' }), { citationEngine: 'kimi' }],
    [filters({ days: 7 }), { citationDays: 7 }],
    [filters({ ownership: 'owned' }), { ownership: 'owned' }],
    [filters({ sort: 'last_cited_desc' }), { sort: 'last_cited_desc' }],
  ] as const)('%o', (value, expected) => {
    expect(buildListParams(value)).toEqual({
      status: 'active',
      sourceKind: 'ai_generated',
      sort: 'citation_desc',
      citationDays: 30,
      limit: 20,
      ...expected,
    })
  })
})

describe('外链安全', () => {
  it('http/https 主链接作为标题外链，图标取其主机名', () => {
    const row = article('a', { primaryLink: link() })
    expect(primaryLinkHref(row)).toBe('https://www.ulinktek.com/news/a?utm_source=x')
    expect(primaryLinkHost(row)).toBe('www.ulinktek.com')
  })
  it.each([
    'javascript:alert(document.cookie)',
    ' JavaScript:alert(1)',
    'data:text/html,<script>alert(1)</script>',
    'ftp://example.com/a',
    '//evil.example.com/a',
    'https://user:pass@example.com/a',
  ])('%s → 纯文本标题、文档图标', (url) => {
    const row = article('a', { primaryLink: link({ url }) })
    expect(primaryLinkHref(row)).toBeNull()
    expect(primaryLinkHost(row)).toBe('')
  })
  it('无主链接时标题不可点', () => {
    expect(primaryLinkHref(article('a'))).toBeNull()
  })
})

describe('空值展示规则', () => {
  it('有链接、区间内无引用：0 次，平台与被引日期为 —', () => {
    const cells = citationCells(article('a', { primaryLink: link() }))
    expect(cells).toMatchObject({
      hasLink: true,
      count: '0 次',
      engines: [],
      hiddenEngines: 0,
      firstCited: '—',
      lastCited: '—',
    })
    expect(cells).not.toHaveProperty('publishedDate')
  })
  it('无链接（待发布 / 生成中 / 生成失败）：引用次数、平台均为 —', () => {
    for (const stage of ['pending_publish', 'generating', 'generation_failed'] as const) {
      const cells = citationCells(article('a', { stage, publicationLinkCount: 0 }))
      expect(cells).toEqual({
        hasLink: false,
        count: '—',
        engines: [],
        hiddenEngines: 0,
        firstCited: '—',
        lastCited: '—',
      })
    }
  })
  it('有引用：次数、平台最多 4 个（去重）+N、最早/最近被引为 YYYY-MM-DD', () => {
    const cells = citationCells(article('a', { primaryLink: link(), citationSummary: summary() }))
    expect(cells.count).toBe('8 次')
    expect(cells.engines).toEqual(['doubao', 'kimi', 'deepseek', 'chatgpt'])
    expect(cells.hiddenEngines).toBe(1)
    expect(cells.firstCited).toMatch(/^\d{4}-\d{2}-\d{2}$/)
    expect(cells.lastCited).toMatch(/^\d{4}-\d{2}-\d{2}$/)
  })
  it('旧 API 未返回 engines / firstObservedAt 时按空处理', () => {
    const cells = citationCells(
      article('a', {
        primaryLink: link(),
        citationSummary: summary({ engines: null, firstObservedAt: undefined }),
      }),
    )
    expect(cells.engines).toEqual([])
    expect(cells.firstCited).toBe('—')
  })
})

describe('行「···」菜单', () => {
  const generation = (
    overrides: Partial<Schema<'ArticleGenerationSummary'>> = {},
  ): Schema<'ArticleGenerationSummary'> => ({
    taskId: 't',
    batchId: 'b',
    status: 'pending',
    attemptCount: 0,
    errorCode: null,
    errorMessage: null,
    queuedAt: '2026-11-04T07:00:00Z',
    updatedAt: '2026-11-04T07:00:00Z',
    reservationStatus: 'held',
    ...overrides,
  })
  const prompt = { promptId: 'p1', content: '问题', locale: 'zh-CN', groupId: null }
  // 完整矩阵见 tests/content-row-actions.test.ts；这里只保留重新生成 / 取消排队的规则。
  it('失败行（有关联提问）可重新生成；排队超时可取消；viewer 没有这两项', () => {
    const failed = article('f', {
      stage: 'generation_failed',
      currentVersionNo: 0,
      prompt,
      generation: generation({ status: 'failed' }),
    })
    expect(rowMenuActions(failed, { canWrite: true, now: NOW })).toContain('regenerate')
    expect(rowMenuActions({ ...failed, prompt: null }, { canWrite: true, now: NOW })).not.toContain(
      'regenerate',
    )
    const queued = article('q', {
      stage: 'generating',
      currentVersionNo: 0,
      generation: generation(),
    })
    expect(rowMenuActions(queued, { canWrite: true, now: NOW })).toEqual(['cancel'])
    expect(
      rowMenuActions(queued, { canWrite: true, now: Date.parse('2026-11-04T07:10:00Z') }),
    ).toEqual([])
    expect(rowMenuActions(failed, { canWrite: false, now: NOW })).toEqual([])
    expect(rowMenuActions(article('t'), { canWrite: true, now: NOW })).not.toContain('regenerate')
  })
})

describe('组件约束', () => {
  const read = (path: string) =>
    readFileSync(new URL(`../src/views/Content/components/${path}`, import.meta.url), 'utf8')
  it('标题：有正文进详情页，否则外链；外链只用校验后的地址、新标签页打开且 noopener noreferrer；不显示网址文字', () => {
    const row = read('CitationTableRow.vue')
    expect(row).toMatch(/<RouterLink\s+v-if="detailTo"\s+:to="detailTo"/)
    expect(row).toMatch(
      /<a\s+v-else-if="href"\s+:href="href"\s+target="_blank"\s+rel="noopener noreferrer"/,
    )
    expect(row).toMatch(
      /<a\s+v-if="detailTo && href"\s+:href="href"\s+target="_blank"\s+rel="noopener noreferrer"/,
    )
    expect(row).toContain('primaryLinkHref(props.article)')
    // 不渲染原始 url / 主机名文字，也不进入详情页
    expect(row).not.toMatch(/\{\{[^}]*\b(url|href|host)\b[^}]*\}\}/)
    expect(row).not.toMatch(/primaryLink\??\.url/)
    // 悬停提示与无障碍名称也不带网址
    expect(row).not.toMatch(/:(title|aria-label)="[^"]*\b(url|href|host)\b/)
  })
  it('站点图标经共享 SiteIcon（主链接主机名），无链接用文档图标；无复选框', () => {
    const row = read('CitationTableRow.vue')
    expect(row).toContain("import SiteIcon from '@/components/common/SiteIcon.vue'")
    expect(row).toMatch(/<SiteIcon\s+v-if="host"\s+:domain="host"/)
    expect(row).toContain('<FileText')
    expect(row).not.toMatch(/checkbox/i)
    expect(read('CitationTable.vue')).not.toMatch(/checkbox/i)
  })
  it('无「发布日期」「最早被引」列；操作列固定在右侧；数字列 tabular-nums', () => {
    const table = read('CitationTable.vue')
    expect(table).not.toContain('发布日期')
    expect(table).not.toContain('first_cited_desc')
    expect(table).toMatch(/key: 'actions',[^}]*sticky right-0/)
    const row = read('CitationTableRow.vue')
    expect(row).not.toContain('publishedDate')
    expect(row).not.toContain('firstCited')
    expect(row).toMatch(/<!-- 操作[^>]*-->\s+<TableCell\s+class="sticky right-0 bg-card/)
  })
  it('未读到页面标题：显示校验后的网页地址；其余文章显示标题', () => {
    const url = 'https://szulink.com.cn/zh/resources'
    expect(
      articleDisplayTitle(
        article('a', { sourceKind: 'citation_discovered', title: url, primaryLink: link({ url }) }),
      ),
    ).toBe(url)
    expect(
      articleDisplayTitle(
        article('a', {
          sourceKind: 'citation_discovered',
          title: 'https://example.com/raw',
          primaryLink: link({ url: 'javascript:alert(1)' }),
        }),
      ),
    ).toBe('https://example.com/raw')
    expect(articleDisplayTitle(article('a', { title: '标题' }))).toBe('标题')
    expect(articleDisplayTitle(article('a', { title: '' }))).toBe('未命名文章')
  })
  it('筛选行：分段 + 模型 / 统计区间 / 域名归属 + 搜索，无「仅看我的」', () => {
    const bar = read('CitationFilterBar.vue')
    for (const text of ['<ModelSelect', 'title="统计区间"', 'title="域名归属"', '搜索文章标题'])
      expect(bar).toContain(text)
    expect(bar).not.toContain('仅看我的')
  })
})
