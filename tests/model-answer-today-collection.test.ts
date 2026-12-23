import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { createSSRApp, effectScope, h, nextTick, ref } from 'vue'
import { renderToString } from 'vue/server-renderer'
import { describe, expect, it, vi } from 'vitest'
import type { Schema } from '@/types'
import { TooltipProvider } from '@/components/ui/tooltip'
import TaskStatusBar from '@/views/ModelAnswer/components/TaskStatusBar.vue'
import type { TaskStatusCounts } from '@/views/ModelAnswer/useTaskStatus'
import {
  coverageConclusion,
  TODAY_COLLECTION_RECHECK_MS,
  todayRunCreditInsufficient,
  useTodayCollection,
  type CoverageConclusion,
  type CoverageFetcher,
} from '@/views/ModelAnswer/useTodayCollection'

type CoverageView = Schema<'CollectionCoverageView'>
type SlotStatus = Schema<'CollectionCoverageSlotStatus'>
type Counts = Schema<'CollectionCoverageCounts'>
type ApiView = NonNullable<CoverageView['api']>
type AppPlatform = NonNullable<CoverageView['app']>['platforms'][number]

const flush = async () => {
  for (let index = 0; index < 5; index++) await Promise.resolve()
  await nextTick()
}

function counts(overrides: Partial<Record<keyof Counts, number>> = {}): Counts {
  return {
    expected: 0,
    succeeded: 0,
    inProgress: 0,
    failed: 0,
    notGenerated: 0,
    notYetScheduled: 0,
    ...overrides,
  }
}

function apiView(overrides: Partial<ApiView> = {}): ApiView {
  return {
    counts: counts({ expected: 4, succeeded: 4 }),
    estimatedBackfillCredits: null,
    localDate: '2026-12-12',
    missing: [],
    slot: { status: 'completed', code: null },
    state: 'active',
    timeZone: 'Asia/Shanghai',
    ...overrides,
  }
}

function platform(overrides: Partial<AppPlatform> = {}): AppPlatform {
  return {
    counts: counts({ expected: 2, succeeded: 2 }),
    cycleEndsAt: null,
    cycleStartsAt: null,
    engine: 'doubao',
    excludedPrompts: [],
    lastCycleNotCollected: 0,
    missing: [],
    ...overrides,
  }
}

function view(api: ApiView | null, platforms: AppPlatform[] | null = null): CoverageView {
  return {
    generatedAt: '2026-12-12T02:00:00Z',
    api,
    app: platforms === null ? null : { estimatedBackfillCredits: null, platforms },
  }
}

function coverage(status: SlotStatus | null, code: string | null = null): CoverageView {
  return view(status === null ? null : apiView({ slot: { status, code } }))
}

function setup(fetcher: CoverageFetcher) {
  const context = ref('team:site')
  let clock = 1_000_000
  const api = vi.fn(fetcher)
  const scope = effectScope()
  const today = scope.run(() =>
    useTodayCollection({
      contextKey: () => context.value,
      siteId: () => 'site',
      api,
      now: () => clock,
    }),
  )!
  return {
    api,
    context,
    today,
    advance: (ms: number) => (clock += ms),
    stop: () => scope.stop(),
  }
}

const noCredit = () => coverage('skipped', 'CREDIT_INSUFFICIENT')

describe('今日采集结论', () => {
  const missingItem = (status: 'failed' | 'not_generated', reasonCode: string | null) => ({
    device: null,
    engine: 'chatgpt',
    promptId: '00000000-0000-0000-0000-000000000001',
    provider: 'cloro',
    reasonCode,
    status,
    targetKey: 'cloro:chatgpt',
  })
  const appMissing = (reasonCode: string | null) => ({
    promptId: '00000000-0000-0000-0000-000000000002',
    reasonCode,
    status: 'not_generated' as const,
  })

  it('未请求或请求失败（null）不给结论', () => {
    expect(coverageConclusion(null)).toBeNull()
    expect(coverageConclusion(undefined)).toBeNull()
  })

  it('积分不足：主时隙整轮跳过，或 API / App 缺失原因码含 CREDIT_INSUFFICIENT；优先于其他结论', () => {
    expect(coverageConclusion(coverage('skipped', 'CREDIT_INSUFFICIENT'))).toEqual({
      kind: 'credit',
    })
    const apiMissing = apiView({
      counts: counts({ expected: 4, succeeded: 2, notGenerated: 2 }),
      missing: [missingItem('not_generated', 'CREDIT_INSUFFICIENT')],
    })
    expect(coverageConclusion(view(apiMissing))).toEqual({ kind: 'credit' })
    const appOnly = platform({
      counts: counts({ expected: 2, notGenerated: 2 }),
      missing: [appMissing('CREDIT_INSUFFICIENT')],
    })
    expect(coverageConclusion(view(null, [appOnly]))).toEqual({ kind: 'credit' })
    // 监控未开启但 App 缺失因积分不足：仍判积分不足。
    expect(
      coverageConclusion(view(apiView({ state: 'not_started', counts: counts() }), [appOnly])),
    ).toEqual({ kind: 'credit' })
  })

  it('监控未开启：API not_started 且没有 App 平台', () => {
    const notStarted = apiView({
      state: 'not_started',
      counts: counts(),
      slot: { status: 'not_generated', code: null },
    })
    expect(coverageConclusion(view(notStarted))).toEqual({ kind: 'not_started' })
    expect(coverageConclusion(view(notStarted, []))).toEqual({ kind: 'not_started' })
    // 有 App 平台时按计数判定，不显示「监控未开启」。
    expect(coverageConclusion(view(notStarted, [platform()]))).toEqual({ kind: 'done' })
  })

  it('暂无可采集的模型：API 与 App 的应采合计为 0', () => {
    expect(coverageConclusion(view(null))).toEqual({ kind: 'no_models' })
    expect(coverageConclusion(view(apiView({ counts: counts() })))).toEqual({ kind: 'no_models' })
    expect(
      coverageConclusion(view(apiView({ counts: counts() }), [platform({ counts: counts() })])),
    ).toEqual({ kind: 'no_models' })
    // 接口把 int32 序列化为字符串时同样相加。
    const stringly = { ...counts(), expected: '0' } as unknown as Counts
    expect(coverageConclusion(view(apiView({ counts: stringly })))).toEqual({ kind: 'no_models' })
  })

  it('有缺失：失败 + 未生成合计（API 与 App 相加），优先于等待', () => {
    const api = apiView({
      counts: counts({ expected: 6, succeeded: 2, failed: 1, notGenerated: 1, notYetScheduled: 2 }),
      missing: [
        missingItem('failed', 'CLORO_TIMEOUT'),
        missingItem('not_generated', 'NOT_IN_SLOT'),
      ],
    })
    const app = platform({
      counts: { ...counts({ expected: 3, succeeded: 1 }), failed: '2' } as unknown as Counts,
      missing: [appMissing('APP_NOT_COLLECTED_TIMEOUT'), appMissing(null)],
    })
    expect(coverageConclusion(view(api, [app]))).toEqual({ kind: 'missing', count: 4 })
  })

  it('等待下一轮：只剩未到采集时间的组合', () => {
    const api = apiView({ counts: counts({ expected: 4, succeeded: 1, notYetScheduled: 3 }) })
    expect(coverageConclusion(view(api, [platform()]))).toEqual({ kind: 'waiting' })
    expect(
      coverageConclusion(
        view(null, [platform({ counts: counts({ expected: 2, notYetScheduled: 2 }) })]),
      ),
    ).toEqual({ kind: 'waiting' })
  })

  it('已完成：应采全部已采；仍有进行中的组合时不判定完成', () => {
    expect(coverageConclusion(coverage('completed'))).toEqual({ kind: 'done' })
    expect(coverageConclusion(view(apiView(), [platform()]))).toEqual({ kind: 'done' })
    expect(coverageConclusion(view(null, [platform()]))).toEqual({ kind: 'done' })
    // 其他跳过原因不算积分不足：按计数判定。
    expect(coverageConclusion(coverage('skipped', 'CLORO_KEY_POOL_EXHAUSTED'))).toEqual({
      kind: 'done',
    })
    const running = apiView({ counts: counts({ expected: 4, succeeded: 3, inProgress: 1 }) })
    expect(coverageConclusion(view(running))).toBeNull()
  })
})

describe('今日积分不足判定', () => {
  it('只有当天 12:01 主时隙因 CREDIT_INSUFFICIENT 跳过才算积分不足', () => {
    expect(todayRunCreditInsufficient(noCredit())).toBe(true)
    expect(todayRunCreditInsufficient(coverage('skipped', 'CLORO_KEY_POOL_EXHAUSTED'))).toBe(false)
    for (const status of ['not_generated', 'pending', 'completed', 'skipped'] as const)
      expect(todayRunCreditInsufficient(coverage(status)), status).toBe(false)
    expect(todayRunCreditInsufficient(coverage(null))).toBe(false)
    expect(todayRunCreditInsufficient(null)).toBe(false)
  })

  it('活跃时不请求；空闲时请求，持续空闲 5 分钟内不重复，活跃转空闲立即复查', async () => {
    const responses = [coverage('completed'), noCredit(), noCredit()]
    const h = setup(() => Promise.resolve(responses.shift()!))
    h.today.observe(true)
    expect(h.api).not.toHaveBeenCalled()
    h.today.observe(false)
    await flush()
    expect(h.api).toHaveBeenCalledTimes(1)
    expect(h.today.conclusion.value).toEqual({ kind: 'done' })
    h.advance(60_000)
    h.today.observe(false)
    expect(h.api).toHaveBeenCalledTimes(1)
    h.advance(TODAY_COLLECTION_RECHECK_MS)
    h.today.observe(false)
    await flush()
    expect(h.api).toHaveBeenCalledTimes(2)
    expect(h.today.conclusion.value).toEqual({ kind: 'credit' })
    h.today.observe(true)
    h.today.observe(false)
    await flush()
    expect(h.api).toHaveBeenCalledTimes(3)
    h.stop()
  })

  it('刷新按钮立即复查，不受空闲节流限制', async () => {
    const responses = [noCredit(), coverage('completed')]
    const h = setup(() => Promise.resolve(responses.shift()!))
    h.today.observe(false)
    await flush()
    expect(h.today.conclusion.value).toEqual({ kind: 'credit' })
    h.today.recheck()
    await flush()
    expect(h.api).toHaveBeenCalledTimes(2)
    expect(h.today.conclusion.value).toEqual({ kind: 'done' })
    h.stop()
  })

  it('失败时结论为 null（不判定完成）；切换品牌清空结果并丢弃迟到响应', async () => {
    let resolveLate: (view: CoverageView) => void = () => {}
    const h = setup(() => Promise.resolve(noCredit()))
    h.today.observe(false)
    await flush()
    expect(h.today.conclusion.value).toEqual({ kind: 'credit' })

    h.api.mockImplementationOnce(() => new Promise((done) => (resolveLate = done)))
    h.context.value = 'team:other'
    await nextTick()
    expect(h.today.conclusion.value).toBeNull()
    h.today.observe(false)
    h.context.value = 'team:third'
    await nextTick()
    resolveLate(noCredit())
    await flush()
    expect(h.today.conclusion.value).toBeNull()

    h.api.mockImplementationOnce(() => Promise.reject(new Error('boom')))
    h.today.observe(false)
    await flush()
    expect(h.today.conclusion.value).toBeNull()
    h.stop()
  })

  it('页面把今日采集结论传给状态条，任务透视每份结果都交给 observe', () => {
    const page = readFileSync(resolve(__dirname, '../src/views/ModelAnswer/index.vue'), 'utf8')
    expect(page).toContain('todayCollection.observe(counts.active)')
    expect(page).toContain(':conclusion="todayCollection.conclusion.value"')
    expect(page).not.toContain('creditInsufficient')
    expect(page).toMatch(
      /function refreshAll\(\) \{\s*list\.reloadFresh\(\)\s*todayCollection\.recheck\(\)/,
    )
  })
})

describe('状态条结论标签', () => {
  const idle: TaskStatusCounts = {
    active: false,
    queued: 0,
    running: 0,
    analyzing: 0,
    analyzingMentions: 0,
    analyzingReputation: 0,
    completed: 12,
    failed: 0,
    notCollected: 0,
  }
  const busy: TaskStatusCounts = { ...idle, active: true, running: 2 }

  function render(status: TaskStatusCounts | null, conclusion: CoverageConclusion | null) {
    const app = createSSRApp({
      render: () =>
        h(TooltipProvider, () =>
          h(TaskStatusBar, { status, error: false, conclusion, newAnswers: 0, refreshing: false }),
        ),
    })
    return renderToString(app)
  }

  const cases: [CoverageConclusion, string, string, string][] = [
    [{ kind: 'credit' }, 'credit', '积分不足，影响数据采集', 'bg-rose-50'],
    [{ kind: 'not_started' }, 'not_started', '监控未开启', 'bg-muted'],
    [{ kind: 'no_models' }, 'no_models', '暂无可采集的模型', 'bg-muted'],
    [{ kind: 'missing', count: 7 }, 'missing', '今日有 7 项未采到', 'bg-amber-50'],
    [{ kind: 'waiting' }, 'waiting', '等待下一轮采集', 'bg-muted'],
    [{ kind: 'done' }, 'done', '今日任务采集已完成', 'bg-emerald-50'],
  ]

  it.each(cases)('空闲时只显示一枚结论标签：%o', async (conclusion, kind, label, tone) => {
    const html = await render(idle, conclusion)
    expect(html).toContain(`data-pill="${kind}"`)
    expect(html).toContain(label)
    expect(html).toContain(tone)
    expect(html).not.toContain('data-pill="queued"')
    for (const [, other, otherLabel] of cases)
      if (other !== kind) expect(html, other).not.toContain(otherLabel)
    if (kind === 'credit') expect(html).toContain('role="alert"')
    else expect(html).not.toContain('role="alert"')
  })

  it('结论未返回或请求失败（null）时保留实时三项（显示 0），不显示「已完成」', async () => {
    const html = await render(idle, null)
    for (const key of ['queued', 'running', 'analyzing'])
      expect(html).toContain(`data-pill="${key}"`)
    expect(html).not.toContain('今日任务采集已完成')
    expect(html.match(/<span class="tabular-nums">0<\/span>/g)).toHaveLength(3)
  })

  it('有活跃任务或实时数未加载时不显示结论', async () => {
    const active = await render(busy, { kind: 'done' })
    expect(active).toContain('data-pill="running"')
    expect(active).not.toContain('今日任务采集已完成')
    const unloaded = await render(null, { kind: 'credit' })
    expect(unloaded).toContain('data-pill="queued"')
    expect(unloaded).not.toContain('积分不足')
  })

  it('结论提示文案', () => {
    const source = readFileSync(
      resolve(__dirname, '../src/views/ModelAnswer/components/TaskStatusBar.vue'),
      'utf8',
    )
    for (const text of [
      '还没有开启每日监控，可到「提问」页开启。',
      '当前没有可用的采集模型，请联系管理员。',
      '可在提问页的采集完成度里查看并补采。',
      '下一轮采集会按计划自动开始。',
    ])
      expect(source, text).toContain(text)
  })
})
