import { readFileSync } from 'node:fs'
import { effectScope, nextTick, ref, shallowRef } from 'vue'
import { describe, expect, it, vi } from 'vitest'
import { parse } from '@vue/compiler-sfc'
import type {
  citationDomainsApi,
  CitationSnapshot,
  CitationUrlFilters,
  CitationUrlPage,
  CitationUrlPromptBreakdown,
} from '@/api/citationDomains'
import type { contentApi, OwnedUrlMarkResult } from '@/api/content'
import { ApiError } from '@/utils/request'
import {
  citationTimesLabel,
  groupPromptCountLabel,
  ownedUrlLabel,
  ownedUrlToast,
  promptBreakdownSummary,
  promptGroupLabel,
} from '@/views/Overview/domainDetail'
import { useCitationUrls } from '@/views/Overview/useCitationUrls'
import { ownedUrlMarkBody, useOwnedUrlMark } from '@/views/Overview/useOwnedUrlMark'
import { URL_PROMPTS_NOT_FOUND, useUrlPrompts } from '@/views/Overview/useUrlPrompts'
import { deferred } from './fixtures'

const NOW = Date.parse('2026-11-09T00:30:00Z')
const HASH = 'a'.repeat(64)
const meta = (token = 'snap-1') =>
  ({
    snapshotToken: token,
    expiresAt: '2026-11-09T01:00:00Z',
    filters: {
      from: '2026-10-10T16:00:00Z',
      to: '2026-11-08T16:00:00Z',
      timeZone: 'Asia/Shanghai',
    },
  }) as unknown as CitationSnapshot['meta']
const flush = async () => {
  for (let i = 0; i < 6; i++) await nextTick()
}

describe('数据详情与自有标记文案（domainDetail.ts）', () => {
  it('自有 / 非自有与提示', () => {
    expect(ownedUrlLabel(true)).toBe('自有')
    expect(ownedUrlLabel(false)).toBe('非自有')
    expect(ownedUrlToast(true)).toBe('已标记为自有')
    expect(ownedUrlToast(false)).toBe('已移除自有标记')
  })
  it('分组名称、计数文案', () => {
    expect(promptGroupLabel({ name: '公共提示词' })).toBe('公共提示词')
    expect(promptGroupLabel({ name: null })).toBe('未分组')
    expect(promptGroupLabel({ name: '  ' })).toBe('未分组')
    expect(promptBreakdownSummary({ groupCount: 2, promptCount: '5' })).toBe(
      '2 个分组 · 5 个监测问题',
    )
    expect(promptBreakdownSummary({ groupCount: null, promptCount: -1 })).toBe(
      '0 个分组 · 0 个监测问题',
    )
    expect(groupPromptCountLabel({ prompts: [1, 2, 3] })).toBe('3 个监测问题')
    expect(groupPromptCountLabel({ prompts: null })).toBe('0 个监测问题')
    expect(citationTimesLabel(12)).toBe('12 次')
    expect(citationTimesLabel('1234')).toBe('1,234 次')
    expect(citationTimesLabel(undefined)).toBe('0 次')
  })
})

describe('useOwnedUrlMark：标记 / 移除自有', () => {
  const result = (isMine: boolean): OwnedUrlMarkResult => ({
    urlHash: HASH,
    url: 'https://d.com/a',
    isMine,
    articleId: 'art-1',
    outcome: isMine ? 'created' : 'disabled',
  })
  function setup(api: Partial<typeof contentApi>) {
    const notify = vi.fn()
    const notifyError = vi.fn()
    const onChanged = vi.fn(() => Promise.resolve())
    const scope = effectScope()
    const owned = scope.run(() =>
      useOwnedUrlMark({
        siteId: () => 'site',
        onChanged,
        api: api as typeof contentApi,
        notify,
        notifyError,
      }),
    )!
    return { owned, scope, notify, notifyError, onChanged }
  }

  it('请求体：title 去空白，空标题不传', () => {
    expect(ownedUrlMarkBody({ url: 'https://d.com/a', title: ' 标题 ' })).toEqual({
      url: 'https://d.com/a',
      title: '标题',
    })
    expect(ownedUrlMarkBody({ url: 'https://d.com/a', title: null })).toEqual({
      url: 'https://d.com/a',
    })
    expect(ownedUrlMarkBody({ url: 'https://d.com/a', title: '  ' })).toEqual({
      url: 'https://d.com/a',
    })
  })

  it('非自有 → POST 标记；进行中重复点击忽略；成功提示并等刷新完成后解除忙碌', async () => {
    const pending = deferred<OwnedUrlMarkResult>()
    const markOwnedUrl = vi.fn(() => pending.promise)
    const unmarkOwnedUrl = vi.fn()
    const { owned, scope, notify, onChanged } = setup({ markOwnedUrl, unmarkOwnedUrl })
    const row = { url: 'https://d.com/a', urlHash: HASH, title: '文章', isMine: false }
    const first = owned.toggle(row)
    void owned.toggle(row)
    expect(markOwnedUrl).toHaveBeenCalledTimes(1)
    expect(markOwnedUrl).toHaveBeenCalledWith('site', { url: 'https://d.com/a', title: '文章' })
    expect(owned.pending.value.has(HASH)).toBe(true)
    pending.resolve(result(true))
    await first
    expect(notify).toHaveBeenCalledWith('已标记为自有')
    expect(onChanged).toHaveBeenCalledTimes(1)
    expect(owned.pending.value.has(HASH)).toBe(false)
    expect(unmarkOwnedUrl).not.toHaveBeenCalled()
    scope.stop()
  })

  it('自有 → DELETE 移除（urlHash）；失败提示错误、不刷新', async () => {
    const unmarkOwnedUrl = vi
      .fn()
      .mockResolvedValueOnce(result(false))
      .mockRejectedValueOnce(new ApiError('当前角色无权修改文章内容。', 403, 'CONTENT_FORBIDDEN'))
    const { owned, scope, notify, notifyError, onChanged } = setup({ unmarkOwnedUrl })
    const row = { url: 'https://d.com/a', urlHash: HASH, title: null, isMine: true }
    await owned.toggle(row)
    expect(unmarkOwnedUrl).toHaveBeenCalledWith('site', HASH)
    expect(notify).toHaveBeenCalledWith('已移除自有标记')
    await owned.toggle(row)
    expect(notifyError).toHaveBeenCalledWith('当前角色无权修改文章内容。')
    expect(onChanged).toHaveBeenCalledTimes(1)
    expect(owned.pending.value.size).toBe(0)
    scope.stop()
  })

  it('卸载后仍提示结果但不再刷新', async () => {
    const pending = deferred<OwnedUrlMarkResult>()
    const { owned, scope, notify, onChanged } = setup({ markOwnedUrl: () => pending.promise })
    const task = owned.toggle({ url: 'https://d.com/a', urlHash: HASH, title: '', isMine: false })
    scope.stop()
    pending.resolve(result(true))
    await task
    expect(notify).toHaveBeenCalledWith('已标记为自有')
    expect(onChanged).not.toHaveBeenCalled()
  })
})

describe('useUrlPrompts：数据详情请求', () => {
  const breakdown = (token = 'snap-1', hash = HASH): CitationUrlPromptBreakdown => ({
    meta: meta(token),
    urlHash: hash,
    url: 'https://d.com/a',
    title: '文章',
    engine: null,
    citationEvents: 3,
    groupCount: 2,
    promptCount: 2,
    groups: [
      {
        groupId: 'g1',
        name: '公共提示词',
        citationEvents: 2,
        prompts: [{ promptId: 'p1', prompt: '问题一', citationEvents: 2 }],
      },
      {
        groupId: null,
        name: null,
        citationEvents: 1,
        prompts: [{ promptId: 'p2', prompt: '问题二', citationEvents: 1 }],
      },
    ],
  })
  type Params = { snapshotToken: string; urlHash: string; engine?: string }
  function setup(api: Partial<typeof citationDomainsApi>) {
    const token = ref('snap-1')
    const hash = ref('')
    const engine = ref('')
    const scope = effectScope()
    const prompts = scope.run(() =>
      useUrlPrompts({
        siteId: () => 'site',
        snapshotToken: () => token.value,
        urlHash: () => hash.value,
        engine: () => engine.value,
        api: api as typeof citationDomainsApi,
      }),
    )!
    return { prompts, scope, token, hash, engine }
  }

  it('没有行时不请求；带 snapshotToken / urlHash，选中平台才传 engine', async () => {
    const urlPrompts = vi.fn((_: string, params: Params) =>
      Promise.resolve(breakdown(params.snapshotToken)),
    )
    const { prompts, scope, hash, engine } = setup({ urlPrompts })
    await flush()
    expect(urlPrompts).not.toHaveBeenCalled()
    hash.value = HASH
    expect(prompts.loading.value).toBe(true)
    await flush()
    expect(urlPrompts.mock.calls[0]![1]).toEqual({ snapshotToken: 'snap-1', urlHash: HASH })
    expect(prompts.data.value?.groups).toHaveLength(2)
    engine.value = 'doubao'
    await flush()
    expect(urlPrompts.mock.calls[1]![1]).toEqual({
      snapshotToken: 'snap-1',
      urlHash: HASH,
      engine: 'doubao',
    })
    scope.stop()
  })

  it('关闭（urlHash 置空）或切换行时取消在途请求，迟到响应被丢弃', async () => {
    const late = deferred<CitationUrlPromptBreakdown>()
    const signals: AbortSignal[] = []
    const other = 'b'.repeat(64)
    const urlPrompts = vi.fn((_: string, params: Params, signal?: AbortSignal) => {
      signals.push(signal!)
      return params.urlHash === HASH ? late.promise : Promise.resolve(breakdown('snap-1', other))
    })
    const { prompts, scope, hash } = setup({ urlPrompts })
    hash.value = HASH
    hash.value = other
    expect(signals[0]!.aborted).toBe(true)
    await flush()
    expect(prompts.data.value?.urlHash).toBe(other)
    late.resolve(breakdown())
    await flush()
    expect(prompts.data.value?.urlHash).toBe(other)
    hash.value = ''
    expect(prompts.data.value).toBeUndefined()
    expect(prompts.loading.value).toBe(false)
    scope.stop()
  })

  it('409 快照失效 → requiresRefresh；404 → 不在快照中；其他错误可重试', async () => {
    const urlPrompts = vi
      .fn()
      .mockRejectedValueOnce(new ApiError('快照已过期', 409, 'SNAPSHOT_EXPIRED'))
      .mockRejectedValueOnce(new ApiError('不存在', 404, 'RESOURCE_NOT_FOUND'))
      .mockRejectedValueOnce(new ApiError('服务异常', 500, 'INTERNAL'))
      .mockResolvedValueOnce(breakdown('snap-2'))
    const { prompts, scope, hash, token } = setup({ urlPrompts })
    hash.value = HASH
    await flush()
    expect(prompts.requiresRefresh.value).toBe(true)
    expect(prompts.error.value).toBe('数据已更新，请刷新')
    prompts.retry()
    expect(urlPrompts).toHaveBeenCalledTimes(1)
    token.value = 'snap-2'
    await flush()
    expect(prompts.requiresRefresh.value).toBe(false)
    expect(prompts.error.value).toBe(URL_PROMPTS_NOT_FOUND)
    prompts.retry()
    await flush()
    expect(prompts.error.value).toBe('服务异常')
    prompts.retry()
    await flush()
    expect(prompts.error.value).toBe('')
    expect(prompts.data.value?.meta.snapshotToken).toBe('snap-2')
    scope.stop()
  })

  it('响应快照与请求不一致时要求刷新', async () => {
    const urlPrompts = vi.fn(() => Promise.resolve(breakdown('other-snap')))
    const { prompts, scope, hash } = setup({ urlPrompts })
    hash.value = HASH
    await flush()
    expect(prompts.requiresRefresh.value).toBe(true)
    expect(prompts.data.value).toBeUndefined()
    scope.stop()
  })
})

describe('useCitationUrls.reloadCurrentPage：标记后原位重拉', () => {
  type UrlParams = CitationUrlFilters & { snapshotToken: string; cursor?: string; limit?: number }
  const page = (offset: number, total: number, mine: (index: number) => boolean) =>
    ({
      meta: meta(),
      filteredUrlCount: total,
      nextCursor: offset + 2 < total ? String(offset + 2) : null,
      items: Array.from({ length: Math.max(0, Math.min(2, total - offset)) }, (_, i) => ({
        url: `https://d.com/a${offset + i}`,
        urlHash: `h${offset + i}`,
        isMine: mine(offset + i),
      })),
    }) as unknown as CitationUrlPage
  function setup(urls: (params: UrlParams) => CitationUrlPage) {
    const api = vi.fn((_: string, params: UrlParams) => Promise.resolve(urls(params)))
    const source = shallowRef<CitationSnapshot | undefined>({ meta: meta() })
    const scope = effectScope()
    const list = scope.run(() =>
      useCitationUrls({
        summary: () => source.value,
        siteId: () => 'site',
        api: { urls: api } as unknown as typeof citationDomainsApi,
        now: () => NOW,
        limit: 2,
        filters: () => ({ domain: 'd.com' }),
      }),
    )!
    return { list, scope, api }
  }

  it('同一快照、同一游标重拉当前页并保留页码，之后的缓存页丢弃', async () => {
    let marked = false
    const { list, scope, api } = setup((params) =>
      page(Number(params.cursor ?? 0), 6, (index) => marked && index === 2),
    )
    await flush()
    list.nextPage()
    await flush()
    list.nextPage()
    await flush()
    list.goToPage(1)
    expect(list.pages.value).toHaveLength(3)
    marked = true
    await list.reloadCurrentPage()
    expect(api.mock.calls.at(-1)![1]).toEqual({
      snapshotToken: 'snap-1',
      domain: 'd.com',
      cursor: '2',
      limit: 2,
    })
    expect(list.pageIndex.value).toBe(1)
    expect(list.pages.value).toHaveLength(2)
    expect(list.currentPage.value?.items[0]?.isMine).toBe(true)
    scope.stop()
  })

  it('在途重拉不会让后一次标记的重拉被跳过：取代它，迟到的旧响应被丢弃', async () => {
    // 服务端状态：已标记的行数；每个请求按发出时的状态应答，由测试控制应答顺序。
    let marked = 0
    const queue: (() => void)[] = []
    const api = vi.fn(
      (_: string, params: UrlParams) =>
        new Promise<CitationUrlPage>((resolve) => {
          const seen = marked
          queue.push(() => resolve(page(Number(params.cursor ?? 0), 4, (index) => index < seen)))
        }),
    )
    const source = shallowRef<CitationSnapshot | undefined>({ meta: meta() })
    const scope = effectScope()
    const list = scope.run(() =>
      useCitationUrls({
        summary: () => source.value,
        siteId: () => 'site',
        api: { urls: api } as unknown as typeof citationDomainsApi,
        now: () => NOW,
        limit: 2,
        filters: () => ({ domain: 'd.com' }),
      }),
    )!
    queue.shift()!()
    await flush()
    expect(list.currentPage.value?.items.map((row) => row.isMine)).toEqual([false, false])
    // 第一行标记成功 → 重拉（在途，只看到 1 行已标记）；第二行随后标记成功 → 必须再发一次重拉。
    marked = 1
    const first = list.reloadCurrentPage()
    marked = 2
    const second = list.reloadCurrentPage()
    expect(api).toHaveBeenCalledTimes(3)
    queue[1]!()
    queue[0]!()
    await Promise.all([first, second])
    await flush()
    expect(list.currentPage.value?.items.map((row) => row.isMine)).toEqual([true, true])
    expect(list.loading.value).toBe(false)
    scope.stop()
  })

  it('当前页重拉后为空（如仅看我的下移除）时回到上一页', async () => {
    let total = 3
    const { list, scope } = setup((params) => page(Number(params.cursor ?? 0), total, () => true))
    await flush()
    list.nextPage()
    await flush()
    expect(list.pageIndex.value).toBe(1)
    total = 2
    await list.reloadCurrentPage()
    expect(list.pageIndex.value).toBe(0)
    expect(list.pages.value).toHaveLength(1)
    scope.stop()
  })
})

describe('夹具：域名排行快照下钻与自有标记（tests/content-fixture.mjs）', () => {
  const SITE = '/sites/brand-a'
  async function call(method: string, path: string, body: unknown = {}, role = 'owner') {
    const { handleContent } = await import('./content-fixture.mjs')
    const url = new URL(`http://fixture/api/v1${path}`)
    return (await handleContent(method, url.pathname.replace('/api/v1', ''), url, body, {
      'x-fixture-role': role,
    })) as { status: number; body: Record<string, unknown> & { error?: { code: string } } }
  }
  const qs = (params: Record<string, string>) => new URLSearchParams(params).toString()

  it('domain-detail / urls / url-prompts 同一快照口径一致；标记、移除幂等并同步内容列表', async () => {
    const card = await call('GET', `${SITE}/article-monitoring/domain-rankings?limit=6`)
    expect(card.status).toBe(200)
    const token = (card.body.meta as { snapshotToken: string }).snapshotToken
    const domain = (card.body.items as { domain: string; citationEvents: number }[])[0]!
    const detail = await call(
      'GET',
      `${SITE}/analytics/citation-domain-summary/domain-detail?${qs({ snapshotToken: token, domain: domain.domain })}`,
    )
    expect(detail.status).toBe(200)
    expect(detail.body.citationEvents).toBe(domain.citationEvents)
    const urls = await call(
      'GET',
      `${SITE}/analytics/citation-domain-summary/urls?${qs({ snapshotToken: token, domain: domain.domain, limit: '10' })}`,
    )
    const rows = urls.body.items as {
      url: string
      urlHash: string
      title: string | null
      citationEvents: number
      isMine: boolean
    }[]
    expect(rows.reduce((sum, row) => sum + row.citationEvents, 0)).toBe(domain.citationEvents)
    const target = rows.find((row) => !row.isMine)!
    const prompts = await call(
      'GET',
      `${SITE}/analytics/citation-domain-summary/url-prompts?${qs({ snapshotToken: token, urlHash: target.urlHash })}`,
    )
    expect(prompts.status).toBe(200)
    const groups = prompts.body.groups as {
      groupId: string | null
      citationEvents: number
      prompts: { citationEvents: number }[]
    }[]
    expect(groups.reduce((sum, group) => sum + group.citationEvents, 0)).toBe(target.citationEvents)
    for (const group of groups)
      expect(group.prompts.reduce((sum, item) => sum + item.citationEvents, 0)).toBe(
        group.citationEvents,
      )
    if (groups.some((group) => group.groupId === null)) expect(groups.at(-1)!.groupId).toBeNull()

    // 错误口径：格式错 400、快照没有该 URL 404、过期快照 409。
    const prompt = (params: Record<string, string>) =>
      call('GET', `${SITE}/analytics/citation-domain-summary/url-prompts?${qs(params)}`)
    expect((await prompt({ snapshotToken: token, urlHash: 'xyz' })).body.error?.code).toBe(
      'INVALID_FILTER',
    )
    expect((await prompt({ snapshotToken: token, urlHash: 'f'.repeat(64) })).status).toBe(404)
    expect(
      (await prompt({ snapshotToken: 'dr-snap-expired-000000000000', urlHash: target.urlHash }))
        .status,
    ).toBe(409)

    // viewer 403
    const denied = await call('POST', `${SITE}/content/owned-urls`, { url: target.url }, 'viewer')
    expect(denied.status).toBe(403)
    expect(denied.body.error?.code).toBe('CONTENT_FORBIDDEN')

    const marked = await call('POST', `${SITE}/content/owned-urls`, {
      url: target.url,
      title: target.title ?? undefined,
    })
    expect(marked.body).toMatchObject({ urlHash: target.urlHash, isMine: true, outcome: 'created' })
    const again = await call('POST', `${SITE}/content/owned-urls`, { url: target.url })
    expect(again.body.outcome).toBe('unchanged')
    const after = await call(
      'GET',
      `${SITE}/analytics/citation-domain-summary/urls?${qs({ snapshotToken: token, domain: domain.domain, limit: '10' })}`,
    )
    expect(
      (after.body.items as { urlHash: string; isMine: boolean }[]).find(
        (row) => row.urlHash === target.urlHash,
      )?.isMine,
    ).toBe(true)
    const list = await call('GET', `${SITE}/articles?status=active&limit=100`)
    const articleId = marked.body.articleId as string
    expect(
      (list.body.items as { articleId: string; sourceKind: string }[]).find(
        (item) => item.articleId === articleId,
      )?.sourceKind,
    ).toBe('published_import')

    const removed = await call('DELETE', `${SITE}/content/owned-urls/${target.urlHash}`)
    expect(removed.body).toMatchObject({ isMine: false, outcome: 'disabled', articleId })
    const listAfter = await call('GET', `${SITE}/articles?status=active&limit=100`)
    expect(
      (listAfter.body.items as { articleId: string }[]).some(
        (item) => item.articleId === articleId,
      ),
    ).toBe(false)
    expect(
      (await call('DELETE', `${SITE}/content/owned-urls/${target.urlHash}`)).body,
    ).toMatchObject({ outcome: 'unchanged', articleId: null, isMine: false })
    expect((await call('DELETE', `${SITE}/content/owned-urls/not-a-hash`)).body.error?.code).toBe(
      'INVALID_URL_HASH',
    )
    // 再标记：恢复已归档的导入文章与原链接
    const restored = await call('POST', `${SITE}/content/owned-urls`, { url: target.url })
    expect(restored.body).toMatchObject({ outcome: 'reactivated', articleId })
    await call('DELETE', `${SITE}/content/owned-urls/${target.urlHash}`)
  })

  it('buildUrlPromptGroups：次数降序、未分组最后、问题数按不同问题计', async () => {
    const { buildUrlPromptGroups } = await import('./content-fixture.mjs')
    const event = (promptId: string, groupId: string | null, groupName: string | null) => ({
      promptId,
      prompt: `问题 ${promptId}`,
      groupId,
      groupName,
    })
    const result = buildUrlPromptGroups([
      event('p3', null, null),
      event('p3', null, null),
      event('p3', null, null),
      event('p1', 'g1', 'A 组'),
      event('p2', 'g2', 'B 组'),
      event('p2', 'g2', 'B 组'),
      event('p4', 'g1', 'A 组'),
    ])
    expect(result).toMatchObject({ citationEvents: 7, groupCount: 3, promptCount: 4 })
    expect(result.groups.map((group: { name: string | null }) => group.name)).toEqual([
      'A 组',
      'B 组',
      null,
    ])
  })
})

describe('页面接线（静态检查）', () => {
  const read = (path: string) => readFileSync(new URL(`../src/${path}`, import.meta.url), 'utf8')
  it('内容管理列表不再有右栏（标签卡、域名排行）；域名排行卡组件仍打开共享域名详情抽屉', () => {
    const index = read('views/Content/index.vue')
    expect(index).not.toContain('ArticleTagsCard')
    // 列表只聚焦自有 / 已发布内容：域名排行在概览「引用分析」查看，本页不再挂载。
    expect(index).not.toContain('DomainRankingCard')
    expect(index).toContain('TagEditDialog')
    const card = read('views/Content/components/DomainRankingCard.vue')
    expect(card).not.toMatch(/DomainEvidenceSheet|useDomainDrawer|openEvidence/)
    expect(card).toMatch(/<DomainDetailSheet\b/)
    expect(card).toMatch(/:shareable="false"/)
    expect(card).toMatch(/@refresh="rankings\.refreshSnapshot\(\)"/)
    expect(card).toMatch(/card\.value \? \{ meta: card\.value\.meta \} : undefined/)
    expect(card.match(/@open="openDetail"/g)).toHaveLength(2)
    expect(card).toMatch(/@owned-changed="onOwnedChanged"/)
    expect(card).toMatch(/void rankings\.refreshSnapshot\(\)/)
    expect(read('views/Content/useDomainRankings.ts')).not.toMatch(/evidence/i)
  })
  it('文章排行与数据详情面板：只经 composable 请求，SFC 可解析', () => {
    for (const file of [
      'views/Overview/components/DomainArticleList.vue',
      'views/Overview/components/UrlPromptSheet.vue',
      'views/Overview/components/DomainDetailSheet.vue',
    ]) {
      const source = read(file)
      expect(source, file).not.toMatch(/citationDomainsApi|contentApi|request\.|axios/)
      expect(parse(source).errors, file).toEqual([])
    }
    const list = read('views/Overview/components/DomainArticleList.vue')
    expect(list).toMatch(/canWriteContent\(user\.currentTenant\?\.role\)/)
    expect(list).toMatch(/v-if="canWrite"/)
    expect(list).toMatch(/urls\.reloadCurrentPage\(\)/)
    expect(list).toMatch(/emit\('detail', row\)/)
    expect(list).not.toMatch(/我的文章|外部文章/)
    const sheet = read('views/Overview/components/DomainDetailSheet.vue')
    expect(sheet).toMatch(/<UrlPromptSheet\b/)
    expect(sheet).toMatch(/@owned-changed="emit\('owned-changed', \$event\)"/)
    expect(list).toMatch(/emit\('owned-changed', result\)/)
    expect(sheet).toMatch(/v-if="shareable"/)
    expect(sheet).toMatch(/\{ shareable: true \}/)
    const prompts = read('views/Overview/components/UrlPromptSheet.vue')
    expect(prompts).toMatch(/引用问题贡献/)
    expect(prompts).toMatch(/数据已更新，请刷新/)
    expect(prompts.match(/target="_blank"/g)?.length).toBe(
      prompts.match(/rel="noopener noreferrer"/g)?.length,
    )
  })
})
