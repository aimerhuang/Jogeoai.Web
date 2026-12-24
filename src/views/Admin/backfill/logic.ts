// 管理员补采的结果展示（模型配置页按模型「补采今日」与任务监控页「全局补采」共用）。
// 两者都按「当前周期没有结果即可补」：还开着的任务原地重新下发，都已结束的重新排队，正在采的跳过；不限次数。
// 每次点击一个 Idempotency-Key，超时 / 网络失败后的重试沿用同一个键。结果每个品牌一组，按平台列明细，不分采集渠道。
import type { BackfillPlatformResult, BackfillResult, BackfillView } from '@/api/modelVisibility'
import type { TagTone } from '@/components/common/tag'
import { formatNumber } from '@/utils/format'
import { resolveModelName } from '@/utils/modelName'
import { ApiError } from '@/utils/request'
import { randomKey } from '@/views/Content/studio/logic'

/** 每次点击一个幂等键（后端要求 8–191 个字符）；同一次点击的重试沿用它。 */
export function newBackfillKey(scope: 'global' | 'model'): string {
  return `admin-${scope}-backfill:${randomKey()}`
}

/** 服务端原因码的中文说明；未知码显示服务端返回的中文说明。 */
export const BACKFILL_REASON_LABELS: Readonly<Record<string, string>> = {
  CREDIT_INSUFFICIENT: '积分不足',
  TENANT_FROZEN: '团队已冻结',
  PLAN_MODEL_NOT_INCLUDED: '不在当前套餐内',
  MONITORING_PAUSED: '监控已暂停',
  MONITORING_NOT_STARTED: '未开启监控',
  SCHEDULED_SLOT_PENDING: '定时采集进行中',
  NOTHING_TO_BACKFILL: '本周期已采到或还没到定时采集时间',
  PLATFORM_UNAVAILABLE: '没有可用的采集渠道',
  // 服务端处理该品牌时发生内部错误、未能确认结果；「重试」沿用同一请求，不会重复下发。
  BACKFILL_FAILED: '处理失败，可稍后重试',
}
function reasonLabel(code: string | null | undefined) {
  const key = code?.trim()
  return key && Object.hasOwn(BACKFILL_REASON_LABELS, key) ? BACKFILL_REASON_LABELS[key]! : null
}
export function backfillReason(result: Pick<BackfillResult, 'reasonCode' | 'message'>) {
  return reasonLabel(result.reasonCode) ?? result.message?.trim() ?? ''
}

const num = (value: number | string | null | undefined) => {
  const parsed = Number(value ?? 0)
  return Number.isFinite(parsed) ? parsed : 0
}

/**
 * 一个平台的明细，如「豆包 3」「豆包 3（正在采集 1）」「Kimi 2（积分不足）」「文心一言（没有可用的采集渠道）」。
 * 前面的数字是已提交的组合数；一个都没提交时，只有一种未提交的情况就直接写那个数。没有可说的平台返回空串。
 */
function platformText(item: BackfillPlatformResult): string {
  const name = resolveModelName(item.platformKey)
  const submitted = num(item.queuedCount) + num(item.requeuedCount)
  const others = [
    { label: '正在采集', value: num(item.leasedCount) },
    { label: '积分不足', value: num(item.skippedForCredits) },
  ].filter((other) => other.value > 0)
  if (!submitted && others.length === 1)
    return `${name} ${formatNumber(others[0]!.value)}（${others[0]!.label}）`
  const notes = others.map((other) => `${other.label} ${formatNumber(other.value)}`).join('、')
  if (submitted) return `${name} ${formatNumber(submitted)}${notes ? `（${notes}）` : ''}`
  if (notes) return `${name}（${notes}）`
  if (!item.reasonCode || item.reasonCode === 'NOTHING_TO_BACKFILL') return ''
  return `${name}（${reasonLabel(item.reasonCode) ?? '未补采'}）`
}

export interface BackfillCell {
  /** 结果标签；没有可补采的平台时为「—」且不显示为标签。 */
  label: string
  tone: TagTone | null
  /** 组合数合计与预计积分，或未补采的原因。 */
  detail: string
  /** 逐平台明细；为空时不显示。 */
  platforms: string
  /** 悬停显示的服务端原文说明。 */
  title: string
}

/** 结果表「结果」一列的展示。 */
export function backfillCell(result: BackfillResult): BackfillCell {
  const queued = num(result.queuedCount)
  const requeued = num(result.requeuedCount)
  const credits = num(result.estimatedCredits)
  const leased = num(result.leasedCount)
  const short = num(result.skippedForCredits)
  const platforms = result.platforms.map(platformText).filter(Boolean).join(' · ')
  const title = result.message?.trim() ?? ''
  const cell = (label: string, tone: TagTone | null, detail: (string | false)[]): BackfillCell => ({
    label,
    tone,
    detail: detail.filter(Boolean).join(' · '),
    platforms,
    title,
  })
  const leasedText = leased > 0 && `正在采集 ${formatNumber(leased)}`
  switch (result.status) {
    case 'queued':
    case 'partial': {
      const partial = result.status === 'partial'
      const label = partial ? '部分已排队' : queued > 0 || !requeued ? '已排队' : '已重新下发'
      return cell(label, result.replayed ? 'neutral' : partial ? 'warn' : 'good', [
        queued > 0 && `新排队 ${formatNumber(queued)}`,
        requeued > 0 && `重新下发 ${formatNumber(requeued)}`,
        leasedText,
        short > 0 && `积分不足 ${formatNumber(short)}`,
        credits > 0 && `预计 ${formatNumber(credits, 2)} 积分`,
        // 被跳过的部分不是积分原因时说明原因；积分不足已有条数。
        partial && !short && backfillReason(result),
        // 同一个幂等键的重试：服务端返回的是这次点击已经下发的结果，没有再次下发。
        result.replayed && '重试返回，未重复下发',
      ])
    }
    case 'nothing_to_backfill':
      return cell('无需补采', 'neutral', [leasedText || backfillReason(result)])
    case 'skipped':
      if (result.reasonCode === 'BACKFILL_FAILED')
        return cell('处理失败', 'bad', [backfillReason(result)])
      if (result.reasonCode === 'CREDIT_INSUFFICIENT')
        return cell('积分不足', 'warn', [
          credits > 0 && `预计需 ${formatNumber(credits, 2)} 积分`,
          '未补采',
        ])
      return cell('未补采', 'neutral', [backfillReason(result), leasedText])
    default:
      return cell('—', null, [reasonLabel(result.reasonCode) ?? ''])
  }
}

export type BackfillStatKey =
  'brands' | 'queued' | 'requeued' | 'leased' | 'creditInsufficient' | 'skipped' | 'replayed'
export interface BackfillStat {
  key: BackfillStatKey
  label: string
  /** 计数口径：品牌或「提问 × 平台」组合；检查品牌数不带口径。 */
  unit: string
  value: string
  tone?: TagTone
}
/**
 * 结果汇总，按逐品牌结果计算。重试返回的品牌没有再次下发，不计入新排队、重新下发与积分不足，只计「重试返回」
 * （大于 0 时才显示）；因积分不足整个跳过的品牌计入「积分不足」的组合数，不再算「其他跳过」。
 */
export function backfillSummary(view: BackfillView): BackfillStat[] {
  const results = view.items.map((item) => item.result)
  const fresh = results.filter((result) => !result.replayed)
  const sum = (key: 'queuedCount' | 'requeuedCount' | 'leasedCount' | 'skippedForCredits') =>
    fresh.reduce((total, result) => total + num(result[key]), 0)
  const stat = (
    key: BackfillStatKey,
    label: string,
    unit: string,
    value: number,
    tone?: TagTone,
  ): BackfillStat => ({
    key,
    label,
    unit,
    value: formatNumber(value),
    ...(tone && value > 0 ? { tone } : {}),
  })
  const skipped = fresh.filter(
    (result) =>
      result.status === 'nothing_to_backfill' ||
      (result.status === 'skipped' && result.reasonCode !== 'CREDIT_INSUFFICIENT'),
  ).length
  const stats = [
    stat('brands', '检查品牌', '', results.length),
    stat('queued', '新排队', '组合', sum('queuedCount'), 'good'),
    stat('requeued', '重新下发', '组合', sum('requeuedCount'), 'good'),
    stat('leased', '正在采集', '组合', sum('leasedCount')),
    stat('creditInsufficient', '积分不足', '组合', sum('skippedForCredits'), 'warn'),
    stat('skipped', '其他跳过', '品牌', skipped),
  ]
  const replayed = results.length - fresh.length
  if (replayed > 0) stats.push(stat('replayed', '重试返回', '品牌', replayed))
  return stats
}

/** 超时、网络失败或 5xx：服务端可能已经处理，「重试」沿用同一个幂等键，不会重复下发。 */
export function isUnknownOutcome(failure: unknown): boolean {
  return failure instanceof ApiError && (failure.status === 0 || failure.status >= 500)
}

// ---------- 说明文案 ----------

const COUNTING = '「其他跳过」按品牌统计，其余按「提问 × 平台」组合统计。'
/** 按模型「补采今日」前的确认说明。 */
export function modelBackfillDescription(name: string) {
  return [
    `检查用到「${name}」的品牌，只补该模型当前周期还没有采到结果的提问：排队中、等待重试的重新下发，失败或未生成的重新排队；正在采集的跳过。`,
    '积分不足、监控暂停、团队冻结、套餐不含该模型等限制照常生效。补采按每日监控口径扣品牌积分，采到才扣。不限次数，每次只补当时还缺的。',
  ].join('\n')
}
export const MODEL_BACKFILL_RESULT_DESCRIPTION = `只补该模型当前周期还缺的组合。${COUNTING}涉及品牌不含内部系统团队和已删除团队，可能少于列表中启用该模型的品牌数。`

// ---------- 全局补采（POST /admin/monitoring/backfill-today，任务监控页） ----------

/** 全局补采前的确认说明。 */
export const GLOBAL_BACKFILL_DESCRIPTION = [
  '检查全部品牌的全部启用平台，补采当前周期还没有结果的「提问 × 平台」组合：排队中、等待重试的重新下发，失败或未生成的重新排队。',
  '正在采集的组合跳过；没有可用采集渠道的平台不新排队。',
  '积分不足、监控暂停、团队冻结、套餐不含的模型等业务限制照常生效。补采按每日监控口径扣品牌积分，采到才扣。',
  '不限次数，每次只补当时还缺的；品牌较多时需要几分钟。',
].join('\n')
/** 结果弹窗的计数口径说明。 */
export const GLOBAL_BACKFILL_RESULT_DESCRIPTION = `${COUNTING}不含内部系统团队。`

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
