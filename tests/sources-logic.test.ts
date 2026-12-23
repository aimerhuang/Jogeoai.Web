import { describe, expect, it } from 'vitest'
import type {
  OwnedDomainList,
  SourceExcelParseResult,
  SourceImportConfirmResult,
  SourceImportPreview,
  SourceItem,
  SourceListPage,
} from '../src/api/sources'
import {
  buildSourceParams,
  canRemove,
  countsKey,
  DEFAULT_FILTERS,
  dropBrandScopedIds,
  evidenceRange,
  excelErrorText,
  excelFileError,
  filtersFromQuery,
  hasRowFilters,
  hitRateText,
  importDoneText,
  importErrorText,
  importRowNumber,
  importRowUrl,
  isIdempotencyKeyRejected,
  isInvalidCursor,
  lineErrorsText,
  pageQuery,
  parseImportText,
  previewCounts,
  publishedText,
  removalHashes,
  sameQuery,
  sortDirection,
  sourceListErrorText,
  sourceMenuActions,
  sourceTitle,
  tabFromQuery,
  toggleSort,
  type SourceFilters,
} from '../src/views/Sources/logic'
import {
  canonicalHost,
  domainErrorText,
  domainInputError,
  filterDomains,
  isConfigConflict,
  normalizeNote,
  noteError,
  paginate,
} from '../src/views/Sources/domainLogic'
import { ApiError } from '../src/utils/request'

const HASH = 'a'.repeat(64)
const filters = (overrides: Partial<SourceFilters> = {}): SourceFilters => ({
  ...DEFAULT_FILTERS,
  ...overrides,
})
const item = (overrides: Partial<SourceItem> = {}): SourceItem => ({
  linkId: 'l1',
  articleId: 'a1',
  url: 'https://www.ulinktek.com/news/a',
  urlHash: HASH,
  title: '标题',
  sourceKind: 'published_import',
  ownershipMatch: true,
  matchedDomain: 'ulinktek.com',
  publishedAt: null,
  citationCount: 3,
  engines: [{ engine: 'doubao', count: 2 }],
  firstCitedAt: '2026-11-03T02:00:00Z',
  lastCitedAt: '2026-12-12T02:00:00Z',
  monitorStatus: 'active',
  canEdit: true,
  ...overrides,
})

describe('标签页与筛选 ↔ URL', () => {
  it('默认 list 不写 tab，默认筛选不写入', () => {
    expect(pageQuery('list', filters())).toEqual({})
    expect(pageQuery('domains', filters())).toEqual({ tab: 'domains' })
    expect(tabFromQuery({ tab: 'domains' })).toBe('domains')
    expect(tabFromQuery({ tab: 'weird' })).toBe('list')
    expect(tabFromQuery({})).toBe('list')
  })
  it('筛选往返；非法取值回退默认', () => {
    const value = filters({
      q: '内窥镜',
      cited: 'yes',
      engine: 'doubao',
      lastCitedDays: 30,
      ownership: 'external',
      sort: 'published_asc',
    })
    const query = pageQuery('domains', value)
    expect(query).toEqual({
      tab: 'domains',
      q: '内窥镜',
      cited: 'yes',
      engine: 'doubao',
      days: '30',
      ownership: 'external',
      sort: 'published_asc',
    })
    expect(filtersFromQuery(query as Record<string, string>)).toEqual(value)
    expect(
      filtersFromQuery({
        cited: 'x',
        days: '14',
        ownership: 'mine',
        sort: 'created_desc',
        engine: '???',
      }),
    ).toEqual(filters())
    expect(filtersFromQuery({ engine: ' DouBao ', q: ` ${'x'.repeat(250)} ` }).engine).toBe(
      'doubao',
    )
    expect(filtersFromQuery({ q: 'x'.repeat(250) }).q).toHaveLength(200)
  })
  it('sameQuery 忽略键顺序，数组取首项', () => {
    expect(sameQuery({ a: '1', b: '2' }, { b: '2', a: '1' })).toBe(true)
    expect(sameQuery({ a: '1' }, { a: ['1'] })).toBe(true)
    expect(sameQuery({ a: '1' }, { a: '1', tab: 'list' })).toBe(false)
  })
  it('换品牌只丢引用平台', () => {
    expect(dropBrandScopedIds(filters({ engine: 'kimi', q: 'x' }))).toEqual(filters({ q: 'x' }))
  })
  it('删行筛选：引用平台算（按平台删行），排序不算', () => {
    expect(hasRowFilters(filters())).toBe(false)
    expect(hasRowFilters(filters({ sort: 'citation_asc' }))).toBe(false)
    expect(hasRowFilters(filters({ engine: 'kimi' }))).toBe(true)
    expect(hasRowFilters(filters({ lastCitedDays: 7 }))).toBe(true)
  })
  it('计数口径不含 cited 与排序', () => {
    expect(countsKey(filters({ cited: 'yes', sort: 'citation_asc' }))).toBe(countsKey(filters()))
    expect(countsKey(filters({ ownership: 'owned' }))).not.toBe(countsKey(filters()))
  })
})

describe('请求参数', () => {
  it('默认只发 sort 与 limit', () => {
    expect(buildSourceParams(filters())).toEqual({ sort: 'last_cited_desc', limit: 20 })
  })
  it('组合筛选映射为 q / cited / engine / lastCitedDays / ownership / cursor', () => {
    expect(
      buildSourceParams(
        filters({
          q: 'a',
          cited: 'no',
          engine: 'kimi',
          lastCitedDays: 90,
          ownership: 'owned',
          sort: 'first_cited_asc',
        }),
        { cursor: 'c2', limit: 50 },
      ),
    ).toEqual({
      sort: 'first_cited_asc',
      limit: 50,
      q: 'a',
      cited: false,
      engine: 'kimi',
      lastCitedDays: 90,
      ownership: 'owned',
      cursor: 'c2',
    })
  })
})

describe('排序', () => {
  it('未排序的列先倒序，再点切换正序 / 倒序', () => {
    expect(toggleSort('last_cited_desc', 'citation')).toBe('citation_desc')
    expect(toggleSort('citation_desc', 'citation')).toBe('citation_asc')
    expect(toggleSort('citation_asc', 'citation')).toBe('citation_desc')
    expect(sortDirection('published_asc', 'published')).toBe('asc')
    expect(sortDirection('published_asc', 'first_cited')).toBeNull()
    expect(sortDirection('last_cited_desc', 'last_cited')).toBe('desc')
  })
})

describe('顶部统计与行展示', () => {
  it('命中率：总数 0 或未加载为「—」', () => {
    expect(hitRateText(121, 121)).toBe('100%')
    expect(hitRateText(1, 3)).toBe('33.3%')
    expect(hitRateText(0, 0)).toBe('—')
    expect(hitRateText(null, 10)).toBe('—')
  })
  it('发布日期未填写显示「未设置」', () => {
    expect(publishedText(null)).toBe('未设置')
    expect(publishedText('2026-09-28T16:00:00Z')).toMatch(/^2026-09-2\d$/)
  })
  it('标题为空或仍是链接时显示去掉协议的链接', () => {
    expect(sourceTitle(item({ title: '' }))).toBe('www.ulinktek.com/news/a')
    expect(sourceTitle(item({ title: 'https://x.com/a/' }))).toBe('x.com/a')
    expect(sourceTitle(item())).toBe('标题')
  })
  it('菜单：只读角色只剩打开 / 复制；查看文章只给平台生成；不安全链接不打开', () => {
    expect(sourceMenuActions(item(), false)).toEqual(['open', 'copy'])
    expect(sourceMenuActions(item(), true)).toEqual(['open', 'copy', 'remove'])
    expect(sourceMenuActions(item({ sourceKind: 'ai_generated' }), true)).toEqual([
      'open',
      'copy',
      'article',
      'remove',
    ])
    expect(sourceMenuActions(item({ url: 'javascript:alert(1)' }), true)).toEqual(['remove'])
    expect(sourceMenuActions(item({ canEdit: false }), true)).toEqual(['open', 'copy'])
    expect(canRemove(item({ urlHash: '' }), true)).toBe(false)
  })
  it('批量移除按 URL 摘要去重，只取勾选且可移除的行', () => {
    const rows = [
      item({ linkId: 'l1' }),
      item({ linkId: 'l2', urlHash: HASH.toUpperCase() }),
      item({ linkId: 'l3', urlHash: 'b'.repeat(64), canEdit: false }),
      item({ linkId: 'l4', urlHash: 'c'.repeat(64) }),
    ]
    expect(removalHashes(rows, new Set(['l1', 'l2', 'l3']), true)).toEqual([HASH])
    expect(removalHashes(rows, new Set(['l1', 'l4']), false)).toEqual([])
  })
  it('数据详情区间：从最早被引当天到现在；没有被引不请求', () => {
    expect(evidenceRange(item({ firstCitedAt: null }))).toBeNull()
    const range = evidenceRange(item(), Date.parse('2026-12-18T00:00:00Z'))!
    expect(Date.parse(range.from)).toBeLessThanOrEqual(Date.parse('2026-11-03T02:00:00Z'))
    expect(range.to).toBe('2026-12-18T00:00:00.000Z')
  })
})

describe('文本导入解析', () => {
  it('四种格式：链接 / 链接 | 标题 / 链接 | 标题 | 日期 / 链接 || 日期', () => {
    const parsed = parseImportText(
      [
        'https://example.com/link-only',
        '',
        'https://example.com/a | 文章标题',
        '  https://example.com/b | 标题 | 2026-09-29  ',
        'https://example.com/c || 2026-09-29',
        'https://example.com/d | A | B | 2026-02-28',
      ].join('\n'),
    )
    expect(parsed.error).toBe('')
    expect(parsed.errors).toEqual([])
    expect(parsed.rows).toEqual([
      { url: 'https://example.com/link-only' },
      { url: 'https://example.com/a', title: '文章标题' },
      { url: 'https://example.com/b', title: '标题', publishedDate: '2026-09-29' },
      { url: 'https://example.com/c', publishedDate: '2026-09-29' },
      { url: 'https://example.com/d', title: 'A | B', publishedDate: '2026-02-28' },
    ])
    expect(parsed.lines).toEqual([1, 3, 4, 5, 6])
  })
  it('本地只检查链接为空；链接与日期是否有效交给服务端预览（后端接受 YYYY/M/D、YYYY.M.D）', () => {
    const parsed = parseImportText(
      [
        '| 只有标题',
        'https://a.com || 2026-02-30',
        'https://b.com || 2026/1/1',
        'https://c.com || 2026.01.01',
        'not-a-url',
      ].join('\n'),
    )
    expect(parsed.errors).toEqual([{ line: 1, message: '缺少链接' }])
    expect(parsed.rows).toEqual([
      { url: 'https://a.com', publishedDate: '2026-02-30' },
      { url: 'https://b.com', publishedDate: '2026/1/1' },
      { url: 'https://c.com', publishedDate: '2026.01.01' },
      { url: 'not-a-url' },
    ])
    expect(lineErrorsText(parsed.errors)).toContain('第 1 行缺少链接')
  })
  it('空输入与超过 200 行', () => {
    expect(parseImportText(' \n ').error).toBe('请输入至少 1 条信源')
    const many = Array.from({ length: 201 }, (_, index) => `https://a.com/${index}`).join('\n')
    expect(parseImportText(many).error).toContain('200')
    const exact = Array.from({ length: 200 }, (_, index) => `https://a.com/${index}`).join('\n')
    expect(parseImportText(exact).error).toBe('')
  })
  it('Excel 文件本地检查', () => {
    expect(excelFileError(null)).toBe('请选择 Excel 文件')
    expect(excelFileError({ name: 'a.xls', size: 10 })).toContain('.xlsx')
    expect(excelFileError({ name: 'a.XLSX', size: 3 * 1024 * 1024 })).toContain('2 MB')
    expect(excelFileError({ name: 'a.xlsx', size: 10 })).toBe('')
  })
  it('预览行号从 1 开始，链接优先显示规范化结果', () => {
    expect(importRowNumber({ index: 0 })).toBe(1)
    expect(importRowNumber({ index: '199' })).toBe(200)
    expect(importRowUrl({ urlNormalized: null, urlOriginal: 'ftp://bad' })).toBe('ftp://bad')
    expect(
      importRowUrl({ urlNormalized: 'https://a.com/x', urlOriginal: 'https://www.a.com/x#y' }),
    ).toBe('https://a.com/x')
  })
  it('预览计数：以后端计数为准，缺失时按逐行状态计算', () => {
    const items = (
      [
        'ok',
        'reactivate',
        'already_tracked',
        'duplicate_in_batch',
        'invalid_url',
        'invalid_date',
      ] as const
    ).map((status) => ({ status }))
    expect(previewCounts({ items } as unknown as SourceImportPreview)).toEqual({
      total: 6,
      importable: 2,
      reactivate: 1,
      skipped: 2,
      invalid: 2,
    })
    expect(
      previewCounts({
        items: [],
        totalCount: '10',
        okCount: 3,
        reactivateCount: 1,
        alreadyTrackedCount: 2,
        duplicateCount: 1,
        invalidCount: 3,
      }),
    ).toEqual({ total: 10, importable: 4, reactivate: 1, skipped: 3, invalid: 3 })
    expect(previewCounts(null)).toEqual({
      total: 0,
      importable: 0,
      reactivate: 0,
      skipped: 0,
      invalid: 0,
    })
  })
  it('导入错误文案：409 重新预览，幂等键被拒换新键', () => {
    expect(importErrorText(new ApiError('x', 409, 'IMPORT_PREVIEW_STALE')).action).toBe('repreview')
    expect(importErrorText(new ApiError('x', 409, 'IDEMPOTENCY_CONFLICT')).action).toBe('repreview')
    expect(importErrorText(new ApiError('x', 400, 'IMPORT_LIMIT')).message).toContain('200')
    expect(importErrorText(new ApiError('x', 400, 'INVALID_IDEMPOTENCY_KEY')).action).toBe('none')
    expect(isIdempotencyKeyRejected(new ApiError('x', 400, 'INVALID_IDEMPOTENCY_KEY'))).toBe(true)
    expect(isIdempotencyKeyRejected(new ApiError('x', 400, 'IDEMPOTENCY_KEY_REQUIRED'))).toBe(true)
    expect(isIdempotencyKeyRejected(new ApiError('x', 409, 'IDEMPOTENCY_CONFLICT'))).toBe(false)
    expect(importErrorText(new ApiError('服务异常', 500, 'HTTP_500'))).toEqual({
      message: '服务异常',
      action: 'none',
    })
  })
  it('确认结果文案', () => {
    expect(importDoneText({ createdCount: 2, reactivatedCount: '1', skippedCount: 3 })).toBe(
      '已导入 2 条信源，恢复 1 条，跳过 3 条，已开启追踪',
    )
    expect(importDoneText({ createdCount: 0, reactivatedCount: 0, skippedCount: 2 })).toBe(
      '已导入 0 条信源，跳过 2 条',
    )
  })
  it('Excel 与清单错误码文案', () => {
    expect(excelErrorText(new ApiError('x', 413, 'IMPORT_FILE_TOO_LARGE'))).toContain('2 MB')
    expect(excelErrorText(new ApiError('x', 400, 'IMPORT_LIMIT'))).toContain('200')
    expect(
      excelErrorText(new ApiError('文件不是有效的 .xlsx 工作簿。', 400, 'INVALID_EXCEL')),
    ).toBe('Excel 读取失败：文件不是有效的 .xlsx 工作簿。')
    expect(sourceListErrorText(new ApiError('x', 422, 'SOURCE_LIST_TOO_LARGE'))).toContain('10,000')
    expect(isInvalidCursor(new ApiError('x', 400, 'INVALID_CURSOR'))).toBe(true)
    expect(isInvalidCursor(new ApiError('x', 400, 'INVALID_FILTER'))).toBe(false)
  })
})

describe('自有域名规则', () => {
  it('只接受主机名', () => {
    expect(domainInputError('')).toBe('请输入域名')
    expect(domainInputError('https://example.com')).toContain('http')
    expect(domainInputError('example.com/path')).toContain('路径')
    expect(domainInputError('example.com:8080')).toContain('端口')
    expect(domainInputError('example')).toContain('完整的域名')
    expect(domainInputError('-a.com')).toBe('域名格式无效')
    expect(domainInputError('Blog.Example.com')).toBe('')
  })
  it('与已有域名只差 www. 也算重复', () => {
    expect(canonicalHost('WWW.Example.com.')).toBe('example.com')
    expect(domainInputError('www.ulinktek.com', ['ulinktek.com'])).toBe('该域名已是自有域名')
    expect(domainInputError('shop.ulinktek.com', ['ulinktek.com'])).toBe('')
  })
  it('备注最多 100 字，空白视为清空', () => {
    expect(noteError('字'.repeat(100))).toBe('')
    expect(noteError('字'.repeat(101))).toContain('100')
    expect(normalizeNote('   ')).toBeNull()
    expect(normalizeNote(' 官网 ')).toBe('官网')
  })
  it('搜索域名或备注，前端分页', () => {
    const domains = [
      { domain: 'ulinktek.com', note: '官网' },
      { domain: 'shop.ulinktek.cn', note: '商城站' },
      { domain: 'szulink.com.cn', note: null },
    ].map((value) => ({
      kind: 'additional' as const,
      citedSourceCount: 0,
      citationCount: 0,
      firstSeenAt: null,
      lastSeenAt: null,
      ...value,
    }))
    expect(filterDomains(domains, '商城').map((row) => row.domain)).toEqual(['shop.ulinktek.cn'])
    expect(filterDomains(domains, 'ULINK')).toHaveLength(3)
    expect(paginate(domains, 0, 2)).toMatchObject({ page: 0, pages: 2, from: 1, to: 2, total: 3 })
    expect(paginate(domains, 5, 2)).toMatchObject({ page: 1, from: 3, to: 3 })
    expect(paginate([], 0, 10)).toMatchObject({ page: 0, pages: 1, from: 0, to: 0 })
  })
  it('错误码文案与冲突识别', () => {
    const conflict = new ApiError('x', 409, 'CONFIG_VERSION_CONFLICT')
    expect(isConfigConflict(conflict)).toBe(true)
    expect(domainErrorText(conflict)).toContain('已刷新')
    expect(domainErrorText(new ApiError('x', 400, 'PRIMARY_DOMAIN_LOCKED'))).toContain('主域名')
    expect(domainErrorText(new ApiError('原文', 400, 'OTHER'))).toBe('原文')
  })
})

// ---------- 夹具（tests/content-fixture.mjs）：字段与错误码按后端 OpenAPI（SourcesController / SourceImportsController / OwnedDomainsController） ----------

const SITE = '/sites/brand-a'
async function call(
  method: string,
  path: string,
  body: unknown = {},
  headers: Record<string, string> = {},
): Promise<{ status: number; body: Record<string, unknown> & { error?: { code: string } } }> {
  const { handleContent } = await import('./content-fixture.mjs')
  const url = new URL(`http://fixture/api/v1${path}`)
  return handleContent(method, url.pathname.replace('/api/v1', ''), url, body, {
    'x-fixture-role': 'owner',
    ...headers,
  })
}

describe('信源夹具', () => {
  it('列表字段、计数与游标', async () => {
    const first = await call('GET', `${SITE}/sources?limit=3&collectionScope=all`)
    expect(first.status).toBe(200)
    const page = first.body as unknown as SourceListPage
    expect(page.items).toHaveLength(3)
    expect(Object.keys(page.items[0]!).sort()).toEqual(
      [
        'articleId',
        'canEdit',
        'citationCount',
        'engines',
        'firstCitedAt',
        'lastCitedAt',
        'linkId',
        'matchedDomain',
        'monitorStatus',
        'ownershipMatch',
        'publishedAt',
        'sourceKind',
        'title',
        'url',
        'urlHash',
      ].sort(),
    )
    expect(page.counts.all).toBe(page.totalLinks)
    expect(Number(page.counts.cited) + Number(page.counts.uncited)).toBe(page.counts.all)
    expect(page.nextCursor).toBeTruthy()
    const next = await call(
      'GET',
      `${SITE}/sources?limit=3&collectionScope=all&cursor=${encodeURIComponent(page.nextCursor!)}`,
    )
    expect(next.status).toBe(200)
    const bad = await call(
      'GET',
      `${SITE}/sources?limit=3&sort=citation_asc&cursor=${encodeURIComponent(page.nextCursor!)}`,
    )
    expect(bad.body.error?.code).toBe('INVALID_CURSOR')
    expect((await call('GET', `${SITE}/sources?lastCitedDays=14`)).body.error?.code).toBe(
      'INVALID_FILTER',
    )
    const cited = (await call('GET', `${SITE}/sources?cited=true&limit=100`))
      .body as unknown as SourceListPage
    expect(cited.items.every((row) => Number(row.citationCount) > 0)).toBe(true)
    expect(cited.counts.all).toBe(page.counts.all)
    // 按平台筛选：只保留被该平台引用过的行，行内统计只计该平台，未被引用恒为 0；总数不受影响。
    const engine = cited.items.find((row) => row.engines.length > 1)?.engines[1]?.engine
    expect(engine).toBeTruthy()
    const narrowed = (await call('GET', `${SITE}/sources?engine=${engine}&limit=100`))
      .body as unknown as SourceListPage
    expect(narrowed.items.length).toBeGreaterThan(0)
    expect(
      narrowed.items.every(
        (row) =>
          row.engines.length === 1 &&
          row.engines[0]!.engine === engine &&
          row.engines[0]!.count === row.citationCount,
      ),
    ).toBe(true)
    expect(narrowed.counts.uncited).toBe(0)
    expect(narrowed.totalLinks).toBe(page.totalLinks)
  })
  it('导入：预览不写库，确认要幂等键，只写 ok / reactivate', async () => {
    const rows = [
      {
        url: 'https://www.ulinktek.com/news/fixture-import-1',
        title: '导入一',
        publishedDate: '2026-10-01',
      },
      { url: 'https://www.ulinktek.com/news/fixture-import-1' },
      { url: 'ftp://bad' },
      { url: 'https://www.ulinktek.com/news/fixture-import-2', publishedDate: '2026-02-30' },
      { url: 'https://www.toutiao.com/article/7421093850000000000/' },
      { url: 'https://www.ulinktek.com/news/fixture-import-3', publishedDate: '2026/1/5' },
      { url: 'https://www.ulinktek.com/news/fixture-import-4', publishedDate: '1989.12.31' },
    ]
    const before = (
      (await call('GET', `${SITE}/sources?limit=1`)).body as unknown as SourceListPage
    ).totalLinks
    const preview = await call('POST', `${SITE}/source-imports/preview`, { rows })
    expect(preview.status).toBe(200)
    const result = preview.body as unknown as SourceImportPreview
    expect(Object.keys(result).sort()).toEqual(
      [
        'items',
        'requestHash',
        'totalCount',
        'okCount',
        'reactivateCount',
        'alreadyTrackedCount',
        'duplicateCount',
        'invalidCount',
      ].sort(),
    )
    expect(result.items.map((row) => row.status)).toEqual([
      'ok',
      'duplicate_in_batch',
      'invalid_url',
      'invalid_date',
      'reactivate',
      'ok',
      'invalid_date',
    ])
    expect(Object.keys(result.items[0]!).sort()).toEqual(
      [
        'index',
        'urlOriginal',
        'urlNormalized',
        'urlHash',
        'title',
        'publishedDate',
        'status',
        'articleId',
        'message',
      ].sort(),
    )
    expect(result.items.map((row) => row.index)).toEqual([0, 1, 2, 3, 4, 5, 6])
    expect(result.items[1]!.message).toBe('与第 1 行链接重复。')
    expect(result.items[2]).toMatchObject({ urlNormalized: null, urlHash: null })
    expect(result.items[5]!.publishedDate).toBe('2026-01-05')
    expect(result.items[6]!.message).toContain('1990-01-01')
    expect(result).toMatchObject({
      totalCount: 7,
      okCount: 2,
      reactivateCount: 1,
      alreadyTrackedCount: 0,
      duplicateCount: 1,
      invalidCount: 3,
    })
    expect(
      ((await call('GET', `${SITE}/sources?limit=1`)).body as unknown as SourceListPage).totalLinks,
    ).toBe(before)
    const body = { rows, requestHash: preview.body.requestHash }
    expect((await call('POST', `${SITE}/source-imports/confirm`, body)).body.error?.code).toBe(
      'IDEMPOTENCY_KEY_REQUIRED',
    )
    const viewer = await call(
      'POST',
      `${SITE}/source-imports/preview`,
      { rows },
      { 'x-fixture-role': 'viewer' },
    )
    expect(viewer.status).toBe(403)
    // 行内容与预览不一致 → 409 IMPORT_PREVIEW_STALE。
    const stale = await call(
      'POST',
      `${SITE}/source-imports/confirm`,
      { rows: rows.slice(1), requestHash: preview.body.requestHash },
      { 'idempotency-key': 'k-0' },
    )
    expect([stale.status, stale.body.error?.code]).toEqual([409, 'IMPORT_PREVIEW_STALE'])
    const confirmed = await call('POST', `${SITE}/source-imports/confirm`, body, {
      'idempotency-key': 'k-1',
    })
    const done = confirmed.body as unknown as SourceImportConfirmResult
    expect(done).toMatchObject({
      createdCount: 2,
      reactivatedCount: 1,
      skippedCount: 4,
      requestHash: preview.body.requestHash,
    })
    expect(done.items.map((row) => row.outcome)).toEqual([
      'created',
      'skipped',
      'skipped',
      'skipped',
      'reactivated',
      'created',
      'skipped',
    ])
    expect(Object.keys(done.items[0]!).sort()).toEqual(
      [
        'index',
        'urlOriginal',
        'urlNormalized',
        'urlHash',
        'status',
        'outcome',
        'articleId',
        'message',
      ].sort(),
    )
    expect(done.items[0]!.articleId).toBeTruthy()
    // 同一键重放返回同一结果；同一键用于不同内容 → 409 IDEMPOTENCY_CONFLICT；
    // 新键、同样内容时摘要仍一致（与库内状态无关），已是信源的行记为 skipped。
    expect(
      (await call('POST', `${SITE}/source-imports/confirm`, body, { 'idempotency-key': 'k-1' }))
        .body,
    ).toEqual(confirmed.body)
    const conflict = await call(
      'POST',
      `${SITE}/source-imports/confirm`,
      { rows: rows.slice(1), requestHash: preview.body.requestHash },
      { 'idempotency-key': 'k-1' },
    )
    expect([conflict.status, conflict.body.error?.code]).toEqual([409, 'IDEMPOTENCY_CONFLICT'])
    const again = (
      await call('POST', `${SITE}/source-imports/confirm`, body, { 'idempotency-key': 'k-2' })
    ).body as unknown as SourceImportConfirmResult
    expect(again).toMatchObject({ createdCount: 0, reactivatedCount: 0, skippedCount: 7 })
    expect(again.items[0]!.status).toBe('already_tracked')
    expect(
      ((await call('GET', `${SITE}/sources?limit=1`)).body as unknown as SourceListPage).totalLinks,
    ).toBe(Number(before) + 3)
    expect(
      (
        await call('POST', `${SITE}/source-imports/preview`, {
          rows: Array.from({ length: 201 }, (_, index) => ({ url: `https://a.com/${index}` })),
        })
      ).body.error?.code,
    ).toBe('IMPORT_LIMIT')
  })
  it('自有域名：增删改、版本冲突、主域名锁定、viewer 403', async () => {
    const list = (await call('GET', `${SITE}/owned-domains?collectionScope=all`))
      .body as unknown as OwnedDomainList
    expect(list.items[0]).toMatchObject({ domain: 'ulinktek.com', kind: 'primary' })
    expect(list.summary.domainCount).toBe(list.items.length)
    const version = Number(list.configVersion)
    expect(
      (
        await call('POST', `${SITE}/owned-domains`, {
          domain: 'blog.example.com',
          expectedVersion: version - 1,
        })
      ).body.error?.code,
    ).toBe('CONFIG_VERSION_CONFLICT')
    expect(
      (
        await call('POST', `${SITE}/owned-domains`, {
          domain: 'https://x.com',
          expectedVersion: version,
        })
      ).body.error?.code,
    ).toBe('INVALID_DOMAIN')
    expect(
      (
        await call(
          'POST',
          `${SITE}/owned-domains`,
          { domain: 'blog.example.com' },
          { 'x-fixture-role': 'viewer' },
        )
      ).status,
    ).toBe(403)
    const added = (
      await call('POST', `${SITE}/owned-domains`, {
        domain: 'blog.example.com',
        note: '博客',
        expectedVersion: version,
      })
    ).body as unknown as OwnedDomainList
    expect(added.configVersion).toBe(version + 1)
    expect(added.analysisPending).toBe(true)
    expect(added.items.find((row) => row.domain === 'blog.example.com')?.note).toBe('博客')
    expect(
      (
        await call('POST', `${SITE}/owned-domains`, {
          domain: 'www.blog.example.com',
          expectedVersion: version + 1,
        })
      ).body.error?.code,
    ).toBe('OWNED_DOMAIN_EXISTS')
    expect(
      (await call('PATCH', `${SITE}/owned-domains/ulinktek.com`, { note: '官网' })).body,
    ).toEqual({
      domain: 'ulinktek.com',
      note: '官网',
    })
    expect(
      (await call('DELETE', `${SITE}/owned-domains/ulinktek.com?expectedVersion=${version + 1}`))
        .body.error?.code,
    ).toBe('PRIMARY_DOMAIN_LOCKED')
    const removed = (
      await call('DELETE', `${SITE}/owned-domains/blog.example.com?expectedVersion=${version + 1}`)
    ).body as unknown as OwnedDomainList
    expect(removed.items.some((row) => row.domain === 'blog.example.com')).toBe(false)
  })
  it('Excel：模板为原始字节，解析需要 multipart，错误码与后端一致', async () => {
    const template = await call('GET', `${SITE}/source-imports/template`)
    expect(template.status).toBe(200)
    expect((template as { raw?: boolean }).raw).toBe(true)
    expect(
      decodeURIComponent(
        String((template as { headers?: Record<string, string> }).headers?.['Content-Disposition']),
      ),
    ).toContain('信源导入模板.xlsx')
    expect(
      (
        await call('GET', `${SITE}/source-imports/template`, undefined, {
          'x-fixture-role': 'viewer',
        })
      ).status,
    ).toBe(403)
    expect((await call('POST', `${SITE}/source-imports/parse-excel`, {})).body.error?.code).toBe(
      'INVALID_EXCEL',
    )
    const upload = (fileName: string, size = 2) =>
      call('POST', `${SITE}/source-imports/parse-excel`, {
        multipart: Buffer.concat([
          Buffer.from(
            `--b\r\nContent-Disposition: form-data; name="file"; filename="${fileName}"\r\n\r\n`,
          ),
          Buffer.alloc(size, 0x50),
          Buffer.from('\r\n--b--'),
        ]),
        contentType: 'multipart/form-data; boundary=b',
      })
    const parsed = (await upload('sources.xlsx')).body as unknown as SourceExcelParseResult
    expect(Object.keys(parsed).sort()).toEqual(['rows', 'skippedEmptyRows'])
    expect(parsed.rows.length).toBeGreaterThan(0)
    expect((await upload('sources.csv')).body.error?.code).toBe('INVALID_EXCEL')
    expect((await upload('many.xlsx')).body.error?.code).toBe('IMPORT_LIMIT')
    const large = await upload('large.xlsx', 2 * 1024 * 1024 + 8192)
    expect([large.status, large.body.error?.code]).toEqual([413, 'IMPORT_FILE_TOO_LARGE'])
  })
  it('内容管理固定 sourceKind=ai_generated 时只剩平台生成的文章', async () => {
    const result = await call(
      'GET',
      `${SITE}/articles?status=active&sourceKind=ai_generated&limit=100`,
    )
    const items = result.body.items as { sourceKind: string }[]
    expect(items.length).toBeGreaterThan(0)
    expect(items.every((row) => row.sourceKind === 'ai_generated')).toBe(true)
  })
})
