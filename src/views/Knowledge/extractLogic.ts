// 从网址识别的纯函数：网址校验、限定维度、轮询退避、任务状态 → 弹窗视图 / 头部入口、阶段文案、
// 失败原因、候选勾选默认值与就地编辑校验、额度门禁、保存请求与过期提示。组件与 composable 只做编排。
import type {
  BrandKnowledgeDimension,
  KnowledgeExtractCandidate,
  KnowledgeExtractJob,
  KnowledgeExtractSaveRequest,
} from '@/api/knowledgeItems'
import { safeHttpUrl } from '@/utils/answer'
import { DIMENSION_KEYS, dimensionMeta, isDimension } from './dimensions'
import {
  KNOWLEDGE_ITEM_ERROR_TEXT,
  normalizeContent,
  normalizeTitle,
  validateItemForm,
  type KnowledgeItemFormErrors,
} from './logic'

// ---------- 网址与维度 ----------

/** 与后端 KnowledgeExtractJobStore.MaxUrlLength 一致。 */
export const EXTRACT_URL_MAX_LENGTH = 2000

/**
 * 发起前的网址校验（只做明显错误的即时提示）：必填、≤ 2000 字符、http(s)、不含账号、
 * 不是本机或内网地址、主机名是完整域名。DNS 解析后的私网判断仍由后端 SSRF 规则负责。
 */
export function extractUrlError(raw: string | null | undefined): string {
  const value = (raw ?? '').trim()
  if (!value) return '请输入网址'
  if (value.length > EXTRACT_URL_MAX_LENGTH) return `网址不能超过 ${EXTRACT_URL_MAX_LENGTH} 个字符`
  const url = safeHttpUrl(value)
  if (!url) return '请输入以 http:// 或 https:// 开头的公开网址'
  const host = new URL(url).hostname.toLowerCase()
  if (
    host === 'localhost' ||
    host.endsWith('.local') ||
    host.endsWith('.localhost') ||
    host.endsWith('.internal') ||
    /^127\./.test(host) ||
    /^10\./.test(host) ||
    /^192\.168\./.test(host) ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(host) ||
    /^169\.254\./.test(host) ||
    host === '0.0.0.0' ||
    host === '[::1]'
  )
    return '不接受本机或内网地址'
  if (!host.includes('.') && !host.startsWith('[')) return '请输入完整的域名'
  return ''
}

/** 勾选的维度 → 请求体 `dimensions`：全选或一个都没选时不传（表示全部维度），否则按固定顺序。 */
export function extractDimensionsPayload(
  selected: readonly string[],
): BrandKnowledgeDimension[] | undefined {
  const picked = DIMENSION_KEYS.filter((key) => selected.includes(key))
  return picked.length === 0 || picked.length === DIMENSION_KEYS.length ? undefined : picked
}

// ---------- 轮询 ----------

export const EXTRACT_POLL_START_MS = 2000
export const EXTRACT_POLL_MAX_MS = 10000

/** 2 s 起，每次翻倍，封顶 10 s：2 → 4 → 8 → 10 → 10 …；首次（previous ≤ 0）为 2 s。 */
export function nextExtractPollDelay(previous: number): number {
  if (!Number.isFinite(previous) || previous <= 0) return EXTRACT_POLL_START_MS
  return Math.min(EXTRACT_POLL_MAX_MS, previous * 2)
}

// ---------- 任务状态 ----------

type JobLike = Pick<KnowledgeExtractJob, 'status'> & Partial<Pick<KnowledgeExtractJob, 'expiresAt'>>

/** 排队或进行中：需要继续轮询。 */
export function extractJobActive(job: Pick<KnowledgeExtractJob, 'status'> | null | undefined) {
  return job?.status === 'pending' || job?.status === 'running'
}

/** 候选已就绪且 `expiresAt` 已过（后端在下一次读取时惰性置为 discarded）。 */
export function extractJobExpired(job: JobLike | null | undefined, now = Date.now()): boolean {
  if (job?.status !== 'done' || !job.expiresAt) return false
  const expires = Date.parse(job.expiresAt)
  return Number.isFinite(expires) && expires <= now
}

/**
 * 弹窗视图：
 * - input：没有任务，或任务已取消 / 已保存 / 已放弃（输入保留，可重新识别）；
 * - running：pending / running；
 * - review：done 且未过期；
 * - failed：failed，或 done 但已过期（显示原因，输入保留以便重试）。
 */
export type ExtractView = 'input' | 'running' | 'review' | 'failed'

export function extractView(job: JobLike | null | undefined, now = Date.now()): ExtractView {
  if (!job) return 'input'
  if (extractJobActive(job)) return 'running'
  if (job.status === 'done') return extractJobExpired(job, now) ? 'failed' : 'review'
  if (job.status === 'failed') return 'failed'
  return 'input'
}

export interface ExtractEntryChip {
  label: string
  /** running：进行中（带转圈）；review：结果待确认。 */
  tone: 'running' | 'review'
}

/** 列表头部入口：识别进行中或结果待确认时显示，点击回到弹窗；其余状态不显示。 */
export function extractEntryChip(
  job: JobLike | null | undefined,
  now = Date.now(),
): ExtractEntryChip | null {
  const view = extractView(job, now)
  if (view === 'running') return { label: '网址识别进行中', tone: 'running' }
  if (view === 'review') return { label: '识别结果待确认', tone: 'review' }
  return null
}

/** 识别中的进度文案，按 `step`（fetch / model / finalize）；pending 时为排队。 */
export function extractStepText(job: Pick<KnowledgeExtractJob, 'status' | 'step'>): string {
  if (job.status === 'pending') return '已提交，正在排队等待识别…'
  switch (job.step) {
    case 'fetch':
      return '正在读取网页内容…'
    case 'model':
      return 'AI 正在按维度拆分知识…'
    case 'finalize':
      return '正在核对原文依据并与已有知识查重…'
    default:
      return '正在识别…'
  }
}

/** 进度条的三个阶段，供识别中视图逐步点亮。 */
export const EXTRACT_STEPS = [
  { key: 'fetch', label: '读取网页' },
  { key: 'model', label: 'AI 拆分' },
  { key: 'finalize', label: '校验查重' },
] as const

/** 当前阶段序号（pending 为 -1，未知阶段按 0）。 */
export function extractStepIndex(job: Pick<KnowledgeExtractJob, 'status' | 'step'>): number {
  if (job.status === 'pending') return -1
  const index = EXTRACT_STEPS.findIndex((step) => step.key === job.step)
  return index < 0 ? 0 : index
}

/**
 * 后端说明比通用文案更具体的失败码：网页读取失败时 errorMessage 是读取器给出的原因
 * （如被拦截、非公开地址、正文为空），优先展示，缺失时回退到通用文案。
 */
const SPECIFIC_MESSAGE_CODES: ReadonlySet<string> = new Set(['KNOWLEDGE_LINK_UNREADABLE'])

/** 失败原因：已知错误码用中文文案（网页读取失败优先用后端的具体说明），否则用后端说明；过期的 done 任务提示重新识别。 */
export function extractFailureText(
  job: Pick<KnowledgeExtractJob, 'status' | 'errorCode' | 'errorMessage'> &
    Partial<Pick<KnowledgeExtractJob, 'expiresAt'>>,
  now = Date.now(),
): string {
  if (extractJobExpired(job, now)) return KNOWLEDGE_ITEM_ERROR_TEXT.KNOWLEDGE_EXTRACT_EXPIRED!
  const code = job.errorCode ?? ''
  const message = job.errorMessage?.trim()
  if (message && SPECIFIC_MESSAGE_CODES.has(code)) return message
  return (
    (code && KNOWLEDGE_ITEM_ERROR_TEXT[code]) ||
    message ||
    KNOWLEDGE_ITEM_ERROR_TEXT.KNOWLEDGE_EXTRACT_FAILED!
  )
}

/** 候选过期提示：「识别结果保留至 …，还剩 x 小时 y 分钟」；已过期返回「已失效」。 */
export function extractExpiryHint(expiresAt: string | null | undefined, now = Date.now()): string {
  if (!expiresAt) return ''
  const expires = Date.parse(expiresAt)
  if (!Number.isFinite(expires)) return ''
  const left = expires - now
  if (left <= 0) return '识别结果已失效，请重新识别。'
  const minutes = Math.max(1, Math.ceil(left / 60000))
  const hours = Math.floor(minutes / 60)
  const rest = minutes % 60
  const span = hours ? `${hours} 小时${rest ? ` ${rest} 分钟` : ''}` : `${rest} 分钟`
  return `候选将在 ${span}后失效，请在此之前保存或放弃。`
}

// ---------- 候选审阅 ----------

export interface CandidateDraft {
  candidateId: string
  dimension: BrandKnowledgeDimension | ''
  title: string
  content: string
  /** 网页原文依据，只读展示，保存时由后端取任务内的原值。 */
  evidence: string
  duplicateOfItemId: string | null
  selected: boolean
}

/** 候选 → 可编辑草稿：默认全选，「可能重复」（duplicateOfItemId 不为空）默认不勾选。 */
export function candidateDrafts(
  candidates: readonly KnowledgeExtractCandidate[] | null | undefined,
): CandidateDraft[] {
  return (candidates ?? []).map((candidate) => ({
    candidateId: candidate.candidateId,
    dimension: isDimension(candidate.dimension) ? candidate.dimension : '',
    title: candidate.title ?? '',
    content: candidate.content ?? '',
    evidence: candidate.evidence ?? '',
    duplicateOfItemId: candidate.duplicateOfItemId ?? null,
    selected: !candidate.duplicateOfItemId,
  }))
}

export interface CandidateGroup {
  dimension: BrandKnowledgeDimension | ''
  label: string
  drafts: CandidateDraft[]
}

/** 按维度固定顺序分组（与列表一致），组内保持候选原顺序；无效维度归入末尾。 */
export function groupCandidates(drafts: readonly CandidateDraft[]): CandidateGroup[] {
  const groups = new Map<string, CandidateGroup>()
  for (const draft of drafts) {
    const key = draft.dimension
    let group = groups.get(key)
    if (!group) {
      group = { dimension: key, label: key ? dimensionMeta(key).label : '未选择维度', drafts: [] }
      groups.set(key, group)
    }
    group.drafts.push(draft)
  }
  const order = (key: string) => (key ? dimensionMeta(key).order : Number.MAX_SAFE_INTEGER)
  return [...groups.values()].sort((a, b) => order(a.dimension) - order(b.dimension))
}

export interface CandidateErrors extends KnowledgeItemFormErrors {
  /** 与另一条勾选的候选同维度同标题（后端会以重名拒绝整批）。 */
  batch: string
}

/** 与后端 TitleKey 近似：NFKC、折叠空白、小写。 */
function titleKey(title: string): string {
  return normalizeTitle(title.normalize('NFKC')).toLowerCase()
}

/** 每条草稿的校验结果（与 KnowledgeItemDialog 相同的维度 / 标题 / 内容规则 + 勾选批内重名）。 */
export function candidateErrors(drafts: readonly CandidateDraft[]): Map<string, CandidateErrors> {
  const seen = new Map<string, number>()
  for (const draft of drafts) {
    if (!draft.selected || !draft.dimension) continue
    const key = `${draft.dimension}:${titleKey(draft.title)}`
    seen.set(key, (seen.get(key) ?? 0) + 1)
  }
  const result = new Map<string, CandidateErrors>()
  for (const draft of drafts) {
    const errors = validateItemForm(draft)
    const key = `${draft.dimension}:${titleKey(draft.title)}`
    const batch =
      draft.selected && draft.dimension && !errors.title && (seen.get(key) ?? 0) > 1
        ? '与另一条勾选的候选同维度同标题，请修改标题或只保留一条'
        : ''
    result.set(draft.candidateId, { ...errors, batch })
  }
  return result
}

export function hasCandidateError(errors: CandidateErrors | undefined): boolean {
  return !!errors && !!(errors.dimension || errors.title || errors.content || errors.batch)
}

export interface ReviewSummary {
  /** 将保存的条数（勾选数）。 */
  selected: number
  /** 当前剩余额度。 */
  remaining: number
  /** 勾选但未通过校验的条数。 */
  invalid: number
  overQuota: boolean
  canSave: boolean
  /** 不能保存时的原因；可以保存时为空串。 */
  blocker: string
}

/** 保存门禁：至少勾选 1 条、勾选数不超过剩余额度、勾选的候选全部通过校验（未勾选的不阻止保存）。 */
export function reviewSummary(drafts: readonly CandidateDraft[], remaining: number): ReviewSummary {
  const errors = candidateErrors(drafts)
  const picked = drafts.filter((draft) => draft.selected)
  const invalid = picked.filter((draft) => hasCandidateError(errors.get(draft.candidateId))).length
  const quota = Math.max(0, Math.trunc(Number.isFinite(remaining) ? remaining : 0))
  const overQuota = picked.length > quota
  const blocker = !picked.length
    ? '请至少勾选一条候选'
    : overQuota
      ? quota
        ? `超出剩余额度 ${picked.length - quota} 条，请减少勾选`
        : '知识条数已达上限，请先删除或合并已有知识'
      : invalid
        ? `有 ${invalid} 条勾选的候选未通过校验，请修改后再保存`
        : ''
  return {
    selected: picked.length,
    remaining: quota,
    invalid,
    overQuota,
    canSave: !blocker,
    blocker,
  }
}

export function reviewFooterText(summary: Pick<ReviewSummary, 'selected' | 'remaining'>): string {
  return `将保存 ${summary.selected} 条，剩余额度 ${summary.remaining} 条`
}

/** 勾选的草稿 → 保存请求；调用方须先确认 reviewSummary().canSave。 */
export function toExtractSaveRequest(
  drafts: readonly CandidateDraft[],
): KnowledgeExtractSaveRequest {
  return {
    items: drafts
      .filter((draft) => draft.selected)
      .map((draft) => ({
        candidateId: draft.candidateId,
        dimension: draft.dimension as BrandKnowledgeDimension,
        title: normalizeTitle(draft.title),
        content: normalizeContent(draft.content),
      })),
  }
}

// ---------- 操作失败后的处理 ----------

/** 保存 / 放弃 / 取消失败后，本地任务应如何处理。 */
export type ExtractFailureAction =
  /** 任务已不存在或已过期：清空本地任务，回到输入态。 */
  | 'reset'
  /** 任务状态已变化：重新读取任务。 */
  | 'reload'
  /** 知识条数已过时（已满）：刷新列表，任务保持不变。 */
  | 'refresh-board'
  | 'none'

export function extractFailureAction(code: string): ExtractFailureAction {
  if (code === 'KNOWLEDGE_EXTRACT_NOT_FOUND' || code === 'KNOWLEDGE_EXTRACT_EXPIRED') return 'reset'
  if (code === 'KNOWLEDGE_EXTRACT_NOT_READY' || code === 'KNOWLEDGE_EXTRACT_STATE_CONFLICT')
    return 'reload'
  if (code === 'KNOWLEDGE_ITEM_LIMIT') return 'refresh-board'
  return 'none'
}
