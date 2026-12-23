// 文章创作（智能学习）两步页的纯函数：URL 参数、问题分组与搜索、优化目标/知识/竞品文案、
// 写作要求计数、请求构造、六阶段与引用源展示、错误文案。不访问网络与 DOM，由 tests/content-studio.test.ts 覆盖。
// 价格、余额、知识条数、竞品名单与阶段状态都取自接口；本文件不推导任何业务数值。
import type { LocationQuery, LocationQueryRaw } from 'vue-router'
import type { Schema } from '@/types'
import { formatNumber } from '@/utils/format'
import { ApiError, errorMessage } from '@/utils/request'

export type StudioPrepare = Schema<'ArticleStudioPrepareView'>
export type StudioPromptOption = Schema<'ArticleStudioPromptOption'>
export type StudioSelected = Schema<'ArticleStudioSelectedPromptView'>
export type StudioCompetitors = Schema<'ArticleStudioCompetitorsView'>
export type StudioKnowledge = Schema<'ArticleStudioKnowledgeView'>
export type StudioExistingArticle = Schema<'ArticleStudioExistingArticleView'>
export type StudioRequest = Schema<'ArticleStudioGenerationRequest'>
export type StudioAccepted = Schema<'ArticleStudioGenerationAccepted'>
export type StudioGeneration = Schema<'ArticleStudioGenerationView'>
export type StudioStage = Schema<'ArticleStudioStageView'>
export type StudioStageKey = Schema<'ArticleStudioStageKey'>
export type StudioStageStatus = Schema<'ArticleStudioStageStatus'>
export type StudioSource = Schema<'ArticleStudioSourceView'>
export type OptimizationGoal = Schema<'ArticleOptimizationGoal'>
export type GenerationTaskStatus = Schema<'ArticleGenerationTaskStatus'>
export type ArticleType = Schema<'ArticleStudioArticleType'>
export type ArticleTypeView = Schema<'ArticleStudioArticleTypeView'>
export type ArticleTypeOption = Schema<'ArticleStudioArticleTypeOption'>

/** 后端 ArticleStudioLimits.RequirementsMaxLength；prepare 返回值优先。 */
export const REQUIREMENTS_MAX = 5000
/** 第 2 步轮询间隔。 */
export const STUDIO_POLL_MS = 3000

const num = (value: number | string | null | undefined): number => {
  const parsed = typeof value === 'number' ? value : Number(value)
  return Number.isFinite(parsed) ? parsed : 0
}

// ---------- URL ----------

/** 标识符白名单：真实接口是 UUID；夹具提问 ID 形如 p90。其他字符一律丢弃，不拼进请求。 */
const SAFE_ID = /^[A-Za-z0-9][A-Za-z0-9-]{0,63}$/

export interface StudioQuery {
  promptId: string
  articleId: string
  taskId: string
}

const one = (value: LocationQuery[string] | undefined): string => {
  const raw = Array.isArray(value) ? value[0] : value
  return typeof raw === 'string' && SAFE_ID.test(raw) ? raw : ''
}

/** 只接受安全标识符；其他值按缺省处理，避免把任意字符串发给后端。 */
export function parseStudioQuery(query: LocationQuery): StudioQuery {
  return {
    promptId: one(query.promptId),
    articleId: one(query.articleId),
    taskId: one(query.taskId),
  }
}

export function studioQuery(state: Partial<StudioQuery>): LocationQueryRaw {
  const query: LocationQueryRaw = {}
  if (state.promptId) query.promptId = state.promptId
  if (state.articleId) query.articleId = state.articleId
  if (state.taskId) query.taskId = state.taskId
  return query
}

export function sameStudioQuery(left: LocationQuery, right: LocationQueryRaw): boolean {
  const a = parseStudioQuery(left)
  const b = parseStudioQuery(right as LocationQuery)
  return a.promptId === b.promptId && a.articleId === b.articleId && a.taskId === b.taskId
}

// ---------- 问题选择 ----------

/** 问题类型标签（与提问页 brandedLabel 同口径）。 */
export function brandedLabel(status: string | null | undefined): string {
  if (status === 'branded') return '品牌词'
  if (status === 'unbranded') return '非品牌词'
  return '未分类'
}

export interface PromptGroupOption {
  key: string
  name: string
  prompts: StudioPromptOption[]
}

export const UNGROUPED_NAME = '未分组'

/** 「更换」下拉：按分组名归组（保持接口顺序），未分组放最后；query 为空时全部显示。 */
export function groupStudioPrompts(
  prompts: readonly StudioPromptOption[],
  query = '',
): PromptGroupOption[] {
  const needle = query.trim().toLowerCase()
  const groups = new Map<string, PromptGroupOption>()
  let ungrouped: PromptGroupOption | null = null
  for (const prompt of prompts) {
    if (needle && !prompt.text.toLowerCase().includes(needle)) continue
    if (!prompt.groupId) {
      ungrouped ??= { key: '__ungrouped__', name: UNGROUPED_NAME, prompts: [] }
      ungrouped.prompts.push(prompt)
      continue
    }
    let group = groups.get(prompt.groupId)
    if (!group) {
      group = { key: prompt.groupId, name: prompt.groupName || '其他分组', prompts: [] }
      groups.set(prompt.groupId, group)
    }
    group.prompts.push(prompt)
  }
  const result = [...groups.values()]
  if (ungrouped) result.push(ungrouped)
  return result
}

// ---------- 优化目标 / 知识 / 竞品 ----------

export const GOAL_LABEL: Record<OptimizationGoal, string> = {
  mention: '提及优化',
  ranking: '排名优化',
  defend: '巩固优势',
}

export function goalLabel(goal: OptimizationGoal | null | undefined): string {
  return goal ? (GOAL_LABEL[goal] ?? goal) : '—'
}

/** 目标依据：无数据时注明默认；有数据时说明近 7 天表现（只复述接口计数）。 */
export function goalBasisText(
  selected: Pick<StudioSelected, 'optimizationGoal' | 'goalBasis' | 'brandMentions' | 'eligibleChecks'>,
): string {
  if (selected.goalBasis === 'no_data') return '近 7 天暂无可用回答，默认提及优化'
  const checks = formatNumber(num(selected.eligibleChecks))
  const mentions = formatNumber(num(selected.brandMentions))
  if (selected.optimizationGoal === 'mention') return `近 7 天 ${checks} 条回答中品牌未被提及`
  if (selected.optimizationGoal === 'ranking')
    return `近 7 天 ${checks} 条回答中品牌被提及 ${mentions} 次，提及次数未排第一`
  return `近 7 天 ${checks} 条回答中品牌提及次数第一（含并列）`
}

// ---------- 文章类型 ----------
// 判定、推荐与可用性都由后端给出，这里只有名称、说明和用户选择的取舍。

export const ARTICLE_TYPE_TEXT: Readonly<Record<ArticleType, { label: string; hint: string }>> = {
  ranking: { label: '榜单型', hint: '列出多个品牌逐个评述，适合问「哪些、推荐哪家」' },
  comparison: { label: '对比型', hint: '按同一口径比较品牌或方案，适合问「A 和 B 怎么选」' },
  explainer: { label: '科普选购型', hint: '讲清概念、标准和步骤，适合问「是什么、怎么选」' },
}

export function articleTypeLabel(type: ArticleType): string {
  return ARTICLE_TYPE_TEXT[type]?.label ?? type
}

const STRATEGY_TYPE: Readonly<Record<string, ArticleType>> = {
  ranking_review: 'ranking',
  brand_comparison: 'comparison',
  explainer_guide: 'explainer',
}

/** 文章版本的策略键对应的类型；引入文章类型之前的稿件没有。 */
export function articleTypeOfStrategy(strategyKey: string | null | undefined): ArticleType | null {
  return (strategyKey && STRATEGY_TYPE[strategyKey]) || null
}

const typeOption = (view: ArticleTypeView, type: ArticleType) =>
  view.options.find((option) => option.type === type)

/** 生效的类型：用户选过且仍可用的优先，否则用推荐的；后端没有返回类型时为空。 */
export function effectiveArticleType(
  view: ArticleTypeView | null | undefined,
  wanted: ArticleType | null,
): ArticleType | null {
  if (!view) return null
  return wanted && typeOption(view, wanted)?.available ? wanted : view.recommended
}

/** 用户选过的类型变为不可用时的说明；没有被替换时为空。 */
export function articleTypeNotice(
  view: ArticleTypeView | null | undefined,
  wanted: ArticleType | null,
): string {
  const used = effectiveArticleType(view, wanted)
  if (!wanted || !used || used === wanted) return ''
  return `${articleTypeLabel(wanted)}当前不可用，已改用${articleTypeLabel(used)}`
}

export interface KnowledgeState {
  /** 已自动引用条数；null 表示未创建预览（只读角色）。 */
  count: number | null
  text: string
  tone: 'ok' | 'warn' | 'muted'
}

export function knowledgeState(knowledge: StudioKnowledge | null | undefined): KnowledgeState {
  if (!knowledge)
    return { count: null, text: '只读成员不自动引用知识库，生成文章需要编辑权限。', tone: 'muted' }
  const hits = num(knowledge.hitCount)
  if (knowledge.withoutRag || hits === 0)
    return {
      count: 0,
      text: '知识库未命中相关资料，将按无素材披露规则生成（文章注明品牌事实需人工核对）。',
      tone: 'warn',
    }
  return { count: hits, text: `已自动引用 ${formatNumber(hits)} 条知识，无需重复添加。`, tone: 'ok' }
}

export interface CompetitorState {
  available: boolean
  names: string[]
  hint: string
  /** 不可用时的处理入口：none_configured 去品牌设置配置竞品。 */
  action: 'configure' | null
}

export function competitorState(competitors: StudioCompetitors | null | undefined): CompetitorState {
  if (!competitors) return { available: false, names: [], hint: '选择问题后显示竞品可用性', action: null }
  const names = competitors.items.map((item) => item.name)
  if (competitors.available)
    return {
      available: true,
      names,
      hint: `将从近 7 天提及排行中选取最多 8 个已配置竞品（本次 ${names.length} 个）；参考资料没有写到的竞品不会刻意加入。`,
      action: null,
    }
  if (competitors.reason === 'no_recent_data')
    return {
      available: false,
      names: [],
      hint: `已配置 ${formatNumber(num(competitors.configuredCount))} 个竞品，但该问题近 7 天没有竞品被提及，暂不可加入。`,
      action: null,
    }
  return {
    available: false,
    names: [],
    hint: '品牌尚未配置竞品，请先在品牌设置中添加竞品。',
    action: 'configure',
  }
}

// ---------- 写作要求 ----------

export interface RequirementsCount {
  length: number
  max: number
  over: boolean
  text: string
}

/** 字符数与后端同口径（UTF-16 长度，C# string.Length）。 */
export function requirementsCount(text: string, max = REQUIREMENTS_MAX): RequirementsCount {
  const length = text.length
  return {
    length,
    max,
    over: length > max,
    text: `${formatNumber(length)} / ${formatNumber(max)}`,
  }
}

// ---------- 请求与幂等 ----------

export interface StudioInput {
  promptId: string
  includeCompetitors: boolean
  requirements: string
  articleId: string
  /** 为空时不发送，由后端按推荐类型处理。 */
  articleType?: ArticleType | null
}

/** 可编辑输入指纹：materialPreviewId 由服务端重新检索产生，不构成新的写作意图，不计入。 */
export function studioInputKey(input: StudioInput): string {
  return JSON.stringify({
    promptId: input.promptId,
    includeCompetitors: input.includeCompetitors,
    requirements: input.requirements.trim() ? input.requirements : '',
    articleId: input.articleId || null,
    articleType: input.articleType ?? null,
  })
}

export function buildStudioRequest(
  input: StudioInput,
  materialPreviewId: string | null | undefined,
): StudioRequest {
  return {
    promptId: input.promptId,
    materialPreviewId: materialPreviewId || null,
    includeCompetitors: input.includeCompetitors,
    requirements: input.requirements.trim() ? input.requirements : null,
    articleId: input.articleId || null,
    ...(input.articleType ? { articleType: input.articleType } : {}),
  }
}

export function isExpired(expiresAt: string | null | undefined, now: number): boolean {
  if (!expiresAt) return true
  const time = Date.parse(expiresAt)
  return !Number.isFinite(time) || time <= now
}

export function randomKey(): string {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID()
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  bytes[6] = (bytes[6]! & 0x0f) | 0x40
  bytes[8] = (bytes[8]! & 0x3f) | 0x80
  const hex = [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('')
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
}

// ---------- 概览与提交按钮 ----------

export function creditsText(value: number | string | null | undefined): string {
  return formatNumber(num(value), 2)
}

/** 按钮只写动作；价格与余额由 costText 放在按钮旁（docs/prd-visual-refresh-olive.md §4.6 第 7 条）。 */
export function submitLabel(regenerate: boolean): string {
  return regenerate ? '重新生成文章' : '生成文章'
}

export function costText(
  unitPrice: number | string | null | undefined,
  availableCredits: number | string | null | undefined,
): string {
  return `本次消耗 ${creditsText(unitPrice)} 积分，可用 ${creditsText(availableCredits)} 积分`
}

export interface Readiness {
  ready: boolean
  text: string
}

export function readiness(input: {
  hasPrompt: boolean
  preparing: boolean
  prepareError: string
  canWrite: boolean
  providerConfigured: boolean
  unitPrice: number | string
  availableCredits: number | string
  requirementsOver: boolean
  inProgress: boolean
}): Readiness {
  if (!input.hasPrompt) return { ready: false, text: '请先选择目标监测问题' }
  if (input.preparing) return { ready: false, text: '正在准备创作资料…' }
  if (input.prepareError) return { ready: false, text: input.prepareError }
  if (!input.canWrite) return { ready: false, text: '只读成员不能生成文章' }
  if (!input.providerConfigured) return { ready: false, text: '文章生成服务未配置，请联系管理员' }
  if (input.inProgress) return { ready: false, text: '该稿件正在生成中，请等待完成' }
  if (num(input.availableCredits) < num(input.unitPrice))
    return {
      ready: false,
      text: `积分不足：需要 ${creditsText(input.unitPrice)}，可用 ${creditsText(input.availableCredits)}`,
    }
  if (input.requirementsOver) return { ready: false, text: '自定义写作要求超过字数上限' }
  return { ready: true, text: '准备就绪，可以开始' }
}

// ---------- 第 2 步：阶段 ----------

export const STAGE_ORDER: StudioStageKey[] = [
  'citations',
  'fetch',
  'structure',
  'web_research',
  'requirements',
  'compose',
]

export function stageTitle(key: StudioStageKey, engineCount?: number | string | null): string {
  switch (key) {
    case 'citations': {
      const count = num(engineCount)
      return count > 0
        ? `汇总该监测问题在 ${formatNumber(count)} 大引擎的高频引用源`
        : '汇总该监测问题在各引擎的高频引用源'
    }
    case 'fetch':
      return '抓取这些引用源的正文'
    case 'structure':
      return '确定文章结构'
    case 'web_research':
      return '联网搜索权威资料补充引用'
    case 'requirements':
      return '应用自定义写作要求'
    case 'compose':
      return '按 GEO 规则生成文章'
    default:
      return key
  }
}

export const STAGE_STATUS_META: Record<StudioStageStatus, { label: string }> = {
  pending: { label: '等待' },
  running: { label: '进行中' },
  succeeded: { label: '完成' },
  skipped: { label: '跳过' },
  failed: { label: '失败' },
}

export function stageStatusLabel(status: StudioStageStatus): string {
  return STAGE_STATUS_META[status]?.label ?? status
}

/** 按 STAGE_ORDER 补齐六阶段：接口未返回的阶段显示为等待（任务刚受理、阶段行尚未写入）。 */
export function orderedStages(stages: readonly StudioStage[] | null | undefined): StudioStage[] {
  const byKey = new Map((stages ?? []).map((stage) => [stage.key, stage]))
  return STAGE_ORDER.map(
    (key, index) =>
      byKey.get(key) ?? {
        key,
        position: index + 1,
        status: 'pending',
        startedAt: null,
        finishedAt: null,
        durationMs: null,
        detail: null,
      },
  )
}

/** 耗时：已结束用 durationMs；进行中按 startedAt 到 now 实时计；未开始为 null。 */
export function stageElapsedMs(stage: StudioStage, now: number): number | null {
  if (stage.durationMs !== null && stage.durationMs !== undefined) return num(stage.durationMs)
  if (stage.status === 'running' && stage.startedAt) {
    const started = Date.parse(stage.startedAt)
    return Number.isFinite(started) ? Math.max(0, now - started) : null
  }
  return null
}

/** 34s / 1m05s；不足 1 秒显示 0s。 */
export function formatDuration(ms: number | null): string {
  if (ms === null) return ''
  const seconds = Math.floor(Math.max(0, ms) / 1000)
  if (seconds < 60) return `${seconds}s`
  const minutes = Math.floor(seconds / 60)
  return `${minutes}m${String(seconds % 60).padStart(2, '0')}s`
}

/** 三种文章类型的结构由类型决定，不需要从网页提取：这一阶段固定跳过，不是异常。 */
export function isExpectedSkip(stage: StudioStage): boolean {
  return stage.status === 'skipped' && stage.detail?.reason === 'template_structure'
}

/** 跳过 / 失败原因：优先后端中文 reasonLabel，其次错误码。 */
export function stageReason(stage: StudioStage): string {
  if (stage.status !== 'skipped' && stage.status !== 'failed') return ''
  if (isExpectedSkip(stage)) return '由所选文章类型决定'
  const detail = stage.detail
  return detail?.reasonLabel || detail?.errorCode || detail?.reason || (stage.status === 'failed' ? '阶段失败' : '已跳过')
}

/** 完成阶段的计数小结（只复述接口计数）。 */
export function stageSummary(stage: StudioStage): string {
  const detail = stage.detail
  if (!detail || stage.status !== 'succeeded') return ''
  if (stage.key === 'fetch') {
    const parts = [`已读 ${formatNumber(num(detail.fetchedCount))}`]
    if (num(detail.blockedCount)) parts.push(`拒绝 ${formatNumber(num(detail.blockedCount))}`)
    if (num(detail.failedCount)) parts.push(`失败 ${formatNumber(num(detail.failedCount))}`)
    return parts.join('，')
  }
  if (stage.key === 'web_research' && detail.searchCount != null)
    return `搜索 ${formatNumber(num(detail.searchCount))} 次`
  if (detail.itemCount != null && (stage.key === 'citations' || stage.key === 'web_research'))
    return `${formatNumber(num(detail.itemCount))} 条`
  return ''
}

const TERMINAL: ReadonlySet<GenerationTaskStatus> = new Set(['succeeded', 'failed', 'cancelled', 'stale'])

export function isTerminal(status: GenerationTaskStatus | null | undefined): boolean {
  return !!status && TERMINAL.has(status)
}

export interface OverallStatus {
  label: string
  tone: 'running' | 'done' | 'failed'
}

export function overallStatus(status: GenerationTaskStatus | null | undefined): OverallStatus {
  switch (status) {
    case 'succeeded':
      return { label: '写作完成', tone: 'done' }
    case 'failed':
      return { label: '写作失败', tone: 'failed' }
    case 'cancelled':
      return { label: '已取消', tone: 'failed' }
    case 'stale':
      return { label: '任务已失效', tone: 'failed' }
    case 'pending':
      return { label: '排队中', tone: 'running' }
    default:
      return { label: '写作中', tone: 'running' }
  }
}

/** 积分说明：预占 / 已结算 / 已释放（只复述 reservationStatus）。 */
export function reservationText(
  status: Schema<'CreditReservationStatus'> | null | undefined,
  credits: number | string,
): string {
  const amount = creditsText(credits)
  if (status === 'captured') return `已结算 ${amount} 积分`
  if (status === 'released') return `${amount} 积分已释放`
  if (status === 'held') return `已预占 ${amount} 积分，失败自动释放`
  return ''
}

// ---------- 第 2 步：引用源 ----------

export interface SourceRow {
  id: string
  title: string
  failed: boolean
  domain: string
  url: string
  engines: string[]
  citationCount: number
  isCompetitor: boolean
}

/** 读取失败（blocked / failed）时标题位显示失败原因，例如「访问被拒绝」「地址无法访问」。 */
export function sourceRow(source: StudioSource): SourceRow {
  const failed = source.fetchStatus === 'blocked' || source.fetchStatus === 'failed'
  const title = failed
    ? source.errorLabel || (source.fetchStatus === 'blocked' ? '访问被拒绝' : '读取失败')
    : source.title?.trim() || source.domain || source.url
  return {
    id: source.sourceId,
    title,
    failed,
    domain: source.domain,
    url: source.url,
    engines: source.engines ?? [],
    citationCount: num(source.citationCount),
    isCompetitor: source.isCompetitor,
  }
}

export function splitSources(sources: readonly StudioSource[] | null | undefined): {
  citations: SourceRow[]
  webSearch: SourceRow[]
} {
  const sorted = [...(sources ?? [])].sort((a, b) => num(a.position) - num(b.position))
  return {
    citations: sorted.filter((source) => source.kind === 'citation').map(sourceRow),
    webSearch: sorted.filter((source) => source.kind === 'web_search').map(sourceRow),
  }
}

export function sourceCountText(generation: Pick<StudioGeneration, 'fetchedCount' | 'hitCount'>): string {
  return `已抓 ${formatNumber(num(generation.fetchedCount))} / 命中 ${formatNumber(num(generation.hitCount))}`
}

// ---------- 错误 ----------

export const STUDIO_ERROR_TEXT: Readonly<Record<string, string>> = {
  CREDIT_INSUFFICIENT: '积分不足，无法预占本次生成所需积分，请联系管理员充值',
  KNOWLEDGE_CONTEXT_STALE: '知识库资料已变化，已重新读取创作资料，请确认后再次生成',
  ARTICLE_GENERATION_IN_PROGRESS: '该文章已有正在进行的生成任务，请等待完成后再重新生成',
  ARTICLE_PROVIDER_UNAVAILABLE: '文章生成服务未配置或暂不可用，请联系管理员',
  ARTICLE_STUDIO_SCHEMA_NOT_MIGRATED: '文章创作功能尚未启用（数据库未迁移），请联系管理员',
  ARTICLE_ARCHIVED: '文章已归档，请先在文章详情中恢复后再重新生成',
  IDEMPOTENCY_CONFLICT: '相同的生成请求已提交过，请到文章列表查看生成状态',
  INVALID_PROMPT_SELECTION: '所选监测问题不可用，请重新选择',
  PROMPT_NOT_FOUND: '所选监测问题不存在或已停用，请重新选择',
  INVALID_GENERATION_REQUEST: '自定义写作要求超出限制，请检查后重试',
  PRODUCT_NOT_FOUND: '知识库中的指定产品已不可用，请重新读取创作资料',
  CONTENT_FORBIDDEN: '当前角色没有生成文章的权限',
  RESOURCE_NOT_FOUND: '内容不存在或已删除',
}

export function errorCode(error: unknown): string {
  return error instanceof ApiError ? error.code : ''
}

export function studioErrorText(error: unknown): string {
  const code = errorCode(error)
  return (code && STUDIO_ERROR_TEXT[code]) || errorMessage(error)
}

/**
 * 服务端明确拒绝、可确认旧请求没有被受理的错误码：清除待重放请求。
 * 网络错误、超时与 5xx（ARTICLE_PROVIDER_UNAVAILABLE 除外）结果未知，保留原键重放。
 */
export const CONFIRMED_REJECTION_CODES: ReadonlySet<string> = new Set([
  'CREDIT_INSUFFICIENT',
  'KNOWLEDGE_CONTEXT_STALE',
  'ARTICLE_GENERATION_IN_PROGRESS',
  'ARTICLE_PROVIDER_UNAVAILABLE',
  'ARTICLE_STUDIO_SCHEMA_NOT_MIGRATED',
  'ARTICLE_ARCHIVED',
  'IDEMPOTENCY_CONFLICT',
  'INVALID_PROMPT_SELECTION',
  'PROMPT_NOT_FOUND',
  'INVALID_GENERATION_REQUEST',
  'ARTICLE_TYPE_UNAVAILABLE',
  'ARTICLE_TYPE_REQUIRES_COMPETITORS',
  'INVALID_ARTICLE_TYPE',
  'INVALID_IDEMPOTENCY_KEY',
  'IDEMPOTENCY_KEY_REQUIRED',
  'PRODUCT_NOT_FOUND',
  'CONTENT_FORBIDDEN',
  'RESOURCE_NOT_FOUND',
])
