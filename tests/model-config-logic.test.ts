import { describe, expect, it, vi } from 'vitest'
import {
  modelConfigApi,
  type AnswerSettings,
  type ArticleModel,
  type CloroPool,
  type CloroSettings,
  type ResearchSettings,
} from '@/api/modelConfig'
import { collectionChannelsApi, type CollectionChannel } from '@/api/collectionChannels'
import {
  modelVisibilityApi,
  MODEL_BACKFILL_TIMEOUT_MS,
  type ModelVisibility,
} from '@/api/modelVisibility'
import request, { ApiError } from '@/utils/request'
import { initialRoutes } from './platform-routes-data'
import { channelClosingImpact } from '@/views/Admin/ModelConfig/routes'
import {
  canBackfill,
  domesticState,
  issueCounts,
  modelState,
  overviewIssues,
  problemStates,
  requestModeHint,
  ARTICLE_MODEL_LIMIT,
  answerDraft,
  answerStatus,
  articleModelDraft,
  articleModelStatus,
  buildAnswerBody,
  buildArticleModelBody,
  buildCloroBody,
  buildResearchBody,
  channelDisableDescription,
  channelModified,
  channelRows,
  cloroDraft,
  cloroStatus,
  disableDescription,
  isCloroModel,
  maskedHint,
  modelConfigError,
  modelGroups,
  researchDescriptions,
  researchDraft,
  researchNames,
  researchStatus,
  sortArticleModels,
  usableArticleModels,
  validateArticleModel,
  validateDraft,
  validateKey,
} from '@/views/Admin/ModelConfig/logic'

const answer: AnswerSettings = {
  provider: 'packy_kimi',
  enabled: true,
  apiUrl: 'https://example.test/v1/messages',
  model: 'kimi',
  configured: true,
  credentialHint: '****7890',
  timeoutSeconds: 540,
  updatedAt: null,
  options: { requestMode: 'web_search', maxToolCalls: 1, sources: [], thinking: 'enabled' },
}
const research: ResearchSettings = {
  provider: 'deepseek-article',
  enabled: true,
  apiUrl: 'https://example.test/v1',
  model: 'legacy-model',
  webSearchEnabled: false,
  priority: '47',
  credentialConfigured: true,
  credentialHint: '****7890',
  timeoutSeconds: 90,
  updatedAt: '2026-11-29T00:00:00Z',
}
const cloro: CloroSettings = {
  enabled: true,
  configured: true,
  apiUrl: 'https://example.test/cloro',
  enabledKeys: 1,
  availableKeys: 0,
  updatedAt: null,
}
const pool: CloroPool = {
  totalKeys: 6,
  availableKeys: 0,
  exhaustedKeys: 6,
  coolingKeys: 0,
  invalidKeys: 0,
  knownCreditsRemaining: null,
  earliestCycleResetsAt: null,
  nextAvailableAt: null,
  status: 'exhausted',
}

describe('模型配置的可用性与写入契约', () => {
  it('Cloro 设置要求合法地址和启用账号；池概览给出不可用原因时显示不可用', () => {
    expect(cloroStatus(cloro).label).toBe('可用')
    const exhausted = {
      code: 'CLORO_KEYS_EXHAUSTED',
      message: '国外模型的采集额度已用完',
    }
    expect(cloroStatus(cloro, { ...pool, unavailableReason: exhausted })).toEqual({
      label: '不可用',
      tone: 'bad',
      reason: '国外模型的采集额度已用完',
    })
    expect(cloroStatus(cloro, { ...pool, unavailableReason: null }).label).toBe('可用')
    // 设置缺项优先于池原因，停用行仍显示已停用。
    expect(
      cloroStatus({ ...cloro, enabled: false }, { ...pool, unavailableReason: exhausted }).label,
    ).toBe('已停用')
    expect(cloroStatus({ ...cloro, enabledKeys: 0 }).reason).toContain('key')
    expect(cloroStatus({ ...cloro, apiUrl: 'relative' }).label).toBe('未配置')
    expect(cloroStatus({ ...cloro, enabled: false }).label).toBe('已停用')
    expect(buildCloroBody(cloroDraft(cloro))).toEqual({ apiUrl: cloro.apiUrl, enabled: true })
  })
  it('用 enabled、configured 和已加载的功能行判断状态', () => {
    expect(answerStatus(answer).label).toBe('可用')
    expect(answerStatus({ ...answer, configured: false }).label).toBe('未配置')
    expect(answerStatus({ ...answer, enabled: false }).label).toBe('已停用')
    expect(researchStatus(null).label).toBe('未初始化')
    expect(researchStatus({ ...research, credentialConfigured: false }).label).toBe('未配置')
  })
  it('已停用的行保留状态标签，同时列出与未配置相同的缺失项', () => {
    // 新环境：未启用且未保存凭证，后端 configured 恒为 false。
    const fresh = { ...answer, enabled: false, configured: false, credentialHint: null }
    expect(answerStatus(fresh)).toEqual({ label: '已停用', tone: 'neutral', reason: '缺少凭证' })
    expect(answerStatus({ ...fresh, credentialHint: '****7890' }).reason).toBe('')
    expect(answerStatus({ ...answer, configured: false }).reason).toBe('缺少凭证')
    expect(researchStatus({ ...research, enabled: false, credentialConfigured: false })).toEqual({
      label: '已停用',
      tone: 'neutral',
      reason: '缺少凭证',
    })
    expect(researchStatus({ ...research, enabled: false }).reason).toBe('')
    const off = { ...cloro, enabled: false, configured: false }
    expect(cloroStatus(off)).toEqual({ label: '已停用', tone: 'neutral', reason: '' })
    expect(cloroStatus({ ...off, apiUrl: null, enabledKeys: 0 })).toEqual({
      label: '已停用',
      tone: 'neutral',
      reason: '缺少有效接口地址和已启用的 key',
    })
    expect(cloroStatus({ ...off, apiUrl: null }).reason).toBe('缺少有效接口地址')
    expect(cloroStatus({ ...off, enabledKeys: 0 }).reason).toBe('缺少已启用的 key')
    // 旧响应缺少计数时，停用行无法从 configured 推断 key 数，不误报。
    expect(cloroStatus({ ...off, enabledKeys: undefined }).reason).toBe('')
    expect(cloroStatus({ ...cloro, enabledKeys: undefined, configured: false }).reason).toBe(
      '缺少已启用的 key',
    )
  })
  it.each([
    answer.options,
    { requestMode: 'web_search', sources: [], maxToolCalls: 5, thinking: 'disabled' },
    { requestMode: 'web_search', sources: [], reasoningEffort: 'low' },
  ])('原样回传 Provider 专属选项，凭证留空时省略字段', (options) => {
    const settings = { ...answer, options }
    const draft = answerDraft(settings)
    expect(draft.credential).toBe('')
    const body = buildAnswerBody(settings, { ...draft, timeoutSeconds: '120', enabled: false })
    expect(body).toEqual({
      apiUrl: answer.apiUrl,
      model: answer.model,
      enabled: false,
      timeoutSeconds: 120,
      options,
    })
    expect(buildAnswerBody(settings, { ...draft, credential: 'replacement' }).credential).toBe(
      'replacement',
    )
  })
  it('文章展示固定模型，保存时保留原模型、优先级以及空凭证语义', () => {
    const draft = researchDraft('deepseek-article', research)
    expect(draft.model).toBe('deepseek-flash')
    expect(buildResearchBody('deepseek-article', research, { ...draft, model: 'ignored' })).toEqual(
      {
        apiUrl: research.apiUrl,
        model: 'legacy-model',
        priority: '47',
        enabled: true,
        timeoutSeconds: 90,
        webSearchEnabled: false,
      },
    )
  })
  it.each([
    ['openai-compatible', 10, 90],
    ['deepseek-article', 100, 600],
  ] as const)('缺少 %s 行时使用迁移种子默认值', (id, priority, timeoutSeconds) => {
    const draft = researchDraft(id, null)
    expect(validateDraft(id, draft)).toBeNull()
    expect(buildResearchBody(id, null, draft)).toMatchObject({
      priority,
      timeoutSeconds,
      enabled: false,
      webSearchEnabled: false,
    })
  })
})

describe('配置输入、凭证与错误展示', () => {
  it.each([
    'invalid',
    'https:///v1/models',
    'ftp://example.test/a',
    'https://u:p@example.test',
    'https://example.test/?',
    'https://example.test/?k=1',
    'https://example.test/#x',
    'https://example.test/' + 'x'.repeat(2030),
  ])('阻止无效的接口地址', (apiUrl) =>
    expect(validateDraft('kimi', { ...answerDraft(answer), apiUrl })).toBeTruthy(),
  )
  it.each(['', 4, 601, '6.5', '0x20', 'NaN'])('阻止无效的超时 %s', (timeoutSeconds) => {
    expect(validateDraft('kimi', { ...answerDraft(answer), timeoutSeconds })).toBeTruthy()
  })
  it('接受字符串或数字秒数，拦截不合规的模型与凭证', () => {
    const draft = answerDraft(answer)
    expect(validateDraft('kimi', { ...draft, timeoutSeconds: ' 5 ' })).toBeNull()
    expect(validateDraft('kimi', { ...draft, timeoutSeconds: 600 })).toBeNull()
    for (const model of ['', '\u0000abc', 'x'.repeat(129)])
      expect(validateDraft('kimi', { ...draft, model })).toBeTruthy()
    for (const credential of ['a b', 'x'.repeat(1025), 'xy\u0000'])
      expect(validateDraft('openai-compatible', { ...draft, credential })).toBeTruthy()
    expect(validateDraft('doubao', draft, { requestMode: 'web_search' })).toBeTruthy()
  })
  it('新增账号校验名称和 key，不回显输入', () => {
    expect(validateKey('账号一', 'fixture000')).toBeNull()
    for (const [label, key] of [
      ['', 'fixture000'],
      ['a'.repeat(65), 'fixture000'],
      ['x', 'tiny'],
      ['x', 'fixture 000'],
    ])
      expect(validateKey(label!, key!)).toBeTruthy()
    expect(maskedHint(null)).toBe('—')
    expect(maskedHint('1234')).toBe('****1234')
    expect(maskedHint('****1234')).toBe('****1234')
    expect(maskedHint('****')).toBe('****')
    expect(maskedHint('untrusted-value')).toBe('****')
  })
  it('原始错误消息不会进入页面，超时与归档冲突提供明确反馈', () => {
    expect(modelConfigError(new ApiError('sensitive body', 502, 'HTTP_502'))).not.toContain(
      'sensitive body',
    )
    expect(modelConfigError(new ApiError('hidden', 409, 'CLORO_KEY_IN_USE'))).toContain(
      '进行中的任务',
    )
    expect(modelConfigError(new ApiError('hidden', 504, 'HTTP_504'), true)).toContain(
      '后端可能仍在执行',
    )
    expect(modelConfigError(new ApiError('请求超时，请稍后重试。', 0, 'HTTP_0'), true)).toContain(
      '后端可能仍在执行',
    )
    // Cloro 测试由后端在 30 秒处截止，超时即结论：不可用。
    expect(modelConfigError(new ApiError('hidden', 504, 'HTTP_504'), true, 'cloro')).toBe(
      '30 秒内未返回结果，判定为不可用。',
    )
    expect(
      modelConfigError(new ApiError('请求超时，请稍后重试。', 0, 'HTTP_0'), true, 'cloro'),
    ).toContain('判定为不可用')
    expect(modelConfigError(new ApiError('hidden', 504, 'HTTP_504'), true, 'kimi')).toContain(
      '后端可能仍在执行',
    )
  })
})

it('批量刷新额度允许服务端逐个查询账号，同时支持离开页面时取消', async () => {
  const send = vi.spyOn(request, 'post').mockResolvedValue([])
  const signal = new AbortController().signal
  try {
    await modelConfigApi.refreshKeys(signal)
    expect(send).toHaveBeenCalledWith('/providers/cloro/keys/refresh-credits', undefined, {
      signal,
      timeout: 1_030_000,
    })
  } finally {
    send.mockRestore()
  }
})

it('测试使用保存的超时及目标模型，只向页面返回摘要', async () => {
  const send = vi
    .spyOn(request, 'post')
    .mockResolvedValue({ textContent: '回复', rawOutput: 'hidden' })
  try {
    const result = await modelConfigApi.test('cloro', null, undefined, 'gemini')
    expect(result).toEqual({ answerPresent: true, answerLength: 2, elapsedMs: expect.any(Number) })
    expect(send).toHaveBeenLastCalledWith(
      '/providers/cloro/test',
      expect.objectContaining({ model: 'gemini' }),
      expect.objectContaining({ timeout: 40000 }),
    )
    await modelConfigApi.test('kimi', '540')
    expect(send).toHaveBeenLastCalledWith(
      '/providers/packy/kimi/test',
      expect.objectContaining({ prompt: expect.any(String) }),
      expect.objectContaining({ timeout: 570000 }),
    )
    send.mockResolvedValueOnce({ textContent: '  ', rawOutput: 'hidden' })
    expect((await modelConfigApi.test('cloro', null)).answerPresent).toBe(false)
    send.mockResolvedValueOnce({ textContent: '占位文本', answerPresent: false })
    expect((await modelConfigApi.test('doubao', 180)).answerPresent).toBe(false)
  } finally {
    send.mockRestore()
  }
})

const visible = (
  engine: string,
  displayName: string,
  group: ModelVisibility['group'],
  order: number,
  enabled = true,
): ModelVisibility => ({
  engine,
  displayName,
  group,
  order,
  enabled,
  affectedBrands: 0,
  updatedAt: '2026-11-30T00:00:00Z',
  updatedBy: null,
  updatedByName: null,
})

describe('采集模型分组与全系统显示开关', () => {
  it('按可见性接口的分组与顺序列出模型，国内大模型对应各自连接行，文心一言与国外大模型没有连接行', () => {
    const groups = modelGroups([
      visible('chatgpt', 'ChatGPT', 'international', 8),
      visible('ernie', '文心一言', 'domestic', 7, false),
      visible('zhipu_qingyan', '智谱清言', 'domestic', 4),
      visible('doubao', '豆包', 'domestic', 1),
      visible('tencent_yuanbao', '腾讯元宝', 'domestic', 6),
      visible('gemini', 'Gemini', 'international', 11),
    ])
    expect(groups.domestic.map((row) => [row.engine, row.name, row.answerId])).toEqual([
      ['doubao', '豆包', 'doubao'],
      ['zhipu_qingyan', '智谱清言', 'glm'],
      ['tencent_yuanbao', '腾讯元宝', 'yuanbao'],
      ['ernie', '文心一言', null],
    ])
    expect(groups.domestic[3]!.visibility?.enabled).toBe(false)
    expect(groups.international.map((row) => [row.engine, row.answerId])).toEqual([
      ['chatgpt', null],
      ['gemini', null],
    ])
  })
  it('可见性接口不可用时按后端目录兜底：国内 7 个、国外 6 个，且不显示开关', () => {
    const { domestic, international } = modelGroups(null)
    expect(domestic.map((row) => row.engine)).toEqual([
      'doubao',
      'deepseek',
      'qwen',
      'zhipu_qingyan',
      'kimi',
      'tencent_yuanbao',
      'ernie',
    ])
    expect(domestic.filter((row) => row.answerId).length).toBe(6)
    expect(international.map((row) => row.engine)).toEqual([
      'chatgpt',
      'perplexity',
      'copilot',
      'gemini',
      'google-ai-mode',
      'google-ai-overview',
    ])
    expect([...domestic, ...international].every((row) => row.visibility === null)).toBe(true)
    expect(international.every((row) => isCloroModel(row.engine))).toBe(true)
    expect(isCloroModel('ernie')).toBe(false)
  })
  it('禁用确认说明受影响的品牌数、历史保留与重新启用后自动恢复', () => {
    const text = disableDescription('文心一言', '3')
    expect(text).toContain('文心一言')
    expect(text).toContain('3 个品牌')
    expect(text).toContain('计入历史报表')
    expect(text).toContain('自动恢复采集')
    expect(disableDescription('Gemini', 0)).toContain('当前没有品牌启用该模型')
  })
  it('冲突、未迁移与未知模型只显示固定提示', () => {
    expect(modelConfigError(new ApiError('raw', 409, 'MODEL_VISIBILITY_CONFLICT'))).toContain(
      '其他管理员',
    )
    expect(
      modelConfigError(new ApiError('raw', 503, 'MODEL_VISIBILITY_SCHEMA_NOT_MIGRATED')),
    ).toContain('057')
    expect(modelConfigError(new ApiError('raw', 404, 'MODEL_NOT_FOUND'))).not.toContain('raw')
  })
  it('写接口按引擎代码编码路径，并带上读取时的修改时间', async () => {
    const put = vi.spyOn(request, 'put').mockResolvedValue({})
    try {
      await modelVisibilityApi.update('google-ai-mode', {
        enabled: false,
        expectedUpdatedAt: '2026-11-30T00:00:00Z',
      })
      expect(put).toHaveBeenCalledWith(
        '/admin/model-visibility/google-ai-mode',
        { enabled: false, expectedUpdatedAt: '2026-11-30T00:00:00Z' },
        { signal: undefined },
      )
    } finally {
      put.mockRestore()
    }
  })
})

const channel = (
  code: string,
  enabled = true,
  overrides: Partial<CollectionChannel> = {},
): CollectionChannel => ({
  channel: code as CollectionChannel['channel'],
  displayName: code,
  description: '',
  enabled,
  updatedAt: '2026-12-02T00:00:00Z',
  updatedBy: null,
  updatedByName: null,
  affectedBrands: 0,
  ...overrides,
})

describe('采集渠道开关', () => {
  it('固定按国内 API 提问、App 采集、网页采集排列，忽略未知渠道与遗留的 cloro_android，不虚构缺少的行', () => {
    const rows = channelRows([
      channel('cloro_android'),
      channel('web', false),
      channel('app', false),
      channel('other'),
      channel('api'),
    ])
    expect(rows.map((row) => [row.channel, row.name, row.view.enabled])).toEqual([
      ['api', '国内 API 提问', true],
      ['app', 'App 采集', false],
      ['web', '网页采集', false],
    ])
    expect(rows[0]!.description).toContain('只用于公开行业榜单')
    for (const row of rows) {
      expect(row.description).not.toContain('Cloro')
      expect(row.name).not.toContain('安卓')
    }
    expect(rows[1]!.description).toContain('首页免费体检')
    expect(rows[2]!.description).toContain('没有备用的停止采集')
    // 未执行 091 时后端不返回 web 行：页面只列 api / app。
    expect(channelRows([channel('api'), channel('app')]).map((row) => row.channel)).toEqual([
      'api',
      'app',
    ])
    expect(channelRows([channel('app')]).map((row) => row.channel)).toEqual(['app'])
    expect(channelRows(null)).toEqual([])
  })
  it('关闭确认按主备设置列出改用备用、停止采集与将失去备用渠道的平台；设置没读到时只显示品牌数', () => {
    const web = channelDisableDescription('web', '3', initialRoutes())
    expect(web).toContain('当前有 3 个品牌的平台以「网页端」为主渠道或备用渠道')
    expect(web).toContain('改用备用：千问、Kimi')
    expect(web).toContain('停止采集：文心一言')
    expect(web).toContain('将失去备用渠道（仍由主渠道采集）：豆包、DeepSeek、智谱清言、腾讯元宝')
    expect(web).toContain('已排队的任务照常结束')
    // 首页免费体检只走 App。
    expect(web).not.toContain('免费体检')
    const app = channelDisableDescription('app', 0, initialRoutes())
    expect(app).toContain('当前没有品牌的平台以「App」为主渠道或备用渠道')
    expect(app).toContain('改用备用：豆包、DeepSeek、智谱清言、腾讯元宝')
    expect(app).not.toContain('停止采集')
    expect(app).toContain('将失去备用渠道（仍由主渠道采集）：千问、Kimi')
    expect(app).toContain('首页免费体检将同时暂停')
    const unread = channelDisableDescription('web', 2, null)
    expect(unread).toContain('当前有 2 个品牌')
    expect(unread).not.toMatch(/改用备用|停止采集|失去备用/)
    expect(unread).toContain('主备设置没有读到')
    // 国内 API 只影响公开行业榜单，不列品牌与平台。
    const official = channelDisableDescription('api', 5, initialRoutes())
    expect(official).toContain('只影响公开行业榜单')
    expect(official).not.toMatch(/个品牌|改用备用|停止采集|失去备用/)
  })
  it('失去备用只列此刻由主渠道采集、且备用可用的平台；每个平台只出现在一类里', () => {
    const routes = initialRoutes()
    const close = (platformKey: string, channel: string) => {
      const state = routes
        .find((item) => item.platformKey === platformKey)!
        .channels.find((item) => item.channel === channel)!
      Object.assign(state, { available: false, unavailableReason: 'no_account' })
    }
    // 豆包的网页端备用本来就没有账号：关闭后没有变化。千问主渠道没有账号，此刻由 App 采集。
    close('doubao', 'web')
    close('qwen', 'web')
    expect(channelClosingImpact(routes, 'web')).toEqual({
      switched: ['Kimi'],
      stopped: ['文心一言'],
      unbacked: ['DeepSeek', '智谱清言', '腾讯元宝'],
    })
    expect(channelClosingImpact(routes, 'app')).toEqual({
      switched: ['DeepSeek', '智谱清言', '腾讯元宝'],
      stopped: ['豆包', '千问'],
      unbacked: ['Kimi'],
    })
    // 没有平台正在用它采集时，仍说明会失去备用的平台。
    const onlyBackup = channelDisableDescription(
      'web',
      1,
      initialRoutes().filter((item) => item.platformKey === 'doubao'),
    )
    expect(onlyBackup).toContain('当前没有平台正在用它采集。')
    expect(onlyBackup).toContain('将失去备用渠道（仍由主渠道采集）：豆包')
  })
  it('最后修改：种子行按当前状态显示默认开启 / 关闭，有修改人时带名字与时间', () => {
    expect(channelModified(channel('api'))).toBe('尚未修改（默认开启）')
    expect(channelModified(channel('web', false))).toBe('尚未修改（默认关闭）')
    const named = channelModified(channel('api', false, { updatedBy: 'u', updatedByName: '小王' }))
    expect(named).toMatch(/^最后修改：小王 · /)
    expect(named).not.toContain('—')
    expect(channelModified(channel('api', true, { updatedBy: 'u' }))).toMatch(/^最后修改：\S/)
  })
  it('冲突、未迁移与未知渠道只显示固定提示', () => {
    expect(modelConfigError(new ApiError('raw', 409, 'COLLECTION_CHANNEL_CONFLICT'))).toContain(
      '其他管理员',
    )
    expect(
      modelConfigError(new ApiError('raw', 503, 'COLLECTION_CHANNEL_SCHEMA_NOT_MIGRATED')),
    ).toContain('060')
    expect(modelConfigError(new ApiError('raw', 404, 'CHANNEL_NOT_FOUND'))).not.toContain('raw')
  })
  it('读写接口路径与请求体', async () => {
    const get = vi.spyOn(request, 'get').mockResolvedValue({ items: [] })
    const put = vi.spyOn(request, 'put').mockResolvedValue({})
    try {
      await collectionChannelsApi.list()
      expect(get).toHaveBeenCalledWith('/admin/collection-channels', { signal: undefined })
      await collectionChannelsApi.update('app', {
        enabled: true,
        expectedUpdatedAt: '2026-12-02T00:00:00Z',
      })
      expect(put).toHaveBeenCalledWith(
        '/admin/collection-channels/app',
        { enabled: true, expectedUpdatedAt: '2026-12-02T00:00:00Z' },
        { signal: undefined },
      )
    } finally {
      get.mockRestore()
      put.mockRestore()
    }
  })
})

const article: ArticleModel = {
  id: 'a',
  name: 'DeepSeek（默认）',
  apiUrl: 'https://api.deepseek.com/chat/completions',
  model: 'deepseek-flash',
  credentialConfigured: true,
  credentialHint: '****abcd',
  priority: 10,
  enabled: true,
  disableThinking: true,
  timeoutSeconds: 600,
  updatedAt: '2026-12-01T00:00:00Z',
}

describe('文章写作模型', () => {
  it('「文章模型」卡片改名为文章联网搜索，说明只用于联网补充资料', () => {
    expect(researchNames['deepseek-article']).toBe('文章联网搜索')
    expect(researchDescriptions['deepseek-article']).toBe(
      '仅用于文章创作阶段的联网搜索补充资料（DeepSeek 自身搜索）。',
    )
    expect(researchNames['openai-compatible']).toBe('通用模型')
  })

  it('按优先级数值排序，同值保持接口给出的创建顺序', () => {
    const list = [
      { ...article, id: 'b', priority: '100' },
      { ...article, id: 'c', priority: 9 },
      { ...article, id: 'd', priority: 100 },
      article,
    ]
    expect(sortArticleModels(list).map((item) => item.id)).toEqual(['c', 'a', 'b', 'd'])
    expect(list[0]!.id).toBe('b')
  })

  it('状态区分可用、已停用与缺少凭证；只有启用且有 Key 的模型计入可用数', () => {
    const missing = { ...article, credentialConfigured: false, credentialHint: null }
    expect(articleModelStatus(article)).toMatchObject({ label: '可用', tone: 'good' })
    expect(articleModelStatus(missing)).toMatchObject({ label: '缺少凭证', tone: 'warn' })
    expect(articleModelStatus({ ...missing, enabled: false })).toEqual({
      label: '已停用',
      tone: 'neutral',
      reason: '缺少凭证',
    })
    expect(usableArticleModels([article, missing, { ...article, enabled: false }])).toBe(1)
  })

  it('编辑草稿带回当前值且 Key 为空；新增草稿排在最后、默认超时 300', () => {
    expect(articleModelDraft(article)).toEqual({
      name: article.name,
      apiUrl: article.apiUrl,
      model: article.model,
      credential: '',
      priority: 10,
      timeoutSeconds: 600,
      disableThinking: true,
      enabled: true,
    })
    expect(articleModelDraft(null, [])).toMatchObject({
      priority: 10,
      timeoutSeconds: 300,
      enabled: true,
      disableThinking: false,
      credential: '',
    })
    expect(articleModelDraft(null, [article, { ...article, priority: '995' }]).priority).toBe(999)
    expect(ARTICLE_MODEL_LIMIT).toBe(10)
  })

  it('完整写入：去空格、数字化，Key 留空发送 null 以保留原 Key', () => {
    const draft = {
      ...articleModelDraft(article),
      name: ' 主模型 ',
      apiUrl: ' https://x.test/v1/chat/completions ',
      priority: ' 20 ',
      timeoutSeconds: '120',
      enabled: false,
    }
    expect(validateArticleModel(draft, false)).toBeNull()
    expect(buildArticleModelBody(draft)).toEqual({
      name: '主模型',
      apiUrl: 'https://x.test/v1/chat/completions',
      model: 'deepseek-flash',
      credential: null,
      priority: 20,
      timeoutSeconds: 120,
      disableThinking: true,
      enabled: false,
    })
    expect(buildArticleModelBody({ ...draft, credential: ' sk-new ' }).credential).toBe('sk-new')
  })

  it('新增时必须填写 Key，修改时可留空', () => {
    const draft = articleModelDraft(article)
    expect(validateArticleModel(draft, false)).toBeNull()
    expect(validateArticleModel(draft, true)).toContain('API Key')
    expect(validateArticleModel({ ...draft, credential: 'sk-1' }, true)).toBeNull()
  })

  it.each([
    ['name', ''],
    ['name', 'x'.repeat(65)],
    ['name', 'a\u0007b'],
    ['apiUrl', ''],
    ['apiUrl', 'ftp://x.test/chat/completions'],
    ['apiUrl', 'https://u:p@x.test/chat/completions'],
    ['apiUrl', 'https://x.test/chat/completions?k=1'],
    ['apiUrl', 'https://x.test/chat/completions#a'],
    ['apiUrl', 'https://x.test/v1'],
    ['apiUrl', 'https://x.test/' + 'a'.repeat(2040) + '/chat/completions'],
    ['model', ' '],
    ['model', 'm'.repeat(129)],
    ['credential', 'sk 1'],
    ['credential', 'k'.repeat(4097)],
    ['priority', 0],
    ['priority', 1000],
    ['priority', '1.5'],
    ['priority', ''],
    ['timeoutSeconds', 29],
    ['timeoutSeconds', 901],
    ['timeoutSeconds', 'NaN'],
  ] as const)('拦截不合规的 %s：%s', (field, value) => {
    expect(
      validateArticleModel({ ...articleModelDraft(article), [field]: value }, false),
    ).toBeTruthy()
  })

  it.each([
    ['priority', 1],
    ['priority', '999'],
    ['timeoutSeconds', 30],
    ['timeoutSeconds', '900'],
    ['apiUrl', 'http://localhost:8080/v1/chat/completions/'],
  ] as const)('接受边界值 %s：%s', (field, value) => {
    expect(
      validateArticleModel({ ...articleModelDraft(article), [field]: value }, false),
    ).toBeNull()
  })

  it('错误码映射为固定文案，只放行后端固定的校验原文', () => {
    expect(
      modelConfigError(new ApiError('已有同名的文章模型。', 409, 'ARTICLE_MODEL_NAME_EXISTS')),
    ).toContain('同名')
    expect(modelConfigError(new ApiError('raw', 409, 'ARTICLE_MODEL_LIMIT_REACHED'))).toContain(
      '10 个',
    )
    expect(
      modelConfigError(new ApiError('raw', 503, 'ARTICLE_MODEL_SCHEMA_NOT_MIGRATED')),
    ).toContain('058')
    expect(modelConfigError(new ApiError('raw', 404, 'ARTICLE_MODEL_NOT_FOUND'))).toContain(
      '已不存在',
    )
    expect(
      modelConfigError(new ApiError('超时需为 30–900 秒。', 400, 'INVALID_ARTICLE_MODEL')),
    ).toBe('超时需为 30–900 秒。')
    const echoed = modelConfigError(
      new ApiError('secret-key-value 无效', 400, 'INVALID_ARTICLE_MODEL'),
    )
    expect(echoed).not.toContain('secret-key-value')
    expect(echoed).toContain('保存失败')
  })
})

it('文章写作模型接口使用后台路径并对 id 编码', async () => {
  const get = vi.spyOn(request, 'get').mockResolvedValue([])
  const post = vi.spyOn(request, 'post').mockResolvedValue(article)
  const put = vi.spyOn(request, 'put').mockResolvedValue(article)
  const remove = vi.spyOn(request, 'delete').mockResolvedValue(undefined)
  const signal = new AbortController().signal
  const body = { ...buildArticleModelBody(articleModelDraft(article)), credential: 'sk-1' }
  try {
    await modelConfigApi.listArticleModels(signal)
    await modelConfigApi.createArticleModel(body, signal)
    await modelConfigApi.updateArticleModel('a/b', body, signal)
    await modelConfigApi.deleteArticleModel('a/b', signal)
    expect(get).toHaveBeenCalledWith('/admin/article-models', { signal })
    expect(post).toHaveBeenCalledWith('/admin/article-models', body, { signal })
    expect(put).toHaveBeenCalledWith('/admin/article-models/a%2Fb', body, { signal })
    expect(remove).toHaveBeenCalledWith('/admin/article-models/a%2Fb', { signal })
  } finally {
    vi.restoreAllMocks()
  }
})

describe('分 Tab 后的综合状态与总控待处理', () => {
  const ok = { label: '可用', tone: 'good' as const, reason: '' }
  const state = (visible: boolean | null, connection: typeof ok | null) =>
    modelState({ visible, connection })
  const missing = { label: '未配置', tone: 'warn' as const, reason: '缺少凭证' }
  it('国外大模型：全局关闭优先；接口停用、待配置、不可用、运行中依次判定；未读到连接不是问题', () => {
    expect(state(false, missing as never).key).toBe('off')
    expect(state(null, { label: '已停用', tone: 'neutral', reason: '' } as never)).toMatchObject({
      key: 'paused',
      label: '接口停用',
      tone: 'warn',
    })
    expect(state(true, missing as never)).toMatchObject({ key: 'setup', reason: '缺少凭证' })
    expect(state(true, { label: '不可用', tone: 'bad', reason: '耗尽' } as never).key).toBe('down')
    expect(state(true, ok)).toMatchObject({ key: 'running', label: '运行中', tone: 'good' })
    expect(state(true, null).key).toBe('unknown')
  })
  it('国内大模型取自主备设置：运行中、备用采集中、无可用渠道；没有读到时不当成问题', () => {
    const [doubao] = initialRoutes()
    const down = (channels: string[]) => ({
      ...doubao!,
      channels: doubao!.channels.map((item) =>
        channels.includes(item.channel)
          ? { ...item, available: false, unavailableReason: 'no_account' as const, accounts: 0 }
          : item,
      ),
    })
    const of = (route: typeof doubao | null, visible = true, unread?: string) =>
      domesticState({ visible, route: route ?? null, unread })
    expect(of(doubao!)).toMatchObject({ key: 'running', label: '运行中', tone: 'good' })
    // 备用不可用不影响主渠道采集。
    expect(of(down(['web'])).key).toBe('running')
    expect(of(down(['app']))).toEqual({
      key: 'backup',
      label: '备用采集中',
      tone: 'warn',
      reason: '主渠道（App）没有可用账号',
    })
    expect(of(down(['app', 'web']))).toMatchObject({
      key: 'blocked',
      label: '无可用渠道',
      tone: 'bad',
      reason: '主渠道（App）没有可用账号，备用渠道（网页端）没有可用账号',
    })
    const single = { ...down(['app']), backupChannel: null }
    expect(of(single)).toMatchObject({ key: 'blocked', reason: expect.stringContaining('未设置') })
    expect(of(down(['app', 'web']), false).key).toBe('off')
    expect(of(null)).toMatchObject({ key: 'unknown', label: '读取中' })
    expect(of(null, true, '读取失败')).toMatchObject({ key: 'unknown', label: '读取失败' })
    expect(problemStates).not.toContain('unknown')
  })
  const issueInput = (overrides: Partial<Parameters<typeof overviewIssues>[0]> = {}) => ({
    domestic: [],
    routesError: '',
    apiChannelOpen: true,
    internationalVisible: false,
    cloro: { status: null, error: '' },
    article: { data: null, error: '' },
    research: { rows: null, error: '' },
    channelsError: '',
    visibilityError: '',
    ...overrides,
  })
  const running = state(true, ok)
  const row = (
    engine: string,
    name: string,
    current = running,
    official: { status: typeof ok | typeof missing | null; error: string } | null = {
      status: ok,
      error: '',
    },
  ) => ({ engine, name, state: current, official })
  it('待处理只收需要管理员处理的条目，已全局关闭的模型不进清单；读取失败也算一条', () => {
    const blocked = { key: 'blocked', label: '无可用渠道', tone: 'bad', reason: 'x' } as const
    const issues = overviewIssues(
      issueInput({
        domestic: [
          row('kimi', 'Kimi', running, { status: missing, error: '' }),
          row('doubao', '豆包'),
          row('qwen', '千问', state(false, null), { status: null, error: '读取失败' }),
          row('glm', '智谱清言', running, { status: null, error: 'HTTP 500' }),
          row('ernie', '文心一言', blocked, null),
        ],
        internationalVisible: true,
        cloro: { status: { label: '不可用', tone: 'bad', reason: '全部耗尽' }, error: '' },
        article: { data: { migrated: true, items: [] }, error: '' },
        research: {
          rows: [
            { id: 'openai-compatible', status: ok },
            { id: 'deepseek-article', status: { label: '未初始化', tone: 'neutral', reason: '' } },
          ],
          error: '',
        },
      }),
    )
    expect(issues.map((issue) => [issue.key, issue.tab, issue.label])).toEqual([
      ['official-kimi', 'AdminModelDomestic', '未配置'],
      ['official-glm', 'AdminModelDomestic', '读取失败'],
      ['domestic-ernie', 'AdminModelDomestic', '无可用渠道'],
      ['cloro', 'AdminModelCloro', '不可用'],
      ['article', 'AdminModelArticle', '不可用'],
      ['research-deepseek-article', 'AdminModelFunctions', '未初始化'],
    ])
    expect(issues[0]).toMatchObject({
      engine: 'kimi',
      subject: '公开行业榜单接口',
      reason: 'Kimi：缺少凭证',
    })
    expect(issues[1]!.engine).toBe('glm')
    expect(issueCounts(issues).get('AdminModelDomestic')).toBe(3)
  })
  it('「国内 API」关闭时不列官方接口的问题；采集方式读取失败算一条', () => {
    const domestic = [row('kimi', 'Kimi', running, { status: missing, error: '' })]
    expect(overviewIssues(issueInput({ domestic, apiChannelOpen: false }))).toEqual([])
    expect(
      overviewIssues(issueInput({ routesError: 'HTTP 500' })).map((issue) => [
        issue.tab,
        issue.subject,
        issue.label,
      ]),
    ).toEqual([['AdminModelDomestic', '采集方式', '读取失败']])
  })
  it('国外大模型全部关闭时不报共享接入；文章模型未迁移或尚未读到时不报', () => {
    const issues = overviewIssues(
      issueInput({
        cloro: {
          status: { label: '未配置', tone: 'warn', reason: '缺少有效接口地址' },
          error: '',
        },
        article: { data: { migrated: false, items: [] }, error: '' },
      }),
    )
    expect(issues).toEqual([])
    expect(
      overviewIssues(issueInput({ channelsError: 'HTTP 503' })).map((issue) => issue.subject),
    ).toEqual(['采集方式紧急开关'])
  })
  it('豆包按请求模式提示接口路径规则，其他模型不提示', () => {
    expect(requestModeHint('doubao', { requestMode: 'messages' } as never)).toContain(
      '/messages 结尾',
    )
    expect(requestModeHint('doubao', {} as never)).toContain('不能使用 /messages')
    expect(requestModeHint('kimi', { requestMode: 'web_search' } as never)).toBe('')
  })
})

describe('补采今日', () => {
  it('只在有全局启用开关且模型启用时可补采', () => {
    const view = { enabled: true } as ModelVisibility
    expect(canBackfill({ visibility: view })).toBe(true)
    expect(canBackfill({ visibility: { ...view, enabled: false } })).toBe(false)
    // 可见性接口不可用（未迁移 057 / 读取失败）时没有开关，也不显示补采按钮。
    expect(canBackfill({ visibility: null })).toBe(false)
    // 文心一言没有 API 接入，但有全局启用开关，同样可以补采。
    const [ernie] = modelGroups([
      { ...view, engine: 'ernie', displayName: '文心一言', group: 'domestic', order: 7 },
    ]).domestic
    expect(ernie!.answerId).toBeNull()
    expect(canBackfill(ernie!)).toBe(true)
  })
  it('请求按引擎编码路径、总是带 JSON 对象、带本次点击的 Idempotency-Key，并放宽超时', async () => {
    const post = vi.spyOn(request, 'post').mockResolvedValue({})
    try {
      await modelVisibilityApi.backfillToday('google-ai-mode', 'admin-model-backfill:key-1')
      expect(post).toHaveBeenCalledWith(
        '/admin/model-visibility/google-ai-mode/backfill-today',
        {},
        {
          signal: undefined,
          timeout: MODEL_BACKFILL_TIMEOUT_MS,
          headers: { 'Idempotency-Key': 'admin-model-backfill:key-1' },
        },
      )
      await modelVisibilityApi.backfillToday('ernie', 'admin-model-backfill:key-2', {
        reason: '恢复采集',
      })
      expect(post).toHaveBeenLastCalledWith(
        '/admin/model-visibility/ernie/backfill-today',
        { reason: '恢复采集' },
        expect.objectContaining({
          timeout: MODEL_BACKFILL_TIMEOUT_MS,
          headers: { 'Idempotency-Key': 'admin-model-backfill:key-2' },
        }),
      )
    } finally {
      post.mockRestore()
    }
  })
  it('停用、原因无效与超时只显示固定提示', () => {
    expect(modelConfigError(new ApiError('raw', 400, 'MODEL_DISABLED'))).toContain('先启用')
    expect(modelConfigError(new ApiError('raw', 400, 'INVALID_REASON'))).toContain('500')
    expect(modelConfigError(new ApiError('raw', 0, 'MODEL_BACKFILL_TIMEOUT'))).toContain(
      '不会重复下发',
    )
    expect(modelConfigError(new ApiError('raw', 400, 'INVALID_IDEMPOTENCY_KEY'))).toContain(
      '重新补采',
    )
  })
})
