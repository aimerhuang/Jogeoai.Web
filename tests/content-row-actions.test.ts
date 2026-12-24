import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { effectScope, nextTick, ref } from 'vue'
import { describe, expect, it, vi } from 'vitest'
import type {
  Article,
  ArticleDetail,
  ArticleListPage,
  ArticleListParams,
  ArticlePublicationLink,
} from '@/api/content'
import type { Schema } from '@/types'
import {
  DEFAULT_FILTERS,
  groupRowMenu,
  nextMonitorStatus,
  patchArticleRow,
  primaryLinkFromLinks,
  rowMenuActions,
  rowMenuLabel,
  trackingBadgeText,
  type ArticleFilters,
  type RowMenuContext,
} from '@/views/Content/logic'
import { useArticleList, type ArticleListApi } from '@/views/Content/useArticleList'
import { linkDialogTrackingHint, trackingState } from '@/views/Content/detail/logic'

const NOW = Date.parse('2026-11-04T08:00:00Z')
const ROOT = fileURLToPath(new URL('..', import.meta.url))
const read = (path: string) => readFileSync(join(ROOT, path), 'utf8')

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
    currentVersionNo: 2,
    publicationLinkCount: 1,
    tags: [],
    createdBy: 'user-1',
    createdAt: '2026-10-18T00:00:00Z',
    updatedAt: '2026-10-18T00:00:00Z',
    citationSummary: {
      citationCount: '3',
      lastObservedAt: '2026-11-03T00:00:00Z',
      quality: 'READY',
      trend: [],
      engines: ['doubao'],
      firstObservedAt: '2026-10-20T00:00:00Z',
    },
    primaryLink: {
      linkId: 'link-1',
      url: 'https://www.ulinktek.com/news/a',
      publishedAt: '2026-10-20T00:00:00Z',
      ownershipMatch: true,
    },
    ...overrides,
  }
}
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
const noLink = (overrides: Partial<Article> = {}) =>
  article('n', {
    stage: 'pending_publish',
    monitorStatus: 'inactive',
    publicationLinkCount: 0,
    primaryLink: null,
    ...overrides,
  })

const OWNER: RowMenuContext = { canWrite: true, canEdit: true, now: NOW }
/** member 看别人创建的文章：可写入（导出、重新生成），不能修改这篇文章。 */
const OTHER_MEMBER: RowMenuContext = { canWrite: true, canEdit: false, now: NOW }
const VIEWER: RowMenuContext = { canWrite: false, canEdit: false, now: NOW }

describe('行菜单矩阵：有链接行', () => {
  it('可修改：打开、复制、管理链接、追踪、标签、导出、编辑正文、归档（按此顺序）', () => {
    expect(rowMenuActions(article('a'), OWNER)).toEqual([
      'open',
      'copy',
      'links',
      'monitor',
      'tags',
      'export',
      'edit',
      'archive',
    ])
    // 发布中（追踪暂停 / 未开启）同样可切换追踪
    for (const monitorStatus of ['paused', 'inactive'] as const)
      expect(rowMenuActions(article('a', { stage: 'publishing', monitorStatus }), OWNER)).toContain(
        'monitor',
      )
  })
  it('viewer 只有打开文章与复制链接', () => {
    expect(rowMenuActions(article('a'), VIEWER)).toEqual(['open', 'copy'])
    expect(
      rowMenuActions(article('a', { stage: 'publishing', monitorStatus: 'paused' }), VIEWER),
    ).toEqual(['open', 'copy'])
  })
  it('member 看他人文章：只读项 + 导出，不能改链接、追踪、标签、正文或归档', () => {
    expect(rowMenuActions(article('a'), OTHER_MEMBER)).toEqual(['open', 'copy', 'export'])
  })
  it('主链接不是 http/https 时没有打开与复制', () => {
    const unsafe = article('a', {
      primaryLink: {
        linkId: 'l',
        url: 'javascript:alert(1)',
        publishedAt: null,
        ownershipMatch: null,
      },
    })
    expect(rowMenuActions(unsafe, OWNER)).toEqual([
      'links',
      'monitor',
      'tags',
      'export',
      'edit',
      'archive',
    ])
    expect(rowMenuActions(unsafe, VIEWER)).toEqual([])
  })
  it('没有当前版本（导入正文不可读）时无标签、导出与编辑正文', () => {
    expect(rowMenuActions(article('a', { currentVersionNo: 0 }), OWNER)).toEqual([
      'open',
      'copy',
      'links',
      'monitor',
      'archive',
    ])
  })
  it('canEdit 缺省同 canWrite', () => {
    expect(rowMenuActions(article('a'), { canWrite: true, now: NOW })).toEqual(
      rowMenuActions(article('a'), OWNER),
    )
  })
})

describe('行菜单矩阵：无链接行', () => {
  it('待发布（有版本）：关联链接、标签、导出、编辑正文、归档', () => {
    expect(rowMenuActions(noLink(), OWNER)).toEqual(['links', 'tags', 'export', 'edit', 'archive'])
    expect(rowMenuActions(noLink(), OTHER_MEMBER)).toEqual(['export'])
    expect(rowMenuActions(noLink(), VIEWER)).toEqual([])
  })
  it('生成中：不能关联链接或归档；排队超过 15 分钟只可取消', () => {
    const queued = noLink({ stage: 'generating', currentVersionNo: 0, generation: generation() })
    expect(rowMenuActions(queued, OWNER)).toEqual(['cancel'])
    expect(rowMenuActions(queued, { ...OWNER, now: Date.parse('2026-11-04T07:10:00Z') })).toEqual(
      [],
    )
    expect(rowMenuActions(queued, VIEWER)).toEqual([])
  })
  it('生成失败：不能关联链接；有提问时可重新生成；可归档；之前有版本时可编辑标签 / 导出 / 编辑正文', () => {
    const failed = noLink({
      stage: 'generation_failed',
      currentVersionNo: 0,
      prompt,
      generation: generation({ status: 'failed' }),
    })
    expect(rowMenuActions(failed, OWNER)).toEqual(['regenerate', 'archive'])
    expect(rowMenuActions({ ...failed, prompt: null }, OWNER)).toEqual(['archive'])
    expect(rowMenuActions({ ...failed, currentVersionNo: '1' }, OWNER)).toEqual([
      'tags',
      'export',
      'edit',
      'regenerate',
      'archive',
    ])
    expect(rowMenuActions(failed, OTHER_MEMBER)).toEqual(['regenerate'])
    expect(rowMenuActions(failed, VIEWER)).toEqual([])
  })
  it('已归档：不能再修改', () => {
    expect(rowMenuActions(noLink({ status: 'archived', stage: 'archived' }), OWNER)).toEqual([
      'export',
    ])
  })
})

describe('菜单文案、分组与追踪徽标', () => {
  it('无链接为「关联发布链接」；追踪中为「暂停追踪」，其余「开启追踪」', () => {
    expect(rowMenuLabel('links', article('a'))).toBe('管理发布链接')
    expect(rowMenuLabel('links', noLink())).toBe('关联发布链接')
    expect(rowMenuLabel('monitor', article('a'))).toBe('暂停追踪')
    expect(rowMenuLabel('monitor', article('a', { monitorStatus: 'paused' }))).toBe('开启追踪')
    expect(rowMenuLabel('monitor', article('a', { monitorStatus: 'inactive' }))).toBe('开启追踪')
    expect(nextMonitorStatus(article('a'))).toBe('paused')
    expect(nextMonitorStatus(article('a', { monitorStatus: 'inactive' }))).toBe('active')
    expect(rowMenuLabel('edit', article('a'))).toBe('编辑正文')
    expect(rowMenuLabel('export', article('a'))).toBe('导出 Markdown')
  })
  it('按 查看 / 链接与标签 / 正文 / 生成 / 归档 分组', () => {
    expect(groupRowMenu(rowMenuActions(article('a'), OWNER))).toEqual([
      ['open', 'copy'],
      ['links', 'monitor', 'tags'],
      ['export', 'edit'],
      ['archive'],
    ])
    expect(groupRowMenu([])).toEqual([])
  })
  it('有链接且未在追踪时显示徽标；无链接或追踪中不显示', () => {
    expect(trackingBadgeText(article('a'))).toBeNull()
    expect(trackingBadgeText(article('a', { monitorStatus: 'paused' }))).toBe('追踪已暂停')
    expect(trackingBadgeText(article('a', { monitorStatus: 'inactive' }))).toBe('尚未开启追踪')
    expect(trackingBadgeText(noLink())).toBeNull()
  })
})

// ---------- 单行刷新 ----------

function link(overrides: Partial<ArticlePublicationLink> = {}): ArticlePublicationLink {
  return {
    linkId: 'l1',
    articleId: 'a',
    articleVersionId: null,
    urlOriginal: 'https://www.sohu.com/a/1',
    urlNormalized: 'https://www.sohu.com/a/1',
    urlHash: 'h',
    channel: '',
    publishedAt: '2026-10-21T00:00:00Z',
    status: 'active',
    ownershipMatch: false,
    readStatus: 'pending',
    createdAt: '2026-10-21T00:00:00Z',
    disabledAt: null,
    ...overrides,
  } as ArticlePublicationLink
}

describe('链接弹框追踪提示', () => {
  it('弹框没有引用结果：「已追踪」不说「见下方」，其余与详情页同文案；详情页文案不变', () => {
    const tracking = trackingState('tracking', 'active')
    expect(tracking.hint).toBe('已追踪不等于已被引用，引用结果见下方')
    expect(linkDialogTrackingHint(tracking)).not.toContain('下方')
    expect(linkDialogTrackingHint(tracking)).toContain('已追踪不等于已被引用')
    for (const [stage, monitor] of [
      ['publishing', 'paused'],
      ['publishing', 'inactive'],
      ['pending_publish', 'inactive'],
    ] as const) {
      const state = trackingState(stage, monitor)
      expect(linkDialogTrackingHint(state)).toBe(state.hint)
    }
    const dialog = read('src/views/Content/components/LinkManageDialog.vue')
    expect(dialog).toContain('linkDialogTrackingHint(tracking.value)')
    expect(dialog).not.toContain('tracking.hint')
  })
})

describe('主链接推导与行补丁', () => {
  it('有效链接中官网优先，其次发布（缺省登记）时间最早；全部停用为 null', () => {
    const third = link({ linkId: 'l1', publishedAt: '2026-10-01T00:00:00Z' })
    const owned = link({
      linkId: 'l2',
      urlOriginal: 'https://ulinktek.com/x',
      ownershipMatch: true,
      publishedAt: null,
      createdAt: '2026-10-30T00:00:00Z',
    })
    expect(primaryLinkFromLinks([third, owned])?.linkId).toBe('l2')
    expect(primaryLinkFromLinks([third, { ...owned, status: 'disabled' }])?.url).toBe(
      'https://www.sohu.com/a/1',
    )
    expect(primaryLinkFromLinks([{ ...third, status: 'disabled' }])).toBeNull()
  })
  it('只更新非统计字段，引用统计保留列表口径', () => {
    const row = article('a', { tags: ['旧'] })
    const fresh = article('a', {
      tags: ['新'],
      monitorStatus: 'paused',
      stage: 'publishing',
      citationSummary: { ...row.citationSummary, citationCount: '99' },
      primaryLink: null,
    })
    const patched = patchArticleRow(row, { article: fresh, publicationLinks: [link()] })
    expect(patched.tags).toEqual(['新'])
    expect(patched.monitorStatus).toBe('paused')
    expect(patched.citationSummary.citationCount).toBe('3')
    expect(patched.primaryLink?.linkId).toBe('l1')
  })
})

const flush = async () => {
  for (let i = 0; i < 8; i++) await nextTick()
}
function page(items: Article[], overrides: Partial<ArticleListPage> = {}): ArticleListPage {
  return {
    items,
    nextCursor: null,
    totalCount: items.length,
    activeLinkCount: items.length,
    stageCounts: {
      generating: 0,
      generation_failed: 0,
      pending_publish: 0,
      publishing: 0,
      tracking: items.length,
      archived: 0,
    },
    citedCounts: { all: items.length, cited: items.length, uncited: 0 },
    ...overrides,
  }
}
function setupList(
  responder: (call: number) => ArticleListPage | Promise<ArticleListPage>,
  detail?: (articleId: string) => ArticleDetail,
) {
  let calls = 0
  const list = vi.fn((_siteId: string, _params: ArticleListParams) =>
    Promise.resolve(responder(++calls)),
  )
  const detailFn = vi.fn((_siteId: string, articleId: string) =>
    Promise.resolve(detail!(articleId)),
  )
  const api = {
    list,
    cancelBatch: vi.fn(),
    ...(detail ? { detail: detailFn } : {}),
  } as unknown as ArticleListApi
  const filters = ref<ArticleFilters>({ ...DEFAULT_FILTERS, tagId: 'tag-1' })
  const context = ref('1:user-1:tenant-1:site-1')
  const scope = effectScope()
  const state = scope.run(() =>
    useArticleList({
      contextKey: () => context.value,
      siteId: () => 'site-1',
      filters,
      api,
      visible: ref(true),
    }),
  )!
  return { state, list, detail: detailFn, context, scope }
}

describe('useArticleList.refreshOne', () => {
  it('以当前筛选重取第一页并原位合并、更新计数；行仍在结果中时不取详情', async () => {
    const { state, list, detail } = setupList(
      (call) =>
        call === 1
          ? page([article('a'), article('b')])
          : page([article('a', { monitorStatus: 'paused' }), article('b')], {
              activeLinkCount: 1,
            }),
      () => {
        throw new Error('不应取详情')
      },
    )
    await flush()
    await state.refreshOne('a')
    expect(list).toHaveBeenCalledTimes(2)
    expect(list.mock.calls[1]![1]).toMatchObject({ tagId: 'tag-1', status: 'active', limit: 20 })
    expect(state.items.value.map((item) => item.monitorStatus)).toEqual(['paused', 'active'])
    expect(state.activeLinkCount.value).toBe(1)
    expect(detail).not.toHaveBeenCalled()
    expect(state.items.value[0]!.articleId).toBe('a')
  })
  it('不再符合筛选（如移除了筛选中的标签）：保留该行直到下次重载，按详情更新非统计字段', async () => {
    const { state, detail } = setupList(
      (call) =>
        call === 1 ? page([article('a', { tags: ['旧'] }), article('b')]) : page([article('b')]),
      (articleId) =>
        ({
          article: article(articleId, { tags: ['新'], primaryLink: null }),
          publicationLinks: [link({ articleId })],
          versions: [],
          currentVersion: null,
        }) as unknown as ArticleDetail,
    )
    await flush()
    await state.refreshOne('a')
    expect(detail).toHaveBeenCalledWith('site-1', 'a', expect.any(AbortSignal))
    expect(state.items.value.map((item) => item.articleId)).toEqual(['a', 'b'])
    expect(state.items.value[0]!.tags).toEqual(['新'])
    expect(state.items.value[0]!.citationSummary.citationCount).toBe('3')
  })
  it('较早发出的单行刷新晚于之后的重载返回：丢弃，不覆盖新的行与计数', async () => {
    let release: (value: ArticleListPage) => void = () => {}
    const { state } = setupList((call) =>
      call === 2
        ? new Promise<ArticleListPage>((resolve) => (release = resolve))
        : call === 1
          ? page([article('a'), article('b')])
          : page([article('b')], { activeLinkCount: 1, totalCount: 1 }),
    )
    await flush()
    const refresh = state.refreshOne('a')
    await flush()
    // 例如归档后重取第一页：a 已不在列表中。
    await state.reload()
    expect(state.items.value.map((item) => item.articleId)).toEqual(['b'])
    release(page([article('a', { monitorStatus: 'paused' }), article('b')], { totalCount: 2 }))
    await refresh
    await flush()
    expect(state.items.value.map((item) => item.articleId)).toEqual(['b'])
    expect(state.totalCount.value).toBe(1)
  })
  it('重叠的单行刷新：先发出的晚返回时丢弃，保留后发出的结果', async () => {
    const releases: ((value: ArticleListPage) => void)[] = []
    const { state } = setupList((call) =>
      call === 1
        ? page([article('a')])
        : new Promise<ArticleListPage>((resolve) => releases.push(resolve)),
    )
    await flush()
    const first = state.refreshOne('a')
    const second = state.refreshOne('a')
    await flush()
    releases[1]!(page([article('a', { monitorStatus: 'paused' })]))
    await second
    releases[0]!(page([article('a', { monitorStatus: 'active' })]))
    await first
    await flush()
    expect(state.items.value).toHaveLength(1)
    expect(state.items.value[0]!.monitorStatus).toBe('paused')
  })
  it('换品牌（上下文变化）后丢弃迟到结果', async () => {
    let release: (value: ArticleListPage) => void = () => {}
    const { state, context } = setupList((call) =>
      call === 2
        ? new Promise<ArticleListPage>((resolve) => (release = resolve))
        : page([article(call === 1 ? 'a' : 'c')]),
    )
    await flush()
    const refresh = state.refreshOne('a')
    await flush()
    context.value = '1:user-1:tenant-1:site-2'
    await flush()
    release(page([article('a', { monitorStatus: 'paused' })], { activeLinkCount: 42 }))
    await refresh
    await flush()
    expect(state.items.value.map((item) => item.articleId)).toEqual(['c'])
    expect(state.activeLinkCount.value).toBe(1)
  })
})

// ---------- 夹具 ----------

const SITE = '/sites/brand-a'
async function call(
  method: string,
  path: string,
  body: unknown = {},
  role = 'owner',
): Promise<{
  status: number
  body: { error?: { code: string; message: string } } & Record<string, unknown>
}> {
  const { handleContent } = await import('./content-fixture.mjs')
  const url = new URL(`http://fixture/api/v1${path}`)
  const result = await handleContent(method, url.pathname.replace('/api/v1', ''), url, body, {
    'x-fixture-role': role,
  })
  return result
}
async function fixtureArticles(): Promise<Article[]> {
  const result = await call('GET', `${SITE}/articles?status=active&limit=100`)
  return (result.body as unknown as ArticleListPage).items
}

describe('夹具：行操作接口与角色', () => {
  it('viewer：追踪、归档、登记 / 停用链接、编辑均 403 CONTENT_FORBIDDEN；导出可用', async () => {
    const items = await fixtureArticles()
    const linked = items.find((item) => item.primaryLink && Number(item.currentVersionNo) > 0)!
    const base = `${SITE}/articles/${linked.articleId}`
    for (const [method, path, body] of [
      ['PATCH', `${base}/monitor`, 'paused'],
      ['POST', `${base}/archive`, {}],
      ['POST', `${base}/publication-links`, { url: 'https://example.com/viewer' }],
      ['PATCH', `${base}/publication-links/${linked.primaryLink!.linkId}`, {}],
      ['PATCH', base, { title: 'x', bodyMarkdown: 'y' }],
    ] as const) {
      const result = await call(method, path, body, 'viewer')
      expect(result.status, `${method} ${path}`).toBe(403)
      expect(result.body.error?.code).toBe('CONTENT_FORBIDDEN')
    }
    expect((await call('GET', `${base}/export`, {}, 'viewer')).status).toBe(200)
  })
  it('member 只能修改自己创建的文章', async () => {
    const items = await fixtureArticles()
    const other = items.find((item) => item.createdBy !== 'user-qa' && item.stage !== 'generating')!
    const own = items.find((item) => item.createdBy === 'user-qa' && item.primaryLink)!
    const denied = await call(
      'PATCH',
      `${SITE}/articles/${other.articleId}/monitor`,
      'paused',
      'member',
    )
    expect(denied.status).toBe(403)
    expect(denied.body.error?.message).toBe('成员只能修改自己创建的文章。')
    const status = own.monitorStatus === 'active' ? 'paused' : 'active'
    expect(
      (await call('PATCH', `${SITE}/articles/${own.articleId}/monitor`, status, 'member')).status,
    ).toBe(200)
  })
  it('owner：追踪切换、登记 / 停用链接、归档后列表随之变化', async () => {
    const items = await fixtureArticles()
    const target = items.find((item) => !item.primaryLink && item.stage === 'pending_publish')!
    const base = `${SITE}/articles/${target.articleId}`
    const added = await call('POST', `${base}/publication-links`, {
      url: 'https://example.com/row-actions-fixture',
    })
    expect(added.status).toBe(201)
    const duplicate = await call(
      'POST',
      `${SITE}/articles/${items.find((item) => item.articleId !== target.articleId && item.stage !== 'generating')!.articleId}/publication-links`,
      {
        url: 'https://example.com/row-actions-fixture',
      },
    )
    expect(duplicate.body.error?.code).toBe('DUPLICATE_PUBLICATION_URL')
    expect((await call('PATCH', `${base}/monitor`, 'active')).status).toBe(200)
    let row = (await fixtureArticles()).find((item) => item.articleId === target.articleId)!
    expect(row.primaryLink?.url).toBe('https://example.com/row-actions-fixture')
    expect(row.monitorStatus).toBe('active')
    const disabled = await call(
      'PATCH',
      `${base}/publication-links/${(added.body as { linkId: string }).linkId}`,
    )
    expect(disabled.body.status).toBe('disabled')
    row = (await fixtureArticles()).find((item) => item.articleId === target.articleId)!
    expect(row.primaryLink).toBeNull()
    expect((await call('POST', `${base}/archive`)).status).toBe(200)
    expect((await fixtureArticles()).some((item) => item.articleId === target.articleId)).toBe(
      false,
    )
    const generating = items.find((item) => item.stage === 'generating')!
    const blocked = await call('POST', `${SITE}/articles/${generating.articleId}/archive`)
    expect(blocked.body.error?.code).toBe('ARTICLE_TASK_IN_PROGRESS')
  })
})

// ---------- 源码约束 ----------

function vueAndTsFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) return vueAndTsFiles(path)
    return /\.(vue|ts)$/.test(name) ? [path] : []
  })
}

describe('详情入口与网址约束', () => {
  it('src/views/Content 中（详情页、创作页之外）只有「编辑正文」与有正文行的标题进入 ContentDetail', () => {
    const contentDir = join(ROOT, 'src/views/Content')
    const hits = vueAndTsFiles(contentDir)
      .map((path) => relative(contentDir, path))
      .filter((path) => !path.startsWith('detail/') && !path.startsWith('studio/'))
      .flatMap((path) =>
        read(join('src/views/Content', path))
          .split('\n')
          .filter((line) => line.includes('ContentDetail'))
          .map((line) => `${path}: ${line.trim()}`),
      )
    expect(hits).toEqual([
      "components/CitationTableRow.vue: ? { name: 'ContentDetail', params: { articleId: props.article.articleId } }",
      "index.vue: void router.push({ name: 'ContentDetail', params: { articleId: article.articleId } })",
    ])
    // 行标题只在有正文版本时进入详情页（导入 / AI 引用发现且无正文的文章仍直接打开发布页）。
    expect(read('src/views/Content/components/CitationTableRow.vue')).toMatch(
      /hasCurrentVersion\(props\.article\)\s+\? \{ name: 'ContentDetail'/,
    )
    expect(read('src/views/Content/index.vue')).toMatch(
      /case 'edit':\s+return openEditor\(article\)/,
    )
  })
  it('导入弹框「已存在文章」只提示、不跳转', () => {
    const dialog = read('src/views/Content/components/ImportPublishedDialog.vue')
    expect(dialog).not.toContain('ContentDetail')
    expect(dialog).not.toContain('RouterLink')
    expect(dialog).toContain('该链接已登记在其他文章中，不会重复导入')
  })
  it('行菜单与表格行不渲染网址；打开文章只用校验后的地址并新开页', () => {
    const menu = read('src/views/Content/components/RowActionsMenu.vue')
    expect(menu).not.toMatch(/\b(url|href|primaryLink)\b/)
    expect(menu).not.toContain('RouterLink')
    const row = read('src/views/Content/components/CitationTableRow.vue')
    expect(row).toContain('<RowActionsMenu')
    expect(row).toContain('trackingBadgeText(props.article)')
    const page = read('src/views/Content/index.vue')
    expect(page).toMatch(
      /const href = primaryLinkHref\(article\)\s+if \(href\) window\.open\(href, '_blank', 'noopener,noreferrer'\)/,
    )
    expect(page).toContain('await copyText(href)')
  })
  it('链接弹框与详情页弹窗共用表单与列表，不出现积分；标签弹框原样复用 TagEditor', () => {
    const dialog = read('src/views/Content/components/LinkManageDialog.vue')
    for (const text of [
      'PublicationLinkForm',
      'PublicationLinkList',
      'useArticleDetail',
      'withCitation: false',
    ])
      expect(dialog).toContain(text)
    expect(read('src/views/Content/detail/components/PublishPanel.vue')).toContain(
      '<LinkAssociateDialog',
    )
    expect(read('src/views/Content/detail/components/LinkAssociateDialog.vue')).toContain(
      '<PublicationLinkForm',
    )
    const form = read('src/views/Content/detail/components/PublicationLinkForm.vue')
    // 链接追踪不消耗积分：表单里没有单价、余额与「积分不足」。
    expect(form).not.toMatch(/限时|特惠|积分不足|\d+ 积分|[Bb]illing/)
    expect(read('src/views/Content/detail/components/PublicationHistorySheet.vue')).toContain(
      '<PublicationLinkList',
    )
    const tags = read('src/views/Content/components/TagEditDialog.vue')
    expect(tags).toContain('<TagEditor')
    expect(tags).toContain('LanguageSelect')
  })
})
