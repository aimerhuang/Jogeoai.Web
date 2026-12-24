import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { createSSRApp, effectScope, h, nextTick, ref } from 'vue'
import { renderToString } from 'vue/server-renderer'
import { describe, expect, it, vi } from 'vitest'
import type { CollectionCoverage } from '@/api/collection'
import { withModelGroups } from '@/api/platformContract'
import { TooltipProvider } from '@/components/ui/tooltip'
import TaskStatusBar from '@/views/ModelAnswer/components/TaskStatusBar.vue'
import type { TaskStatusCounts } from '@/views/ModelAnswer/useTaskStatus'
import {
  coverageConclusion,
  missingHint,
  missingReasonLabel,
  TODAY_COLLECTION_RECHECK_MS,
  useTodayCollection,
  type CoverageConclusion,
  type CoverageFetcher,
} from '@/views/ModelAnswer/useTodayCollection'
import { answerCoverage } from './answer-records-fixture.mjs'

type Platform = CollectionCoverage['platforms'][number]
type Counts = Platform['counts']
type Missing = Platform['missing'][number]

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

function platform(overrides: Partial<Platform> = {}): Platform {
  return {
    platformKey: 'doubao',
    group: 'domestic',
    available: true,
    cycleStartsAt: null,
    cycleEndsAt: null,
    counts: counts({ expected: 2, succeeded: 2 }),
    excludedPrompts: [],
    missing: [],
    ...overrides,
  }
}

function missing(reasonCode: string | null, status: Missing['status'] = 'failed'): Missing {
  return { promptId: '00000000-0000-0000-0000-000000000001', status, reasonCode }
}

function view(
  platforms: Platform[],
  state: CollectionCoverage['state'] = 'active',
): CollectionCoverage {
  return {
    generatedAt: '2026-12-12T02:00:00Z',
    state,
    localDate: '2026-12-12',
    timeZone: 'Asia/Shanghai',
    estimatedBackfillCredits: null,
    platforms,
  }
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

const completed = () => view([platform()])
const noCredit = () =>
  view([
    platform({
      counts: counts({ expected: 2, notGenerated: 2 }),
      missing: [missing('NOT_COLLECTED_CREDIT', 'not_generated')],
    }),
  ])
const kindOf = (coverage: CollectionCoverage) => coverageConclusion(coverage)?.kind ?? null

describe('今日采集结论', () => {
  it('未请求或请求失败（null）不给结论', () => {
    expect(coverageConclusion(null)).toBeNull()
    expect(coverageConclusion(undefined)).toBeNull()
  })

  it('七条结论按顺序判定：前面的条件成立时不看后面的', () => {
    const credit = missing('NOT_COLLECTED_CREDIT', 'not_generated')
    // 从七个条件全部成立开始，逐个去掉最靠前的一个。
    const all = counts({
      expected: 9,
      succeeded: 1,
      failed: 2,
      notGenerated: 2,
      notYetScheduled: 2,
      inProgress: 2,
    })
    expect(kindOf(view([platform({ counts: all, missing: [credit] })], 'not_started'))).toBe(
      'credit',
    )
    expect(kindOf(view([platform({ counts: counts() })], 'not_started'))).toBe('not_started')
    expect(kindOf(view([platform({ counts: counts() })]))).toBe('no_platforms')
    expect(kindOf(view([platform({ counts: all })]))).toBe('missing')
    expect(kindOf(view([platform({ counts: { ...all, failed: 0, notGenerated: 0 } })]))).toBe(
      'waiting',
    )
    const running = { ...all, failed: 0, notGenerated: 0, notYetScheduled: 0 }
    expect(coverageConclusion(view([platform({ counts: running })]))).toBeNull()
    expect(kindOf(view([platform({ counts: { ...running, inProgress: 0 } })]))).toBe('done')
  })

  it('已暂停的品牌显示「监控已暂停」，优先于其他结论，不提示联系管理员', async () => {
    const credit = missing('NOT_COLLECTED_CREDIT', 'not_generated')
    for (const platforms of [[], [platform()], [platform({ missing: [credit] })]])
      expect(coverageConclusion(view(platforms, 'paused'))).toEqual({ kind: 'paused' })
    const source = readFileSync(
      resolve(__dirname, '../src/views/ModelAnswer/components/TaskStatusBar.vue'),
      'utf8',
    )
    const hint = /case 'paused':[\s\S]*?hint: '([^']+)'/.exec(source)![1]!
    expect(hint).toContain('已暂停')
    expect(hint).not.toContain('管理员')
  })

  it('积分不足只认 NOT_COLLECTED_CREDIT（含只有部分组合没采），其他或未知原因码不当成积分不足', () => {
    const partial = platform({
      counts: counts({ expected: 5, succeeded: 4, notGenerated: 1 }),
      missing: [missing('NOT_COLLECTED_CREDIT', 'not_generated')],
    })
    expect(coverageConclusion(view([platform(), partial]))).toEqual({ kind: 'credit' })
    for (const code of ['NOT_COLLECTED_CITATIONS', 'SOME_NEW_CODE', 'CLORO_TIMEOUT', null]) {
      const row = platform({
        counts: counts({ expected: 2, succeeded: 1, failed: 1 }),
        missing: [missing(code)],
      })
      expect(kindOf(view([row])), String(code)).toBe('missing')
    }
  })

  it('只有网页端为主的平台时按应采数判断，不误报「监控未开启」', () => {
    const ernie = platform({ platformKey: 'ernie', counts: counts({ expected: 3, succeeded: 3 }) })
    for (const state of ['active', 'not_started'] as const)
      expect(coverageConclusion(view([ernie], state)), state).toEqual({ kind: 'done' })
    expect(coverageConclusion(view([], 'not_started'))).toEqual({ kind: 'not_started' })
  })

  it('暂无可采集的平台：没有平台或应采合计为 0（计数可能以字符串返回）', () => {
    expect(coverageConclusion(view([]))).toEqual({ kind: 'no_platforms' })
    const stringly = { ...counts(), expected: '0' } as Counts
    expect(coverageConclusion(view([platform({ counts: stringly, available: false })]))).toEqual({
      kind: 'no_platforms',
    })
  })

  it('有缺失：各平台的失败与未生成相加，原因按文案合并、最多三种，其余归入「其他」', () => {
    const domestic = platform({
      counts: { ...counts({ expected: 9, notYetScheduled: 1, notGenerated: 2 }), failed: '6' },
      missing: [
        ...Array.from({ length: 3 }, () => missing('NOT_COLLECTED_CITATIONS')),
        missing('NOT_COLLECTED_BINDING'),
        missing('NOT_COLLECTED_CAPACITY'),
        missing('NOT_COLLECTED_FAILED'),
        missing('NOT_COLLECTED_PLATFORM', 'not_generated'),
        missing(null, 'not_generated'),
      ],
    })
    const global = platform({
      platformKey: 'chatgpt',
      group: 'international',
      counts: counts({ expected: 1, failed: 1 }),
      missing: [missing('SOME_NEW_CODE')],
    })
    const conclusion = coverageConclusion(view([domestic, global]))
    expect(conclusion).toEqual({
      kind: 'missing',
      count: 9,
      reasons: [
        { label: '未获取到足够的引用来源', count: 3 },
        { label: '该平台暂不可用', count: 2 },
        { label: '未采到', count: 2 },
        { label: '其他', count: 2 },
      ],
    })
  })

  it('原因说明：中性文案，未知码显示「未采到」，不显示原码', () => {
    expect(missingHint([{ label: '未获取到足够的引用来源', count: 3 }])).toBe(
      '未获取到足够的引用来源 3 项。未采到的不扣积分，下一轮会继续采集。',
    )
    expect(missingHint([])).toBe('未采到的不扣积分，下一轮会继续采集。')
    expect(missingReasonLabel('NOT_COLLECTED_CITATIONS')).toBe('未获取到足够的引用来源')
    for (const code of ['SOME_NEW_CODE', '', null, undefined])
      expect(missingReasonLabel(code)).toBe('未采到')
    for (const code of ['CITATIONS', 'CAPACITY', 'BINDING', 'PLATFORM', 'FAILED'])
      expect(missingReasonLabel(`NOT_COLLECTED_${code}`)).not.toMatch(/App|网页|接口|渠道|未采到/)
  })

  it('冒烟夹具的每个场景得到对应的结论', () => {
    const fixture = (scenario?: string) => {
      const body = answerCoverage(scenario)
      return coverageConclusion({ ...body, platforms: withModelGroups(body.platforms) })
    }
    for (const kind of [
      'paused',
      'credit',
      'not_started',
      'no_platforms',
      'missing',
      'waiting',
      'done',
    ])
      expect(fixture(kind)?.kind, kind).toBe(kind)
    expect(fixture('running')).toBeNull()
    expect(fixture()).toEqual({ kind: 'done' })
    expect(fixture('missing')).toMatchObject({
      count: 6,
      reasons: [{ label: '未获取到足够的引用来源', count: 3 }, {}, {}, { label: '其他' }],
    })
  })
})

describe('今日采集的请求时机', () => {
  it('活跃时不请求；空闲时请求，持续空闲 5 分钟内不重复，活跃转空闲立即复查', async () => {
    const responses = [completed(), noCredit(), noCredit()]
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
    const responses = [noCredit(), completed()]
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
    let resolveLate: (view: CollectionCoverage) => void = () => {}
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
    [{ kind: 'paused' }, 'paused', '监控已暂停', 'bg-muted'],
    [{ kind: 'credit' }, 'credit', '积分不足，影响数据采集', 'bg-rose-50'],
    [{ kind: 'not_started' }, 'not_started', '监控未开启', 'bg-muted'],
    [{ kind: 'no_platforms' }, 'no_platforms', '暂无可采集的平台', 'bg-muted'],
    [{ kind: 'missing', count: 7, reasons: [] }, 'missing', '今日有 7 项未采到', 'bg-amber-50'],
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
      '当前没有可采集的平台，请联系管理员。',
      'missingHint(c.reasons)',
      '下一轮采集会按计划自动开始。',
    ])
      expect(source, text).toContain(text)
    expect(source).not.toContain('采集完成度里查看并补采')
  })
})
