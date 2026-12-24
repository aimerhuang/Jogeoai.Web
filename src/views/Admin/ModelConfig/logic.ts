import type {
  AnswerId,
  ArticleModel,
  ArticleModelWrite,
  AnswerSettings,
  AnswerWrite,
  CollectionId,
  CloroModel,
  CloroPool,
  CloroSettings,
  CloroWrite,
  ResearchId,
  ResearchSettings,
  ResearchWrite,
} from '@/api/modelConfig'
import { CLORO_TEST_SECONDS } from '@/api/modelConfig'
import type { CollectionChannel, CollectionChannelCode } from '@/api/collectionChannels'
import type { ModelVisibility } from '@/api/modelVisibility'
import type { PlatformRoute } from '@/api/platformRoutes'
import type { TagTone } from '@/components/common/tag'
import { formatDate } from '@/utils/format'
import { DOMESTIC_ENGINES, INTERNATIONAL_ENGINES } from '@/utils/modelGroup'
import { resolveModelName } from '@/utils/modelName'
import { ApiError } from '@/utils/request'
import {
  activeChannel,
  channelClosingImpact,
  channelState,
  routeChannelLabel,
  SWITCH_HOURS_ERROR,
  unavailableText,
} from './routes'

export const answerIds = [
  'doubao',
  'deepseek',
  'qwen',
  'glm',
  'kimi',
  'yuanbao',
] as const satisfies readonly AnswerId[]
export const answerNames: Record<AnswerId, string> = {
  doubao: '豆包',
  deepseek: 'DeepSeek',
  qwen: '千问',
  glm: '智谱清言',
  kimi: 'Kimi',
  yuanbao: '腾讯元宝',
}
export const researchIds = [
  'openai-compatible',
  'deepseek-article',
] as const satisfies readonly ResearchId[]
export const researchNames: Record<ResearchId, string> = {
  'openai-compatible': '通用模型',
  'deepseek-article': '文章联网搜索',
}
export const researchDescriptions: Record<ResearchId, string> = {
  'openai-compatible':
    '用于品牌研究、推荐问题、知识库抽取、产品解析、品牌识别、口碑情感判定和来源域名分类。',
  'deepseek-article': '仅用于文章创作阶段的联网搜索补充资料（DeepSeek 自身搜索）。',
}
// 国外大模型名单即 Cloro 测试接口接受的模型；名单变化时这里会在编译期报错。
const internationalEngines: readonly CloroModel[] = INTERNATIONAL_ENGINES
/** Cloro 测试接口接受的模型；可见性接口给出的国外大模型按此收窄后才用于测试。 */
export function isCloroModel(engine: string): engine is CloroModel {
  return (internationalEngines as readonly string[]).includes(engine)
}
/** 国内大模型引擎代码 → 官方接口连接行（只供公开行业榜单使用）；文心一言没有连接行。国外大模型统一经 Cloro 接入。 */
const engineAnswerIds: Readonly<Record<string, AnswerId>> = {
  doubao: 'doubao',
  deepseek: 'deepseek',
  qwen: 'qwen',
  zhipu_qingyan: 'glm',
  kimi: 'kimi',
  tencent_yuanbao: 'yuanbao',
}

type ModelEntry = Pick<ModelVisibility, 'engine' | 'displayName' | 'group'>
/**
 * 仅在可见性接口不可用（未迁移 057、读取失败或尚在加载）时使用，与后端 ModelCatalog 同序，
 * 让连接配置照常可编辑；开关在这种情况下不显示。
 */
const fallbackModels: readonly ModelEntry[] = [
  ...DOMESTIC_ENGINES.map((engine) => ({ engine, group: 'domestic' as const })),
  ...INTERNATIONAL_ENGINES.map((engine) => ({ engine, group: 'international' as const })),
].map((entry) => ({ ...entry, displayName: resolveModelName(entry.engine) }))

export interface ModelRow {
  engine: string
  name: string
  /** 可见性视图；接口不可用时为空，页面不显示开关。 */
  visibility: ModelVisibility | null
  /** 官方接口连接行；国外大模型与文心一言为空。 */
  answerId: AnswerId | null
}
/** 采集模型按「国内大模型 / 国外大模型」分组；分组、顺序与名称以可见性接口为准。 */
export function modelGroups(list: readonly ModelVisibility[] | null | undefined) {
  const entries: (ModelEntry & { visibility: ModelVisibility | null })[] = list
    ? [...list]
        .sort((a, b) => Number(a.order) - Number(b.order))
        .map((item) => ({ ...item, visibility: item }))
    : fallbackModels.map((entry) => ({ ...entry, visibility: null }))
  const rows = (group: ModelVisibility['group']): ModelRow[] =>
    entries
      .filter((entry) => entry.group === group)
      .map((entry) => ({
        engine: entry.engine,
        name: entry.displayName || resolveModelName(entry.engine),
        visibility: entry.visibility,
        answerId: group === 'domestic' ? (engineAnswerIds[entry.engine] ?? null) : null,
      }))
  return { domestic: rows('domestic'), international: rows('international') }
}
/** 禁用前的确认说明：受影响品牌数，以及历史保留、重新启用后自动恢复。 */
export function disableDescription(name: string, affectedBrands: number | string) {
  const count = Number(affectedBrands)
  const brands =
    Number.isFinite(count) && count > 0
      ? `当前有 ${count} 个品牌启用了该模型，这些品牌将停止采集它。`
      : '当前没有品牌启用该模型。'
  return [
    `禁用后，${name}将从监控配置和提问平台选择中移除，并停止该模型的新采集与扣费。`,
    brands,
    '已采回答仍可查看并计入历史报表。重新启用后，各品牌按原配置自动恢复采集。',
  ].join('\n')
}

// ---------- 补采今日（POST /admin/model-visibility/{engine}/backfill-today） ----------

/** 只有带全局启用开关、且模型当前处于启用状态的行才能补采（停用时后端返回 400 MODEL_DISABLED）。 */
export function canBackfill(row: Pick<ModelRow, 'visibility'>): boolean {
  return row.visibility?.enabled === true
}
/** 页面展示的采集渠道；后端仍可能返回 cloro_android 等其他渠道，页面一律不展示。 */
export type ShownChannel = Extract<CollectionChannelCode, 'api' | 'app' | 'web'>
/** 「采集方式紧急开关」的固定顺序、名称与说明；名称以页面为准。 */
export const channelOrder = ['api', 'app', 'web'] as const satisfies readonly ShownChannel[]
export const channelNames: Record<ShownChannel, string> = {
  api: '国内 API 提问',
  app: 'App 采集',
  web: '网页采集',
}
export const channelDescriptions: Record<ShownChannel, string> = {
  api: '国内大模型的官方接口，只用于公开行业榜单；品牌监控与国外大模型不受影响',
  app: '安卓模拟器在手机 App 里提问，含首页免费体检。关闭后，以 App 为主的平台改用备用渠道',
  web: '网页节点在国内大模型网页端提问。关闭后，以网页端为主的平台改用备用渠道，没有备用的停止采集',
}
export interface ChannelRow {
  channel: ShownChannel
  name: string
  description: string
  view: CollectionChannel
}
/**
 * 按 api → app → web 排列；接口返回的其他渠道（如 cloro_android）不展示，缺少的渠道也不虚构
 * （未执行迁移 091 时后端不返回 web 行）。
 */
export function channelRows(list: readonly CollectionChannel[] | null | undefined): ChannelRow[] {
  return channelOrder.flatMap((channel) => {
    const view = list?.find((item) => item.channel === channel)
    return view
      ? [{ channel, name: channelNames[channel], description: channelDescriptions[channel], view }]
      : []
  })
}
/**
 * 最后修改：有修改人时显示「名字 · 时间」；迁移种子行（无修改人）的当前状态就是默认状态
 * （网页采集与新环境的国内 API 提问默认关闭，其余默认开启）。
 */
export function channelModified(
  view: Pick<CollectionChannel, 'enabled' | 'updatedAt' | 'updatedBy' | 'updatedByName'>,
) {
  if (!view.updatedBy && !view.updatedByName)
    return `尚未修改（默认${view.enabled ? '开启' : '关闭'}）`
  const time = view.updatedAt ? formatDate(view.updatedAt) : '—'
  return `最后修改：${view.updatedByName ? `${view.updatedByName} · ` : ''}${time}`
}
/**
 * 关闭紧急开关前的确认说明。App 与网页端按已读到的主备设置列出改用备用、停止采集与将失去备用渠道的平台；
 * routes 为 null 表示设置没有读到，只说明品牌数。国内 API 只影响公开行业榜单。
 */
export function channelDisableDescription(
  channel: ShownChannel,
  affectedBrands: number | string,
  routes: readonly PlatformRoute[] | null = null,
) {
  const queued = '已排队的任务照常结束，历史回答仍可查看并计入报表。'
  if (channel === 'api')
    return ['只影响公开行业榜单的采集，品牌监控与国外大模型不受影响。', queued].join('\n')
  const name = routeChannelLabel(channel)
  const count = Number(affectedBrands)
  const lines = [
    Number.isFinite(count) && count > 0
      ? `当前有 ${count} 个品牌的平台以「${name}」为主渠道或备用渠道。`
      : `当前没有品牌的平台以「${name}」为主渠道或备用渠道。`,
  ]
  if (routes) {
    const { switched, stopped, unbacked } = channelClosingImpact(routes, channel)
    if (switched.length) lines.push(`改用备用：${switched.join('、')}`)
    if (stopped.length) lines.push(`停止采集：${stopped.join('、')}`)
    if (!switched.length && !stopped.length) lines.push('当前没有平台正在用它采集。')
    if (unbacked.length) lines.push(`将失去备用渠道（仍由主渠道采集）：${unbacked.join('、')}`)
  } else lines.push('主备设置没有读到，无法列出受影响的平台。')
  if (channel === 'app') lines.push('首页免费体检将同时暂停，显示为暂不可用。')
  return [...lines, `${queued}重新开启后，新任务恢复按主备设置采集。`].join('\n')
}

export interface ConfigStatus {
  label: string
  reason: string
  tone: TagTone
}
// Disabled rows still list what is missing so a fresh environment shows what to fill in.
function status(enabled: boolean, missing: string): ConfigStatus {
  if (!enabled) return { label: '已停用', tone: 'neutral', reason: missing }
  if (missing) return { label: '未配置', tone: 'warn', reason: missing }
  return { label: '可用', tone: 'good', reason: '' }
}
function httpUrl(text: string) {
  // URL would silently reinterpret a missing host in https:///v1/models as the host "v1".
  if (!/^https?:\/\/[^/?#\\]/i.test(text)) return null
  try {
    return new URL(text)
  } catch {
    return null
  }
}
/**
 * Cloro 行状态。设置完整时再看 key 池：池概览给出 unavailableReason（全部耗尽或全部失效，且没有仅在冷却中的 key）
 * 时显示不可用，原因与服务目录对国外模型返回的原因同一条。池未加载或无权限时只按设置判断。
 */
export function cloroStatus(settings: CloroSettings, pool?: CloroPool | null): ConfigStatus {
  const base = cloroSettingsStatus(settings)
  const reason = pool?.unavailableReason
  if (base.label === '可用' && reason)
    return { label: '不可用', tone: 'bad', reason: reason.message }
  return base
}
function cloroSettingsStatus(settings: CloroSettings) {
  const missing: string[] = []
  if (!httpUrl(settings.apiUrl ?? '')) missing.push('有效接口地址')
  // Older settings responses may omit the count; configured already accounts for enabled keys,
  // but it is always false for a disabled row, so the key count is unknown there.
  const hasKeys =
    settings.enabledKeys == null
      ? settings.configured || !settings.enabled
      : Number(settings.enabledKeys) > 0
  if (!hasKeys) missing.push('已启用的 key')
  return status(settings.enabled, missing.length ? `缺少${missing.join('和')}` : '')
}
export function answerStatus(settings: AnswerSettings) {
  // The backend's configured is enabled && credential, so a disabled row falls back to the hint.
  const credential = settings.enabled ? settings.configured : Boolean(settings.credentialHint)
  return status(settings.enabled, credential ? '' : '缺少凭证')
}
export function researchStatus(settings: ResearchSettings | null): ConfigStatus {
  if (!settings) return { label: '未初始化', tone: 'neutral', reason: '' }
  return status(settings.enabled, settings.credentialConfigured ? '' : '缺少凭证')
}

export function maskedHint(hint: string | null | undefined): string {
  if (!hint) return '—'
  if (hint === '****' || /^\*{4}[^\s\p{Cc}]{4}$/u.test(hint)) return hint
  // Cloro returns exactly the last four characters without the mask prefix.
  return /^[^\s\p{Cc}]{4}$/u.test(hint) ? `****${hint}` : '****'
}

export interface ModelDraft {
  enabled: boolean
  apiUrl: string
  model: string
  credential: string
  timeoutSeconds: number | string
  webSearchEnabled: boolean
}
export function cloroDraft(settings: CloroSettings): ModelDraft {
  return {
    enabled: settings.enabled,
    apiUrl: settings.apiUrl ?? '',
    model: '',
    credential: '',
    timeoutSeconds: '',
    webSearchEnabled: false,
  }
}
export function answerDraft(settings: AnswerSettings): ModelDraft {
  return {
    enabled: settings.enabled,
    apiUrl: settings.apiUrl,
    model: settings.model,
    timeoutSeconds: settings.timeoutSeconds,
    credential: '',
    webSearchEnabled: false,
  }
}
// Seed values from migrations 010 and 033, used only after GET confirms a row is absent.
const researchDefaults = {
  'openai-compatible': {
    model: 'gpt-6-luna',
    apiUrl: 'https://api.openai.com/v1/chat/completions',
    priority: 10,
    timeoutSeconds: 90,
  },
  'deepseek-article': {
    model: 'deepseek-flash',
    apiUrl: 'https://api.deepseek.com/chat/completions',
    priority: 100,
    timeoutSeconds: 600,
  },
}
export function researchDraft(id: ResearchId, settings: ResearchSettings | null): ModelDraft {
  const base = settings ?? researchDefaults[id]
  return {
    enabled: settings?.enabled ?? false,
    apiUrl: base.apiUrl,
    model: id === 'deepseek-article' ? researchDefaults[id].model : base.model,
    timeoutSeconds: base.timeoutSeconds,
    credential: '',
    webSearchEnabled: settings?.webSearchEnabled ?? false,
  }
}
export function validateDraft(
  id: CollectionId | ResearchId,
  draft: ModelDraft,
  options?: AnswerSettings['options'],
): string | null {
  const address = draft.apiUrl.trim()
  const url = httpUrl(address)
  if (
    !url ||
    address.length > 2048 ||
    url.username ||
    url.password ||
    /[?#\s\\\p{Cc}]/u.test(address)
  ) {
    return '请输入不含用户信息、查询参数或片段的绝对 HTTP(S) 地址，最长 2048 个字符。'
  }
  if (id === 'cloro') return null
  if (id === 'doubao' && options) {
    const isMessages = /\/messages\/*$/i.test(url.pathname)
    if (options.requestMode === 'messages' && !isMessages)
      return '当前豆包配置需要使用路径以 /messages 结尾的接口地址。'
    if ((options.requestMode ?? 'web_search') === 'web_search' && isMessages)
      return '当前豆包联网搜索配置不能使用 /messages 接口。'
  }
  const model = draft.model.trim()
  if (!model || model.length > 128 || /\p{Cc}/u.test(model))
    return '模型名须为 1–128 个字符，且不能包含控制字符。'
  const seconds = String(draft.timeoutSeconds ?? '').trim()
  if (!/^\d+$/.test(seconds) || Number(seconds) < 5 || Number(seconds) > 600)
    return '超时须为 5–600 之间的整数秒。'
  if (draft.credential.length > 1024 || /[\s\p{Cc}]/u.test(draft.credential))
    return '凭证不能包含空白和控制字符，且不能超过 1024 个字符。'
  return null
}
export function validateKey(accountLabel: string, apiKey: string): string | null {
  const label = accountLabel.trim()
  if (!label || label.length > 64 || /\p{Cc}/u.test(label))
    return '账号名称须为 1–64 个字符，且不能包含控制字符。'
  if (apiKey.length < 8 || apiKey.length > 1024 || /[\s\p{Cc}]/u.test(apiKey))
    return 'API key 须为 8–1024 个字符，且不能包含空白或控制字符。'
  return null
}
export function buildCloroBody(draft: ModelDraft): CloroWrite {
  return { apiUrl: draft.apiUrl.trim(), enabled: draft.enabled }
}
export function buildAnswerBody(settings: AnswerSettings, draft: ModelDraft): AnswerWrite {
  return {
    ...buildCloroBody(draft),
    model: draft.model.trim(),
    timeoutSeconds: Number(draft.timeoutSeconds),
    options: settings.options,
    ...(draft.credential ? { credential: draft.credential } : {}),
  }
}
export function buildResearchBody(
  id: ResearchId,
  settings: ResearchSettings | null,
  draft: ModelDraft,
): ResearchWrite {
  const base = settings ?? researchDefaults[id]
  return {
    ...buildCloroBody(draft),
    model: id === 'deepseek-article' ? base.model : draft.model.trim(),
    priority: base.priority,
    timeoutSeconds: Number(draft.timeoutSeconds),
    webSearchEnabled: draft.webSearchEnabled,
    ...(draft.credential ? { credential: draft.credential } : {}),
  }
}

/** 前端自定义码：补采请求超出等待时间（服务端可能仍在逐个品牌处理）。 */
export const BACKFILL_TIMEOUT_CODE = 'MODEL_BACKFILL_TIMEOUT'
const failureMessages: Record<string, string> = {
  ADMIN_REQUIRED: '当前账号没有系统管理员权限。',
  AUTH_SYSTEM_ADMIN_SCHEMA_NOT_MIGRATED: '系统管理员权限所需的数据库迁移尚未完成。',
  ANSWER_PROVIDER_SCHEMA_NOT_MIGRATED: '采集模型配置所需的数据库迁移 025 尚未完成。',
  CLORO_KEY_POOL_SCHEMA_NOT_MIGRATED: 'Cloro key 池所需的数据库迁移 022 尚未完成。',
  INVALID_PROVIDER_SETTINGS: '保存失败，请检查配置是否有效。',
  INVALID_CLORO_KEY: '请检查账号名称和 API key 是否符合格式要求。',
  CLORO_NOT_CONFIGURED: '请先保存 Cloro 接口地址。',
  CLORO_KEY_INVALID: 'Cloro 未接受此 API key，请核对后重试。',
  CLORO_KEY_DUPLICATE: '账号名称或 API key 已存在。',
  CLORO_KEY_IN_USE: '该 key 仍有进行中的任务，稍后再归档。',
  CLORO_KEY_VALIDATION_UNAVAILABLE: '暂时无法验证 Cloro 账号，请稍后重试。',
  RESOURCE_NOT_FOUND: '该记录已不存在，请刷新后重试。',
  MODEL_VISIBILITY_SCHEMA_NOT_MIGRATED: '模型显示开关所需的数据库迁移 057 尚未完成。',
  MODEL_VISIBILITY_CONFLICT: '该模型的显示状态已被其他管理员修改，已重新读取，请确认后再操作。',
  MODEL_NOT_FOUND: '该模型已不存在，请刷新后重试。',
  MODEL_DISABLED: '该模型当前已在全系统停用，请先启用后再补采。',
  INVALID_REASON: '操作原因不能超过 500 个字符。',
  INVALID_IDEMPOTENCY_KEY: '补采请求标识无效，请关闭弹窗后重新补采。',
  [BACKFILL_TIMEOUT_CODE]:
    '补采请求等待超时，服务端可能仍在逐个品牌处理。点「重试」沿用同一次请求查看结果，不会重复下发。',
  COLLECTION_CHANNEL_SCHEMA_NOT_MIGRATED: '采集渠道开关所需的数据库迁移 060 尚未完成。',
  WEB_CHANNEL_SCHEMA_NOT_MIGRATED: '网页采集开关所需的数据库迁移 091 尚未完成，已重新读取。',
  COLLECTION_CHANNEL_CONFLICT: '该渠道的开关已被其他管理员修改，已重新读取，请确认后再操作。',
  CHANNEL_NOT_FOUND: '该采集渠道不存在，请刷新后重试。',
  PLATFORM_ROUTE_SCHEMA_NOT_MIGRATED: '采集方式设置所需的数据库迁移 093 尚未完成。',
  PLATFORM_ROUTE_CONFLICT: '已被其他管理员修改，已读取最新设置，请确认后再保存。',
  PLATFORM_NOT_FOUND: '该平台没有采集方式设置，已重新读取。',
  ROUTE_CHANNEL_SAME: '主渠道和备用渠道不能相同。',
  ROUTE_ENTRY_DISABLED: '所选渠道的入口已停用，请换一个渠道。',
  ROUTE_CHANNEL_SWITCH_OFF: '所选渠道的紧急开关已关闭，请先在总控开启或换一个渠道。',
  INVALID_SWITCH_HOURS: SWITCH_HOURS_ERROR,
  INVALID_CURSOR: '列表位置已失效，请重新查询。',
  INVALID_ARTICLE_MODEL: '保存失败，请检查名称、接口地址、模型名、API Key、优先级与超时。',
  ARTICLE_MODEL_NOT_FOUND: '该文章写作模型已不存在，列表已重新读取。',
  ARTICLE_MODEL_NAME_EXISTS: '已有同名的文章写作模型，请换一个名称。',
  ARTICLE_MODEL_LIMIT_REACHED: '文章写作模型最多配置 10 个，请先删除不用的模型。',
  ARTICLE_MODEL_SCHEMA_NOT_MIGRATED: '文章写作模型列表需先执行迁移 058。',
}
/**
 * 后端 ArticleModelRules 的固定校验文案（不含用户输入），只有这些原文可以直接显示；
 * 其他 INVALID_ARTICLE_MODEL 文本按固定提示处理。
 */
const articleModelServerMessages = new Set([
  '请求体不能为空。',
  '名称需为 1–64 个字符，且不能包含控制字符。',
  '接口地址需为绝对 http/https 地址，不含账号信息、查询串与片段，且不超过 2048 个字符。',
  '模型名需为 1–128 个字符，且不能包含控制字符。',
  'API Key 不能超过 4096 个字符，且不能包含空白或控制字符。',
  '新增模型需要填写 API Key。',
  '优先级需为 1–999 的整数。',
  '超时需为 30–900 秒。',
])
export function modelConfigError(error: unknown, testing = false, tested?: CollectionId): string {
  // Never render a server or provider's free-form error text (it may echo input).
  if (!(error instanceof ApiError)) return '请求失败，请重试。'
  if (
    testing &&
    (error.status === 504 || (error.status === 0 && error.message === '请求超时，请稍后重试。'))
  ) {
    // The API stops a Cloro test at a fixed deadline, so a timeout there is the verdict itself.
    if (tested === 'cloro') return `${CLORO_TEST_SECONDS} 秒内未返回结果，判定为不可用。`
    return '请求已超时，后端可能仍在执行，请稍后查看结果。'
  }
  if (error.status === 403) return failureMessages.ADMIN_REQUIRED!
  if (error.status === 401) return '请求未通过登录校验，请刷新页面后重试。'
  // Cloro tests can return plain ProblemDetails (the request client retains only its HTTP status).
  if (testing && (error.code === 'CLORO_NOT_CONFIGURED' || error.code === 'HTTP_503'))
    return '模型服务暂不可用，请检查启用状态、接口地址、凭证与可用额度。'
  if (error.code === 'INVALID_ARTICLE_MODEL' && articleModelServerMessages.has(error.message))
    return error.message
  if (Object.hasOwn(failureMessages, error.code)) return failureMessages[error.code]!
  if (testing) {
    if (error.code.endsWith('_NOT_CONFIGURED')) return '请先启用该模型并配置凭证。'
    if (error.code.endsWith('_AUTH_FAILED')) return '模型服务未接受当前凭证。'
    if (error.code.endsWith('_INSUFFICIENT_BALANCE') || error.code.endsWith('_QUOTA_EXCEEDED'))
      return '模型服务余额或额度不足。'
    if (error.code.endsWith('_RATE_LIMITED')) return '模型服务请求过于频繁，请稍后重试。'
  }
  return error.status
    ? `请求失败（HTTP ${error.status}），请稍后重试。`
    : '无法连接服务，请检查网络后重试。'
}

/** 文章写作模型上限（与后端 ArticleModelRules.MaxModels 一致）。 */
export const ARTICLE_MODEL_LIMIT = 10
export const ARTICLE_MODEL_DEFAULT_TIMEOUT = 300

/** 按调用顺序排列：优先级从小到大；同值保持接口返回的创建时间先后（排序稳定）。 */
export function sortArticleModels(list: readonly ArticleModel[]): ArticleModel[] {
  return [...list].sort((a, b) => Number(a.priority) - Number(b.priority))
}
/** 停用 → 已停用；启用但没有 Key → 缺少凭证；否则可用。 */
export function articleModelStatus(model: ArticleModel): ConfigStatus {
  const missing = model.credentialConfigured ? '' : '缺少凭证'
  if (!model.enabled) return { label: '已停用', tone: 'neutral', reason: missing }
  if (missing) return { label: '缺少凭证', tone: 'warn', reason: '' }
  return { label: '可用', tone: 'good', reason: '' }
}
/** 实际会被调用的模型数（启用且已配置 Key）。 */
export function usableArticleModels(list: readonly ArticleModel[]) {
  return list.filter((model) => model.enabled && model.credentialConfigured).length
}

export interface ArticleModelDraft {
  name: string
  apiUrl: string
  model: string
  credential: string
  priority: number | string
  timeoutSeconds: number | string
  disableThinking: boolean
  enabled: boolean
}
/** 编辑时带回当前值、Key 留空；新增时优先级排在现有最后一个之后（步长 10，不超过 999）。 */
export function articleModelDraft(
  model: ArticleModel | null,
  list: readonly ArticleModel[] = [],
): ArticleModelDraft {
  if (model)
    return {
      name: model.name,
      apiUrl: model.apiUrl,
      model: model.model,
      credential: '',
      priority: model.priority,
      timeoutSeconds: model.timeoutSeconds,
      disableThinking: model.disableThinking,
      enabled: model.enabled,
    }
  const last = Math.max(0, ...list.map((item) => Number(item.priority) || 0))
  return {
    name: '',
    apiUrl: '',
    model: '',
    credential: '',
    priority: Math.min(999, last + 10),
    timeoutSeconds: ARTICLE_MODEL_DEFAULT_TIMEOUT,
    disableThinking: false,
    enabled: true,
  }
}
function integerIn(value: number | string, min: number, max: number) {
  const text = String(value ?? '').trim()
  return /^\d+$/.test(text) && Number(text) >= min && Number(text) <= max
}
/** 与后端 ArticleModelRules.Normalize 一致；另要求地址指向 /chat/completions（只支持该协议）。 */
export function validateArticleModel(draft: ArticleModelDraft, creating: boolean): string | null {
  const name = draft.name.trim()
  if (!name || name.length > 64 || /\p{Cc}/u.test(name))
    return '名称须为 1–64 个字符，且不能包含控制字符。'
  const address = draft.apiUrl.trim()
  const url = httpUrl(address)
  if (
    !url ||
    address.length > 2048 ||
    url.username ||
    url.password ||
    /[?#\s\\\p{Cc}]/u.test(address)
  )
    return '请输入不含用户信息、查询参数或片段的绝对 HTTP(S) 地址，最长 2048 个字符。'
  if (!/\/chat\/completions\/*$/i.test(url.pathname))
    return '接口地址须为完整的 OpenAI 兼容 Chat Completions 地址（以 /chat/completions 结尾）。'
  const model = draft.model.trim()
  if (!model || model.length > 128 || /\p{Cc}/u.test(model))
    return '模型名须为 1–128 个字符，且不能包含控制字符。'
  const credential = draft.credential.trim()
  if (creating && !credential) return '新增模型需要填写 API Key。'
  if (credential.length > 4096 || /[\s\p{Cc}]/u.test(credential))
    return 'API Key 不能超过 4096 个字符，且不能包含空白或控制字符。'
  if (!integerIn(draft.priority, 1, 999)) return '优先级须为 1–999 之间的整数。'
  if (!integerIn(draft.timeoutSeconds, 30, 900)) return '超时须为 30–900 之间的整数秒。'
  return null
}
/** 完整写入（PUT 也带全部字段）；Key 留空时发送 null，后端保留原 Key。 */
export function buildArticleModelBody(draft: ArticleModelDraft): ArticleModelWrite {
  return {
    name: draft.name.trim(),
    apiUrl: draft.apiUrl.trim(),
    model: draft.model.trim(),
    credential: draft.credential.trim() || null,
    priority: Number(String(draft.priority).trim()),
    timeoutSeconds: Number(String(draft.timeoutSeconds).trim()),
    disableThinking: draft.disableThinking,
    enabled: draft.enabled,
  }
}

// ───────────────────────── 分 Tab 后的综合状态与总控汇总 ─────────────────────────

/**
 * 模型综合状态（docs/prd-model-config-tabs.md §3.3）：全局启用开关 + 能否采集合成一个标签。
 * visible 为 null 表示可见性未知（未迁移 057 / 读取失败 / 加载中），按启用处理。
 */
export type ModelStateKey =
  'off' | 'paused' | 'setup' | 'down' | 'backup' | 'blocked' | 'running' | 'unknown'
export interface ModelState {
  key: ModelStateKey
  label: string
  tone: TagTone
  reason: string
}
const offState: ModelState = { key: 'off', label: '已关闭', tone: 'neutral', reason: '' }
const runningState: ModelState = { key: 'running', label: '运行中', tone: 'good', reason: '' }
/** 国外大模型：取自共享接入；connection 为 null 表示连接配置尚未读到。 */
export function modelState(input: {
  visible: boolean | null
  connection: ConfigStatus | null
}): ModelState {
  if (input.visible === false) return offState
  const connection = input.connection
  if (!connection) return { key: 'unknown', label: '读取中', tone: 'neutral', reason: '' }
  if (connection.label === '已停用')
    return { key: 'paused', label: '接口停用', tone: 'warn', reason: connection.reason }
  if (connection.label === '未配置')
    return { key: 'setup', label: '待配置', tone: 'warn', reason: connection.reason }
  if (connection.label === '不可用')
    return { key: 'down', label: '不可用', tone: 'bad', reason: connection.reason }
  return runningState
}
/**
 * 国内大模型：取自主备设置，与官方接口的配置无关。route 为 null 时状态未知，unread 说明原因（读取中、读取失败等）。
 */
export function domesticState(input: {
  visible: boolean | null
  route: PlatformRoute | null
  unread?: string
}): ModelState {
  if (input.visible === false) return offState
  const { route } = input
  if (!route)
    return { key: 'unknown', label: input.unread || '读取中', tone: 'neutral', reason: '' }
  const active = activeChannel(route)
  if (active === route.primaryChannel) return runningState
  const problem = (role: string, channel: typeof route.backupChannel) =>
    channel
      ? `${role}（${routeChannelLabel(channel)}）${unavailableText(channelState(route, channel)) || '不可用'}`
      : '未设置备用渠道'
  const primary = problem('主渠道', route.primaryChannel)
  if (active) return { key: 'backup', label: '备用采集中', tone: 'warn', reason: primary }
  return {
    key: 'blocked',
    label: '无可用渠道',
    tone: 'bad',
    reason: `${primary}，${problem('备用渠道', route.backupChannel)}`,
  }
}
/** 需要管理员处理的综合状态（已关闭是主动状态，不算问题）。 */
export const problemStates: readonly ModelStateKey[] = [
  'paused',
  'setup',
  'down',
  'backup',
  'blocked',
]
/** 正在采集的状态：主渠道或备用渠道有一个在用。 */
export const collectingStates: readonly ModelStateKey[] = ['running', 'backup']

export type ModelTab =
  | 'AdminModelConfig'
  | 'AdminModelDomestic'
  | 'AdminModelCloro'
  | 'AdminModelArticle'
  | 'AdminModelFunctions'
export interface OverviewIssue {
  key: string
  tab: ModelTab
  /** 国内模型的引擎代码，跳转时选中该模型。 */
  engine?: string
  subject: string
  label: string
  reason: string
  tone: TagTone
  action: string
}
export interface IssueInput {
  domestic: readonly {
    engine: string
    name: string
    state: ModelState
    /** 官方接口（只供公开行业榜单）；没有该接口时为空。 */
    official: { status: ConfigStatus | null; error: string } | null
  }[]
  routesError: string
  /** 「国内 API」开关是否已确认开启；关闭或没有读到时不列官方接口的问题。 */
  apiChannelOpen: boolean
  /** 国外大模型是否至少有一个仍在全局启用（全部关闭时 Cloro 的问题不再需要处理）。 */
  internationalVisible: boolean
  cloro: { status: ConfigStatus | null; error: string }
  article: { data: { migrated: boolean; items: readonly ArticleModel[] } | null; error: string }
  research: { rows: readonly { id: ResearchId; status: ConfigStatus }[] | null; error: string }
  channelsError: string
  visibilityError: string
}
const OFFICIAL_NAME = '公开行业榜单接口'
/** 总控「待处理」清单：每条都指向能处理它的 Tab；读取失败也算一条，方便重试。 */
export function overviewIssues(input: IssueInput): OverviewIssue[] {
  const issues: OverviewIssue[] = []
  const failed = (key: string, tab: ModelTab, subject: string, error: string, engine?: string) =>
    issues.push({
      key,
      tab,
      engine,
      subject,
      label: '读取失败',
      reason: error,
      tone: 'bad',
      action: '查看',
    })
  if (input.channelsError)
    failed('channels', 'AdminModelConfig', '采集方式紧急开关', input.channelsError)
  if (input.visibilityError)
    failed('visibility', 'AdminModelConfig', '全局启用开关', input.visibilityError)
  if (input.routesError) failed('routes', 'AdminModelDomestic', '采集方式', input.routesError)
  for (const row of input.domestic) {
    if (problemStates.includes(row.state.key))
      issues.push({
        key: `domestic-${row.engine}`,
        tab: 'AdminModelDomestic',
        engine: row.engine,
        subject: row.name,
        label: row.state.label,
        reason: row.state.reason,
        tone: row.state.tone,
        action: '去处理',
      })
    if (!input.apiChannelOpen || !row.official || row.state.key === 'off') continue
    const key = `official-${row.engine}`
    if (row.official.error)
      failed(
        key,
        'AdminModelDomestic',
        OFFICIAL_NAME,
        `${row.name}：${row.official.error}`,
        row.engine,
      )
    else if (row.official.status?.label === '未配置')
      issues.push({
        key,
        tab: 'AdminModelDomestic',
        engine: row.engine,
        subject: OFFICIAL_NAME,
        label: row.official.status.label,
        reason: `${row.name}：${row.official.status.reason}`,
        tone: row.official.status.tone,
        action: '去配置',
      })
  }
  if (input.internationalVisible) {
    if (input.cloro.error) failed('cloro', 'AdminModelCloro', '国外大模型接入', input.cloro.error)
    else {
      const state = modelState({
        visible: true,
        connection: input.cloro.status,
      })
      if (problemStates.includes(state.key))
        issues.push({
          key: 'cloro',
          tab: 'AdminModelCloro',
          subject: '国外大模型接入',
          label: state.label,
          reason: state.reason,
          tone: state.tone,
          action: '去处理',
        })
    }
  }
  if (input.article.error)
    failed('article', 'AdminModelArticle', '文章写作模型', input.article.error)
  else if (input.article.data?.migrated) {
    const items = input.article.data.items
    if (!items.length || !usableArticleModels(items))
      issues.push({
        key: 'article',
        tab: 'AdminModelArticle',
        subject: '文章写作模型',
        label: '不可用',
        reason: items.length ? '没有已启用且配置了 Key 的模型' : '尚未配置任何模型',
        tone: 'bad',
        action: '去配置',
      })
  }
  if (input.research.error)
    failed('research', 'AdminModelFunctions', '功能模型', input.research.error)
  else
    for (const row of input.research.rows ?? []) {
      if (row.status.label !== '未初始化' && row.status.label !== '未配置') continue
      issues.push({
        key: `research-${row.id}`,
        tab: 'AdminModelFunctions',
        subject: researchNames[row.id],
        label: row.status.label,
        reason: row.status.reason || '首次保存后创建配置',
        tone: 'warn',
        action: '去配置',
      })
    }
  return issues
}
/** 每个 Tab 的待处理条数（顶栏徽标）。 */
export function issueCounts(issues: readonly OverviewIssue[]) {
  const counts = new Map<ModelTab, number>()
  for (const issue of issues) counts.set(issue.tab, (counts.get(issue.tab) ?? 0) + 1)
  return counts
}
/** Doubao 的请求模式决定接口路径规则；其他模型只接受 web_search。 */
export function requestModeHint(
  id: CollectionId | ResearchId,
  options?: AnswerSettings['options'],
) {
  if (id !== 'doubao' || !options) return ''
  return options.requestMode === 'messages'
    ? '当前为 Messages 模式：地址须以 /messages 结尾。'
    : '当前为联网搜索模式：不能使用 /messages 接口。'
}
