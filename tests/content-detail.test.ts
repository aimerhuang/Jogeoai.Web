import { afterEach, describe, expect, it, vi } from 'vitest'
import { effectScope } from 'vue'
import type { Article, ArticleDetail, ArticlePublicationLink } from '../src/api/content'
import type { Tag } from '../src/api/tags'
import { ApiError } from '../src/utils/request'
import {
  buildEditRequest,
  buildLinkRequest,
  checkLinkRows,
  DOCX_MIME,
  citationResult,
  exportFileName,
  publicationPlatform,
  splitPastedLinks,
  linkErrorText,
  lengthLabel,
  mapTagNames,
  ownershipBadge,
  sanitizeKeywords,
  strategyLabel,
  styleLabel,
  trackingState,
  trendSlots,
  validateEditRequest,
  validateLinkUrl,
  versionKindLabel,
  versionOptionLabel,
  type ArticleVersion,
  type MonitoringSummary,
  channelCitationHint,
  channelEngineOptions,
  channelRankClass,
} from '../src/views/Content/detail/logic'
import {
  useArticleDetail,
  type ArticleDetailApi,
  type ArticleDetailOptions,
} from '../src/views/Content/detail/useArticleDetail'

const ARTICLE_ID = '11111111-1111-4111-8111-111111111111'
const USER_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const SITE_ID = 'site-1'

function version(overrides: Partial<ArticleVersion> = {}): ArticleVersion {
  return {
    articleId: ARTICLE_ID,
    bodyMarkdown: '## 正文\n\n内容',
    contentLength: 10,
    createdAt: '2026-10-18T01:00:00Z',
    createdBy: USER_ID,
    generationBatchId: null,
    keywords: ['GEO', 'AI 搜索'],
    knowledgeContextId: null,
    language: 'zh-CN',
    model: null,
    provider: null,
    seoDescription: 'SEO 描述',
    seoTitle: 'SEO 标题',
    strategyKey: null,
    strategyVersion: null,
    summary: '摘要',
    title: '当前标题',
    versionId: 'version-2',
    versionKind: 'manual_edit',
    versionNo: 2,
    ...overrides,
  }
}

function article(overrides: Partial<Article> = {}): Article {
  return {
    articleId: ARTICLE_ID,
    citationSummary: { citationCount: null, lastObservedAt: null, quality: 'READY', trend: [] },
    createdAt: '2026-10-17T01:00:00Z',
    createdBy: USER_ID,
    currentVersionNo: 2,
    language: 'zh-CN',
    monitorStatus: 'inactive',
    publicationLinkCount: 0,
    siteId: SITE_ID,
    sourceKind: 'ai_generated',
    stage: 'pending_publish',
    status: 'active',
    tags: ['品牌', '选型'],
    tenantId: 'tenant-a',
    title: '当前标题',
    updatedAt: '2026-10-18T01:00:00Z',
    ...overrides,
  }
}

function detail(
  articleOverrides: Partial<Article> = {},
  rest: Partial<Omit<ArticleDetail, 'article'>> = {},
): ArticleDetail {
  const current = rest.currentVersion === undefined ? version() : rest.currentVersion
  return {
    article: article(articleOverrides),
    creditStatus: {},
    currentVersion: current,
    generation: null,
    generationWarnings: [],
    publicationLinks: [],
    versions: current ? [current] : [],
    ...rest,
  }
}

const tag = (tagId: string, name: string, status = 'active'): Tag => ({ tagId, name, status })

function summary(overrides: Partial<MonitoringSummary> = {}): MonitoringSummary {
  return {
    articleCitationCount: null,
    articleId: ARTICLE_ID,
    citationEvents: null,
    domainRankings: [],
    eligibleChecks: 0,
    from: '2026-09-18T00:00:00Z',
    to: '2026-10-18T00:00:00Z',
    quality: 'NO_ELIGIBLE_CHECKS',
    registeredArticleCount: 0,
    registeredUrlCount: 0,
    siteId: SITE_ID,
    snapshotExpiresAt: null,
    snapshotToken: null,
    trend: [],
    ...overrides,
  }
}

function fakeApi(initial: ArticleDetail) {
  return {
    detail: vi.fn<ArticleDetailApi['detail']>(async () => initial),
    update: vi.fn<ArticleDetailApi['update']>(async () => initial),
    archive: vi.fn<ArticleDetailApi['archive']>(async () => ({})),
    restore: vi.fn<ArticleDetailApi['restore']>(async () => ({})),
    setMonitor: vi.fn<ArticleDetailApi['setMonitor']>(async () => ({})),
    addPublicationLink: vi.fn<ArticleDetailApi['addPublicationLink']>(
      async () => ({ linkId: 'link-1' }) as ArticlePublicationLink,
    ),
    disablePublicationLink: vi.fn<ArticleDetailApi['disablePublicationLink']>(async () => ({})),
    exportMarkdown: vi.fn<ArticleDetailApi['exportMarkdown']>(async () => new Blob(['# t'])),
    exportDocx: vi.fn<ArticleDetailApi['exportDocx']>(
      async () => new Blob(['docx'], { type: DOCX_MIME }),
    ),
    monitoringSummary: vi.fn<ArticleDetailApi['monitoringSummary']>(async () => summary()),
    monitoringEvidence: vi.fn<ArticleDetailApi['monitoringEvidence']>(async () => ({
      items: [],
      nextCursor: null,
    })),
    listTags: vi.fn<ArticleDetailApi['listTags']>(async () => ({
      items: [tag('tag-brand', '品牌'), tag('tag-pick', '选型')],
      nextCursor: null,
    })),
    createTag: vi.fn<ArticleDetailApi['createTag']>(async (_site, body) =>
      tag('tag-new', body.name),
    ),
  }
}

function mount(api: ArticleDetailApi, extra: Partial<ArticleDetailOptions> = {}) {
  const notify = { success: vi.fn(), error: vi.fn(), info: vi.fn() }
  const onNotFound = vi.fn()
  const scope = effectScope()
  const state = scope.run(() =>
    useArticleDetail({
      siteId: SITE_ID,
      contextKey: `ctx:${SITE_ID}`,
      articleId: () => ARTICLE_ID,
      role: () => 'owner',
      userId: () => USER_ID,
      notify,
      onNotFound,
      api,
      isVisible: () => true,
      download: vi.fn(),
      ...extra,
    }),
  )!
  return { state, notify, onNotFound, scope }
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 0))

afterEach(() => {
  vi.useRealTimers()
})

describe('编辑请求', () => {
  it('总是带完整标签 ID、当前版本号与当前版本的摘要/SEO/关键词', () => {
    const request = buildEditRequest(
      detail({ currentVersionNo: 7 }, { currentVersion: version({ versionNo: 7 }) }),
      { title: '  新标题  ', bodyMarkdown: '新正文', language: null },
      ['tag-a', 'tag-b', 'tag-a'],
    )
    expect(request).toEqual({
      title: '新标题',
      bodyMarkdown: '新正文',
      summary: '摘要',
      seoTitle: 'SEO 标题',
      seoDescription: 'SEO 描述',
      keywords: ['GEO', 'AI 搜索'],
      language: 'zh-CN',
      expectedVersionNo: 7,
      tagIds: ['tag-a', 'tag-b'],
    })
  })

  it('空标签列表也显式发送，expectedVersionNo 把字符串版本号转为数字', () => {
    const request = buildEditRequest(
      detail({ currentVersionNo: '3' }),
      { title: 't', bodyMarkdown: 'b', language: null },
      [],
    )
    expect(request.tagIds).toEqual([])
    expect(request.expectedVersionNo).toBe(3)
  })

  it('导入文章语言为 und 时回退 zh-CN，用户选择优先；有效语言保持不变', () => {
    const imported = detail({ language: 'und' }, { currentVersion: version({ language: 'und' }) })
    expect(
      buildEditRequest(imported, { title: 't', bodyMarkdown: 'b', language: null }, []).language,
    ).toBe('zh-CN')
    expect(
      buildEditRequest(imported, { title: 't', bodyMarkdown: 'b', language: 'en-US' }, []).language,
    ).toBe('en-US')
    const english = detail(
      { language: 'en-US' },
      { currentVersion: version({ language: 'en-US' }) },
    )
    expect(
      buildEditRequest(english, { title: 't', bodyMarkdown: 'b', language: null }, []).language,
    ).toBe('en-US')
  })

  it('沿用的生成稿关键词按后端限制清洗：去重、去空、超长丢弃、最多 10 个', () => {
    expect(sanitizeKeywords(['a', ' A ', '', 'b', 'x'.repeat(51), 'c', 'd', 'e', 'f'])).toEqual([
      'a',
      'b',
      'c',
      'd',
      'e',
      'f',
    ])
    const twelve = Array.from({ length: 12 }, (_, index) => `k${index}`)
    expect(sanitizeKeywords(twelve)).toEqual(twelve.slice(0, 10))
  })

  it('前置校验与后端 ValidateEdit 同口径', () => {
    const base = buildEditRequest(detail(), { title: 't', bodyMarkdown: 'b', language: null }, [])
    expect(validateEditRequest(base)).toBeNull()
    expect(validateEditRequest({ ...base, title: '  ' })).toBe('标题不能为空')
    expect(validateEditRequest({ ...base, title: 'x'.repeat(201) })).toContain('200')
    expect(validateEditRequest({ ...base, bodyMarkdown: ' \n ' })).toBe('正文不能为空')
    expect(validateEditRequest({ ...base, bodyMarkdown: 'x'.repeat(100_001) })).toContain('100000')
    expect(validateEditRequest({ ...base, language: 'und' })).toContain('语言')
    expect(
      validateEditRequest({ ...base, tagIds: Array.from({ length: 11 }, (_, i) => `t${i}`) }),
    ).toContain('10')
  })
})

describe('标签名称映射', () => {
  it('精确或不区分大小写匹配；已归档与找不到的名称分别列出', () => {
    const catalog = [
      tag('t1', '品牌'),
      tag('t2', 'GEO'),
      tag('t3', '旧标签', 'archived'),
      tag('t4', '品牌重复', 'active'),
    ]
    expect(mapTagNames(['品牌', 'geo', '旧标签', '已删除', '品牌'], catalog)).toEqual({
      ids: ['t1', 't2'],
      archived: ['旧标签'],
      missing: ['已删除'],
    })
  })

  it('同名时优先使用有效标签', () => {
    const catalog = [tag('old', '选型', 'archived'), tag('new', '选型')]
    expect(mapTagNames(['选型'], catalog).ids).toEqual(['new'])
  })
})

describe('展示文案', () => {
  it('策略/篇幅/风格/版本来源中文化，未知值原样显示', () => {
    expect(strategyLabel('answer_guide')).toBe('问题解答指南')
    expect(strategyLabel('product_selection')).toBe('产品选型指南')
    expect(strategyLabel('pain_comparison')).toBe('痛点驱动的方案比较')
    expect(strategyLabel('reference_structure')).toBe('参考范文结构提取')
    expect(strategyLabel('custom')).toBe('custom')
    expect(strategyLabel(null)).toBe('—')
    expect(lengthLabel('short')).toBe('短篇')
    expect(lengthLabel('medium')).toBe('中篇')
    expect(lengthLabel('long')).toBe('长篇')
    expect(lengthLabel('medium', 'zh-CN', 'product_selection')).toBe('中篇（2000–3000 字）')
    expect(lengthLabel('medium', 'en-US', 'product_selection')).toBe('中篇')
    expect(lengthLabel('medium', 'zh-CN', 'answer_guide')).toBe('中篇')
    expect(lengthLabel('long', 'zh-CN', 'product_selection')).toBe('长篇')
    expect(lengthLabel('medium', null, null)).toBe('中篇')
    expect(styleLabel('professional')).toBe('客观专业')
    expect(styleLabel('plain_explainer')).toBe('通俗科普')
    expect(styleLabel('purchase_decision')).toBe('采购决策')
    expect(versionKindLabel('generated')).toBe('生成')
    expect(versionKindLabel('manual_edit')).toBe('手工编辑')
    expect(versionKindLabel('imported')).toBe('导入')
    expect(versionOptionLabel({ versionNo: '3', versionKind: 'manual_edit' }, '10月18日')).toBe(
      'v3 · 手工编辑 · 10月18日',
    )
  })

  it('发布链接归属：true 官网 / false 第三方 / null 未知', () => {
    expect(ownershipBadge(true).label).toBe('官网')
    expect(ownershipBadge(false).label).toBe('第三方')
    expect(ownershipBadge(null).label).toBe('未知')
  })

  it('导出文件名去掉路径与控制字符，空标题回退 article，过长截断', () => {
    expect(exportFileName('GEO/AEO: 选型*指南?')).toBe('GEO_AEO_ 选型_指南_.md')
    expect(exportFileName('  多个   空格\t标题 ')).toBe('多个 空格 标题.md')
    expect(exportFileName('\u0000..')).toBe('article.md')
    expect(exportFileName('')).toBe('article.md')
    expect(exportFileName('选型指南', 'docx')).toBe('选型指南.docx')
    expect(exportFileName('长'.repeat(120))).toBe(`${'长'.repeat(80)}.md`)
  })
})

describe('引用结果状态', () => {
  it('null / 0 / N 与质量码分别展示', () => {
    expect(
      citationResult({ quality: 'NO_ELIGIBLE_CHECKS', articleCitationCount: null }),
    ).toMatchObject({
      kind: 'no_sample',
      label: '暂无样本',
    })
    expect(citationResult({ quality: 'READY', articleCitationCount: null }).label).toBe('暂无样本')
    expect(citationResult({ quality: 'READY', articleCitationCount: 0 })).toMatchObject({
      kind: 'none',
      label: '本期未观测到引用',
      count: 0,
    })
    expect(citationResult({ quality: 'READY', articleCitationCount: '5' })).toMatchObject({
      kind: 'cited',
      label: '5 次引用',
      count: 5,
      notice: null,
    })
    expect(
      citationResult({ quality: 'ANALYSIS_PENDING', articleCitationCount: null }),
    ).toMatchObject({
      kind: 'pending',
      label: '分析处理中',
    })
    const pending = citationResult({ quality: 'ANALYSIS_PENDING', articleCitationCount: 2 })
    expect(pending.kind).toBe('cited')
    expect(pending.notice).toContain('分析处理中')
  })

  it('趋势按窗口逐日铺开，没有记录的日期为空槽而不是 0', () => {
    const slots = trendSlots(
      [{ date: '2026-10-16', citationCount: 2 }],
      // 正午 UTC：在 UTC±11 内都落在同一本地日期，避免测试依赖机器时区。
      '2026-10-14T12:00:00Z',
      '2026-10-17T12:00:00Z',
    )
    expect(slots.map((slot) => slot.date)).toEqual([
      '2026-10-14',
      '2026-10-15',
      '2026-10-16',
      '2026-10-17',
    ])
    expect(slots.map((slot) => slot.count)).toEqual([null, null, 2, null])
  })
})

describe('追踪状态与链接表单', () => {
  it('按阶段与监控状态给出状态行和操作', () => {
    expect(trackingState('tracking', 'active').action).toEqual({
      label: '暂停追踪',
      status: 'paused',
    })
    expect(trackingState('publishing', 'paused').action).toEqual({
      label: '恢复追踪',
      status: 'active',
    })
    expect(trackingState('publishing', 'inactive').action).toEqual({
      label: '开启追踪',
      status: 'active',
    })
    const pending = trackingState('pending_publish', 'inactive')
    expect(pending.action).toBeNull()
    expect(pending.hint).toBe('登记发布链接后自动开启追踪')
  })

  it('只接受 http(s) 链接；请求按域名带平台，不带 ownershipMatch', () => {
    expect(validateLinkUrl('')).toBe('请输入发布链接')
    expect(validateLinkUrl('javascript:alert(1)')).toContain('http')
    expect(buildLinkRequest(' https://zhuanlan.zhihu.com/p/1 ', 'version-2')).toEqual({
      url: 'https://zhuanlan.zhihu.com/p/1',
      channel: '知乎',
      articleVersionId: 'version-2',
    })
  })

  it('平台按域名（含子域名）识别，识别不出时为 null', () => {
    expect(publicationPlatform('https://mp.weixin.qq.com/s/abc')).toBe('微信公众号')
    expect(publicationPlatform('https://WWW.Sohu.com/a/1')).toBe('搜狐号')
    expect(publicationPlatform('https://notzhihu.com/p/1')).toBeNull()
    expect(publicationPlatform('https://zhihu.com.evil.example/p/1')).toBeNull()
    expect(publicationPlatform('zhihu.com/p/1')).toBeNull()
  })

  it('多行检查：忽略空行，逐行标出格式错误与重复；粘贴多个链接时拆行', () => {
    expect(
      checkLinkRows([
        'https://a.example/1',
        ' ',
        'abc',
        ' https://a.example/1 ',
        'https://b.example/2',
      ]),
    ).toEqual({
      urls: ['https://a.example/1', 'https://b.example/2'],
      errors: ['', '', '请输入以 http:// 或 https:// 开头的公开链接', '与前面的链接重复', ''],
    })
    expect(splitPastedLinks('https://a.example/1\nhttps://b.example/2 ')).toEqual([
      'https://a.example/1',
      'https://b.example/2',
    ])
    expect(splitPastedLinks('https://a.example/1')).toEqual([])
    expect(splitPastedLinks('标题 https://a.example/1')).toEqual([])
  })

  it('登记错误码映射为中文提示', () => {
    expect(linkErrorText(new ApiError('x', 409, 'DUPLICATE_PUBLICATION_URL'))).toBe(
      '该链接已登记在其他文章',
    )
    expect(linkErrorText(new ApiError('x', 400, 'PUBLICATION_LINK_LIMIT'))).toContain('20')
    expect(
      linkErrorText(new ApiError('发布渠道不能超过 64 个字符。', 400, 'INVALID_PUBLICATION_LINK')),
    ).toBe('发布渠道不能超过 64 个字符。')
  })
})

describe('详情状态流（假接口）', () => {
  it('404 交给页面提示并返回列表', async () => {
    const api = fakeApi(detail())
    api.detail.mockRejectedValueOnce(new ApiError('文章不存在。', 404, 'RESOURCE_NOT_FOUND'))
    const { onNotFound, state, scope } = mount(api)
    await settle()
    expect(onNotFound).toHaveBeenCalledTimes(1)
    expect(state.detail.value).toBeUndefined()
    scope.stop()
  })

  it('登记链接后仅在追踪未开启时调用开启追踪，并重取详情', async () => {
    const api = fakeApi(detail({ monitorStatus: 'inactive' }))
    const { state, scope } = mount(api)
    await settle()
    expect(await state.addLinks(['https://a.example/post'])).toEqual([])
    expect(api.addPublicationLink).toHaveBeenCalledTimes(1)
    const body = api.addPublicationLink.mock.calls[0]![2]
    expect(body).not.toHaveProperty('ownershipMatch')
    expect(body.articleVersionId).toBe('version-2')
    expect(api.setMonitor).toHaveBeenCalledWith(SITE_ID, ARTICLE_ID, 'active')
    expect(api.detail).toHaveBeenCalledTimes(2)
    scope.stop()

    const active = fakeApi(detail({ monitorStatus: 'active' }))
    const second = mount(active)
    await settle()
    expect(await second.state.addLinks(['https://a.example/2'])).toEqual([])
    expect(active.addPublicationLink).toHaveBeenCalledTimes(1)
    expect(active.setMonitor).not.toHaveBeenCalled()
    second.scope.stop()
  })

  it('开启追踪失败时链接保留、提示并停留在「开启追踪」状态', async () => {
    const api = fakeApi(detail({ monitorStatus: 'inactive', stage: 'pending_publish' }))
    api.setMonitor.mockRejectedValueOnce(new ApiError('服务暂时不可用', 503, 'HTTP_503'))
    api.detail
      .mockResolvedValueOnce(detail({ monitorStatus: 'inactive', stage: 'pending_publish' }))
      .mockResolvedValueOnce(
        detail({ monitorStatus: 'inactive', stage: 'publishing', publicationLinkCount: 1 }),
      )
    const { state, notify, scope } = mount(api)
    await settle()
    expect(await state.addLinks(['https://a.example/post'])).toEqual([])
    expect(state.monitorEnableFailed.value).toBe(true)
    expect(notify.error).toHaveBeenCalledWith(expect.stringContaining('开启追踪失败'))
    expect(state.stage.value).toBe('publishing')
    expect(state.tracking.value.action?.label).toBe('开启追踪')
    scope.stop()
  })

  it('登记被占用的链接返回表单错误，不调用开启追踪', async () => {
    const api = fakeApi(detail())
    api.addPublicationLink.mockRejectedValueOnce(
      new ApiError('发布链接已归属于其他文章。', 409, 'DUPLICATE_PUBLICATION_URL'),
    )
    const { state, scope } = mount(api)
    await settle()
    expect(await state.addLinks(['https://a.example/x'])).toEqual([
      { url: 'https://a.example/x', message: '该链接已登记在其他文章' },
    ])
    expect(api.setMonitor).not.toHaveBeenCalled()
    scope.stop()
  })

  it('一次关联多条：逐条登记，只开启一次追踪；失败的单独返回，不影响其余', async () => {
    const api = fakeApi(detail({ monitorStatus: 'inactive' }))
    api.addPublicationLink
      .mockResolvedValueOnce({ linkId: 'l1' } as ArticlePublicationLink)
      .mockRejectedValueOnce(new ApiError('x', 409, 'DUPLICATE_PUBLICATION_URL'))
    const { state, notify, scope } = mount(api)
    await settle()
    const failures = await state.addLinks([
      'https://zhuanlan.zhihu.com/p/1',
      'https://a.example/taken',
      'https://www.sohu.com/a/3',
    ])
    expect(failures).toEqual([
      { url: 'https://a.example/taken', message: '该链接已登记在其他文章' },
    ])
    expect(api.addPublicationLink.mock.calls.map((call) => call[2].channel)).toEqual([
      '知乎',
      null,
      '搜狐号',
    ])
    expect(api.setMonitor).toHaveBeenCalledTimes(1)
    expect(notify.success).toHaveBeenCalledWith('已关联 2 条链接，1 条失败，已开启追踪')
    expect(state.busyAction.value).toBe('')
    scope.stop()
  })

  it('登记途中离开页面：不再登记剩余链接，也不开启追踪', async () => {
    const api = fakeApi(detail({ monitorStatus: 'inactive' }))
    const { state, scope } = mount(api)
    await settle()
    api.addPublicationLink.mockImplementationOnce(async () => {
      scope.stop()
      return { linkId: 'l1' } as ArticlePublicationLink
    })
    expect(await state.addLinks(['https://a.example/1', 'https://a.example/2'])).toEqual([])
    expect(api.addPublicationLink).toHaveBeenCalledTimes(1)
    expect(api.setMonitor).not.toHaveBeenCalled()
  })

  it('导出：默认按钮下载 .docx；旧 API 返回 Markdown 时提示而不保存；Markdown 仍可导出', async () => {
    const api = fakeApi(detail())
    const download = vi.fn()
    const { state, notify, scope } = mount(api, { download })
    await settle()
    await state.exportArticle('docx')
    expect(api.exportDocx).toHaveBeenCalledWith(SITE_ID, ARTICLE_ID)
    expect(download.mock.calls[0]![1]).toMatch(/\.docx$/)
    api.exportDocx.mockResolvedValueOnce(new Blob(['# t'], { type: 'text/markdown' }))
    await state.exportArticle('docx')
    expect(download).toHaveBeenCalledTimes(1)
    expect(notify.error).toHaveBeenCalledWith(expect.stringContaining('API 未更新'))
    await state.exportArticle('markdown')
    expect(download.mock.calls[1]![1]).toMatch(/\.md$/)
    expect(state.exporting.value).toBe(false)
    scope.stop()
  })

  it('仅改标题也发送当前正文与全部标签 ID（标签目录分页读取）', async () => {
    const api = fakeApi(detail({ currentVersionNo: 2 }))
    api.listTags
      .mockResolvedValueOnce({ items: [tag('tag-brand', '品牌')], nextCursor: 'next' })
      .mockResolvedValueOnce({ items: [tag('tag-pick', '选型')], nextCursor: null })
    const saved = detail(
      { currentVersionNo: 3, title: '新标题' },
      { currentVersion: version({ versionNo: 3, title: '新标题' }) },
    )
    api.update.mockResolvedValueOnce(saved)
    const { state, notify, scope } = mount(api)
    await settle()
    expect(await state.saveTitle('新标题')).toBe(true)
    expect(api.listTags).toHaveBeenNthCalledWith(2, SITE_ID, { limit: 100, cursor: 'next' })
    const request = api.update.mock.calls[0]![2]
    expect(request.title).toBe('新标题')
    expect(request.bodyMarkdown).toBe('## 正文\n\n内容')
    expect(request.tagIds).toEqual(['tag-brand', 'tag-pick'])
    expect(request.expectedVersionNo).toBe(2)
    expect(state.detail.value).toBe(saved)
    expect(notify.success).toHaveBeenCalledWith('已保存为 v3')
    scope.stop()
  })

  it('标签目录加载失败时拒绝保存，避免清空文章标签', async () => {
    const api = fakeApi(detail())
    api.listTags.mockRejectedValue(new ApiError('服务暂时不可用', 503, 'HTTP_503'))
    const { state, notify, scope } = mount(api)
    await settle()
    expect(await state.saveTitle('新标题')).toBe(false)
    expect(api.update).not.toHaveBeenCalled()
    expect(notify.error).toHaveBeenCalledWith(expect.stringContaining('标签加载失败'))
    scope.stop()
  })

  it('409 版本冲突保留草稿并打开冲突对话框；重新加载后退出编辑', async () => {
    const api = fakeApi(detail())
    api.update.mockRejectedValueOnce(
      new ApiError('文章已被其他操作更新。', 409, 'ARTICLE_VERSION_CONFLICT'),
    )
    const { state, notify, scope } = mount(api)
    await settle()
    expect(state.startEdit()).toBe(true)
    state.draft.value = { title: '我的标题', bodyMarkdown: '我的草稿' }
    expect(state.dirty.value).toBe(true)
    expect(await state.saveDraft()).toBe(false)
    expect(state.conflict.value).toEqual({ title: '我的标题', bodyMarkdown: '我的草稿' })
    expect(state.editing.value).toBe(true)
    expect(notify.error).not.toHaveBeenCalled()
    await state.reloadAfterConflict()
    expect(state.conflict.value).toBeNull()
    expect(state.editing.value).toBe(false)
    expect(api.detail).toHaveBeenCalledTimes(2)
    scope.stop()
  })

  it('无当前版本（生成中）与无权限时不能编辑', async () => {
    const generating = fakeApi(
      detail({ stage: 'generating', currentVersionNo: 0 }, { currentVersion: null }),
    )
    const first = mount(generating, { isVisible: () => false })
    await settle()
    expect(first.state.editBlockedReason.value).toBe('文章生成完成后才能编辑')
    expect(first.state.startEdit()).toBe(false)
    first.scope.stop()

    const other = fakeApi(detail({ createdBy: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb' }))
    const member = mount(other, { role: () => 'member' })
    await settle()
    expect(member.state.canEdit.value).toBe(false)
    expect(await member.state.saveTitle('x')).toBe(false)
    expect(other.update).not.toHaveBeenCalled()
    member.scope.stop()
  })

  it('生成中文章每 10 秒轮询，阶段变化后停止', async () => {
    vi.useFakeTimers()
    const generating = detail(
      { stage: 'generating', currentVersionNo: 0 },
      { currentVersion: null },
    )
    const api = fakeApi(generating)
    api.detail
      .mockResolvedValueOnce(generating)
      .mockResolvedValueOnce(generating)
      .mockResolvedValueOnce(detail({ stage: 'pending_publish' }))
    const { state, scope } = mount(api)
    await vi.advanceTimersByTimeAsync(0)
    expect(api.detail).toHaveBeenCalledTimes(1)
    expect(state.stage.value).toBe('generating')
    await vi.advanceTimersByTimeAsync(9_999)
    expect(api.detail).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(1)
    expect(api.detail).toHaveBeenCalledTimes(2)
    await vi.advanceTimersByTimeAsync(10_000)
    expect(api.detail).toHaveBeenCalledTimes(3)
    await vi.advanceTimersByTimeAsync(0)
    expect(state.stage.value).toBe('pending_publish')
    await vi.advanceTimersByTimeAsync(60_000)
    expect(api.detail).toHaveBeenCalledTimes(3)
    scope.stop()
  })

  it('页面隐藏时不轮询，卸载后不再请求', async () => {
    vi.useFakeTimers()
    const generating = detail(
      { stage: 'generating', currentVersionNo: 0 },
      { currentVersion: null },
    )
    const hidden = fakeApi(generating)
    const first = mount(hidden, { isVisible: () => false })
    await vi.advanceTimersByTimeAsync(30_000)
    expect(hidden.detail).toHaveBeenCalledTimes(1)
    first.scope.stop()

    const visible = fakeApi(generating)
    const second = mount(visible)
    await vi.advanceTimersByTimeAsync(0)
    second.scope.stop()
    await vi.advanceTimersByTimeAsync(30_000)
    expect(visible.detail).toHaveBeenCalledTimes(1)
  })
})

describe('推荐渠道', () => {
  it('模型筛选首项为全部模型，其余每个平台一项', () => {
    expect(
      channelEngineOptions([
        { platformKey: 'doubao', displayName: '豆包' },
        { platformKey: 'chatgpt', displayName: 'chatgpt' },
      ]),
    ).toEqual([
      { value: '', label: '全部模型' },
      { value: 'doubao', label: '豆包' },
      { value: 'chatgpt', label: 'ChatGPT' },
    ])
    expect(channelEngineOptions(undefined)).toEqual([{ value: '', label: '全部模型' }])
  })

  it('引用说明与名次样式', () => {
    expect(channelCitationHint(6)).toBe('近 30 天全站引用 6 次')
    expect(channelCitationHint('12')).toBe('近 30 天全站引用 12 次')
    expect(channelRankClass(1)).toContain('bg-primary')
    expect(channelRankClass('3')).toContain('bg-primary')
    expect(channelRankClass(4)).toContain('bg-muted')
  })
})

describe('withCitation 选项（列表行操作弹框复用）', () => {
  it('缺省读取引用结果；登记 / 停用链接后重取', async () => {
    const api = fakeApi(detail({ monitorStatus: 'active' }))
    const { state, scope } = mount(api)
    await settle()
    expect(api.monitoringSummary).toHaveBeenCalledTimes(1)
    await state.addLinks(['https://a.example/post'])
    await settle()
    expect(api.monitoringSummary).toHaveBeenCalledTimes(2)
    scope.stop()
  })
  it('withCitation: false 时加载、登记与停用链接都不读引用结果', async () => {
    const api = fakeApi(detail({ monitorStatus: 'active' }))
    const { state, scope } = mount(api, { withCitation: false })
    await settle()
    expect(state.detail.value).toBeDefined()
    expect(await state.addLinks(['https://a.example/x'])).toEqual([])
    expect(await state.disableLink('link-1')).toBe(true)
    await settle()
    expect(api.monitoringSummary).not.toHaveBeenCalled()
    expect(state.citation.value).toBeUndefined()
    expect(state.citationLoading.value).toBe(false)
    scope.stop()
  })
})
