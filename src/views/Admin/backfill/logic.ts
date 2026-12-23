// 管理员补采的结果展示（模型配置页按模型「补采今日」与任务监控页「全局补采」共用）。
// 2026-12-17 起两者都按「当前周期没有结果即可补」：App 渠道本周期还开着的任务原地重新下发（requeuedCount），
// 设备正在采的跳过（leasedCount），暂停的平台照常下发并提示（pausedPlatforms）；不再限制每天一次，
// 每次点击一个 Idempotency-Key，超时 / 网络失败后的重试沿用同一个键。
// 2026-12-21 起逐品牌结果多一个网页端渠道（web，同 App 结构）：只有从未发出的任务原地重新下发，可能已发出但未采到的
// 组合新建任务再问一次；品牌没有网页端目标或「网页采集」开关关闭时不适用。网页端复用 App 的原因码，文案按渠道区分。
import type { ModelBackfillChannelResult, ModelBackfillToday } from '@/api/modelVisibility'
import type { TagTone } from '@/components/common/tag'
import { formatNumber } from '@/utils/format'
import { resolveModelName } from '@/utils/modelName'
import { ApiError } from '@/utils/request'
import { randomKey } from '@/views/Content/studio/logic'

/** 每次点击一个幂等键（后端要求 8–191 个字符）；同一次点击的重试沿用它。 */
export function newBackfillKey(scope: 'global' | 'model'): string {
  return `admin-${scope}-backfill:${randomKey()}`
}

/** 逐品牌结果的渠道（结果表的三列）。 */
export type BackfillChannel = 'api' | 'app' | 'web'

/** 服务端原因码的中文说明（不分渠道）；未知码显示服务端返回的中文说明。 */
export const BACKFILL_REASON_LABELS: Readonly<Record<string, string>> = {
  CREDIT_INSUFFICIENT: '积分不足',
  TENANT_FROZEN: '团队已冻结',
  PLAN_MODEL_NOT_INCLUDED: '不在当前套餐内',
  MONITORING_PAUSED: '监控已暂停',
  MONITORING_NOT_STARTED: '未开启监控',
  SCHEDULED_SLOT_PENDING: '定时采集进行中',
  NOTHING_TO_BACKFILL: '无需补采（本周期已采到或还没到定时采集时间）',
  APP_CHANNEL_NOT_OPEN: 'App 渠道未开放',
  APP_PLATFORM_UNAVAILABLE: 'App 平台无可用入口',
  // 服务端处理该品牌时发生内部错误、未能确认结果；「重试」沿用同一请求，不会重复下发。
  BACKFILL_FAILED: '处理失败，可稍后重试',
}
/** 网页端渠道沿用 App 的原因码，这些码在网页端列换成网页端的说法。 */
const WEB_REASON_LABELS: Readonly<Record<string, string>> = {
  APP_PLATFORM_UNAVAILABLE: '网页端平台无可用入口',
  SCHEDULED_SLOT_PENDING: '网页端定时采集进行中',
}
function reasonLabel(code: string | null | undefined, channel?: BackfillChannel) {
  const key = code?.trim()
  if (!key) return null
  if (channel === 'web' && Object.hasOwn(WEB_REASON_LABELS, key)) return WEB_REASON_LABELS[key]!
  return Object.hasOwn(BACKFILL_REASON_LABELS, key) ? BACKFILL_REASON_LABELS[key]! : null
}
export function backfillReason(
  result: Pick<ModelBackfillChannelResult, 'reasonCode' | 'message'>,
  channel?: BackfillChannel,
) {
  return reasonLabel(result.reasonCode, channel) ?? result.message?.trim() ?? ''
}

export interface BackfillCell {
  /** 结果标签；渠道不适用时为「—」且不显示为标签。 */
  label: string
  tone: TagTone | null
  /** 补充说明：新排队 / 重新下发 / 正在采集中的组合数与预计积分，或未补采的原因。 */
  detail: string
  /** 平台暂停提示（App 与网页端渠道会有）；为空时不显示。 */
  note: string
  /** 悬停显示的服务端原文说明。 */
  title: string
}
const num = (value: number | string | null | undefined) => {
  const parsed = Number(value ?? 0)
  return Number.isFinite(parsed) ? parsed : 0
}
const credits = (value: number | string, prefix = '预计') =>
  num(value) > 0 ? `${prefix} ${formatNumber(value, 2)} 积分` : ''
const leasedText = (result: ModelBackfillChannelResult) =>
  num(result.leasedCount) > 0 ? `正在采集中 ${formatNumber(result.leasedCount)} 个` : ''
/** 暂停中的 App / 网页端平台：任务照常下发，平台恢复后才会被领取。 */
export function pausedNote(platforms: readonly string[] | null | undefined): string {
  const names = (platforms ?? []).map((code) => resolveModelName(code)).filter(Boolean)
  return names.length ? `平台暂停中：${names.join('、')}，恢复后才会采集` : ''
}

/**
 * 结果表一个渠道单元格的展示。channel 只影响原因码文案（网页端复用 App 的原因码）；
 * 渠道不适用（如品牌没有网页端目标、「网页采集」已关闭）时显示「—」，悬停看服务端说明。
 */
export function backfillCell(
  result: ModelBackfillChannelResult,
  channel?: BackfillChannel,
): BackfillCell {
  const title = result.message?.trim() ?? ''
  const note = pausedNote(result.pausedPlatforms)
  const cell = (label: string, tone: TagTone | null, detail: (string | false)[]): BackfillCell => ({
    label,
    tone,
    detail: detail.filter(Boolean).join(' · '),
    note,
    title,
  })
  switch (result.status) {
    case 'started':
    case 'queued': {
      const pairs = num(result.pairCount)
      const requeued = num(result.requeuedCount)
      const label = result.status === 'started' ? '已发起' : pairs > 0 ? '已排队' : '已重新下发'
      const detail = [
        pairs > 0 &&
          (result.status === 'started'
            ? `${formatNumber(pairs)} 个组合`
            : `新排队 ${formatNumber(pairs)} 个组合`),
        requeued > 0 && `重新下发 ${formatNumber(requeued)} 个`,
        leasedText(result),
        credits(result.estimatedCredits),
        // 同一个幂等键的重试：服务端返回的是这次点击已经下发的结果，没有再次下发。
        result.replayed && '重试返回，未重复下发',
      ]
      return cell(label, result.replayed ? 'neutral' : 'good', detail)
    }
    case 'nothingToBackfill':
      return cell('无需补采', 'neutral', [leasedText(result) || backfillReason(result, channel)])
    case 'skipped': {
      if (result.reasonCode === 'BACKFILL_FAILED')
        return cell('处理失败', 'bad', [backfillReason(result, channel)])
      if (result.reasonCode === 'CREDIT_INSUFFICIENT')
        return cell('积分不足', 'warn', [credits(result.estimatedCredits, '预计需'), '未补采'])
      return cell('未补采', 'neutral', [backfillReason(result, channel), leasedText(result)])
    }
    default:
      return {
        label: '—',
        tone: null,
        detail: reasonLabel(result.reasonCode, channel) ?? '',
        note: '',
        title,
      }
  }
}

/** 汇总所需的计数；旧服务端没有 appRequeued / leased / webQueued / webRequeued 时按 0。 */
export type BackfillTotals = Pick<
  ModelBackfillToday,
  'brandCount' | 'apiStarted' | 'appQueued' | 'creditInsufficient' | 'skipped' | 'replayed'
> &
  Partial<Pick<ModelBackfillToday, 'appRequeued' | 'leased' | 'webQueued' | 'webRequeued'>>
export type BackfillStatKey = keyof BackfillTotals
export interface BackfillStat {
  key: BackfillStatKey
  label: string
  /** 计数口径：品牌、渠道或「提问 × 平台」组合；检查品牌数不带口径。 */
  unit: string
  value: string
  tone?: TagTone
}
/**
 * 结果汇总。brandCount 与各渠道计数按「品牌 × 渠道」统计（渠道不适用的不计），
 * 重新下发与正在采集中按组合统计；正在采集中、积分不足、其他跳过、重试返回是 API、App、网页端三个渠道的合计，
 * 新排队与重新下发按渠道分列。重试返回只在大于 0 时显示。
 */
export function backfillSummary(view: BackfillTotals): BackfillStat[] {
  const stat = (key: BackfillStatKey, label: string, unit: string, tone?: TagTone) => {
    const value = num(view[key])
    return { key, label, unit, value: formatNumber(value), ...(tone && value > 0 ? { tone } : {}) }
  }
  const stats: BackfillStat[] = [
    stat('brandCount', '检查品牌', ''),
    stat('apiStarted', 'API 已发起', '品牌', 'good'),
    stat('appQueued', 'App 新排队', '品牌', 'good'),
    stat('appRequeued', 'App 重新下发', '组合', 'good'),
    stat('webQueued', '网页新排队', '品牌', 'good'),
    stat('webRequeued', '网页重新下发', '组合', 'good'),
    stat('leased', '正在采集中', '组合'),
    stat('creditInsufficient', '积分不足', '渠道', 'warn'),
    stat('skipped', '其他跳过', '渠道'),
  ]
  if (num(view.replayed) > 0) stats.push(stat('replayed', '重试返回', '渠道'))
  return stats
}

/** 超时、网络失败或 5xx：服务端可能已经处理，「重试」沿用同一个幂等键，不会重复下发。 */
export function isUnknownOutcome(failure: unknown): boolean {
  return failure instanceof ApiError && (failure.status === 0 || failure.status >= 500)
}

// ---------- 全局补采（POST /admin/monitoring/backfill-today，任务监控页） ----------

/** 全局补采前的确认说明。 */
export const GLOBAL_BACKFILL_DESCRIPTION = [
  '检查全部品牌的全部启用平台（API、App 与网页渠道），当前周期还没有采到结果的「提问 × 平台」组合都会重新下发：排队中、等待重试、失败或未生成的都会补。',
  '设备正在采集的组合跳过；平台暂停时照常排队，恢复后才会采集。网页端只把从未发出的任务原地重新下发，可能已发出但未采到的组合新建任务再问一次。',
  '积分不足、监控暂停、团队冻结、套餐不含的模型等业务限制照常生效。补采按每日监控口径扣品牌积分，采到才扣。',
  '不限次数，每次只补当时还缺的；品牌较多时需要几分钟。',
].join('\n')
/** 结果弹窗的计数口径说明。 */
export const GLOBAL_BACKFILL_RESULT_DESCRIPTION =
  '「API 已发起」「App 新排队」「网页新排队」按品牌、「积分不足」「其他跳过」按「品牌 × 渠道」统计，「App 重新下发」「网页重新下发」「正在采集中」按「提问 × 平台」组合统计；渠道不适用的不计。不含内部系统团队。'

const GLOBAL_BACKFILL_ERRORS: Readonly<Record<string, string>> = {
  ADMIN_REQUIRED: '当前账号没有系统管理员权限。',
  AUTHENTICATION_REQUIRED: '登录已过期，请重新登录。',
  IDEMPOTENCY_KEY_REQUIRED: '补采请求标识缺失，请关闭弹窗后重新补采。',
  INVALID_IDEMPOTENCY_KEY: '补采请求标识无效，请关闭弹窗后重新补采。',
  INVALID_REASON: '操作原因不能超过 500 个字符。',
}
/** 全局补采失败的固定提示；不显示服务端或网关的原文。 */
export function globalBackfillError(failure: unknown): string {
  if (!(failure instanceof ApiError)) return '请求失败，请重试。'
  const known = GLOBAL_BACKFILL_ERRORS[failure.code]
  if (known) return known
  if (failure.status === 401) return GLOBAL_BACKFILL_ERRORS.AUTHENTICATION_REQUIRED!
  if (failure.status === 403) return GLOBAL_BACKFILL_ERRORS.ADMIN_REQUIRED!
  if (isUnknownOutcome(failure))
    return '补采请求没有返回结果，服务端可能仍在逐个品牌处理。点「重试」沿用同一次请求查看结果，不会重复下发。'
  return '补采请求未被接受，请稍后重试。'
}
