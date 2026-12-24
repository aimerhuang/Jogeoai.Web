import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { effectScope, nextTick } from 'vue'
import { describe, expect, it, vi } from 'vitest'
import type { ArticleDetail } from '@/api/content'
import { routes } from '@/router/routes'
import { ApiError } from '@/utils/request'
import {
  articleTypeNotice,
  articleTypeOfStrategy,
  brandedLabel,
  buildStudioRequest,
  competitorState,
  effectiveArticleType,
  formatDuration,
  goalBasisText,
  goalLabel,
  groupStudioPrompts,
  isExpectedSkip,
  isTerminal,
  knowledgeState,
  orderedStages,
  overallStatus,
  parseStudioQuery,
  readiness,
  requirementsCount,
  sourceCountText,
  sourceRow,
  splitSources,
  stageElapsedMs,
  stageReason,
  stageSummary,
  stageTitle,
  studioErrorText,
  studioInputKey,
  studioQuery,
  submitLabel,
  costText,
  type ArticleType,
  type ArticleTypeView,
  type StudioAccepted,
  type StudioGeneration,
  type StudioPrepare,
  type StudioPromptOption,
  type StudioQuery,
  type StudioSelected,
  type StudioSource,
  type StudioStage,
} from '@/views/Content/studio/logic'
import { useArticleStudio, type ArticleStudioApi } from '@/views/Content/studio/useArticleStudio'

const ROOT = resolve(__dirname, '..')
const read = (path: string) => readFileSync(resolve(ROOT, path), 'utf8')

// ---------- 数据 ----------

const P1 = '11111111-1111-4111-8111-111111111111'
const P2 = '22222222-2222-4222-8222-222222222222'
const ARTICLE = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const TASK = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd'

function promptOption(id: string, overrides: Partial<StudioPromptOption> = {}): StudioPromptOption {
  return {
    promptId: id,
    text: `问题 ${id.slice(0, 2)}`,
    brandedStatus: 'unbranded',
    locale: 'zh-CN',
    groupId: null,
    groupName: null,
    ...overrides,
  }
}

/** 与后端 ArticleTypeRules 同口径：榜单型至少 2 个可用竞品，对比型至少 1 个。 */
function typeView(detected: ArticleType, usable = 2): ArticleTypeView {
  const option = (type: ArticleType, needed: number) => ({
    type,
    available: usable >= needed,
    requiresCompetitors: needed > 0,
    unavailableReason:
      usable >= needed ? null : usable ? ('competitors_insufficient' as const) : ('no_competitors' as const),
    unavailableReasonLabel: usable >= needed ? null : '竞品不足',
  })
  const options = [option('ranking', 2), option('comparison', 1), option('explainer', 0)]
  const usableType = options.find((item) => item.type === detected)!.available
  return { detected, recommended: usableType ? detected : 'explainer', options }
}

function selectedView(id: string, overrides: Partial<StudioSelected> = {}): StudioSelected {
  return {
    promptId: id,
    text: `问题 ${id.slice(0, 2)}`,
    brandedStatus: 'unbranded',
    language: 'zh-CN',
    optimizationGoal: 'ranking',
    goalBasis: 'recent_data',
    brandMentions: 7,
    eligibleChecks: 21,
    knowledge: {
      materialPreviewId: `mp-${id.slice(0, 4)}`,
      hitCount: 6,
      withoutRag: false,
      expiresAt: '2099-01-01T00:00:00Z',
    },
    competitors: {
      available: true,
      reason: null,
      configuredCount: 3,
      items: [
        { subjectId: 's1', name: '武汉中仪', mentions: 9, rank: 1 },
        { subjectId: 's2', name: '施罗德工业', mentions: 6, rank: 2 },
      ],
    },
    engineCount: 6,
    existingArticle: null,
    articleType: typeView('explainer'),
    ...overrides,
  }
}

function prepareView(selected: StudioSelected | null, overrides: Partial<StudioPrepare> = {}): StudioPrepare {
  return {
    prompts: [promptOption(P1, { groupId: 'g1', groupName: '公共' }), promptOption(P2)],
    selected,
    unitPrice: 100,
    availableCredits: 890,
    providerConfigured: true,
    requirementsMaxLength: 5000,
    ...overrides,
  }
}

function stage(key: StudioStage['key'], status: StudioStage['status'], extra: Partial<StudioStage> = {}): StudioStage {
  return {
    key,
    position: 1,
    status,
    startedAt: null,
    finishedAt: null,
    durationMs: null,
    detail: null,
    ...extra,
  }
}

function generationView(status: StudioGeneration['status'], overrides: Partial<StudioGeneration> = {}): StudioGeneration {
  return {
    taskId: TASK,
    batchId: 'b1',
    articleId: ARTICLE,
    promptId: P1,
    status,
    attemptCount: 1,
    createdAt: '2026-10-31T00:00:00Z',
    updatedAt: '2026-10-31T00:00:00Z',
    errorCode: null,
    errorMessage: null,
    includeCompetitors: true,
    optimizationGoal: 'ranking',
    reservationStatus: status === 'succeeded' ? 'captured' : 'held',
    stages: [],
    sources: [],
    fetchedCount: 0,
    hitCount: 0,
    versionId: status === 'succeeded' ? 'v1' : null,
    ...overrides,
  }
}

function source(overrides: Partial<StudioSource> = {}): StudioSource {
  return {
    sourceId: 'src-1',
    kind: 'citation',
    url: 'https://example.com/a',
    domain: 'example.com',
    title: '示例标题',
    engines: ['chatgpt'],
    citationCount: 3,
    isCompetitor: false,
    fetchStatus: 'fetched',
    errorCode: null,
    errorLabel: null,
    position: 1,
    ...overrides,
  }
}

const accepted = (overrides: Partial<StudioAccepted> = {}): StudioAccepted => ({
  batchId: 'b1',
  taskId: TASK,
  articleId: ARTICLE,
  reservedCredits: 100,
  regeneratedAsNew: false,
  optimizationGoal: 'ranking',
  includeCompetitors: true,
  withoutRag: false,
  pollPath: '/api/v1/sites/s/article-studio/generations/' + TASK,
  ...overrides,
})

// ---------- logic ----------

describe('文章创作 logic', () => {
  it('问题类型兜底「未分类」，与提问页同口径', () => {
    expect(brandedLabel('branded')).toBe('品牌词')
    expect(brandedLabel('unbranded')).toBe('非品牌词')
    expect(brandedLabel(null)).toBe('未分类')
    expect(brandedLabel(undefined)).toBe('未分类')
  })
  it('URL 参数只接受安全标识符；studioQuery 省略空值', () => {
    expect(parseStudioQuery({ promptId: P1, articleId: ['bad id', P2], taskId: '<x>' })).toEqual({
      promptId: P1,
      articleId: '',
      taskId: '',
    })
    expect(parseStudioQuery({ promptId: 'p90' }).promptId).toBe('p90')
    expect(studioQuery({ promptId: P1, articleId: '', taskId: TASK })).toEqual({ promptId: P1, taskId: TASK })
  })

  it('问题按分组归组、未分组在最后，搜索只保留匹配项', () => {
    const prompts = [
      promptOption('a', { text: '管道内窥镜', groupId: 'g1', groupName: '公共' }),
      promptOption('b', { text: '无分组问题' }),
      promptOption('c', { text: '内窥镜推荐', groupId: 'g1', groupName: '公共' }),
    ]
    const groups = groupStudioPrompts(prompts)
    expect(groups.map((g) => [g.name, g.prompts.length])).toEqual([
      ['公共', 2],
      ['未分组', 1],
    ])
    expect(groupStudioPrompts(prompts, '推荐').flatMap((g) => g.prompts.map((p) => p.promptId))).toEqual(['c'])
  })

  it('优化目标与依据：无数据注明默认提及优化', () => {
    expect(goalLabel('mention')).toBe('提及优化')
    expect(goalLabel('ranking')).toBe('排名优化')
    expect(goalLabel('defend')).toBe('巩固优势')
    expect(goalBasisText({ optimizationGoal: 'mention', goalBasis: 'no_data', brandMentions: 0, eligibleChecks: 0 })).toContain('默认提及优化')
    expect(goalBasisText({ optimizationGoal: 'ranking', goalBasis: 'recent_data', brandMentions: 7, eligibleChecks: 21 })).toBe(
      '近 7 天 21 条回答中品牌被提及 7 次，提及次数未排第一',
    )
  })

  it('知识库：只读为空、0 命中提示无素材披露、有命中显示条数', () => {
    expect(knowledgeState(null).count).toBeNull()
    const zero = knowledgeState({ materialPreviewId: 'm', hitCount: 0, withoutRag: true, expiresAt: null })
    expect(zero.count).toBe(0)
    expect(zero.text).toContain('无素材披露')
    expect(knowledgeState({ materialPreviewId: 'm', hitCount: '6', withoutRag: false, expiresAt: null }).text).toBe(
      '已自动引用 6 条知识，无需重复添加。',
    )
  })

  it('竞品：可用列出名单；未配置提示去配置；近 7 天无数据置灰', () => {
    const available = competitorState(selectedView(P1).competitors)
    expect(available.available).toBe(true)
    expect(available.names).toEqual(['武汉中仪', '施罗德工业'])
    const none = competitorState({ available: false, reason: 'none_configured', configuredCount: 0, items: [] })
    expect(none).toMatchObject({ available: false, action: 'configure' })
    const stale = competitorState({ available: false, reason: 'no_recent_data', configuredCount: 3, items: [] })
    expect(stale.action).toBeNull()
    expect(stale.hint).toContain('近 7 天没有竞品被提及')
  })

  it('写作要求 5000 字符内有效、5001 超限（UTF-16 长度）', () => {
    expect(requirementsCount('a'.repeat(5000))).toMatchObject({ over: false, text: '5,000 / 5,000' })
    expect(requirementsCount('a'.repeat(5001)).over).toBe(true)
  })

  it('请求构造：空白要求与空文章为 null；输入指纹不含素材预览 ID', () => {
    const input = { promptId: P1, includeCompetitors: true, requirements: '   ', articleId: '' }
    expect(buildStudioRequest(input, 'mp-1')).toEqual({
      promptId: P1,
      materialPreviewId: 'mp-1',
      includeCompetitors: true,
      requirements: null,
      articleId: null,
    })
    expect(studioInputKey(input)).toBe(studioInputKey({ ...input, requirements: '' }))
    expect(studioInputKey(input)).not.toBe(studioInputKey({ ...input, articleId: ARTICLE }))
  })

  it('文章类型：选过且可用的优先，否则用推荐并说明；没有返回类型时为空', () => {
    expect(effectiveArticleType(typeView('ranking'), null)).toBe('ranking')
    expect(effectiveArticleType(typeView('ranking'), 'explainer')).toBe('explainer')
    expect(articleTypeNotice(typeView('ranking'), 'explainer')).toBe('')
    expect(effectiveArticleType(typeView('ranking', 1), 'ranking')).toBe('explainer')
    expect(articleTypeNotice(typeView('ranking', 1), 'ranking')).toBe('榜单型当前不可用，已改用科普选购型')
    // 系统自己的回退不需要提示：不可用的选项上已有原因。
    expect(articleTypeNotice(typeView('ranking', 1), null)).toBe('')
    expect(effectiveArticleType(undefined, 'ranking')).toBeNull()
    expect(articleTypeNotice(undefined, 'ranking')).toBe('')
    expect(articleTypeOfStrategy('brand_comparison')).toBe('comparison')
    expect(articleTypeOfStrategy('product_selection')).toBeNull()
    expect(articleTypeOfStrategy(null)).toBeNull()
  })

  it('文章类型进入请求与输入指纹；没有类型时请求不带该字段', () => {
    const input = { promptId: P1, includeCompetitors: true, requirements: '', articleId: '' }
    expect(buildStudioRequest({ ...input, articleType: 'ranking' }, null)).toMatchObject({ articleType: 'ranking' })
    expect(buildStudioRequest({ ...input, articleType: null }, null)).not.toHaveProperty('articleType')
    expect(studioInputKey({ ...input, articleType: 'ranking' })).not.toBe(
      studioInputKey({ ...input, articleType: 'comparison' }),
    )
  })

  it('结构阶段由文章类型决定时是正常跳过，不显示后端的内部说法；其他跳过照常', () => {
    const typed = stage('structure', 'skipped', {
      detail: { reason: 'template_structure', reasonLabel: '文章结构由所选文章类型的 skill 决定' },
    })
    expect(isExpectedSkip(typed)).toBe(true)
    expect(stageReason(typed)).toBe('由所选文章类型决定')
    const missing = stage('structure', 'skipped', {
      detail: { reason: 'no_fetched_content', reasonLabel: '没有可用于结构提取的正文' },
    })
    expect(isExpectedSkip(missing)).toBe(false)
    expect(stageReason(missing)).toBe('没有可用于结构提取的正文')
  })

  it('就绪状态按优先级给出原因；按钮文案区分重新生成', () => {
    const base = {
      hasPrompt: true,
      preparing: false,
      prepareError: '',
      canWrite: true,
      providerConfigured: true,
      unitPrice: 100,
      availableCredits: 890,
      requirementsOver: false,
      inProgress: false,
    }
    expect(readiness(base)).toEqual({ ready: true, text: '准备就绪，可以开始' })
    expect(readiness({ ...base, hasPrompt: false }).text).toBe('请先选择目标监测问题')
    expect(readiness({ ...base, canWrite: false }).text).toBe('只读成员不能生成文章')
    expect(readiness({ ...base, providerConfigured: false }).ready).toBe(false)
    expect(readiness({ ...base, availableCredits: 99 }).text).toBe('积分不足：需要 100，可用 99')
    expect(readiness({ ...base, requirementsOver: true }).ready).toBe(false)
    expect(submitLabel(false)).toBe('生成文章')
    expect(submitLabel(true)).toBe('重新生成文章')
    expect(costText('100', 31670)).toBe('本次消耗 100 积分，可用 31,670 积分')
  })

  it('阶段：按固定顺序补齐、实时耗时、原因取 reasonLabel', () => {
    const ordered = orderedStages([stage('compose', 'running'), stage('citations', 'succeeded')])
    expect(ordered.map((s) => s.key)).toEqual(['citations', 'fetch', 'structure', 'web_research', 'requirements', 'compose'])
    expect(ordered[1]!.status).toBe('pending')
    const running = stage('fetch', 'running', { startedAt: '2026-10-31T00:00:00.000Z' })
    expect(stageElapsedMs(running, Date.parse('2026-10-31T00:00:34.500Z'))).toBe(34500)
    expect(formatDuration(34500)).toBe('34s')
    expect(formatDuration(65000)).toBe('1m05s')
    expect(formatDuration(null)).toBe('')
    const skipped = stage('web_research', 'skipped', {
      durationMs: 0,
      detail: { reason: 'web_search_disabled', reasonLabel: '联网搜索未启用' },
    })
    expect(stageReason(skipped)).toBe('联网搜索未启用')
    expect(stageElapsedMs(skipped, 0)).toBe(0)
    expect(stageSummary(stage('fetch', 'succeeded', { detail: { fetchedCount: 5, blockedCount: 2, failedCount: 1 } }))).toBe(
      '已读 5，拒绝 2，失败 1',
    )
    expect(stageTitle('citations', 6)).toBe('汇总该监测问题在 6 大引擎的高频引用源')
    expect(stageTitle('citations', 0)).toContain('各引擎')
  })

  it('引用源：失败标题显示原因，联网搜索单独分组，计数只复述接口', () => {
    const blocked = sourceRow(source({ fetchStatus: 'blocked', title: null, errorCode: 'SOURCE_BLOCKED', errorLabel: '访问被拒绝' }))
    expect(blocked).toMatchObject({ title: '访问被拒绝', failed: true })
    expect(sourceRow(source({ fetchStatus: 'failed', errorLabel: null })).title).toBe('读取失败')
    expect(sourceRow(source({ title: null })).title).toBe('example.com')
    const split = splitSources([
      source({ sourceId: 'w', kind: 'web_search', position: 3 }),
      source({ sourceId: 'c2', position: 2 }),
      source({ sourceId: 'c1', position: 1 }),
    ])
    expect(split.citations.map((row) => row.id)).toEqual(['c1', 'c2'])
    expect(split.webSearch.map((row) => row.id)).toEqual(['w'])
    expect(sourceCountText({ fetchedCount: 5, hitCount: 8 })).toBe('已抓 5 / 命中 8')
  })

  it('任务终态与整体状态', () => {
    expect(isTerminal('running')).toBe(false)
    expect(isTerminal('stale')).toBe(true)
    expect(overallStatus('running').label).toBe('写作中')
    expect(overallStatus('succeeded').label).toBe('写作完成')
    expect(overallStatus('failed').tone).toBe('failed')
  })

  it('错误码给出中文提示', () => {
    expect(studioErrorText(new ApiError('x', 409, 'ARTICLE_GENERATION_IN_PROGRESS'))).toContain('正在进行的生成任务')
    expect(studioErrorText(new ApiError('x', 402, 'CREDIT_INSUFFICIENT'))).toContain('积分不足')
    expect(studioErrorText(new ApiError('x', 503, 'ARTICLE_PROVIDER_UNAVAILABLE'))).toContain('未配置')
    expect(studioErrorText(new ApiError('x', 409, 'KNOWLEDGE_CONTEXT_STALE'))).toContain('重新读取')
  })
})

// ---------- composable ----------

const flush = async () => {
  for (let i = 0; i < 8; i++) await nextTick()
}

interface Harness {
  studio: ReturnType<typeof useArticleStudio>
  api: { [K in keyof ArticleStudioApi]: ReturnType<typeof vi.fn> }
  timers: { fn: () => void; ms: number }[]
  runTimers: () => Promise<void>
  synced: StudioQuery[]
  notes: string[]
  /** 通知侧边栏重新读取积分的次数。 */
  creditRefreshes: () => number
  stop: () => void
  signals: AbortSignal[]
}

function setup(options: {
  initial?: Partial<StudioQuery>
  canWrite?: boolean
  prepare?: (promptId: string | undefined, call: number) => Promise<StudioPrepare>
  generate?: (call: number) => Promise<StudioAccepted>
  generation?: (call: number) => Promise<StudioGeneration>
  /** 文章最近一次生成任务的策略；当前版本是编辑过的版本，不带策略。 */
  strategy?: string
  uuid?: () => string
} = {}): Harness {
  const signals: AbortSignal[] = []
  let prepareCalls = 0,
    generateCalls = 0,
    generationCalls = 0
  const api = {
    prepare: vi.fn((_site: string, promptId: string | undefined, signal?: AbortSignal) => {
      if (signal) signals.push(signal)
      prepareCalls++
      return options.prepare
        ? options.prepare(promptId, prepareCalls)
        : Promise.resolve(prepareView(promptId ? selectedView(promptId) : null))
    }),
    generate: vi.fn(() => {
      generateCalls++
      return options.generate ? options.generate(generateCalls) : Promise.resolve(accepted())
    }),
    generation: vi.fn(() => {
      generationCalls++
      return options.generation
        ? options.generation(generationCalls)
        : Promise.resolve(generationView('running'))
    }),
    article: vi.fn(() =>
      Promise.resolve({
        article: { articleId: ARTICLE },
        currentVersion: { title: 'T', bodyMarkdown: '# T', versionNo: 2, strategyKey: null },
        generation: { taskId: TASK, strategy: options.strategy },
      } as unknown as ArticleDetail),
    ),
  }
  const timers: { fn: () => void; ms: number }[] = []
  const synced: StudioQuery[] = []
  const notes: string[] = []
  let keys = 0,
    refreshes = 0
  const scope = effectScope()
  const studio = scope.run(() =>
    useArticleStudio({
      contextKey: () => 'ctx:site-1',
      siteId: () => 'site-1',
      canWrite: () => options.canWrite ?? true,
      initial: { promptId: '', articleId: '', taskId: '', ...options.initial },
      syncQuery: (query) => synced.push(query),
      api: api as unknown as ArticleStudioApi,
      uuid: options.uuid ?? (() => `key-${++keys}`),
      notify: (message) => notes.push(message),
      onCreditsChanged: () => refreshes++,
      setTimer: (fn, ms) => {
        const entry = { fn, ms }
        timers.push(entry)
        return entry
      },
      clearTimer: (handle) => {
        const index = timers.indexOf(handle as { fn: () => void; ms: number })
        if (index >= 0) timers.splice(index, 1)
      },
    }),
  )!
  return {
    studio,
    api: api as unknown as Harness['api'],
    timers,
    async runTimers() {
      const due = timers.splice(0)
      for (const timer of due) timer.fn()
      await flush()
    },
    synced,
    notes,
    creditRefreshes: () => refreshes,
    stop: () => scope.stop(),
    signals,
  }
}

describe('useArticleStudio', () => {
  it('URL 带问题：只 prepare 一次；改要求不再请求；竞品可用默认开启', async () => {
    const h = setup({ initial: { promptId: P1 } })
    h.studio.start()
    await flush()
    expect(h.api.prepare).toHaveBeenCalledTimes(1)
    expect(h.api.prepare.mock.calls[0]![1]).toBe(P1)
    expect(h.studio.includeCompetitors.value).toBe(true)
    expect(h.studio.knowledge.value.count).toBe(6)
    h.studio.requirements.value = '面向采购负责人'
    h.studio.setIncludeCompetitors(false)
    await flush()
    expect(h.api.prepare).toHaveBeenCalledTimes(1)
    expect(h.studio.canSubmit.value).toBe(true)
    h.stop()
  })

  it('无问题进入：只取列表（不传 promptId）；选择问题才 prepare；重复选择同一问题不再请求', async () => {
    const h = setup()
    h.studio.start()
    await flush()
    expect(h.api.prepare.mock.calls[0]![1]).toBeUndefined()
    expect(h.studio.canSubmit.value).toBe(false)
    h.studio.selectPrompt(P2)
    await flush()
    h.studio.selectPrompt(P2)
    await flush()
    expect(h.api.prepare).toHaveBeenCalledTimes(2)
    expect(h.synced.at(-1)).toEqual({ promptId: P2, articleId: '', taskId: '' })
    h.stop()
  })

  it('竞品不可用时开关不能打开，请求按关闭提交', async () => {
    const h = setup({
      initial: { promptId: P1 },
      prepare: (id) =>
        Promise.resolve(
          prepareView(
            selectedView(id!, {
              competitors: { available: false, reason: 'none_configured', configuredCount: 0, items: [] },
            }),
          ),
        ),
    })
    h.studio.start()
    await flush()
    h.studio.setIncludeCompetitors(true)
    expect(h.studio.includeCompetitors.value).toBe(false)
    await h.studio.submit()
    expect(h.api.generate.mock.calls[0]![1]).toMatchObject({ includeCompetitors: false })
    h.stop()
  })

  it('类型默认跟随推荐；手动选择随请求提交；换问题后跟随新问题的推荐', async () => {
    const h = setup({
      initial: { promptId: P1 },
      prepare: (id) =>
        Promise.resolve(prepareView(selectedView(id!, { articleType: typeView(id === P1 ? 'ranking' : 'comparison') }))),
    })
    h.studio.start()
    await flush()
    expect(h.studio.articleType.value).toBe('ranking')
    h.studio.setArticleType('explainer')
    h.studio.refreshSelected()
    await flush()
    expect(h.studio.articleType.value).toBe('explainer')
    h.studio.selectPrompt(P2)
    await flush()
    expect(h.studio.articleType.value).toBe('comparison')
    await h.studio.submit()
    expect(h.api.generate.mock.calls[0]![1]).toMatchObject({ articleType: 'comparison', includeCompetitors: true })
    h.stop()
  })

  it('榜单型和对比型固定加入竞品；切回科普选购型恢复原来的开关；换问题回到默认开启', async () => {
    const h = setup({ initial: { promptId: P1 } })
    h.studio.start()
    await flush()
    h.studio.setIncludeCompetitors(false)
    expect(h.studio.includeCompetitors.value).toBe(false)
    h.studio.setArticleType('ranking')
    expect(h.studio.competitorsLocked.value).toBe(true)
    expect(h.studio.includeCompetitors.value).toBe(true)
    h.studio.setIncludeCompetitors(false)
    expect(h.studio.includeCompetitors.value).toBe(true)
    h.studio.setArticleType('explainer')
    expect(h.studio.competitorsLocked.value).toBe(false)
    expect(h.studio.includeCompetitors.value).toBe(false)
    h.studio.selectPrompt(P2)
    await flush()
    expect(h.studio.includeCompetitors.value).toBe(true)
    h.stop()
  })

  it('不可用的类型选不上；只读成员不能改类型', async () => {
    const one = () => Promise.resolve(prepareView(selectedView(P1, { articleType: typeView('ranking', 1) })))
    const h = setup({ initial: { promptId: P1 }, prepare: one })
    h.studio.start()
    await flush()
    expect(h.studio.articleType.value).toBe('explainer')
    h.studio.setArticleType('ranking')
    expect(h.studio.articleType.value).toBe('explainer')
    h.studio.setArticleType('comparison')
    expect(h.studio.articleType.value).toBe('comparison')
    const viewer = setup({ initial: { promptId: P1 }, canWrite: false })
    viewer.studio.start()
    await flush()
    viewer.studio.setArticleType('ranking')
    expect(viewer.studio.articleType.value).toBe('explainer')
    h.stop()
    viewer.stop()
  })

  it('后端没有返回类型：不发送该字段，竞品开关照旧', async () => {
    const h = setup({
      initial: { promptId: P1 },
      prepare: (id) => Promise.resolve(prepareView(selectedView(id!, { articleType: undefined }))),
    })
    h.studio.start()
    await flush()
    expect(h.studio.articleType.value).toBeNull()
    expect(h.studio.competitorsLocked.value).toBe(false)
    h.studio.setIncludeCompetitors(false)
    await h.studio.submit()
    expect(h.api.generate.mock.calls[0]![1]).toMatchObject({ includeCompetitors: false })
    expect(h.api.generate.mock.calls[0]![1]).not.toHaveProperty('articleType')
    h.stop()
  })

  it('409 类型不可用：留在第 1 步，重新 prepare 并说明改用了哪一种；没有手动选过也一样', async () => {
    const h = setup({
      initial: { promptId: P1 },
      prepare: (id, call) =>
        Promise.resolve(prepareView(selectedView(id!, { articleType: typeView('ranking', call === 1 ? 2 : 0) }))),
      generate: () => Promise.reject(new ApiError('该文章类型当前不可用', 409, 'ARTICLE_TYPE_UNAVAILABLE')),
    })
    h.studio.start()
    await flush()
    await h.studio.submit()
    expect(h.studio.submitError.value).toBe('该文章类型当前不可用')
    await flush()
    expect(h.studio.step.value).toBe(1)
    expect(h.api.prepare).toHaveBeenCalledTimes(2)
    expect(h.api.generate).toHaveBeenCalledTimes(1)
    expect(h.studio.replayable.value).toBeNull()
    expect(h.studio.articleType.value).toBe('explainer')
    expect(h.studio.articleTypeNotice.value).toBe('榜单型当前不可用，已改用科普选购型')
    h.stop()
  })

  it('结果未知后改了类型就是新的请求，换新键', async () => {
    const h = setup({
      initial: { promptId: P1 },
      generate: (call) => (call === 1 ? Promise.reject(new Error('Network Error')) : Promise.resolve(accepted())),
    })
    h.studio.start()
    await flush()
    await h.studio.submit()
    h.studio.setArticleType('comparison')
    expect(h.studio.replayable.value).toBeNull()
    await h.studio.submit()
    expect(h.api.generate.mock.calls[1]![1]).toMatchObject({ articleType: 'comparison' })
    expect(h.api.generate.mock.calls[1]![2]).toBe('key-2')
    h.stop()
  })

  it('从任务链接进入后「调整配置」：按任务的策略恢复类型，稿件编辑过或任务失败也一样；旧稿件跟随推荐', async () => {
    for (const [strategy, status, expected] of [
      ['ranking_review', 'succeeded', 'ranking'],
      ['brand_comparison', 'failed', 'comparison'],
      ['product_selection', 'succeeded', 'explainer'],
    ] as const) {
      const h = setup({
        initial: { taskId: TASK },
        generation: () => Promise.resolve(generationView(status)),
        strategy,
      })
      h.studio.start()
      await flush()
      await h.runTimers()
      // 失败的任务没有写出稿件，不显示旧版本。
      expect(h.studio.article.value === null).toBe(status === 'failed')
      h.studio.adjustConfig()
      await flush()
      expect(h.studio.articleType.value).toBe(expected)
      h.stop()
    }
  })

  it('榜单型任务完成后「调整配置」：切回科普选购型仍是用户之前关掉的竞品开关', async () => {
    const h = setup({
      initial: { promptId: P1 },
      generation: () => Promise.resolve(generationView('succeeded')),
      strategy: 'ranking_review',
    })
    h.studio.start()
    await flush()
    h.studio.setIncludeCompetitors(false)
    h.studio.setArticleType('ranking')
    await h.studio.submit()
    await h.runTimers()
    h.studio.adjustConfig()
    await flush()
    expect(h.studio.articleType.value).toBe('ranking')
    h.studio.setArticleType('explainer')
    expect(h.studio.includeCompetitors.value).toBe(false)
    h.stop()
  })

  it('回第 1 步改了类型和开关，再看一眼第 2 步回来，改动还在', async () => {
    const h = setup({
      initial: { taskId: TASK },
      generation: () => Promise.resolve(generationView('succeeded')),
      strategy: 'ranking_review',
    })
    h.studio.start()
    await flush()
    await h.runTimers()
    h.studio.adjustConfig()
    await flush()
    expect(h.studio.articleType.value).toBe('ranking')
    h.studio.setArticleType('explainer')
    h.studio.setIncludeCompetitors(false)
    h.studio.openStep2()
    h.studio.adjustConfig()
    await flush()
    expect(h.studio.articleType.value).toBe('explainer')
    expect(h.studio.includeCompetitors.value).toBe(false)
    h.stop()
  })

  it('积分：提交有结果和任务结束时各通知一次，选问题和轮询途中不通知', async () => {
    let polls = 0
    const h = setup({
      initial: { promptId: P1 },
      generation: () => Promise.resolve(generationView(++polls < 3 ? 'running' : 'failed')),
    })
    h.studio.start()
    await flush()
    expect(h.creditRefreshes()).toBe(0)
    await h.studio.submit()
    expect(h.creditRefreshes()).toBe(1)
    await h.runTimers()
    await h.runTimers()
    expect(h.creditRefreshes()).toBe(1)
    await h.runTimers()
    expect(h.creditRefreshes()).toBe(2)
    h.stop()

    // 结果未知时服务端可能已经预占，也要重新读取。
    const lost = setup({ initial: { promptId: P1 }, generate: () => Promise.reject(new Error('Network Error')) })
    lost.studio.start()
    await flush()
    await lost.studio.submit()
    expect(lost.creditRefreshes()).toBe(1)
    lost.stop()
  })

  it('要求超过 5000 字符阻止提交', async () => {
    const h = setup({ initial: { promptId: P1 } })
    h.studio.start()
    await flush()
    h.studio.requirements.value = 'a'.repeat(5001)
    expect(h.studio.canSubmit.value).toBe(false)
    expect(await h.studio.submit()).toBeNull()
    expect(h.api.generate).not.toHaveBeenCalled()
    h.stop()
  })

  it('提交成功：进入第 2 步、URL 写入 taskId/articleId，每 3 秒轮询直到终态并读取文章', async () => {
    let polls = 0
    const h = setup({
      initial: { promptId: P1 },
      generation: () =>
        Promise.resolve(generationView(++polls < 3 ? 'running' : 'succeeded')),
    })
    h.studio.start()
    await flush()
    h.studio.requirements.value = '要求'
    await h.studio.submit()
    expect(h.api.generate).toHaveBeenCalledWith(
      'site-1',
      {
        promptId: P1,
        materialPreviewId: 'mp-1111',
        includeCompetitors: true,
        requirements: '要求',
        articleId: null,
        articleType: 'explainer',
      },
      'key-1',
    )
    expect(h.studio.step.value).toBe(2)
    expect(h.synced.at(-1)).toEqual({ promptId: P1, articleId: ARTICLE, taskId: TASK })
    expect(h.timers[0]!.ms).toBe(0)
    await h.runTimers()
    expect(h.timers[0]!.ms).toBe(3000)
    await h.runTimers()
    await h.runTimers()
    expect(h.api.generation).toHaveBeenCalledTimes(3)
    expect(h.timers).toHaveLength(0)
    expect(h.api.article).toHaveBeenCalledTimes(1)
    expect(h.studio.article.value?.currentVersion?.title).toBe('T')
    h.stop()
  })

  it('结果未知（网络错误）时同输入重试重放同一请求与同一键；改输入后换新键', async () => {
    const h = setup({
      initial: { promptId: P1 },
      generate: (call) => (call === 1 ? Promise.reject(new Error('Network Error')) : Promise.resolve(accepted())),
    })
    h.studio.start()
    await flush()
    await h.studio.submit()
    expect(h.studio.replayable.value).not.toBeNull()
    // 期间刷新 prepare 得到新的素材预览 ID，也不能替换待确认的请求。
    h.studio.refreshSelected()
    await flush()
    await h.studio.submit()
    expect(h.api.generate.mock.calls[1]).toEqual(h.api.generate.mock.calls[0])

    const h2 = setup({
      initial: { promptId: P1 },
      generate: (call) => (call === 1 ? Promise.reject(new Error('Network Error')) : Promise.resolve(accepted())),
    })
    h2.studio.start()
    await flush()
    await h2.studio.submit()
    h2.studio.requirements.value = '新的要求'
    await h2.studio.submit()
    expect(h2.api.generate.mock.calls[1]![2]).toBe('key-2')
    h.stop()
    h2.stop()
  })

  it('409 KNOWLEDGE_CONTEXT_STALE：清除待重放请求并重新 prepare，不自动重新提交', async () => {
    const h = setup({
      initial: { promptId: P1 },
      generate: () => Promise.reject(new ApiError('stale', 409, 'KNOWLEDGE_CONTEXT_STALE')),
    })
    h.studio.start()
    await flush()
    await h.studio.submit()
    await flush()
    expect(h.studio.replayable.value).toBeNull()
    expect(h.api.prepare).toHaveBeenCalledTimes(2)
    expect(h.api.generate).toHaveBeenCalledTimes(1)
    expect(h.studio.submitError.value).toContain('重新读取')
    h.stop()
  })

  it('409 进行中：中文提示并清除待重放请求', async () => {
    const h = setup({
      initial: { promptId: P1 },
      generate: () => Promise.reject(new ApiError('busy', 409, 'ARTICLE_GENERATION_IN_PROGRESS')),
    })
    h.studio.start()
    await flush()
    await h.studio.submit()
    expect(h.studio.submitError.value).toContain('正在进行的生成任务')
    expect(h.studio.replayable.value).toBeNull()
    h.stop()
  })

  it('URL 带 taskId：直接进入第 2 步，prepare 不带 promptId（不创建素材预览）并开始轮询', async () => {
    const h = setup({ initial: { promptId: P1, articleId: ARTICLE, taskId: TASK } })
    h.studio.start()
    await flush()
    expect(h.studio.step.value).toBe(2)
    expect(h.api.prepare.mock.calls[0]![1]).toBeUndefined()
    await h.runTimers()
    expect(h.api.generation).toHaveBeenCalledWith('site-1', TASK, expect.any(AbortSignal))
    expect(h.studio.promptText.value).toBe('问题 11')
    h.stop()
  })

  it('调整配置：回第 1 步保留要求，以本次文章为重新生成目标并重新 prepare；停止轮询', async () => {
    const h = setup({ initial: { taskId: TASK } })
    h.studio.start()
    await flush()
    await h.runTimers()
    h.studio.requirements.value = '保留的要求'
    h.studio.adjustConfig()
    await flush()
    expect(h.studio.step.value).toBe(1)
    expect(h.timers).toHaveLength(0)
    expect(h.studio.requirements.value).toBe('保留的要求')
    expect(h.studio.targetArticleId.value).toBe(ARTICLE)
    expect(h.api.prepare.mock.calls.at(-1)![1]).toBe(P1)
    expect(h.synced.at(-1)).toEqual({ promptId: P1, articleId: ARTICLE, taskId: '' })
    await h.studio.submit()
    expect(h.api.generate.mock.calls[0]![1]).toMatchObject({ articleId: ARTICLE })
    h.stop()
  })

  it('已有稿件：按钮为重新生成并带 articleId；稿件生成中时不可提交；「返回当前稿件」打开其任务', async () => {
    const existing = {
      articleId: ARTICLE,
      title: '旧稿',
      status: 'active' as const,
      hasPublication: false,
      latestTaskId: TASK,
      latestTaskStatus: 'running' as const,
    }
    const h = setup({
      initial: { promptId: P1 },
      prepare: (id) => Promise.resolve(prepareView(selectedView(id!, { existingArticle: existing }))),
    })
    h.studio.start()
    await flush()
    expect(h.studio.targetArticleId.value).toBe(ARTICLE)
    expect(h.studio.canSubmit.value).toBe(false)
    expect(h.studio.status.value.text).toContain('正在生成')
    h.studio.openExisting()
    expect(h.studio.step.value).toBe(2)
    expect(h.synced.at(-1)).toEqual({ promptId: P1, articleId: ARTICLE, taskId: TASK })
    h.stop()
  })

  it('只读成员不能提交', async () => {
    const h = setup({
      initial: { promptId: P1 },
      canWrite: false,
      prepare: (id) => Promise.resolve(prepareView(selectedView(id!, { knowledge: null }))),
    })
    h.studio.start()
    await flush()
    expect(h.studio.canSubmit.value).toBe(false)
    expect(h.studio.knowledge.value.count).toBeNull()
    h.stop()
  })

  it('切换品牌（作用域销毁）：取消在途请求、清除轮询，迟到响应被忽略', async () => {
    let resolvePrepare: (value: StudioPrepare) => void = () => {}
    const h = setup({
      initial: { promptId: P1 },
      prepare: () => new Promise((resolve) => (resolvePrepare = resolve)),
    })
    h.studio.start()
    await flush()
    h.stop()
    expect(h.signals[0]!.aborted).toBe(true)
    resolvePrepare(prepareView(selectedView(P1)))
    await flush()
    expect(h.studio.selected.value).toBeNull()

    const h2 = setup({ initial: { taskId: TASK } })
    h2.studio.start()
    await flush()
    expect(h2.timers).toHaveLength(1)
    h2.stop()
    expect(h2.timers).toHaveLength(0)
  })

  it('轮询 404：停止并提示任务不存在', async () => {
    const h = setup({
      initial: { taskId: TASK },
      generation: () => Promise.reject(new ApiError('nf', 404, '')),
    })
    h.studio.start()
    await flush()
    await h.runTimers()
    expect(h.studio.generationMissing.value).toBe(true)
    expect(h.timers).toHaveLength(0)
    h.stop()
  })

  it('有发布链接的重新生成新建文章时提示', async () => {
    const h = setup({
      initial: { promptId: P1, articleId: ARTICLE },
      generate: () => Promise.resolve(accepted({ regeneratedAsNew: true, articleId: P2 })),
    })
    h.studio.start()
    await flush()
    await h.studio.submit()
    expect(h.notes[0]).toContain('新建一篇文章')
    expect(h.synced.at(-1)).toMatchObject({ articleId: P2 })
    h.stop()
  })
})

// ---------- 路由、入口、旧向导删除、占位与夹具 ----------

describe('文章创作入口与源码约束', () => {
  it('ContentStudio 是 content 下的静态子路由，排在 :articleId 之前，标题「文章创作」', () => {
    const shell = routes.find((route) => route.children?.some((child) => child.path === 'content'))
    const content = (shell?.children ?? routes).find((route) => route.path === 'content')!
    const paths = content.children!.map((child) => child.path)
    expect(paths.indexOf('studio')).toBeGreaterThan(-1)
    expect(paths.indexOf('studio')).toBeLessThan(paths.indexOf(':articleId'))
    const studio = content.children!.find((child) => child.path === 'studio')!
    expect(studio.name).toBe('ContentStudio')
    expect(studio.meta?.title).toBe('文章创作')
  })

  it('旧向导组件与测试已删除，src 中没有残留引用', () => {
    expect(existsSync(resolve(ROOT, 'src/views/Content/components/wizard'))).toBe(false)
    expect(existsSync(resolve(ROOT, 'tests/content-wizard.test.ts'))).toBe(false)
    const files: string[] = []
    const walk = (dir: string) => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const path = resolve(dir, entry.name)
        if (entry.isDirectory()) walk(path)
        else if (/\.(ts|vue)$/.test(entry.name) && !path.includes('types/generated')) files.push(path)
      }
    }
    walk(resolve(ROOT, 'src'))
    for (const file of files) expect(readFileSync(file, 'utf8'), file).not.toMatch(/GenerateWizard|components\/wizard/)
  })

  it('列表入口：AI生成文章与失败行「重新生成」进入 ContentStudio（带 promptId + articleId）', () => {
    const index = read('src/views/Content/index.vue')
    expect(index).toContain("name: 'ContentStudio'")
    expect(index).toMatch(/promptId: article\.prompt\.promptId, articleId: article\.articleId/)
    // 「重新生成」是行操作菜单里的一项：菜单与行都用通用的 action 事件上抛，页面按 key 分派到 onRegenerate。
    // 失败行是否出现该项由 rowMenuActions 决定，见 tests/content-row-actions.test.ts。
    const menu = read('src/views/Content/components/RowActionsMenu.vue')
    expect(menu).toContain("@select=\"emit('action', key, article)\"")
    const row = read('src/views/Content/components/CitationTableRow.vue')
    expect(row).toContain("@action=\"(key, row) => emit('action', key, row)\"")
    expect(index).toMatch(/case 'regenerate':\s+return onRegenerate\(article\)/)
  })

  it('页面结构：创作方式只有「智能学习」，不放其他方式的占位；预览区只读，编辑从「发布」进入文章详情，不使用 v-html', () => {
    const page = read('src/views/Content/studio/index.vue')
    expect(page).toContain('智能学习')
    expect(page).not.toMatch(/role="tab"|爆款仿写|竞品对标/)
    // 预览区只读，不放编辑控件与占位说明；编辑与发布的入口是文章详情。
    expect(page).not.toContain('发布前核对')
    const pane = read('src/views/Content/studio/components/StudioPreviewPane.vue')
    expect(pane).not.toContain('即将上线')
    expect(pane).not.toMatch(/<input|<textarea|contenteditable|ImagePlus|WandSparkles/)
    expect(pane).toContain("name: 'ContentDetail'")
    // 右上角「导出」下载当前版本的 Word 文档。
    expect(pane).toContain("@click=\"emit('export')\"")
    expect(page).toContain('requireDocx(await contentApi.exportDocx(scope.siteId, articleId))')
    expect(pane).toContain('MarkdownView')
    for (const dir of ['src/views/Content/studio', 'src/views/Content/studio/components'])
      for (const name of readdirSync(resolve(ROOT, dir)).filter((file) => file.endsWith('.vue')))
        expect(read(`${dir}/${name}`)).not.toContain('v-html')
  })

  it('文章类型用原生单选框，后端没有返回类型时整行不出现；页面文案不出现内部说法', () => {
    const page = read('src/views/Content/studio/index.vue')
    expect(page).toContain('v-if="!studio.selectedReady.value || studio.articleTypes.value"')
    const row = read('src/views/Content/studio/components/ArticleTypeRow.vue')
    expect(row).toContain('type="radio"')
    expect(row).toContain('unavailableReasonLabel')
    for (const name of readdirSync(resolve(ROOT, 'src/views/Content/studio/components')))
      expect(read(`src/views/Content/studio/components/${name}`), name).not.toMatch(/skill/i)
  })

  it('夹具提供 studio 路由与场景开关，且不进入 src', () => {
    const fixture = read('tests/content-fixture.mjs')
    for (const text of [
      "'/article-studio/prepare'",
      "'/article-studio/generations'",
      'CONTENT_FIXTURE_STUDIO_COMPETITORS',
      'CONTENT_FIXTURE_STUDIO_NO_KNOWLEDGE',
      'CONTENT_FIXTURE_STUDIO_ALL_OK',
      'CONTENT_FIXTURE_STUDIO_STALE_ONCE',
      "'SOURCE_BLOCKED'",
      "'web_search_disabled'",
      "'structure_failed'",
    ])
      expect(fixture).toContain(text)
    expect(read('src/views/Content/studio/useArticleStudio.ts')).not.toContain('fixture')
  })
})
