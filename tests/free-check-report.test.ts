import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { createSSRApp, effectScope, nextTick, ref, shallowRef } from 'vue'
import { renderToString } from 'vue/server-renderer'
import { createMemoryHistory, createRouter } from 'vue-router'
import { authApi } from '@/api/auth'
import { freeCheckApi } from '@/api/freeCheck'
import { useUserStore } from '@/stores/user'
import type { Schema } from '@/types'
import { ApiError } from '@/utils/request'
import { lastFreeCheck } from '@/utils/freeCheckStorage'
import * as reports from '@/views/FreeCheck/useFreeCheckReport'
import Report from '@/views/FreeCheck/Report.vue'
import { storageFixture, deferred, userFixture } from './fixtures'

vi.mock('@/api/auth', () => ({ authApi: { me: vi.fn() } }))
vi.mock('@/api/freeCheck', () => ({ freeCheckApi: { get: vi.fn(), claim: vi.fn() } }))
const first = 'a'.repeat(64),
  second = 'b'.repeat(64)
const pending: Schema<'FreeCheckResult'> = {
  status: 'generating',
  brandName: '青山牌',
  category: '羽绒服',
  competitorName: '白鹭牌',
  prompts: ['羽绒服有哪些品牌？'],
  completedChecks: 1,
  totalChecks: 3,
  unlocked: false,
  report: null,
}
const answered: Schema<'FreeCheckCell'> = {
  engine: 'doubao',
  displayName: '豆包',
  promptIndex: 0,
  status: 'done',
  brandMentioned: true,
  brandRank: null,
  competitorMentioned: false,
  citationCount: 0,
  summary: '公开摘要',
  answer: '已解锁私有全文',
  citations: [
    { url: 'https://example.test/full', title: '原文', domain: 'example.test', position: 1 },
    { url: 'javascript:alert(1)', title: '非法链接', domain: null, position: 2 },
  ],
  sourcesWithoutUrl: [{ title: '无链接资料', site: null, list: null }],
}
const ready: Schema<'FreeCheckResult'> = {
  ...pending,
  status: 'ready',
  unlocked: true,
  report: {
    comparison: { brandMentions: 1, competitorMentions: 0, eligibleAnswers: 1 },
    matrix: [
      answered,
      { ...answered, engine: 'kimi', displayName: 'Kimi', status: 'no_answer', summary: null },
      { ...answered, engine: 'qwen', displayName: '千问', status: 'not_collected', summary: null },
    ],
    sentiment: null,
    domains: [],
    partial: true,
    lockedCitationCount: 0,
    lockedDomainCount: 0,
  },
}
let visibility: EventTarget & { hidden: boolean }
const scope = () => effectScope()
let activeScope: ReturnType<typeof scope> | undefined
const flush = async () => {
  await Promise.resolve()
  await nextTick()
  await Promise.resolve()
}
beforeEach(() => {
  vi.useFakeTimers()
  vi.resetAllMocks()
  setActivePinia(createPinia())
  visibility = Object.assign(new EventTarget(), { hidden: false })
  vi.stubGlobal('document', visibility)
  vi.stubGlobal('localStorage', storageFixture())
})
afterEach(() => {
  activeScope?.stop()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe('体检报告读取', () => {
  it('生成期间定时读取，隐藏页暂停，可见后恢复，就绪后停止', async () => {
    vi.mocked(freeCheckApi.get)
      .mockResolvedValueOnce(pending)
      .mockResolvedValueOnce(pending)
      .mockResolvedValue(ready)
    activeScope = scope()
    const state = activeScope.run(() => reports.useFreeCheckReport(() => first))!
    await flush()
    expect(state.result.value?.report).toBeNull()
    await vi.advanceTimersByTimeAsync(10_000)
    expect(freeCheckApi.get).toHaveBeenCalledTimes(2)
    visibility.hidden = true
    visibility.dispatchEvent(new Event('visibilitychange'))
    await vi.advanceTimersByTimeAsync(60_000)
    expect(freeCheckApi.get).toHaveBeenCalledTimes(2)
    visibility.hidden = false
    visibility.dispatchEvent(new Event('visibilitychange'))
    await flush()
    expect(state.result.value?.status).toBe('ready')
    expect(freeCheckApi.claim).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(60_000)
    expect(freeCheckApi.get).toHaveBeenCalledTimes(3)
    expect(lastFreeCheck()?.token).toBe(first)
  })
  it('链接、会话变更同步清除旧回答，丢弃已中止但迟到的完整响应', async () => {
    const token = ref(first),
      delayed = deferred<Schema<'FreeCheckResult'>>()
    vi.mocked(freeCheckApi.get)
      .mockResolvedValueOnce(ready)
      .mockImplementationOnce(() => delayed.promise)
      .mockResolvedValueOnce(pending)
    activeScope = scope()
    const state = activeScope.run(() => reports.useFreeCheckReport(() => token.value))!
    await flush()
    expect(state.result.value?.unlocked).toBe(true)
    useUserStore().reset()
    expect(state.result.value).toBeNull()
    await nextTick()
    token.value = second
    await flush()
    delayed.resolve(ready)
    await flush()
    expect(state.result.value).toEqual(pending)
    expect(lastFreeCheck()?.token).toBe(second)
    expect(vi.mocked(freeCheckApi.get).mock.calls[1]?.[1]?.aborted).toBe(true)
  })
  it('未登录进入有效链接后，登录会重新读取并登记认领', async () => {
    vi.mocked(freeCheckApi.get).mockResolvedValueOnce(pending).mockResolvedValueOnce(ready)
    activeScope = scope()
    const state = activeScope.run(() => reports.useFreeCheckReport(() => first))!
    await flush()
    expect(freeCheckApi.claim).not.toHaveBeenCalled()
    useUserStore().$patch({ userInfo: userFixture, sessionRevision: 1 })
    await flush()
    expect(state.result.value?.unlocked).toBe(true)
    expect(freeCheckApi.claim).toHaveBeenCalledTimes(1)
  })
  it('报告解锁后立即离开，仍保留已经发出的首次认领', async () => {
    const claim = deferred<void>()
    vi.mocked(freeCheckApi.get).mockResolvedValue(ready)
    vi.mocked(freeCheckApi.claim).mockReturnValue(claim.promise)
    activeScope = scope()
    activeScope.run(() => reports.useFreeCheckReport(() => first))
    await flush()
    expect(freeCheckApi.claim).toHaveBeenCalledTimes(1)
    activeScope.stop()
    const signal = vi.mocked(freeCheckApi.claim).mock.calls[0]?.[1]
    expect(signal?.aborted ?? false).toBe(false)
    claim.resolve()
    await flush()
  })
  it('以再次可见时的服务器会话为准，跨页登录及过期同步到导航，隐藏期间清掉全文', async () => {
    const user = useUserStore()
    user.reset()
    vi.mocked(authApi.me).mockResolvedValue(userFixture)
    vi.mocked(freeCheckApi.get).mockResolvedValue(ready)
    activeScope = scope()
    const state = activeScope.run(() => reports.useFreeCheckReport(() => first))!
    await flush()
    await flush()
    expect(user.userInfo?.userId).toBe(userFixture.userId)
    expect(state.result.value?.unlocked).toBe(true)
    visibility.hidden = true
    visibility.dispatchEvent(new Event('visibilitychange'))
    expect(state.result.value).toBeNull()
    vi.mocked(freeCheckApi.get).mockResolvedValue({ ...ready, unlocked: false })
    visibility.hidden = false
    visibility.dispatchEvent(new Event('visibilitychange'))
    await flush()
    await flush()
    expect(state.result.value?.unlocked).toBe(false)
    expect(user.userInfo).toBeNull()
  })
  it('生成时网络中断后自动重试，过期后停止并清理该链接', async () => {
    vi.mocked(freeCheckApi.get)
      .mockResolvedValueOnce(pending)
      .mockRejectedValueOnce(new ApiError('暂时不可用', 503, 'FREE_CHECK_UNAVAILABLE'))
      .mockRejectedValueOnce(new ApiError('已过期', 410, 'FREE_CHECK_EXPIRED'))
    activeScope = scope()
    const state = activeScope.run(() => reports.useFreeCheckReport(() => first))!
    await flush()
    await vi.advanceTimersByTimeAsync(10_000)
    expect(state.failure.value?.status).toBe(503)
    await vi.advanceTimersByTimeAsync(30_000)
    expect(state.failure.value?.status).toBe(410)
    expect(lastFreeCheck()).toBeNull()
    expect(freeCheckApi.get).toHaveBeenCalledTimes(3)
  })
})

async function render(
  result: Schema<'FreeCheckResult'> | null,
  failure: { status: number; message: string } | null = null,
) {
  vi.spyOn(reports, 'useFreeCheckReport').mockReturnValueOnce({
    result: shallowRef(result),
    failure: ref(failure),
    load: vi.fn(),
  })
  const pinia = createPinia()
  const stub = { render: () => null }
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { name: 'FreeCheckReport', path: '/check/:token', component: Report },
      { name: 'Login', path: '/login', component: stub },
      { name: 'Register', path: '/register', component: stub },
      { path: '/', component: stub },
      { path: '/overview', component: stub },
      { path: '/subscription', component: stub },
    ],
  })
  await router.push(`/check/${first}`)
  const app = createSSRApp(Report).use(pinia).use(router)
  return renderToString(app)
}

describe('体检报告展示', () => {
  it('生成期间只显示进度，不渲染平台与部分回答', async () => {
    const html = await render({ ...ready, status: 'generating' })
    expect(html).toContain('正在生成报告')
    expect(html).not.toContain('公开摘要')
    expect(html).not.toContain('豆包')
    expect(html).not.toContain('青山牌')
    expect(html).not.toMatch(/分钟|\d+\s*秒/)
  })
  it('访客看到摘要、零、无回答和未采集；未判定时没有情感区，注册链接回到该报告', async () => {
    const html = await render({ ...ready, unlocked: false })
    for (const value of [
      '公开摘要',
      '未采集',
      '无回答',
      '0 条引用',
      '部分检测未采集',
      '注册解锁完整报告',
      '批量监控 50 个词',
      '3 个 AI 平台',
    ])
      expect(html).toContain(value)
    for (const value of [
      '回答如何评价你的品牌',
      '已解锁私有全文',
      'https://example.test/full',
      '无链接资料',
    ])
      expect(html).not.toContain(value)
    expect(html).toContain('redirect=/check/' + first)
  })
  it('完整报告能展开回答和链接，外链不发送引用页，情感只显示已判定数据', async () => {
    const html = await render({
      ...ready,
      report: { ...ready.report!, sentiment: { positive: 1, neutral: 0, negative: 0, total: 1 } },
    })
    for (const value of [
      '已解锁私有全文',
      'https://example.test/full',
      'noopener noreferrer',
      'no-referrer',
      '无链接资料',
      '回答如何评价你的品牌',
    ])
      expect(html).toContain(value)
    expect(html).not.toContain('javascript:')
    expect(html).not.toContain('注册解锁完整报告')
  })
  it('只在品牌与竞品都被提及时说明两者先后，不显示名次', async () => {
    const both = { ...answered, competitorMentioned: true }
    const html = await render({
      ...ready,
      report: {
        ...ready.report!,
        matrix: [
          { ...both, brandRank: 1 },
          { ...both, engine: 'kimi', displayName: 'Kimi', brandRank: 2 },
          // 旧缓存里只提及品牌的回答可能仍带 1。
          { ...answered, engine: 'qwen', displayName: '千问', brandRank: 1 },
        ],
      },
    })
    expect(html.match(/先于竞品被提及/g)).toHaveLength(1)
    expect(html.match(/晚于竞品被提及/g)).toHaveLength(1)
    expect(html).not.toMatch(/第\s*\d+\s*名/)
  })
  it.each([
    [404, '未找到这份报告'],
    [410, '体检报告已过期'],
    [503, '暂时无法读取报告'],
  ] as const)('HTTP %s 有对应提示', async (status, title) => {
    const html = await render(null, { status, message: '服务提示' })
    expect(html).toContain(title)
    expect(html).toContain(status === 503 ? '重新读取' : '返回首页')
  })
})
