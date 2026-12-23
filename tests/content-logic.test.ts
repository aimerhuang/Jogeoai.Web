import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import type { Article, ArticleStage } from '@/api/content'
import type { Schema } from '@/types'
import { safeHttpUrl } from '@/utils/answer'
import { ApiError } from '@/utils/request'
import {
  buildListParams,
  citationCount,
  citedCountsKey,
  citedCountsOf,
  creditsReleased,
  DEFAULT_FILTERS,
  dropBrandScopedIds,
  engineOptions,
  failureReason,
  filtersToQuery,
  hasBaseFilters,
  hasLegacyRows,
  importErrorText,
  importStatusMeta,
  importTitleError,
  isImportable,
  mergeArticles,
  needsManualTitle,
  needsPolling,
  normalizeEngine,
  normalizeSearch,
  parseImportUrls,
  sameQuery,
  toCount,
  toggleSort,
  type ArticleFilters,
} from '@/views/Content/logic'
import {
  articleStage,
  canManageTags,
  canWriteContent,
  creatorLabel,
  discoveryLabel,
  fallbackStage,
  isPlaceholderTitle,
  isQueuedTooLong,
  sourceLabel,
  tagNameError,
} from '@/views/Content/shared'
import { billingStatusMeta } from '@/views/Content/logic'

function article(id: string, overrides: Partial<Article> = {}): Article {
  return {
    articleId: id,
    siteId: 'site-1',
    tenantId: 'tenant-1',
    title: `文章 ${id}`,
    sourceKind: 'ai_generated',
    status: 'active',
    stage: 'pending_publish',
    language: 'zh-CN',
    monitorStatus: 'inactive',
    currentVersionNo: 1,
    publicationLinkCount: 0,
    tags: [],
    createdBy: '11111111-2222-3333-4444-555555555555',
    createdAt: '2026-10-18T00:00:00Z',
    updatedAt: '2026-10-18T00:00:00Z',
    citationSummary: { citationCount: null, lastObservedAt: null, quality: 'NO_SAMPLE', trend: [] },
    ...overrides,
  }
}
const generation = (
  overrides: Partial<Schema<'ArticleGenerationSummary'>> = {},
): Schema<'ArticleGenerationSummary'> => ({
  taskId: 't1',
  batchId: 'b1',
  status: 'pending',
  attemptCount: 0,
  errorCode: null,
  errorMessage: null,
  queuedAt: '2026-10-18T00:00:00Z',
  updatedAt: '2026-10-18T00:00:00Z',
  reservationStatus: 'held',
  ...overrides,
})
const filters = (overrides: Partial<ArticleFilters> = {}): ArticleFilters => ({
  ...DEFAULT_FILTERS,
  ...overrides,
})

describe('筛选 → 请求参数', () => {
  it('默认筛选：status=active、只看平台生成、引用次数倒序、统计区间 30 天', () => {
    expect(buildListParams(filters())).toEqual({
      status: 'active',
      sourceKind: 'ai_generated',
      sort: 'citation_desc',
      citationDays: 30,
      limit: 20,
    })
  })
  it('组合筛选映射为 cited / citationEngine / citationDays / ownership / tagId，始终 status=active', () => {
    const params = buildListParams(
      filters({
        q: '耳机',
        cited: 'yes',
        engine: 'doubao',
        days: 7,
        ownership: 'external',
        sort: 'last_cited_desc',
        tagId: 'tag-1',
      }),
      { cursor: 'c2', limit: 50 },
    )
    expect(params).toEqual({
      status: 'active',
      sourceKind: 'ai_generated',
      sort: 'last_cited_desc',
      citationDays: 7,
      limit: 50,
      q: '耳机',
      cited: true,
      citationEngine: 'doubao',
      ownership: 'external',
      tagId: 'tag-1',
      cursor: 'c2',
    })
    expect(buildListParams(filters({ cited: 'no' })).cited).toBe(false)
    for (const key of [
      'stage',
      'ownedOnly',
      'onlyMine',
      'targetId',
      'from',
      'language',
    ])
      expect(params).not.toHaveProperty(key)
  })
})

describe('筛选 ↔ URL', () => {
  it('默认值不写入 URL', () => {
    expect(filtersToQuery(filters())).toEqual({})
  })
  it('换品牌丢弃 engine / tagId，保留其他筛选', () => {
    const value = filters({ q: 'x', engine: 'kimi', tagId: 'g', days: 90, cited: 'no' })
    expect(dropBrandScopedIds(value)).toEqual(filters({ q: 'x', days: 90, cited: 'no' }))
  })
  it('sameQuery 比较序列化结果', () => {
    expect(sameQuery({ q: 'a' }, { q: 'a' })).toBe(true)
    expect(sameQuery({ q: 'a' }, { q: 'b' })).toBe(false)
  })
  it('只有会减少行数的筛选算基础筛选（引用平台、统计区间、排序不删行）', () => {
    expect(hasBaseFilters(filters({ engine: 'kimi', days: 7, sort: 'citation_desc' }))).toBe(false)
    expect(hasBaseFilters(filters({ cited: 'no' }))).toBe(true)
    expect(hasBaseFilters(filters({ ownership: 'owned' }))).toBe(true)
    expect(hasBaseFilters(filters({ tagId: 'g' }))).toBe(true)
    expect(hasBaseFilters(filters({ q: 'x' }))).toBe(true)
  })
  it('引擎键去空白转小写，非法形态视为全部平台', () => {
    expect(normalizeEngine('  DouBao ')).toBe('doubao')
    expect(normalizeEngine('google-ai-overview')).toBe('google-ai-overview')
    expect(normalizeEngine('<script>')).toBe('')
    expect(normalizeEngine('x'.repeat(65))).toBe('')
    expect(normalizeSearch(42)).toBe('')
  })
  it('表头排序：点击切到该列倒序，再点回到默认', () => {
    expect(toggleSort('citation_desc', 'first_cited_desc')).toBe('first_cited_desc')
    expect(toggleSort('last_cited_desc', 'last_cited_desc')).toBe('citation_desc')
    expect(toggleSort('citation_desc', 'citation_desc')).toBe('citation_desc')
  })
})

describe('被引计数', () => {
  it('int64 字符串可解析，缺失键按 0；旧 API 没有 citedCounts 时不显示数字', () => {
    expect(citedCountsOf({ citedCounts: { all: '13', cited: 5, uncited: '8' } })).toEqual({
      all: 13,
      cited: 5,
      uncited: 8,
    })
    expect(citedCountsOf({})).toBeNull()
    expect(citedCountsOf({ citedCounts: null })).toBeNull()
  })
  it('计数口径忽略是否被引用与排序', () => {
    const base = filters({ engine: 'kimi' })
    expect(citedCountsKey({ ...base, cited: 'yes', sort: 'citation_desc' })).toBe(
      citedCountsKey(base),
    )
    expect(citedCountsKey({ ...base, days: 7 })).not.toBe(citedCountsKey(base))
    expect(citedCountsKey({ ...base, ownership: 'owned' })).not.toBe(citedCountsKey(base))
  })
  it('toCount 区分缺失与 0', () => {
    expect(toCount(null)).toBeNull()
    expect(toCount(undefined)).toBeNull()
    expect(toCount('')).toBeNull()
    expect(toCount('x')).toBeNull()
    expect(toCount(0)).toBe(0)
    expect(toCount('12')).toBe(12)
  })
})

describe('轮询合并', () => {
  it('按 articleId 原位替换，不增删、不改顺序', () => {
    const current = [article('a'), article('b', { stage: 'generating' }), article('c')]
    const fresh = [article('b', { stage: 'pending_publish', title: '新标题' }), article('z')]
    const merged = mergeArticles(current, fresh)
    expect(merged.map((item) => item.articleId)).toEqual(['a', 'b', 'c'])
    expect(merged[1]).toMatchObject({ stage: 'pending_publish', title: '新标题' })
    expect(merged[0]).toBe(current[0])
    expect(mergeArticles(current, [])).toEqual(current)
  })
  it('仅当存在生成中行且页面可见时需要轮询', () => {
    const generatingRows = [article('a'), article('b', { stage: 'generating' })]
    expect(needsPolling(generatingRows, true)).toBe(true)
    expect(needsPolling(generatingRows, false)).toBe(false)
    expect(needsPolling([article('a')], true)).toBe(false)
    expect(needsPolling([], true)).toBe(false)
  })
  it('缺少 stage 的行标记为旧 API', () => {
    expect(hasLegacyRows([article('a')])).toBe(false)
    expect(hasLegacyRows([article('a', { stage: undefined })])).toBe(true)
  })
})

describe('行展示', () => {
  it('创建人：本人显示「我」，其他人显示 ID 前 8 位', () => {
    const id = '11111111-2222-3333-4444-555555555555'
    expect(creatorLabel(id, id)).toBe('我')
    expect(creatorLabel('abcdef12-3456-7890-abcd-ef1234567890', id)).toBe('abcdef12')
    expect(creatorLabel(null)).toBe('—')
  })
  it('引用次数 null 表示暂无样本，0 照常为 0', () => {
    expect(citationCount(article('a'))).toBeNull()
    expect(
      citationCount(
        article('a', {
          citationSummary: { citationCount: 0, lastObservedAt: null, quality: 'OK', trend: [] },
        }),
      ),
    ).toBe(0)
    expect(
      citationCount(
        article('a', {
          citationSummary: { citationCount: '7', lastObservedAt: null, quality: 'OK', trend: [] },
        }),
      ),
    ).toBe(7)
  })
  it('失败原因与积分释放', () => {
    const failed = article('a', {
      stage: 'generation_failed',
      generation: generation({
        status: 'failed',
        errorMessage: 'Provider 超时',
        reservationStatus: 'released',
      }),
    })
    expect(failureReason(failed)).toBe('Provider 超时')
    expect(creditsReleased(failed)).toBe(true)
    expect(failureReason(article('b', { generation: generation({ status: 'cancelled' }) }))).toBe(
      '生成已取消',
    )
    expect(creditsReleased(article('c', { generation: generation() }))).toBe(false)
    expect(failureReason(article('d'))).toBe('生成失败')
  })
  it('引用平台选项：品牌已启用采集目标的引擎去重，显示模型名；停用或未添加的目标不出现', () => {
    const target = (
      targetId: string | null,
      engine: string,
      enabled = true,
    ): Schema<'CollectionTargetView'> => ({
      targetId,
      engine,
      locale: 'zh-CN',
      displayName: engine,
      answerCapability: '',
      availability: '',
      captureMode: '',
      citationCapability: '',
      country: 'CN',
      enabled,
      evidenceClass: '',
      provider: '',
      searchQueryCapability: '',
    })
    expect(
      engineOptions([
        target('t1', 'doubao'),
        target(null, 'kimi'),
        target('t2', 'deepseek'),
        target('t3', 'DeepSeek'),
        target('t4', 'copilot', false),
      ]),
    ).toEqual([
      { value: 'doubao', label: '豆包' },
      { value: 'deepseek', label: 'DeepSeek' },
    ])
    expect(engineOptions(undefined)).toEqual([])
    // URL 中的引擎已不在启用目标里：补一项，仍可显示为已筛选
    expect(engineOptions([target('t1', 'doubao')], 'kimi').map((item) => item.value)).toEqual([
      'doubao',
      'kimi',
    ])
  })
})

describe('导入已发布文章', () => {
  const isSafe = (value: string) => safeHttpUrl(value) !== null
  it('一行一个链接，去空行与重复，校验 http/https 与数量上限', () => {
    expect(parseImportUrls('\n https://a.com/1 \nhttps://a.com/1\n\nhttp://b.com', isSafe)).toEqual(
      {
        urls: ['https://a.com/1', 'http://b.com'],
        invalid: [],
        error: '',
      },
    )
    expect(parseImportUrls('   ', isSafe).error).toBe('请输入至少 1 个链接')
    const invalid = parseImportUrls('ftp://x.com\nhttps://ok.com\njavascript:alert(1)', isSafe)
    expect(invalid.invalid).toEqual(['ftp://x.com', 'javascript:alert(1)'])
    expect(invalid.error).toContain('不是有效的 http/https 地址')
    const many = Array.from({ length: 21 }, (_, i) => `https://a.com/${i}`).join('\n')
    expect(parseImportUrls(many, isSafe).error).toBe('一次最多导入 20 个链接')
  })
  const item = (
    overrides: Partial<Schema<'ArticleImportPreviewItem'>> = {},
  ): Schema<'ArticleImportPreviewItem'> => ({
    urlOriginal: 'https://a.com/1',
    urlNormalized: 'https://a.com/1',
    urlHash: 'a'.repeat(64),
    title: '标题',
    bodyMarkdown: null,
    readStatus: 'ready',
    errorCode: null,
    errorMessage: null,
    duplicate: false,
    existingArticleId: null,
    ...overrides,
  })
  it('可导入条目与手动标题要求', () => {
    expect(isImportable(item())).toBe(true)
    expect(isImportable(item({ duplicate: true }))).toBe(false)
    expect(
      isImportable(item({ urlNormalized: null, urlHash: null, readStatus: 'unreadable' })),
    ).toBe(false)
    expect(needsManualTitle(item())).toBe(false)
    expect(needsManualTitle(item({ readStatus: 'blocked', title: null }))).toBe(true)
    expect(needsManualTitle(item({ readStatus: 'unreadable', title: '  ' }))).toBe(true)
    expect(needsManualTitle(item({ readStatus: 'unreadable', title: '已有标题' }))).toBe(false)
    expect(importTitleError('')).toBe('请填写标题')
    expect(importTitleError('x'.repeat(201))).toContain('200')
    expect(importTitleError('正常标题')).toBe('')
  })
  it('读取状态中文文案', () => {
    expect(importStatusMeta('ready').label).toBe('可读取')
    expect(importStatusMeta('blocked').label).toBe('网站拒绝读取')
    expect(importStatusMeta('unreadable').label).toBe('无法读取正文')
    expect(importStatusMeta('failed').label).toBe('读取失败')
    expect(importStatusMeta('weird').label).toBe('weird')
  })
  it('错误码映射', () => {
    const error = (code: string, status = 409) => new ApiError('raw', status, code)
    expect(importErrorText(error('ARTICLE_PREVIEW_EXPIRED'))).toMatchObject({ action: 'repreview' })
    expect(importErrorText(error('IMPORT_TITLE_REQUIRED', 422)).message).toContain('手动填写标题')
    expect(importErrorText(error('IMPORT_LIMIT', 400)).message).toContain('20')
    expect(importErrorText(error('IDEMPOTENCY_CONFLICT'))).toMatchObject({ action: 'repreview' })
    expect(importErrorText(error('OTHER', 500))).toEqual({ message: 'raw', action: 'none' })
  })
})

describe('shared 规则', () => {
  it('排队超过 15 分钟仍未开始判定为超时', () => {
    const queued = article('a', {
      stage: 'generating',
      generation: generation({ queuedAt: '2026-10-18T00:00:00Z' }),
    })
    expect(isQueuedTooLong(queued, Date.parse('2026-10-18T00:14:59Z'))).toBe(false)
    expect(isQueuedTooLong(queued, Date.parse('2026-10-18T00:15:01Z'))).toBe(true)
    const running = article('b', { generation: generation({ status: 'running' }) })
    expect(isQueuedTooLong(running, Date.parse('2026-10-18T05:00:00Z'))).toBe(false)
  })
  it('旧 API 无 stage 时估算阶段并标记 legacy', () => {
    expect(articleStage(article('a', { stage: 'tracking' }))).toEqual({
      stage: 'tracking',
      legacy: false,
    })
    const legacy = article('b', {
      stage: undefined,
      publicationLinkCount: 2,
      monitorStatus: 'active',
    })
    expect(articleStage(legacy)).toEqual({ stage: 'tracking', legacy: true })
    expect(fallbackStage({ ...legacy, monitorStatus: 'paused' })).toBe('publishing')
    expect(fallbackStage({ ...legacy, status: 'archived' })).toBe('archived' satisfies ArticleStage)
  })
  it('来源徽标与权限', () => {
    expect(sourceLabel({ sourceKind: 'ai_generated', ownedPublication: false })).toBe('平台生成')
    expect(sourceLabel({ sourceKind: 'published_import', ownedPublication: true })).toBe('官网文章')
    expect(sourceLabel({ sourceKind: 'citation_discovered', ownedPublication: true })).toBe(
      'AI 引用发现',
    )
    expect(canWriteContent('viewer')).toBe(false)
    expect(canWriteContent('member')).toBe(true)
    expect(canManageTags('member')).toBe(false)
    expect(canManageTags('admin')).toBe(true)
  })
  it('标签名 1–30 字', () => {
    expect(tagNameError(' ')).toBe('请输入标签名称')
    expect(tagNameError('x'.repeat(31))).toContain('30')
    expect(tagNameError('测评')).toBe('')
  })
})

describe('页面约束', () => {
  const read = (path: string) =>
    readFileSync(new URL(`../src/views/Content/${path}`, import.meta.url), 'utf8')
  it('域名排行只经共享 SiteIcon 显示站点图标，不直连 favicon 或第三方图片', () => {
    for (const file of ['components/DomainRankingCard.vue', 'components/ListDomainRow.vue']) {
      const source = read(file)
      expect(source).not.toMatch(/favicon/i)
      expect(source).not.toMatch(/<img/i)
      expect(source).not.toMatch(/https?:\/\//)
    }
    const row = read('components/ListDomainRow.vue')
    expect(row).toContain("import SiteIcon from '@/components/common/SiteIcon.vue'")
    expect(row).toMatch(/<SiteIcon\s+:domain="row\.domain"/)
  })
  it('「+ 文章」直接进入文章创作页，不再弹出新建文章选择框', () => {
    const source = read('index.vue')
    expect(source).not.toContain('NewArticleDialog')
    expect(source).toMatch(/@click="openStudio\(\)"[\s\S]*?文章/)
    // 导入链接改到「信源管理」：本页不再有导入入口。
    expect(source).not.toContain('ImportPublishedDialog')
    expect(source).not.toContain('导入链接')
    expect(source).toContain('还没有平台生成的文章')
    expect(source).not.toContain('MonitoringBillingCard')
  })
  it('列表页不再有页签、顶部筛选条、仅看我的；详情页只经「编辑正文」进入', () => {
    const source = read('index.vue')
    for (const text of ['ArticleTabs', 'ArticleFilterBar', 'ArticleRow', '仅看我的'])
      expect(source).not.toContain(text)
    expect(source).toContain('CitationFilterBar')
    expect(source).toContain('CitationTable')
    // 唯一的 ContentDetail 在 openEditor（菜单「编辑正文」）中，不是链接。
    expect(source.match(/ContentDetail/g)).toHaveLength(1)
    expect(source).toMatch(
      /function openEditor\(article: Article\) \{\n\s+void router\.push\(\{ name: 'ContentDetail'/,
    )
    expect(source).not.toContain('RouterLink')
  })
})

describe('AI 引用发现与追踪计费（027）', () => {
  it('发现说明：由模型回答引用发现 · 日期；非发现文章为空串', () => {
    const found = article('a', {
      sourceKind: 'citation_discovered',
      discovery: {
        checkId: 'chk-1',
        discoveredAt: '2026-10-19T08:00:00Z',
        provider: 'cloro',
        engine: 'chatgpt',
      },
    })
    expect(
      discoveryLabel(
        found,
        () => '2026-10-19',
        (engine) => `模型(${engine})`,
      ),
    ).toBe('由 模型(chatgpt) 回答引用发现 · 2026-10-19')
    expect(
      discoveryLabel(
        article('b'),
        () => 'x',
        () => 'y',
      ),
    ).toBe('')
  })
  it('占位标题：发现文章标题仍是链接时提示可修改', () => {
    expect(
      isPlaceholderTitle(
        article('a', { sourceKind: 'citation_discovered', title: 'https://ulinktek.com/x' }),
      ),
    ).toBe(true)
    expect(
      isPlaceholderTitle(article('a', { sourceKind: 'citation_discovered', title: '标题' })),
    ).toBe(false)
    expect(
      isPlaceholderTitle(article('a', { sourceKind: 'published_import', title: 'https://x' })),
    ).toBe(false)
  })
  it('今日轮次状态文案：none / held / captured / skipped，未知值回退 none', () => {
    expect(billingStatusMeta('held').label).toBe('今日已预占')
    expect(billingStatusMeta('captured').label).toBe('今日已结算')
    expect(billingStatusMeta('skipped').label).toBe('今日已跳过')
    expect(billingStatusMeta('none').label).toBe('今日未开轮')
    expect(billingStatusMeta(undefined).label).toBe('今日未开轮')
    expect(billingStatusMeta('weird').label).toBe('今日未开轮')
  })
})
