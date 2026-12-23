import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { effectScope, nextTick, ref } from 'vue'
import { parse } from '@vue/compiler-sfc'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Schema } from '@/types'
import { taskStatusParams } from '@/api/answer'
import { EMPTY_FILTERS, filtersFromQuery, type AnswerFilters } from '@/views/ModelAnswer/logic'
import { useAnswerList } from '@/views/ModelAnswer/useAnswerList'
import {
  baselineAction,
  buildTaskStatusParams,
  formatClock,
  newAnswerCount,
  normalizeTaskStatus,
  TASK_STATUS_ACTIVE_MS,
  TASK_STATUS_IDLE_MS,
  taskStatusDelay,
  taskStatusScopeKey,
  useTaskStatus,
  type TaskStatusFetcher,
} from '@/views/ModelAnswer/useTaskStatus'
import { answerTaskStatus } from './answer-records-fixture.mjs'

type View = Schema<'MonitoringTaskStatusView'>

const mocks = vi.hoisted(() => ({
  records: vi.fn(),
  route: { query: {} as Record<string, string> },
  brand: { currentBrandId: 'site', currentBrand: { timeZone: 'Asia/Shanghai' } },
}))

vi.mock('vue-sonner', () => ({ toast: vi.fn() }))
vi.mock('@/api/answer', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/api/answer')>()),
  monitoringApi: { records: mocks.records, taskStatus: vi.fn() },
}))
vi.mock('vue-router', () => ({
  useRoute: () => mocks.route,
  useRouter: () => ({ replace: vi.fn() }),
}))
vi.mock('@/stores/user', () => ({ useUserStore: () => ({ contextKey: 'team' }) }))
vi.mock('@/stores/brand', () => ({ useBrandStore: () => mocks.brand }))
vi.mock('@/composables/brandScope', () => ({ brandChangedSinceLastPage: () => false }))

const ROOT = resolve(__dirname, '..')
const read = (path: string) => readFileSync(resolve(ROOT, path), 'utf8')
const flush = async () => {
  for (let index = 0; index < 5; index++) await Promise.resolve()
  await nextTick()
}

function view(live: Partial<View['live']> = {}, window: Partial<View['window']> = {}): View {
  const counts = {
    queued: 0,
    running: 0,
    analyzing: 0,
    analyzingMentions: 0,
    analyzingReputation: 0,
    ...live,
  }
  return {
    asOf: '2026-12-07T08:00:05Z',
    active: Number(counts.queued) + Number(counts.running) + Number(counts.analyzing) > 0,
    live: counts,
    window: { completed: 10, failed: 0, notCollected: 0, ...window },
  }
}

interface Timer {
  fn: () => void
  ms: number
}

function setup(options: { fetcher?: TaskStatusFetcher; context?: string } = {}) {
  const context = ref(options.context ?? 'team:site')
  const scope = ref('all')
  const visible = ref(true)
  const timers: Timer[] = []
  let onVisibility: () => void = () => {}
  const api = vi.fn<TaskStatusFetcher>(options.fetcher ?? (() => Promise.resolve(view())))
  const seen: number[] = []
  const effect = effectScope()
  const status = effect.run(() =>
    useTaskStatus({
      contextKey: () => context.value,
      siteId: () => 'site',
      scopeKey: () => scope.value,
      params: () => ({
        collectionScope: 'all',
        engine: scope.value === 'all' ? undefined : [scope.value],
      }),
      onData: (counts) => seen.push(counts.completed),
      api,
      isVisible: () => visible.value,
      subscribeVisibility: (handler) => {
        onVisibility = handler
        return () => {
          onVisibility = () => {}
        }
      },
      setTimer: (fn, ms) => {
        const entry = { fn, ms }
        timers.push(entry)
        return entry
      },
      clearTimer: (handle) => {
        const index = timers.indexOf(handle as Timer)
        if (index >= 0) timers.splice(index, 1)
      },
      now: () => Date.parse('2026-12-07T08:00:00Z'),
    }),
  )!
  return {
    status,
    api,
    timers,
    context,
    scope,
    visible,
    seen,
    async fire() {
      const due = timers.splice(0)
      for (const timer of due) timer.fn()
      await flush()
    },
    setVisible(value: boolean) {
      visible.value = value
      onVisibility()
    },
    stop: () => effect.stop(),
  }
}

describe('useTaskStatus 轮询', () => {
  it('有活跃任务时 15 秒、全部为 0 时 60 秒轮询', async () => {
    const responses = [view({ queued: 2 }), view()]
    const h = setup({ fetcher: () => Promise.resolve(responses.shift() ?? view()) })
    await flush()
    expect(h.api).toHaveBeenCalledTimes(1)
    expect(h.status.data.value).toMatchObject({ active: true, queued: 2 })
    expect(h.timers.map((timer) => timer.ms)).toEqual([TASK_STATUS_ACTIVE_MS])
    await h.fire()
    expect(h.api).toHaveBeenCalledTimes(2)
    expect(h.status.data.value?.active).toBe(false)
    expect(h.timers.map((timer) => timer.ms)).toEqual([TASK_STATUS_IDLE_MS])
    expect(h.status.updatedAt.value).toBe(Date.parse('2026-12-07T08:00:05Z'))
    h.stop()
    expect(h.timers).toEqual([])
  })

  it('页面隐藏时到点不请求只续期；重新可见时立即请求', async () => {
    const h = setup({ fetcher: () => Promise.resolve(view({ running: 1 })) })
    await flush()
    expect(h.api).toHaveBeenCalledTimes(1)
    h.visible.value = false
    await h.fire()
    await h.fire()
    expect(h.api).toHaveBeenCalledTimes(1)
    expect(h.timers).toHaveLength(1)
    h.setVisible(true)
    await flush()
    expect(h.api).toHaveBeenCalledTimes(2)
    // 立即请求取代了排队中的定时器，只保留一条新的轮询。
    expect(h.timers.map((timer) => timer.ms)).toEqual([TASK_STATUS_ACTIVE_MS])
    h.stop()
  })

  it('隐藏期间切换筛选不请求，可见后按新筛选请求', async () => {
    const h = setup()
    await flush()
    h.visible.value = false
    h.scope.value = 'doubao'
    await flush()
    expect(h.api).toHaveBeenCalledTimes(1)
    expect(h.status.data.value).toBeNull()
    h.setVisible(true)
    await flush()
    expect(h.api).toHaveBeenCalledTimes(2)
    expect(h.api.mock.calls[1]![1]).toMatchObject({ engine: ['doubao'] })
    h.stop()
  })

  it('失败时保留上一份数字、标记错误，按 15s / 30s / 60s / 60s 退避，成功后恢复', async () => {
    let fail = false
    const h = setup({
      fetcher: () =>
        fail
          ? Promise.reject(new Error('503'))
          : Promise.resolve(view({ queued: 1 }, { completed: 7 })),
    })
    await flush()
    fail = true
    const delays: number[] = []
    for (let attempt = 0; attempt < 4; attempt++) {
      await h.fire()
      delays.push(h.timers[0]!.ms)
      expect(h.status.error.value).toBe(true)
      expect(h.status.data.value).toMatchObject({ queued: 1, completed: 7 })
    }
    expect(delays).toEqual([15_000, 30_000, 60_000, 60_000])
    fail = false
    await h.fire()
    expect(h.status.error.value).toBe(false)
    expect(h.timers.map((timer) => timer.ms)).toEqual([TASK_STATUS_ACTIVE_MS])
    h.stop()
  })

  it('切换筛选时取消在途请求、清空旧数字，迟到的旧响应被丢弃', async () => {
    const pending: { resolve: (value: View) => void; signal: AbortSignal }[] = []
    const h = setup({
      fetcher: (_site, _params, signal) =>
        new Promise<View>((resolve) => {
          pending.push({ resolve, signal })
        }),
    })
    await flush()
    pending[0]!.resolve(view({ queued: 5 }, { completed: 50 }))
    await flush()
    expect(h.status.data.value?.completed).toBe(50)
    await h.fire()
    expect(pending).toHaveLength(2)
    h.scope.value = 'doubao'
    await flush()
    expect(pending[1]!.signal.aborted).toBe(true)
    expect(h.status.data.value).toBeNull()
    expect(pending).toHaveLength(3)
    pending[2]!.resolve(view({ queued: 1 }, { completed: 3 }))
    pending[1]!.resolve(view({ queued: 9 }, { completed: 99 }))
    await flush()
    expect(h.status.data.value).toMatchObject({ queued: 1, completed: 3 })
    expect(h.seen).toEqual([50, 3])
    h.stop()
  })

  it('切换品牌清空数字并重新请求；未选品牌时不请求', async () => {
    let calls = 0
    const h = setup({
      context: '',
      fetcher: () =>
        ++calls === 1 ? Promise.resolve(view({ queued: 1 })) : new Promise<View>(() => {}),
    })
    await flush()
    expect(h.api).not.toHaveBeenCalled()
    expect(h.timers).toEqual([])
    h.context.value = 'team:site'
    await flush()
    expect(h.api).toHaveBeenCalledTimes(1)
    expect(h.status.data.value?.queued).toBe(1)
    h.context.value = 'team:other'
    await flush()
    expect(h.api).toHaveBeenCalledTimes(2)
    expect(h.status.data.value).toBeNull()
    expect(h.status.updatedAt.value).toBeNull()
    h.context.value = ''
    await flush()
    expect(h.api).toHaveBeenCalledTimes(2)
    expect(h.timers).toEqual([])
    h.stop()
  })

  it('列表新快照加载后的基线：已有并发结果直接采用、并发请求在途时等待、只有更早的结果才补请求一次', async () => {
    const T = Date.parse('2026-12-07T08:00:00Z')
    const pending: { resolve: (value: View) => void }[] = []
    const h = setup({
      fetcher: () =>
        new Promise<View>((resolve) => {
          pending.push({ resolve })
        }),
    })
    await flush()
    const applied: number[] = []
    const apply = (sample: { counts: { completed: number } }) => applied.push(sample.counts.completed)
    // 并发请求在途（与列表首页同时发出）：不补请求，等它返回。
    h.status.settleBaseline(T, apply)
    await flush()
    expect(h.api).toHaveBeenCalledTimes(1)
    expect(applied).toEqual([])
    pending[0]!.resolve(view({}, { completed: 20 }))
    await flush()
    // 结果已到且不早于列表请求：直接采用，不补请求。
    h.status.settleBaseline(T, apply)
    expect(applied).toEqual([20])
    expect(h.api).toHaveBeenCalledTimes(1)
    // 只有列表请求之前的结果（如点击刷新后）：补请求一次。
    h.status.settleBaseline(T + 1, apply)
    await flush()
    expect(h.api).toHaveBeenCalledTimes(2)
    expect(applied).toEqual([20])
    h.stop()
  })

  it('同内容的筛选重新赋值不触发请求', async () => {
    const h = setup()
    await flush()
    h.scope.value = 'all'
    await flush()
    expect(h.api).toHaveBeenCalledTimes(1)
    h.stop()
  })
})

describe('任务透视纯函数', () => {
  it('计数统一成数字（int64 字符串、缺失按 0），active 缺失时按实时三项推导', () => {
    const counts = normalizeTaskStatus({
      asOf: '',
      live: {
        queued: '3',
        running: 0,
        analyzing: '2',
        analyzingMentions: 1,
        analyzingReputation: 2,
      },
      window: { completed: '12', failed: 1, notCollected: 2 },
    } as unknown as View)
    expect(counts).toEqual({
      active: true,
      queued: 3,
      running: 0,
      analyzing: 2,
      analyzingMentions: 1,
      analyzingReputation: 2,
      completed: 12,
      failed: 1,
      notCollected: 2,
    })
  })

  it('轮询间隔与退避', () => {
    expect(taskStatusDelay(true, 0)).toBe(15_000)
    expect(taskStatusDelay(false, 0)).toBe(60_000)
    expect([1, 2, 3, 4, 9].map((failures) => taskStatusDelay(false, failures))).toEqual([
      15_000, 30_000, 60_000, 60_000, 60_000,
    ])
  })

  it('新回答数 = 已完成 − 基线，基线或数字未知、或未增加时为 0', () => {
    expect(newAnswerCount(12, 10)).toBe(2)
    expect(newAnswerCount(10, 10)).toBe(0)
    expect(newAnswerCount(8, 10)).toBe(0)
    expect(newAnswerCount(12, null)).toBe(0)
    expect(newAnswerCount(undefined, 10)).toBe(0)
  })

  it('基线决策：use / wait / refresh', () => {
    const counts = normalizeTaskStatus(view())
    expect(baselineAction(100, { counts, requestedAt: 100 }, null)).toBe('use')
    expect(baselineAction(100, { counts, requestedAt: 99 }, 100)).toBe('wait')
    expect(baselineAction(100, { counts, requestedAt: 99 }, 99)).toBe('refresh')
    expect(baselineAction(100, null, null)).toBe('refresh')
  })

  it('更新时间显示 HH:mm:ss', () => {
    expect(formatClock(new Date(2026, 11, 7, 9, 5, 3).getTime())).toBe('09:05:03')
  })

  it('请求参数与列表同一组来源筛选与窗口，不带列表专属条件与设备；固定按 all', () => {
    const filters: AnswerFilters = {
      ...EMPTY_FILTERS,
      engines: ['doubao'],
      search: '管道',
      mention: 'mentioned',
      tags: ['tag-0'],
      promptIds: ['p1'],
      provider: 'app_collector',
      captureMode: 'app',
      snapshotToken: 'seed',
      sentiment: 'positive',
    }
    const window = {
      from: '2026-12-01T00:00:00Z',
      to: '2026-12-07T00:00:00Z',
      days: 7,
      timeZone: 'Asia/Shanghai',
    }
    expect(buildTaskStatusParams(filters, window)).toEqual({
      from: window.from,
      to: window.to,
      timeZone: 'Asia/Shanghai',
      collectionScope: 'all',
      engine: ['doubao'],
      provider: ['app_collector'],
      captureMode: ['app'],
    })
    // 旧深链的 device 与非 all 口径在解析时已丢弃，任务透视同样不带。
    const legacy = filtersFromQuery({ device: 'android', collectionScope: 'web', engine: 'doubao' }).filters
    expect(buildTaskStatusParams(legacy, window)).toEqual({
      from: window.from,
      to: window.to,
      timeZone: 'Asia/Shanghai',
      collectionScope: 'all',
      engine: ['doubao'],
    })
    expect(taskStatusScopeKey(legacy)).toBe(taskStatusScopeKey({ ...EMPTY_FILTERS, engines: ['doubao'] }))
    expect(
      buildTaskStatusParams({ ...EMPTY_FILTERS, collectionScope: 'all' }, window),
    ).toMatchObject({
      collectionScope: 'all',
    })
    expect(
      buildTaskStatusParams({ ...EMPTY_FILTERS, windowStart: 'a', windowEnd: 'b' }, window),
    ).toMatchObject({
      from: 'a',
      to: 'b',
    })
    // 筛选键不含窗口终点：预设窗口每次请求按当时时刻计算，不因时间推进而重复触发。
    expect(taskStatusScopeKey(EMPTY_FILTERS)).toBe(
      taskStatusScopeKey({ ...EMPTY_FILTERS, search: 'x' }),
    )
    expect(taskStatusScopeKey(EMPTY_FILTERS)).not.toBe(
      taskStatusScopeKey({ ...EMPTY_FILTERS, engines: ['doubao'] }),
    )
  })

  it('接口层只发送白名单参数并默认全渠道', () => {
    const params = taskStatusParams({
      engine: ['doubao'],
      provider: [],
      from: 'a',
      snapshotToken: 'x',
      search: 'y',
      cursor: 'z',
      tag: ['t'],
    } as never)
    expect(params).toEqual({ engine: ['doubao'], from: 'a', collectionScope: 'all' })
    expect(taskStatusParams({ collectionScope: 'all' })).toEqual({ collectionScope: 'all' })
    expect(taskStatusParams({ device: 'android' } as never)).toEqual({ collectionScope: 'all' })
  })
})

describe('列表的新回答基线与 reloadFresh', () => {
  let scope = effectScope()
  const page = (ids: string[], token: string) => ({
    items: ids.map((checkId) => ({ checkId })),
    totalCount: ids.length,
    nextCursor: null,
    meta: { snapshotToken: token },
  })
  beforeEach(() => {
    scope = effectScope()
    mocks.records.mockReset()
    mocks.route.query = {}
  })
  afterEach(() => scope.stop())

  it('首页加载后第一份已完成数作为基线；点击刷新丢弃快照重载首页、保留筛选与选中，提示消失', async () => {
    mocks.records
      .mockResolvedValueOnce(page(['a', 'b'], 'snap-1'))
      .mockResolvedValueOnce(page(['a', 'b'], 'snap-2'))
      .mockResolvedValueOnce(page(['new', 'a', 'b'], 'snap-3'))
    const list = scope.run(useAnswerList)!
    list.observeCompleted(4, Date.now()) // 列表加载前到达的数字不作为基线
    await vi.waitFor(() => expect(list.loaded.value).toBe(true))
    expect(list.freshLoads.value).toBe(1)
    expect(list.completedBaseline.value).toBeNull()
    // 早于首页请求发出的任务透视结果可能少计列表已包含的回答，不作基线。
    list.observeCompleted(9, list.baselineSince() - 1)
    expect(list.completedBaseline.value).toBeNull()
    list.observeCompleted(10, list.baselineSince())
    list.observeCompleted(12, Date.now())
    expect(list.completedBaseline.value).toBe(10)
    expect(newAnswerCount(12, list.completedBaseline.value)).toBe(2)

    list.filters.value = { ...list.filters.value, engines: ['doubao'] }
    await vi.waitFor(() => expect(list.freshLoads.value).toBe(2))
    list.select('b')
    list.reloadFresh()
    expect(list.completedBaseline.value).toBeNull()
    expect(newAnswerCount(12, list.completedBaseline.value)).toBe(0)
    await vi.waitFor(() => expect(list.freshLoads.value).toBe(3))
    const params = mocks.records.mock.calls[2]![1]
    expect(params).toMatchObject({ engine: ['doubao'], collectionScope: 'all' })
    expect(params).not.toHaveProperty('snapshotToken')
    expect(params).not.toHaveProperty('cursor')
    expect(list.filters.value.engines).toEqual(['doubao'])
    expect(list.selectedCheckId.value).toBe('b')
    list.observeCompleted(12, Date.now())
    expect(newAnswerCount(12, list.completedBaseline.value)).toBe(0)
  })
})

describe('任务透视夹具与视图', () => {
  const query = (entries: Record<string, string>) => new URLSearchParams(entries)
  const DAY = 86_400_000
  const range = (days: number) => ({
    from: new Date(Date.now() - days * DAY).toISOString(),
    to: new Date(Date.now()).toISOString(),
  })

  it('实时数随模型变化、已完成随日期变化，含活跃与失败场景；列表专属参数 400', () => {
    type Body = View & { error?: { code: string } }
    const all7 = answerTaskStatus<Body>(query({ collectionScope: 'all', ...range(7) })).body
    const all30 = answerTaskStatus<Body>(query({ collectionScope: 'all', ...range(30) })).body
    const doubao7 = answerTaskStatus<Body>(
      query({ collectionScope: 'all', engine: 'doubao', ...range(7) }),
    ).body
    const idle = answerTaskStatus<Body>(
      query({ collectionScope: 'all', engine: 'tencent_yuanbao', ...range(7) }),
    ).body
    expect(all7.active).toBe(true)
    expect(all7.live).toEqual(all30.live)
    expect(Number(all30.window.completed)).toBeGreaterThan(Number(all7.window.completed))
    expect(doubao7.live).not.toEqual(all7.live)
    expect(idle.active).toBe(false)
    expect(Number(all30.window.failed)).toBeGreaterThan(0)
    expect(Number(idle.window.failed) + Number(idle.window.notCollected)).toBe(0)
    const rejected = answerTaskStatus<Body>(query({ search: 'x' }))
    expect(rejected.status).toBe(400)
    expect(rejected.body.error?.code).toBe('INVALID_FILTER')
  })

  it('状态组件：只有排队中 / 执行中 / 解析中三项实时数量，放在页面右上角，带刷新按钮', () => {
    const source = read('src/views/ModelAnswer/components/TaskStatusBar.vue')
    expect(parse(source).errors).toEqual([])
    expect(source).toContain("from '@/components/common/tag'")
    expect(source).toContain("from '@/components/ui/tooltip'")
    expect(source).toMatch(/animate-spin/)
    for (const text of [
      '排队中',
      '执行中',
      '解析中',
      '提及与排名解析',
      '口碑判定',
      '状态暂不可用',
      '条新回答',
      'aria-label="刷新"',
      '今日任务采集已完成',
      '积分不足，影响数据采集',
      '今日对话任务因积分不足未启动。补充积分后，请点击右侧刷新按钮重新检查状态。',
      '监控未开启',
      '暂无可采集的模型',
      '项未采到',
      '等待下一轮采集',
    ])
      expect(source, text).toContain(text)
    // 没有活跃任务且已有采集完成度结论时收起三项，只显示一枚结论标签；结论未返回时保留三项（结论渲染见 model-answer-today-collection）。
    expect(source).toMatch(/const idle = computed\(\(\) => props\.status !== null && !props\.status\.active\)/)
    expect(source).toMatch(/if \(!idle\.value \|\| !c\) return null/)
    for (const tone of ['bad', 'neutral', 'warn', 'good']) expect(source).toContain(`tone: '${tone}'`)
    expect(source).toMatch(
      /<Tooltip v-if="verdict">[\s\S]*<template v-else>\s*<Tooltip v-for="pill in pills"/,
    )
    // 已完成数、失败/未采集与更新时间不再展示。
    const template = source.slice(source.indexOf('<template>'))
    for (const text of ['失败', '未采集', '更新于', '任务透视', 'completed', 'failed'])
      expect(template + source.slice(source.indexOf('const pills')), text).not.toContain(text)
    expect(source).not.toMatch(/v-html=|#[0-9a-fA-F]{3,6}\b/)
    const page = read('src/views/ModelAnswer/index.vue')
    // 筛选栏与状态同在卡片顶部一行：状态排在筛选之后（宽屏靠右上角），左栏只剩列表与分页。
    const header = page.slice(page.indexOf('<header'), page.indexOf('</header>'))
    expect(header.indexOf('<TaskStatusBar')).toBeGreaterThan(header.indexOf('<AnswerFilters'))
    const aside = page.slice(page.indexOf('<aside'), page.indexOf('</aside>'))
    expect(aside).toContain('<AnswerListItem')
    expect(aside).toContain('<AnswerPager')
    expect(aside).not.toMatch(/<AnswerFilters|<TaskStatusBar/)
    expect(page).toMatch(/@refresh="refreshAll"/)
  })
})
