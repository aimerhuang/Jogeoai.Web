import { readdirSync, readFileSync } from 'node:fs'
import { effectScope } from 'vue'
import { parse } from '@vue/compiler-sfc'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { toast } from 'vue-sonner'
import {
  modelConfigApi as api,
  type AnswerSettings,
  type ArticleModel,
  type CloroKey,
  type ResearchSettings,
} from '@/api/modelConfig'
import { collectionChannelsApi, type CollectionChannel } from '@/api/collectionChannels'
import {
  modelVisibilityApi,
  type ModelBackfillToday,
  type ModelVisibility,
} from '@/api/modelVisibility'
import { platformRoutesApi } from '@/api/platformRoutes'
import request, { ApiError } from '@/utils/request'
import { backfillSummary } from '@/views/Admin/backfill/logic'
import {
  answerDraft,
  articleModelDraft,
  researchDraft,
  type ArticleModelDraft,
} from '@/views/Admin/ModelConfig/logic'
import { useModelConfigPage } from '@/views/Admin/ModelConfig/useModelConfigPage'
import { initialRoutes } from './platform-routes-data'

vi.mock('vue-sonner', () => ({ toast: { success: vi.fn(), warning: vi.fn() } }))

const answer: AnswerSettings = {
  provider: 'packy_kimi',
  model: 'kimi',
  apiUrl: 'https://example.test/api',
  enabled: true,
  configured: true,
  options: { maxToolCalls: 1 },
  credentialHint: '****1234',
  timeoutSeconds: 40,
  updatedAt: null,
}
const general: ResearchSettings = {
  provider: 'openai-compatible',
  model: 'general',
  apiUrl: 'https://example.test/general',
  enabled: true,
  credentialConfigured: true,
  credentialHint: '****1234',
  priority: 70,
  webSearchEnabled: false,
  timeoutSeconds: 90,
  updatedAt: '2026-11-29T00:00:00Z',
}
const ernie: ModelVisibility = {
  engine: 'ernie',
  displayName: '文心一言',
  group: 'domestic',
  order: 7,
  enabled: true,
  affectedBrands: 2,
  updatedAt: '2026-11-30T00:00:00Z',
  updatedBy: null,
  updatedByName: null,
}
const chatgpt: ModelVisibility = {
  ...ernie,
  engine: 'chatgpt',
  displayName: 'ChatGPT',
  group: 'international',
  order: 8,
}
const apiChannel: CollectionChannel = {
  channel: 'api',
  displayName: 'API 提问',
  description: '',
  enabled: true,
  updatedAt: '2026-12-02T00:00:00Z',
  updatedBy: null,
  updatedByName: null,
  affectedBrands: 3,
}
const appChannel: CollectionChannel = {
  ...apiChannel,
  channel: 'app',
  displayName: 'App 采集',
  affectedBrands: 1,
}
const seededArticle: ArticleModel = {
  id: '00000000-0000-0000-0000-000000000058',
  name: 'DeepSeek（默认）',
  apiUrl: 'https://api.deepseek.com/chat/completions',
  model: 'deepseek-flash',
  credentialConfigured: true,
  credentialHint: '****DEMO',
  priority: 10,
  enabled: true,
  disableThinking: true,
  timeoutSeconds: 600,
  updatedAt: '2026-12-01T00:00:00Z',
}
let scope: ReturnType<typeof effectScope>
beforeEach(() => {
  scope = effectScope()
  vi.spyOn(modelVisibilityApi, 'list').mockResolvedValue({ items: [ernie, chatgpt] })
  vi.spyOn(collectionChannelsApi, 'list').mockResolvedValue({ items: [apiChannel, appChannel] })
  vi.spyOn(platformRoutesApi, 'list').mockResolvedValue({
    settings: { version: 1, switchAfterHours: 6, changedAt: null, changedBy: null },
    platforms: initialRoutes(),
  })
  vi.spyOn(platformRoutesApi, 'metrics').mockResolvedValue({ windowDays: 7, platforms: [] })
  vi.spyOn(api, 'getAnswer').mockResolvedValue(answer)
  vi.spyOn(api, 'getCloro').mockResolvedValue({
    apiUrl: null,
    configured: false,
    enabled: false,
    updatedAt: null,
  })
  vi.spyOn(api, 'getKeys').mockResolvedValue([])
  vi.spyOn(api, 'getPool').mockResolvedValue({
    availableKeys: 0,
    coolingKeys: 0,
    earliestCycleResetsAt: null,
    exhaustedKeys: 0,
    invalidKeys: 0,
    knownCreditsRemaining: null,
    nextAvailableAt: null,
    status: 'exhausted',
    totalKeys: 0,
  })
  vi.spyOn(api, 'getResearch').mockResolvedValue([general, { ...general, provider: 'other' }])
  vi.spyOn(api, 'listArticleModels').mockResolvedValue([seededArticle])
})
afterEach(() => {
  scope.stop()
  vi.restoreAllMocks()
  vi.clearAllMocks()
})
const setup = () => scope.run(useModelConfigPage)!

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((done) => {
    resolve = done
  })
  return { promise, resolve }
}

describe('后台模型配置的请求状态', () => {
  it('各项独立读取，读取功能行失败不会变成可初始化的空列表', async () => {
    vi.mocked(api.getResearch).mockRejectedValue(new ApiError('sensitive', 500, 'HTTP_500'))
    const save = vi.spyOn(api, 'saveResearch')
    const page = setup()
    await vi.waitFor(() => expect(page.research.loading).toBe(false))
    expect(page.answers.kimi.data).toBe(answer)
    expect(page.research.data).toBeNull()
    expect(page.research.error).toContain('500')
    expect(page.research.error).not.toContain('sensitive')
    expect(
      await page.saveResearch('deepseek-article', researchDraft('deepseek-article', null)),
    ).toBe(false)
    expect(save).not.toHaveBeenCalled()
  })

  it('403 中断并清空所有并行读取，迟到的成功响应不能还原旧数据', async () => {
    const slow = deferred<AnswerSettings>()
    vi.mocked(api.getAnswer).mockImplementation(async (id) => {
      if (id === 'kimi') return slow.promise
      if (id === 'doubao') throw new ApiError('denied', 403, 'ADMIN_REQUIRED')
      return answer
    })
    const page = setup()
    await vi.waitFor(() => expect(page.forbidden.value).toBe(true))
    expect(vi.mocked(api.getAnswer).mock.calls.every(([, signal]) => signal?.aborted)).toBe(true)
    slow.resolve(answer)
    await slow.promise
    expect(page.research.data).toBeNull()
    expect(page.answers.kimi.data).toBeNull()
    vi.mocked(api.getAnswer).mockResolvedValue(answer)
    await page.refresh()
    expect(page.forbidden.value).toBe(false)
    expect(page.answers.kimi.data).toBe(answer)
    expect(page.research.data).toEqual([general])
  })

  it('防止重复写入，区分保存成功和随后的读回失败', async () => {
    const page = setup()
    await vi.waitFor(() => expect(page.research.data).toHaveLength(1))
    const slow = deferred<void>()
    const save = vi.spyOn(api, 'saveResearch').mockReturnValue(slow.promise)
    vi.mocked(api.getResearch).mockRejectedValueOnce(new ApiError('private text', 503, 'HTTP_503'))
    const draft = researchDraft('openai-compatible', general)
    const writing = page.saveResearch('openai-compatible', draft)
    expect(page.busy('openai-compatible')).toBe(true)
    expect(await page.saveResearch('openai-compatible', draft)).toBe(false)
    expect(save).toHaveBeenCalledTimes(1)
    slow.resolve()
    expect(await writing).toBe(true)
    expect(page.busy('openai-compatible')).toBe(false)
    expect(page.research.data).toBeNull()
    expect(toast.success).not.toHaveBeenCalled()
    expect(toast.warning).toHaveBeenCalledWith(expect.stringContaining('已保存'))
  })

  it('密钥归档冲突只显示固定提示，操作释放后可以重试', async () => {
    const page = setup()
    await vi.waitFor(() => expect(page.keys.data).toEqual([]))
    vi.spyOn(api, 'test').mockResolvedValue({
      elapsedMs: 400,
      answerLength: 4,
      answerPresent: true,
    })
    await page.testModel('cloro')
    expect(page.testResults.cloro?.ok).toBe(true)
    vi.spyOn(api, 'archiveKey')
      .mockRejectedValueOnce(new ApiError('sensitive', 409, 'CLORO_KEY_IN_USE'))
      .mockResolvedValueOnce()
    expect(await page.archiveKey('key-id')).toBe(false)
    expect(page.feedback('keys')).toContain('进行中的任务')
    expect(page.feedback('keys')).not.toContain('sensitive')
    expect(await page.archiveKey('key-id')).toBe(true)
    expect(page.testResults.cloro).toBeUndefined()
    expect(page.feedback('keys')).toBe('')
    expect(api.getKeys).toHaveBeenCalledTimes(2)
    expect(api.getCloro).toHaveBeenCalledTimes(2)
    expect(api.getPool).toHaveBeenCalledTimes(2)
  })

  it('Cloro 测试按模型分别保留结果并带测试时间；密钥变更后全部清空', async () => {
    const page = setup()
    await vi.waitFor(() => expect(page.keys.data).toEqual([]))
    vi.spyOn(api, 'test')
      .mockResolvedValueOnce({ elapsedMs: 400, answerLength: 4, answerPresent: true })
      .mockRejectedValueOnce(new ApiError('timeout', 504, 'HTTP_504'))
    await page.testModel('cloro', 'chatgpt')
    await page.testModel('cloro', 'gemini')
    expect(page.cloroTests.chatgpt).toMatchObject({ ok: true })
    expect(page.cloroTests.chatgpt?.at).toMatch(/^\d{4}-\d{2}-\d{2}T/)
    expect(page.cloroTests.gemini).toMatchObject({ ok: false })
    expect(page.cloroTests.gemini?.summary).toContain('判定为不可用')
    vi.spyOn(api, 'setKeyEnabled').mockResolvedValue({} as CloroKey)
    expect(await page.setKeyEnabled('key-id', false)).toBe(true)
    expect(page.cloroTests).toEqual({})
    expect(page.testResults.cloro).toBeUndefined()
  })

  it('超时不自动重试；退出页面后忽略尚未完成的付费测试', async () => {
    const page = setup()
    await vi.waitFor(() => expect(page.answers.kimi.data).toBe(answer))
    const slow = deferred<Awaited<ReturnType<typeof api.test>>>()
    const test = vi
      .spyOn(api, 'test')
      .mockRejectedValueOnce(new ApiError('timeout', 504, 'HTTP_504'))
      .mockReturnValueOnce(slow.promise)
    await page.testModel('kimi')
    expect(test).toHaveBeenCalledTimes(1)
    expect(page.testResults.kimi?.summary).toContain('后端可能仍在执行')
    const testing = page.testModel('kimi')
    scope.stop()
    expect(test.mock.calls[1]?.[2]?.aborted).toBe(true)
    slow.resolve({ elapsedMs: 90, answerLength: 1, answerPresent: true })
    expect(await testing).toBe(false)
    expect(page.testResults.kimi).toBeUndefined()
    expect(toast.success).not.toHaveBeenCalled()
  })

  it('批量查额只报告本批产生的失败，忽略未处理账号的历史错误', async () => {
    const oldError: CloroKey = {
      accountLabel: 'qa',
      id: 'old',
      enabled: true,
      archivedAt: null,
      keyHint: '1234',
      status: 'active',
      available: true,
      cooldownUntil: null,
      creditsCheckedAt: '2026-11-27T00:00:00Z',
      lastErrorAt: '2026-11-27T00:00:00Z',
      lastErrorCode: 'HTTP_502',
      createdAt: '',
      updatedAt: '',
      creditsPerCycle: null,
      creditsRemaining: null,
      cycleResetsAt: null,
      inFlightTaskCount: 0,
      lastUsedAt: null,
      priority: 100,
    }
    const current = { ...oldError, id: 'new', lastErrorAt: null, lastErrorCode: null }
    vi.mocked(api.getKeys).mockResolvedValue([oldError, current])
    vi.spyOn(api, 'refreshKeys').mockResolvedValue([
      oldError,
      {
        ...current,
        creditsCheckedAt: '2026-11-29T00:00:00Z',
        lastErrorAt: '2026-11-29T00:00:00Z',
        lastErrorCode: 'HTTP_502',
      },
    ])
    const page = setup()
    await vi.waitFor(() => expect(page.keys.data).toHaveLength(2))
    expect(await page.refreshCredits()).toBe(true)
    expect(toast.warning).toHaveBeenCalledWith(expect.stringContaining('1 个密钥的额度查询失败'))
  })
})

describe('全系统显示开关', () => {
  it('写入带读取时的修改时间，成功后只替换该模型的视图', async () => {
    const page = setup()
    await vi.waitFor(() => expect(page.visibility.data?.items).toHaveLength(2))
    const updated = { ...ernie, enabled: false, updatedAt: '2026-12-01T00:00:00Z' }
    const update = vi.spyOn(modelVisibilityApi, 'update').mockResolvedValue(updated)
    expect(await page.setVisibility('ernie', false)).toBe(true)
    expect(update).toHaveBeenCalledWith(
      'ernie',
      { enabled: false, expectedUpdatedAt: ernie.updatedAt },
      expect.any(AbortSignal),
    )
    expect(page.visibility.data).toEqual({ migrated: true, items: [updated, chatgpt] })
    expect(toast.success).toHaveBeenCalledWith(expect.stringContaining('文心一言'))
    expect(modelVisibilityApi.list).toHaveBeenCalledTimes(1)
  })

  it('409 冲突显示固定提示并读回服务端状态；写入期间拒绝重复切换', async () => {
    const page = setup()
    await vi.waitFor(() => expect(page.visibility.data?.items).toHaveLength(2))
    const slow = deferred<ModelVisibility>()
    const update = vi.spyOn(modelVisibilityApi, 'update').mockReturnValueOnce(slow.promise)
    const writing = page.setVisibility('ernie', false)
    expect(page.busy('visibility')).toBe(true)
    expect(await page.setVisibility('chatgpt', false)).toBe(false)
    expect(update).toHaveBeenCalledTimes(1)
    slow.resolve({ ...ernie, enabled: false })
    expect(await writing).toBe(true)

    const latest = { ...chatgpt, enabled: false, updatedAt: '2026-12-01T08:00:00Z' }
    vi.mocked(modelVisibilityApi.list).mockResolvedValue({ items: [ernie, latest] })
    update.mockRejectedValueOnce(new ApiError('raw text', 409, 'MODEL_VISIBILITY_CONFLICT'))
    expect(await page.setVisibility('chatgpt', false)).toBe(false)
    expect(page.feedback('visibility')).toContain('其他管理员')
    expect(page.feedback('visibility')).not.toContain('raw text')
    await vi.waitFor(() => expect(page.visibility.data?.items[1]).toEqual(latest))
  })

  it('未迁移 057 时开关不可用但不算读取失败，连接配置照常读取', async () => {
    vi.mocked(modelVisibilityApi.list).mockRejectedValue(
      new ApiError('raw', 503, 'MODEL_VISIBILITY_SCHEMA_NOT_MIGRATED'),
    )
    const update = vi.spyOn(modelVisibilityApi, 'update')
    const page = setup()
    await vi.waitFor(() => expect(page.visibility.data).toEqual({ migrated: false, items: [] }))
    expect(page.visibility.error).toBe('')
    await vi.waitFor(() => expect(page.answers.kimi.data).toBe(answer))
    expect(await page.setVisibility('ernie', false)).toBe(false)
    expect(update).not.toHaveBeenCalled()
  })

  it('其他读取失败显示固定提示，403 与其他配置一样进入无权限状态', async () => {
    vi.mocked(modelVisibilityApi.list).mockRejectedValueOnce(new ApiError('raw', 500, 'HTTP_500'))
    const page = setup()
    await vi.waitFor(() => expect(page.visibility.error).toContain('500'))
    expect(page.visibility.data).toBeNull()
    vi.mocked(modelVisibilityApi.list).mockRejectedValueOnce(
      new ApiError('denied', 403, 'ADMIN_REQUIRED'),
    )
    await page.visibility.reload()
    expect(page.forbidden.value).toBe(true)
  })
})

describe('补采今日', () => {
  const view: ModelBackfillToday = {
    engine: 'ernie',
    items: [],
  }
  it('请求期间与显示开关互斥、拒绝重复提交，成功后保留该模型的结果', async () => {
    const page = setup()
    await vi.waitFor(() => expect(page.visibility.data?.items).toHaveLength(2))
    const slow = deferred<ModelBackfillToday>()
    const backfill = vi.spyOn(modelVisibilityApi, 'backfillToday').mockReturnValueOnce(slow.promise)
    const running = page.backfillToday('ernie')
    expect(backfill).toHaveBeenCalledWith(
      'ernie',
      expect.stringMatching(/^admin-model-backfill:/),
      undefined,
      expect.any(AbortSignal),
    )
    expect(page.busy('backfill')).toBe(true)
    expect(page.busy('visibility')).toBe(true)
    expect(page.backfill.engine).toBe('ernie')
    expect(await page.backfillToday('chatgpt')).toBe(false)
    expect(await page.setVisibility('ernie', false)).toBe(false)
    expect(backfill).toHaveBeenCalledTimes(1)
    slow.resolve(view)
    expect(await running).toBe(true)
    expect(page.backfill.result).toEqual(view)
    expect(page.busy('backfill')).toBe(false)
    page.clearBackfill()
    expect(page.backfill).toMatchObject({ engine: null, result: null })
  })
  it('每次点击一个新的幂等键（不限次数）；「重试」沿用同一模型上一次点击的键', async () => {
    const page = setup()
    await vi.waitFor(() => expect(page.visibility.data?.items).toHaveLength(2))
    const backfill = vi
      .spyOn(modelVisibilityApi, 'backfillToday')
      .mockRejectedValueOnce(new ApiError('请求超时，请稍后重试。', 0, 'HTTP_0'))
      .mockResolvedValue(view)
    expect(await page.backfillToday('ernie')).toBe(false)
    const first = backfill.mock.calls[0]![1]
    expect(first.length).toBeGreaterThanOrEqual(8)
    expect(first.length).toBeLessThanOrEqual(191)
    // 超时后结果未知：重试沿用同一个键，服务端返回已下发的结果。
    expect(await page.backfillToday('ernie', true)).toBe(true)
    expect(backfill.mock.calls[1]![1]).toBe(first)
    // 新的一次点击：新键。
    expect(await page.backfillToday('ernie')).toBe(true)
    const second = backfill.mock.calls[2]![1]
    expect(second).not.toBe(first)
    // 换了模型的「重试」不沿用别的模型的键。
    expect(await page.backfillToday('chatgpt', true)).toBe(true)
    expect(backfill.mock.calls[3]![1]).not.toBe(second)
  })
  it('模型已停用时不发请求；服务端 400 MODEL_DISABLED 显示固定提示并读回开关', async () => {
    vi.mocked(modelVisibilityApi.list).mockResolvedValue({
      items: [ernie, { ...chatgpt, enabled: false }],
    })
    const page = setup()
    await vi.waitFor(() => expect(page.visibility.data?.items).toHaveLength(2))
    const backfill = vi.spyOn(modelVisibilityApi, 'backfillToday')
    expect(await page.backfillToday('chatgpt')).toBe(false)
    expect(backfill).not.toHaveBeenCalled()
    expect(page.feedback('backfill')).toContain('先启用')

    backfill.mockRejectedValueOnce(new ApiError('raw', 400, 'MODEL_DISABLED'))
    expect(await page.backfillToday('ernie')).toBe(false)
    expect(page.feedback('backfill')).toContain('先启用')
    expect(page.feedback('backfill')).not.toContain('raw')
    await vi.waitFor(() => expect(modelVisibilityApi.list).toHaveBeenCalledTimes(2))
    expect(page.backfill.result).toBeNull()
  })
  it('请求超时提示服务端可能仍在执行；403 进入无权限状态并清空结果', async () => {
    const page = setup()
    await vi.waitFor(() => expect(page.visibility.data?.items).toHaveLength(2))
    const backfill = vi
      .spyOn(modelVisibilityApi, 'backfillToday')
      .mockRejectedValueOnce(new ApiError('请求超时，请稍后重试。', 0, 'HTTP_0'))
    expect(await page.backfillToday('ernie')).toBe(false)
    expect(page.feedback('backfill')).toContain('不会重复下发')
    backfill.mockRejectedValueOnce(new ApiError('denied', 403, 'ADMIN_REQUIRED'))
    expect(await page.backfillToday('ernie')).toBe(false)
    expect(page.forbidden.value).toBe(true)
    expect(page.backfill).toMatchObject({ engine: null, result: null })
  })
})

describe('夹具镜像补采今日', () => {
  it('有品牌的模型返回混合结果；换新键只剩当时还缺的，同一个键按重放返回；停用 400、未知 404、无品牌为空', async () => {
    const { post, send, fixture } = await routeToFixture()
    const page = setup()
    await vi.waitFor(() => expect(page.visibility.data?.items).toHaveLength(13))
    expect(await page.backfillToday('chatgpt')).toBe(true)
    expect(post).toHaveBeenLastCalledWith(
      '/admin/model-visibility/chatgpt/backfill-today',
      {},
      expect.objectContaining({
        headers: { 'Idempotency-Key': expect.stringMatching(/^admin-model-backfill:/) },
      }),
    )
    const counts = () =>
      Object.fromEntries(
        backfillSummary(page.backfill.result!).map((stat) => [stat.key, stat.value]),
      )
    expect(counts()).toMatchObject({ brands: '8', queued: '7', requeued: '5' })
    // 平台明细只有该模型自己。
    expect(
      new Set(
        page.backfill.result!.items.flatMap((item) =>
          item.result.platforms.map((row) => row.platformKey),
        ),
      ),
    ).toEqual(new Set(['chatgpt']))
    // 同一次点击的重试：已新排队的品牌按重放返回。
    expect(await page.backfillToday('chatgpt', true)).toBe(true)
    expect(counts()).toMatchObject({ queued: '0', replayed: '2' })
    // 新的一次点击：上次排队的任务还开着，再次重新下发。
    expect(await page.backfillToday('chatgpt')).toBe(true)
    expect(counts()).toMatchObject({ queued: '0', requeued: '12' })
    expect(send('POST', '/admin/model-visibility/copilot/backfill-today')).toMatchObject({
      items: [],
    })
    expect(() =>
      send('POST', '/admin/model-visibility/chatgpt/backfill-today', {}, 'short'),
    ).toThrow(expect.objectContaining({ status: 400, code: 'INVALID_IDEMPOTENCY_KEY' }))
    expect(await page.setVisibility('chatgpt', false)).toBe(true)
    expect(() => send('POST', '/admin/model-visibility/chatgpt/backfill-today')).toThrow(
      expect.objectContaining({ status: 400, code: 'MODEL_DISABLED' }),
    )
    expect(() => send('POST', '/admin/model-visibility/unknown/backfill-today')).toThrow(
      expect.objectContaining({ status: 404, code: 'MODEL_NOT_FOUND' }),
    )
    expect(
      fixture.handleModelConfig('POST', '/admin/model-visibility/ernie/backfill-today', {}, false)
        .status,
    ).toBe(403)
  })
})

describe('采集渠道开关', () => {
  it('关闭写入带读取时的修改时间，成功后只替换该渠道的视图，不重新读列表', async () => {
    const page = setup()
    await vi.waitFor(() => expect(page.channels.data?.items).toHaveLength(2))
    const updated = {
      ...apiChannel,
      enabled: false,
      updatedAt: '2026-12-02T08:00:00Z',
      updatedByName: '管理员',
    }
    const update = vi.spyOn(collectionChannelsApi, 'update').mockResolvedValue(updated)
    expect(await page.setChannel('api', false)).toBe(true)
    expect(update).toHaveBeenCalledWith(
      'api',
      { enabled: false, expectedUpdatedAt: apiChannel.updatedAt },
      expect.any(AbortSignal),
    )
    expect(page.channels.data).toEqual({ migrated: true, items: [updated, appChannel] })
    expect(toast.success).toHaveBeenCalledWith('已关闭国内 API 提问')
    expect(collectionChannelsApi.list).toHaveBeenCalledTimes(1)
  })

  it('409 冲突显示固定提示并读回服务端状态；写入期间拒绝重复切换', async () => {
    const page = setup()
    await vi.waitFor(() => expect(page.channels.data?.items).toHaveLength(2))
    const slow = deferred<CollectionChannel>()
    const update = vi.spyOn(collectionChannelsApi, 'update').mockReturnValueOnce(slow.promise)
    const writing = page.setChannel('app', false)
    expect(page.busy('channels')).toBe(true)
    expect(await page.setChannel('api', false)).toBe(false)
    expect(update).toHaveBeenCalledTimes(1)
    slow.resolve({ ...appChannel, enabled: false })
    expect(await writing).toBe(true)

    const latest = { ...apiChannel, enabled: false, updatedAt: '2026-12-02T09:00:00Z' }
    vi.mocked(collectionChannelsApi.list).mockResolvedValue({ items: [latest, appChannel] })
    update.mockRejectedValueOnce(new ApiError('raw text', 409, 'COLLECTION_CHANNEL_CONFLICT'))
    expect(await page.setChannel('api', false)).toBe(false)
    expect(page.feedback('channels')).toContain('其他管理员')
    expect(page.feedback('channels')).not.toContain('raw text')
    await vi.waitFor(() => expect(page.channels.data?.items[0]).toEqual(latest))
  })

  it('网页采集：打开带修改时间；未执行 091 时 503 显示固定提示并读回（web 行消失）', async () => {
    const webChannel: CollectionChannel = {
      ...apiChannel,
      channel: 'web',
      displayName: '网页采集',
      enabled: false,
      affectedBrands: 2,
    }
    vi.mocked(collectionChannelsApi.list).mockResolvedValue({
      items: [apiChannel, appChannel, webChannel],
    })
    const page = setup()
    await vi.waitFor(() => expect(page.channels.data?.items).toHaveLength(3))
    const opened = { ...webChannel, enabled: true, updatedByName: '管理员' }
    const update = vi.spyOn(collectionChannelsApi, 'update').mockResolvedValueOnce(opened)
    expect(await page.setChannel('web', true)).toBe(true)
    expect(update).toHaveBeenLastCalledWith(
      'web',
      { enabled: true, expectedUpdatedAt: webChannel.updatedAt },
      expect.any(AbortSignal),
    )
    expect(toast.success).toHaveBeenCalledWith('已开启网页采集')

    vi.mocked(collectionChannelsApi.list).mockResolvedValue({ items: [apiChannel, appChannel] })
    update.mockRejectedValueOnce(new ApiError('raw', 503, 'WEB_CHANNEL_SCHEMA_NOT_MIGRATED'))
    expect(await page.setChannel('web', false)).toBe(false)
    expect(page.feedback('channels')).toContain('091')
    expect(page.feedback('channels')).not.toContain('raw')
    await vi.waitFor(() => expect(page.channels.data?.items).toHaveLength(2))
  })

  it('未迁移 060 时不算读取失败：开关不可用，其他配置照常读取', async () => {
    vi.mocked(collectionChannelsApi.list).mockRejectedValue(
      new ApiError('raw', 503, 'COLLECTION_CHANNEL_SCHEMA_NOT_MIGRATED'),
    )
    const update = vi.spyOn(collectionChannelsApi, 'update')
    const page = setup()
    await vi.waitFor(() => expect(page.channels.data).toEqual({ migrated: false, items: [] }))
    expect(page.channels.error).toBe('')
    await vi.waitFor(() => expect(page.visibility.data?.items).toHaveLength(2))
    expect(await page.setChannel('api', false)).toBe(false)
    expect(update).not.toHaveBeenCalled()
  })

  it('读取失败显示固定提示；403 进入无权限状态', async () => {
    vi.mocked(collectionChannelsApi.list).mockRejectedValueOnce(
      new ApiError('secret', 500, 'HTTP_500'),
    )
    const page = setup()
    await vi.waitFor(() => expect(page.channels.error).toContain('500'))
    expect(page.channels.error).not.toContain('secret')
    vi.mocked(collectionChannelsApi.list).mockRejectedValueOnce(
      new ApiError('denied', 403, 'ADMIN_REQUIRED'),
    )
    await page.channels.reload()
    expect(page.forbidden.value).toBe(true)
  })
})

// 把 HTTP 客户端接到内存夹具：夹具按后端规则把省略字段重置为默认值，回归会直接暴露。
async function routeToFixture() {
  vi.resetModules()
  const fixture = await import('./model-config-fixture.mjs')
  const send = (
    method: string,
    path: string,
    body: unknown = {},
    idempotencyKey?: string,
    params?: Record<string, unknown>,
  ) => {
    const result = fixture.handleModelConfig(
      method,
      path,
      structuredClone(body),
      true,
      idempotencyKey,
      new URLSearchParams(
        Object.entries(params ?? {}).flatMap(([key, value]) =>
          value === undefined ? [] : [[key, String(value)]],
        ),
      ),
    )
    if (!result) throw new ApiError('fixture', 404, 'HTTP_404')
    // 业务错误带 { error: { code, message } }；ProblemDetails 没有 error 外壳，客户端只保留 HTTP 状态。
    if (result.status >= 400)
      throw new ApiError(
        result.body.error?.message ?? 'fixture',
        result.status,
        result.body.error?.code ?? `HTTP_${result.status}`,
      )
    return structuredClone(result.body)
  }
  vi.mocked(api.getAnswer).mockRestore()
  vi.mocked(api.getResearch).mockRestore()
  vi.mocked(api.listArticleModels).mockRestore()
  vi.mocked(modelVisibilityApi.list).mockRestore()
  vi.mocked(collectionChannelsApi.list).mockRestore()
  vi.mocked(platformRoutesApi.list).mockRestore()
  vi.mocked(platformRoutesApi.metrics).mockRestore()
  vi.spyOn(request, 'get').mockImplementation(
    async (url, config) => send('GET', url, {}, undefined, config?.params) as never,
  )
  const put = vi
    .spyOn(request, 'put')
    .mockImplementation(async (url, body) => send('PUT', url, body) as never)
  const post = vi
    .spyOn(request, 'post')
    .mockImplementation(
      async (url, body, config) =>
        send(
          'POST',
          url,
          body,
          (config?.headers as Record<string, string> | undefined)?.['Idempotency-Key'],
        ) as never,
    )
  const remove = vi
    .spyOn(request, 'delete')
    .mockImplementation(async (url) => send('DELETE', url) as never)
  return { put, post, remove, send, fixture }
}

describe('保存时不覆盖未展示的字段', () => {
  it.each([
    ['kimi', '/providers/packy/kimi/settings', 1],
    ['deepseek', '/providers/deepseek/settings', 5],
  ] as const)(
    '%s 实际请求体带回读回的 options、显式启用与超时，空凭证不发送 credential',
    async (id, path, maxToolCalls) => {
      const { put, send } = await routeToFixture()
      const page = setup()
      await vi.waitFor(() => expect(page.answers[id].data).not.toBeNull())
      const settings = page.answers[id].data!
      expect(settings.options.maxToolCalls).toBe(maxToolCalls)
      const draft = { ...answerDraft(settings), enabled: !settings.enabled, timeoutSeconds: '120' }
      expect(await page.saveAnswer(id, draft)).toBe(true)
      expect(put).toHaveBeenCalledTimes(1)
      const [url, body] = put.mock.lastCall!
      expect(url).toBe(path)
      expect(body).toEqual({
        apiUrl: settings.apiUrl,
        model: settings.model,
        enabled: !settings.enabled,
        timeoutSeconds: 120,
        options: settings.options,
      })
      expect(body).not.toHaveProperty('credential')
      expect(page.answers[id].data).toMatchObject({
        enabled: !settings.enabled,
        timeoutSeconds: 120,
        options: settings.options,
      })
      // 夹具与后端一致：省略 options 会回到默认值（Kimi 因 maxToolCalls≠1 被拒绝）。
      const { options: _omitted, ...withoutOptions } = body as Record<string, unknown>
      if (id === 'kimi') expect(() => send('PUT', path, withoutOptions)).toThrow(ApiError)
      else expect(send('PUT', path, withoutOptions).options.maxToolCalls).toBe(3)
    },
  )

  it('功能模型实际请求体带回读回的优先级、显式启用、联网与超时，空凭证不发送 credential', async () => {
    const { put, send } = await routeToFixture()
    const page = setup()
    await vi.waitFor(() => expect(page.research.data).toHaveLength(1))
    const row = page.research.data![0]!
    expect(row.priority).toBe(17)
    const draft = {
      ...researchDraft('openai-compatible', row),
      enabled: false,
      webSearchEnabled: false,
      timeoutSeconds: 75,
    }
    expect(await page.saveResearch('openai-compatible', draft)).toBe(true)
    expect(put).toHaveBeenCalledTimes(1)
    const [url, body] = put.mock.lastCall!
    expect(url).toBe('/research/providers/openai-compatible')
    expect(body).toEqual({
      apiUrl: row.apiUrl,
      model: row.model,
      priority: 17,
      enabled: false,
      webSearchEnabled: false,
      timeoutSeconds: 75,
    })
    expect(body).not.toHaveProperty('credential')
    expect(page.research.data).toEqual([
      expect.objectContaining({
        priority: 17,
        enabled: false,
        webSearchEnabled: false,
        timeoutSeconds: 75,
        credentialConfigured: true,
      }),
    ])
    // 夹具与后端记录默认值一致：省略字段会被重置。
    send('PUT', url, { apiUrl: row.apiUrl, model: row.model })
    expect(
      send('GET', '/research/providers').find(
        (item: ResearchSettings) => item.provider === 'openai-compatible',
      ),
    ).toMatchObject({ priority: 100, enabled: true, webSearchEnabled: true, timeoutSeconds: 90 })
  })
})

describe('夹具镜像全系统显示开关', () => {
  it('禁用后平台目录剔除该模型，旧修改时间返回 409，未知模型 404', async () => {
    const { put, send, fixture } = await routeToFixture()
    const catalog = [
      { platformKey: 'ernie', group: 'domestic', available: true },
      { platformKey: 'doubao', group: 'domestic', available: true },
    ]
    expect(fixture.modelFixtureCatalog(catalog)).toHaveLength(2)
    const page = setup()
    await vi.waitFor(() => expect(page.visibility.data?.items).toHaveLength(13))
    const before = page.visibility.data!.items.find((item) => item.engine === 'ernie')!
    expect(await page.setVisibility('ernie', false)).toBe(true)
    expect(put).toHaveBeenLastCalledWith(
      '/admin/model-visibility/ernie',
      { enabled: false, expectedUpdatedAt: before.updatedAt },
      expect.anything(),
    )
    expect(page.visibility.data!.items.find((item) => item.engine === 'ernie')!.enabled).toBe(false)
    expect(
      fixture.modelFixtureCatalog(catalog).map((row: { platformKey: string }) => row.platformKey),
    ).toEqual(['doubao'])
    expect(() =>
      send('PUT', '/admin/model-visibility/ernie', {
        enabled: true,
        expectedUpdatedAt: before.updatedAt,
      }),
    ).toThrow(expect.objectContaining({ status: 409, code: 'MODEL_VISIBILITY_CONFLICT' }))
    expect(() => send('PUT', '/admin/model-visibility/unknown', { enabled: true })).toThrow(
      expect.objectContaining({ status: 404, code: 'MODEL_NOT_FOUND' }),
    )
    expect(fixture.handleModelConfig('GET', '/admin/model-visibility', {}, false).status).toBe(403)
  })
})

describe('夹具镜像采集渠道开关', () => {
  it('国内平台在 App 与网页都关闭后才不可用（仍在目录中），国内 API 开关不影响；旧修改时间 409，未知渠道 404', async () => {
    const { put, send, fixture } = await routeToFixture()
    const catalog = [
      { platformKey: 'doubao', group: 'domestic', available: true },
      { platformKey: 'chatgpt', group: 'global', available: true },
    ]
    const available = () =>
      fixture
        .modelFixtureCatalog(catalog)
        .map((row: { platformKey: string; available: boolean }) => [row.platformKey, row.available])
    const page = setup()
    await vi.waitFor(() => expect(page.channels.data?.items).toHaveLength(3))
    const before = page.channels.data!.items.find((item) => item.channel === 'api')!
    expect(await page.setChannel('api', false)).toBe(true)
    expect(put).toHaveBeenLastCalledWith(
      '/admin/collection-channels/api',
      { enabled: false, expectedUpdatedAt: before.updatedAt },
      expect.anything(),
    )
    expect(page.channels.data!.items.find((item) => item.channel === 'api')).toMatchObject({
      enabled: false,
      updatedByName: '夹具管理员',
    })
    // 夹具默认没有启用 Cloro，国外平台始终不可用。
    const all = [
      ['doubao', true],
      ['chatgpt', false],
    ]
    expect(available()).toEqual(all)
    expect(await page.setChannel('app', false)).toBe(true)
    expect(available()).toEqual(all)
    expect(await page.setChannel('web', false)).toBe(true)
    expect(available()).toEqual([
      ['doubao', false],
      ['chatgpt', false],
    ])
    expect(() =>
      send('PUT', '/admin/collection-channels/api', {
        enabled: true,
        expectedUpdatedAt: before.updatedAt,
      }),
    ).toThrow(expect.objectContaining({ status: 409, code: 'COLLECTION_CHANNEL_CONFLICT' }))
    expect(() => send('PUT', '/admin/collection-channels/unknown', { enabled: true })).toThrow(
      expect.objectContaining({ status: 404, code: 'CHANNEL_NOT_FOUND' }),
    )
    expect(fixture.handleModelConfig('GET', '/admin/collection-channels', {}, false).status).toBe(
      403,
    )
  })

  it('夹具未迁移时两个接口都返回 503', async () => {
    vi.stubEnv('MODEL_FIXTURE_CHANNELS_UNMIGRATED', '1')
    try {
      const { fixture } = await routeToFixture()
      for (const [method, path] of [
        ['GET', '/admin/collection-channels'],
        ['PUT', '/admin/collection-channels/api'],
      ] as const)
        expect(fixture.handleModelConfig(method, path, { enabled: false }, true)).toMatchObject({
          status: 503,
          body: { error: { code: 'COLLECTION_CHANNEL_SCHEMA_NOT_MIGRATED' } },
        })
    } finally {
      vi.unstubAllEnvs()
    }
  })
})

const viewFile = (file: string) =>
  readFileSync(new URL(`../src/views/Admin/ModelConfig/${file}`, import.meta.url), 'utf8')

describe('模型配置页分 Tab 模板', () => {
  const layout = viewFile('index.vue')
  const overview = viewFile('tabs/OverviewTab.vue')
  const domestic = viewFile('tabs/DomesticTab.vue')
  const cloro = viewFile('tabs/CloroTab.vue')
  const context = viewFile('context.ts')
  it('所有模板可解析；布局统一渲染关闭确认与未保存确认，Tab 共用一份页面状态', () => {
    for (const file of [
      'index.vue',
      ...['Overview', 'Domestic', 'Cloro', 'Article', 'Functions'].map(
        (tab) => `tabs/${tab}Tab.vue`,
      ),
      ...readdirSync(new URL('../src/views/Admin/ModelConfig/components', import.meta.url)).map(
        (file) => `components/${file}`,
      ),
    ])
      expect(parse(viewFile(file)).errors, file).toEqual([])
    expect(layout).toMatch(/createModelConfigContext\(\)/)
    expect(layout).toMatch(
      /disableDescription\(pendingDisable\.name, pendingDisable\.visibility\.affectedBrands\)/,
    )
    expect(layout).toMatch(
      /<ConfirmDialog\s+v-if="pendingChannel"[\s\S]*?channelDisableDescription\(\s*pendingChannel\.channel,\s*pendingChannel\.view\.affectedBrands,\s*closableRoutes,\s*\)[\s\S]*?@confirm="confirmCloseChannel"/,
    )
    expect(layout).toContain('放弃未保存的修改？')
    expect(layout).toMatch(/onBeforeRouteUpdate\(/)
    expect(layout).toMatch(/onBeforeRouteLeave\(/)
    // 分组来自可见性接口，各 Tab 不写死国外大模型代码。
    expect(context).toMatch(/modelGroups\(/)
    for (const source of [overview, domestic, cloro])
      expect(source).not.toMatch(/'google-ai-overview'|'perplexity'/)
  })
  it('总控：指标、待处理、渠道开关（关闭确认、开启直写、迁移提示）与全局启用开关', () => {
    expect(overview).toContain('待处理')
    expect(overview).toContain('当前没有需要处理的配置')
    expect(overview.indexOf('channels-heading')).toBeLessThan(overview.indexOf('models-heading'))
    expect(overview).toMatch(
      /<Switch[\s\S]*?@update:model-value="\(value\) => toggleChannel\(row, value\)"/,
    )
    expect(context).toMatch(/if \(enabled\) void page\.setChannel\(row\.channel, true\)/)
    expect(overview).toContain('channelModified(row.view)')
    expect(overview).toContain('060')
    // 安卓渠道已下线：不再提示迁移 062，后台不出现「手机 App（安卓）」。
    expect(overview).not.toContain('062')
    expect(overview).not.toContain('androidChannelNotice')
    expect(overview).not.toContain('手机 App（安卓）')
    // 分组标题。
    expect(overview).toContain("title: '国内大模型'")
    expect(overview).toContain("title: '国外大模型'")
    expect(overview).toMatch(
      /<Switch[\s\S]*?@update:model-value="\(value\) => toggleVisibility\(row, value\)"/,
    )
    expect(overview).toContain('057')
    // 国内模型显示主备设置，不再显示「国内 API」。
    expect(overview).toContain('采集方式紧急开关')
    expect(overview).toContain('routeSummary(row.route)')
    expect(overview).toContain('至少有一个可用的采集渠道')
    expect(overview).not.toMatch(/access: '国内 API'|暂无接入|>采集渠道</)
  })
  it('国内大模型：选中模型写在路由参数，表单页内编辑，测试使用已保存配置', () => {
    expect(domestic).toMatch(/route\.params\.engine/)
    expect(domestic).toContain('<ConnectionForm')
    expect(domestic).toContain('请先保存修改')
    expect(domestic).toMatch(/:disabled="dirty \|\|/)
    expect(domestic).toContain('全局启用')
    // 补采今日：只在模型启用时显示，补采中禁用并显示进度。
    expect(domestic).toMatch(
      /<Button\s+v-if="canBackfill\(selected\)"[\s\S]*?@click="requestBackfill\(selected\)"/,
    )
    expect(domestic).toMatch(/:disabled="busy\('backfill'\)/)
    // 采集方式在详情头与官方接口之间；官方接口只供公开行业榜单，文心一言没有该接口时整块不显示。
    expect(domestic.indexOf('<RouteCard')).toBeGreaterThan(domestic.indexOf('全局启用'))
    expect(domestic.indexOf('<RouteCard')).toBeLessThan(domestic.indexOf('<ConnectionForm'))
    expect(domestic).toContain('title="官方接口（仅公开行业榜单使用）"')
    expect(domestic).toMatch(
      /v-else-if="selected\.answerId && selected\.settings && draft">\s*<ConnectionForm/,
    )
    expect(domestic).not.toMatch(/通过 App 渠道采集|暂无 API 接入/)
  })
  it('国外大模型：共享接入、常驻密钥池、按模型测试与全局启用', () => {
    expect(cloro).toContain('共享接入')
    expect(cloro).not.toContain('国际模型')
    expect(cloro).toContain('<CloroKeyPool')
    expect(cloro).toMatch(/page\.testModel\('cloro', engine\)/)
    expect(cloro).toMatch(/cloroTests\[row\.engine\]/)
    expect(cloro).toMatch(
      /<Switch[\s\S]*?@update:model-value="\(value\) => toggleVisibility\(row, value\)"/,
    )
    expect(cloro).toMatch(
      /<Button\s+v-if="canBackfill\(row\)"[\s\S]*?@click="requestBackfill\(row\)"/,
    )
  })
  it('补采今日：布局渲染确认与结果弹窗，结果弹窗区分加载、失败、空结果与逐品牌表', () => {
    expect(layout).toMatch(
      /<ConfirmDialog\s+v-if="pendingBackfill"[\s\S]*?modelBackfillDescription\(pendingBackfill\.name\)[\s\S]*?@confirm="startBackfill\(\)"/,
    )
    expect(layout).toMatch(
      /<BackfillResultDialog\s+v-if="backfillRow"[\s\S]*?:loading="backfilling"/,
    )
    expect(context).toMatch(/if \(!canBackfill\(row\) \|\| page\.busy\('backfill'\)\) return/)
    // 「重试」沿用这次点击的幂等键。
    expect(layout).toContain('@retry="startBackfill(backfillRow, true)"')
    expect(layout).toContain('empty-text="没有用到该模型的品牌。"')
    const dialog = readFileSync(
      new URL('../src/views/Admin/backfill/BackfillResultDialog.vue', import.meta.url),
      'utf8',
    )
    expect(dialog).toContain('请不要关闭页面')
    expect(dialog).toContain('补采失败')
    expect(dialog).toContain('{{ emptyText }}')
    expect(dialog.match(/<TableHead>[^<]+/g)).toEqual(
      ['品牌', '团队', '结果'].map((head) => `<TableHead>${head}`),
    )
    expect(dialog).toContain('row.cell.platforms')
  })
})

type TemplateNode = {
  type: number
  tag?: string
  props?: { type: number; name: string; value?: { content: string } }[]
  children?: TemplateNode[]
}
function templateInputs(file: string) {
  const source = readFileSync(
    new URL(`../src/views/Admin/ModelConfig/${file}`, import.meta.url),
    'utf8',
  )
  const inputs: Record<string, string>[] = []
  const walk = (node: TemplateNode) => {
    if (node.type === 1 && (node.tag === 'Input' || node.tag === 'input'))
      inputs.push(
        Object.fromEntries(
          (node.props ?? [])
            .filter((prop) => prop.type === 6)
            .map((prop) => [prop.name, prop.value?.content ?? '']),
        ),
      )
    node.children?.forEach(walk)
  }
  walk(parse(source).descriptor.template!.ast as unknown as TemplateNode)
  return inputs
}

describe('凭证输入不接受浏览器密码管理器的登录填充', () => {
  const secret = {
    type: 'password',
    autocomplete: 'new-password',
    'data-1p-ignore': '',
    'data-lpignore': 'true',
  }
  it('Cloro 新增密钥与模型凭证使用 new-password 和非登录字段名', () => {
    const pool = templateInputs('components/CloroKeyPool.vue')
    expect(pool.find((input) => input.id === 'cloro-key')).toMatchObject({
      ...secret,
      name: 'cloro-api-key',
    })
    expect(pool.find((input) => input.id === 'cloro-account-label')).toMatchObject({
      autocomplete: 'off',
      name: 'cloro-account-label',
      'data-1p-ignore': '',
      'data-lpignore': 'true',
    })
    expect(
      templateInputs('components/ConnectionForm.vue').find(
        (input) => input.name === 'provider-credential',
      ),
    ).toMatchObject(secret)
  })
  it('模型配置页的所有密码框都不使用登录字段名或 autocomplete="off"', () => {
    const files = [
      'index.vue',
      ...['components', 'tabs'].flatMap((dir) =>
        readdirSync(new URL(`../src/views/Admin/ModelConfig/${dir}`, import.meta.url)).map(
          (file) => `${dir}/${file}`,
        ),
      ),
    ].filter((file) => file.endsWith('.vue'))
    const passwords = files.flatMap(templateInputs).filter((input) => input.type === 'password')
    expect(passwords.length).toBeGreaterThanOrEqual(2)
    for (const input of passwords) {
      expect(input).toMatchObject(secret)
      expect(input.name).toBeTruthy()
      expect(input.name).not.toMatch(/^(password|username|email|current-password)$/)
    }
  })
})

const articleDraft = (overrides: Partial<ArticleModelDraft> = {}): ArticleModelDraft => ({
  ...articleModelDraft(null, []),
  name: '备用模型',
  apiUrl: 'https://backup.example.test/v1/chat/completions',
  model: 'backup-pro',
  credential: 'sk-backup-0001',
  ...overrides,
})

describe('文章写作模型列表', () => {
  it('按优先级排列夹具列表；新增后按调用顺序读回，Key 只回末 4 位', async () => {
    const { post } = await routeToFixture()
    const page = setup()
    await vi.waitFor(() => expect(page.articleModels.data?.items).toHaveLength(1))
    expect(page.articleModels.data!.items[0]).toMatchObject({
      name: 'DeepSeek（默认）',
      model: 'deepseek-flash',
      priority: 10,
      disableThinking: true,
      timeoutSeconds: 600,
    })
    expect(await page.saveArticleModel(null, articleDraft({ priority: '5' }))).toBe(true)
    expect(post).toHaveBeenCalledWith(
      '/admin/article-models',
      {
        name: '备用模型',
        apiUrl: 'https://backup.example.test/v1/chat/completions',
        model: 'backup-pro',
        credential: 'sk-backup-0001',
        priority: 5,
        timeoutSeconds: 300,
        disableThinking: false,
        enabled: true,
      },
      expect.anything(),
    )
    expect(page.articleModels.data!.items.map((item) => item.name)).toEqual([
      '备用模型',
      'DeepSeek（默认）',
    ])
    expect(page.articleModels.data!.items[0]!.credentialHint).toBe('****0001')
    expect(JSON.stringify(page.articleModels.data)).not.toContain('sk-backup')
    expect(toast.success).toHaveBeenCalledWith('文章写作模型已添加')
    expect(page.busy('article-models')).toBe(false)
  })

  it('编辑整行写入：Key 留空发送 null 并保留原 Key，停用也通过编辑完成', async () => {
    const { put } = await routeToFixture()
    const page = setup()
    await vi.waitFor(() => expect(page.articleModels.data?.items).toHaveLength(1))
    const row = page.articleModels.data!.items[0]!
    const draft = { ...articleModelDraft(row), enabled: false, timeoutSeconds: '420' }
    expect(draft.credential).toBe('')
    expect(await page.saveArticleModel(row.id, draft)).toBe(true)
    const [url, body] = put.mock.lastCall!
    expect(url).toBe(`/admin/article-models/${row.id}`)
    expect(body).toEqual({
      name: row.name,
      apiUrl: row.apiUrl,
      model: row.model,
      credential: null,
      priority: 10,
      timeoutSeconds: 420,
      disableThinking: true,
      enabled: false,
    })
    expect(page.articleModels.data!.items[0]).toMatchObject({
      enabled: false,
      timeoutSeconds: 420,
      credentialConfigured: true,
      credentialHint: '****DEMO',
    })
  })

  it('上移下移交换相邻优先级并逐行整行写入，Key 留空保留；相同优先级时错开 1', async () => {
    const { put } = await routeToFixture()
    const page = setup()
    await vi.waitFor(() => expect(page.articleModels.data?.items).toHaveLength(1))
    expect(await page.saveArticleModel(null, articleDraft({ priority: 20 }))).toBe(true)
    const [first, second] = page.articleModels.data!.items
    expect([first!.name, second!.name]).toEqual(['DeepSeek（默认）', '备用模型'])
    put.mockClear()
    expect(await page.moveArticleModel(second!.id, -1)).toBe(true)
    expect(put).toHaveBeenCalledTimes(2)
    expect(put.mock.calls.map(([, body]) => (body as { priority: number }).priority)).toEqual([
      10, 20,
    ])
    expect(
      put.mock.calls.every(([, body]) => (body as { credential: unknown }).credential === null),
    ).toBe(true)
    expect(page.articleModels.data!.items.map((model) => model.name)).toEqual([
      '备用模型',
      'DeepSeek（默认）',
    ])
    expect(page.articleModels.data!.items[1]).toMatchObject({ credentialConfigured: true })
    // 相同优先级：只改移动的那一行。
    const top = page.articleModels.data!.items[0]!
    expect(await page.saveArticleModel(top.id, { ...articleModelDraft(top), priority: 20 })).toBe(
      true,
    )
    put.mockClear()
    const lower = page.articleModels.data!.items[1]!
    expect(await page.moveArticleModel(lower.id, -1)).toBe(true)
    expect(put).toHaveBeenCalledTimes(1)
    expect(put.mock.lastCall![0]).toBe(`/admin/article-models/${lower.id}`)
    expect((put.mock.lastCall![1] as { priority: number }).priority).toBe(19)
    expect(page.articleModels.data!.items[0]!.id).toBe(lower.id)
    // 已在首位不再发送请求。
    put.mockClear()
    expect(await page.moveArticleModel(lower.id, -1)).toBe(false)
    expect(put).not.toHaveBeenCalled()
  })

  it('排序中途失败读回服务端列表并显示固定提示', async () => {
    const { put } = await routeToFixture()
    const page = setup()
    await vi.waitFor(() => expect(page.articleModels.data?.items).toHaveLength(1))
    expect(await page.saveArticleModel(null, articleDraft({ priority: 20 }))).toBe(true)
    const second = page.articleModels.data!.items[1]!
    const reads = vi.mocked(request.get).mock.calls.length
    put
      .mockImplementationOnce(async () => ({}) as never)
      .mockRejectedValueOnce(new ApiError('private', 500, 'HTTP_500'))
    expect(await page.moveArticleModel(second.id, -1)).toBe(false)
    expect(page.feedback('article-models')).toContain('500')
    expect(page.feedback('article-models')).not.toContain('private')
    await vi.waitFor(() => expect(vi.mocked(request.get).mock.calls.length).toBeGreaterThan(reads))
  })

  it('删除后读回列表；已被删除的模型显示固定提示并重新读取', async () => {
    const { remove, send } = await routeToFixture()
    const page = setup()
    await vi.waitFor(() => expect(page.articleModels.data?.items).toHaveLength(1))
    const id = page.articleModels.data!.items[0]!.id
    expect(await page.deleteArticleModel(id)).toBe(true)
    expect(remove).toHaveBeenCalledWith(`/admin/article-models/${id}`, expect.anything())
    expect(page.articleModels.data!.items).toEqual([])
    expect(send('GET', '/admin/article-models')).toEqual([])
    vi.mocked(toast.success).mockClear()
    expect(await page.deleteArticleModel(id)).toBe(false)
    expect(page.feedback('article-models')).toContain('已不存在')
    expect(toast.success).not.toHaveBeenCalled()
  })

  it('客户端校验不合规输入，不发送请求', async () => {
    const create = vi.spyOn(api, 'createArticleModel')
    const update = vi.spyOn(api, 'updateArticleModel')
    const page = setup()
    await vi.waitFor(() => expect(page.articleModels.data?.migrated).toBe(true))
    expect(await page.saveArticleModel(null, articleDraft({ name: ' ' }))).toBe(false)
    expect(page.feedback('article-models')).toContain('名称')
    expect(await page.saveArticleModel(null, articleDraft({ credential: '' }))).toBe(false)
    expect(page.feedback('article-models')).toContain('API Key')
    expect(
      await page.saveArticleModel(
        seededArticle.id,
        articleDraft({ apiUrl: 'https://api.example.test/v1' }),
      ),
    ).toBe(false)
    expect(page.feedback('article-models')).toContain('/chat/completions')
    expect(await page.saveArticleModel(null, articleDraft({ timeoutSeconds: 1000 }))).toBe(false)
    expect(page.feedback('article-models')).toContain('30–900')
    expect(create).not.toHaveBeenCalled()
    expect(update).not.toHaveBeenCalled()
  })

  it('服务端重名与校验错误只显示固定或白名单文案', async () => {
    const { send } = await routeToFixture()
    const page = setup()
    await vi.waitFor(() => expect(page.articleModels.data?.items).toHaveLength(1))
    expect(await page.saveArticleModel(null, articleDraft({ name: 'deepseek（默认）' }))).toBe(
      false,
    )
    expect(page.feedback('article-models')).toContain('同名')
    // 夹具与后端一致：缺少必填字段时是 ProblemDetails 400，没有业务错误码。
    expect(() => send('POST', '/admin/article-models', { priority: 1 })).toThrow(
      expect.objectContaining({ status: 400, code: 'HTTP_400' }),
    )
    vi.spyOn(api, 'createArticleModel').mockRejectedValueOnce(
      new ApiError('优先级需为 1–999 的整数。', 400, 'INVALID_ARTICLE_MODEL'),
    )
    expect(await page.saveArticleModel(null, articleDraft())).toBe(false)
    expect(page.feedback('article-models')).toBe('优先级需为 1–999 的整数。')
  })

  it('已满 10 个时不再发送新增请求；夹具对第 11 个返回 409', async () => {
    const { post, send } = await routeToFixture()
    const fill = () => {
      for (let index = 2; index <= 10; index++)
        send(
          'POST',
          '/admin/article-models',
          articleDraft({ name: `模型 ${index}`, priority: index }),
        )
    }
    // 列表过期（他人已新增满额）时服务端 409，页面显示固定提示并读回列表。
    const page = setup()
    await vi.waitFor(() => expect(page.articleModels.data?.items).toHaveLength(1))
    fill()
    expect(await page.saveArticleModel(null, articleDraft({ name: '第 11 个' }))).toBe(false)
    expect(post).toHaveBeenCalledTimes(1)
    expect(page.feedback('article-models')).toContain('最多配置 10 个')
    await vi.waitFor(() => expect(page.articleModels.data?.items).toHaveLength(10))
    // 已满时页面直接拒绝，不再发送请求。
    expect(await page.saveArticleModel(null, articleDraft({ name: '第 12 个' }))).toBe(false)
    expect(post).toHaveBeenCalledTimes(1)
    expect(page.feedback('article-models')).toContain('最多配置 10 个')
  })

  it('未迁移 058 不算读取失败：只提示迁移，写入被拒绝，其他配置照常读取', async () => {
    vi.mocked(api.listArticleModels).mockRejectedValue(
      new ApiError('raw', 503, 'ARTICLE_MODEL_SCHEMA_NOT_MIGRATED'),
    )
    const create = vi.spyOn(api, 'createArticleModel')
    const page = setup()
    await vi.waitFor(() => expect(page.articleModels.data).toEqual({ migrated: false, items: [] }))
    expect(page.articleModels.error).toBe('')
    await vi.waitFor(() => expect(page.answers.kimi.data).toBe(answer))
    expect(await page.saveArticleModel(null, articleDraft())).toBe(false)
    expect(create).not.toHaveBeenCalled()
  })

  it('夹具在未迁移时对四个接口返回 503，非管理员返回 403', async () => {
    vi.stubEnv('MODEL_FIXTURE_ARTICLE_UNMIGRATED', '1')
    try {
      const { fixture } = await routeToFixture()
      for (const [method, path] of [
        ['GET', '/admin/article-models'],
        ['POST', '/admin/article-models'],
        ['PUT', '/admin/article-models/x'],
        ['DELETE', '/admin/article-models/x'],
      ] as const)
        expect(fixture.handleModelConfig(method, path, {}, true)).toMatchObject({
          status: 503,
          body: { error: { code: 'ARTICLE_MODEL_SCHEMA_NOT_MIGRATED' } },
        })
      expect(fixture.handleModelConfig('GET', '/admin/article-models', {}, false).status).toBe(403)
    } finally {
      vi.unstubAllEnvs()
    }
  })

  it('读取失败显示固定提示并可重试', async () => {
    vi.mocked(api.listArticleModels).mockRejectedValueOnce(new ApiError('secret', 500, 'HTTP_500'))
    const page = setup()
    await vi.waitFor(() => expect(page.articleModels.error).toContain('500'))
    expect(page.articleModels.error).not.toContain('secret')
    expect(await page.articleModels.reload()).toBe(true)
    expect(page.articleModels.data?.items).toEqual([seededArticle])
  })
})

describe('文章写作与功能模型模板', () => {
  const source = viewFile('tabs/ArticleTab.vue')
  const editor = viewFile('components/ArticleModelSheet.vue')
  const form = viewFile('components/ConnectionForm.vue')
  it('回退链、空列表警示、迁移提示与上限禁用', () => {
    expect(source).toContain('实际调用顺序')
    expect(source).toContain('未配置文章写作模型，文章生成与智能微调不可用。')
    expect(source).toContain('没有已启用且配置了 Key 的文章写作模型')
    expect(source).toContain('需先执行迁移 058')
    expect(source).toMatch(/:disabled="limitReached \|\| locked"/)
    expect(source).toContain('删除后才能新增')
    expect(source).toMatch(/moveArticleModel\(row\.model\.id|moveArticleModel\(model\.id/)
  })
  it('删除走确认对话框，编辑改为侧滑面板并包含全部字段与提示', () => {
    expect(source).toMatch(/<ConfirmDialog\s+v-if="pendingDelete"[\s\S]*?@confirm="confirmDelete"/)
    expect(editor).toContain('<Sheet')
    for (const text of [
      '名称',
      '接口地址',
      '模型名',
      'API Key',
      '优先级',
      '超时（秒）',
      '关闭思考',
      '启用',
      '留空则保留原 Key（当前 ',
      '第一个模型超时过长会挤占备用模型的时间',
      '仅 DeepSeek 等支持 thinking 参数的接口开启',
    ])
      expect(editor).toContain(text)
    expect(editor).toMatch(/:disabled="busy"/)
  })
  it('「文章联网搜索」保留代码固定模型说明；表单有改动才出现保存栏', () => {
    expect(form).toContain('代码固定使用 deepseek-flash')
    expect(form).toContain('有未保存的修改')
    expect(form).toMatch(/v-if="changed"/)
    expect(viewFile('tabs/FunctionsTab.vue')).toContain('researchDescriptions[card.id]')
  })
})
