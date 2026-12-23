import type {
  MonitoringRoundTimes,
  MonitoringRoundTimesSaveResult,
  MonitoringRoundTimesSettings,
  MonitoringRoundTimesUpdate,
} from '@/api/monitoringRoundTimes'
import { ApiError, errorMessage } from '@/utils/request'

export const REASON_MAX = 500
export const INVALID_CODE = 'MONITORING_ROUND_TIMES_INVALID'
export const CONFLICT_CODE = 'MONITORING_ROUND_TIMES_CONFLICT'
export const SCHEMA_NOT_MIGRATED = 'MONITORING_ROUND_TIMES_SCHEMA_NOT_MIGRATED'

/** 每天只有一轮监控，只剩一个时刻字段。 */
export type RoundKey = 'mainLocalTime'

export const ROUNDS: ReadonlyArray<{ key: RoundKey; label: string; scope: string }> = [
  {
    key: 'mainLocalTime',
    label: '每日监控时刻',
    scope:
      '每日监控主计划（官方接口与国外大模型）和国内手机 App 计划都在这一时刻开始，同一轮合并判断积分。',
  },
]
export const roundLabel = (key: RoundKey) => ROUNDS.find((round) => round.key === key)!.label

// ---------- 时刻 ----------

const HH_MM = /^([01]\d|2[0-3]):([0-5]\d)$/

/** HH:mm（两位小时、两位分钟，与后端 TryParse 一致）→ 当天分钟数；格式不对返回 null。 */
export function parseLocalTime(value: string | null | undefined): number | null {
  const match = HH_MM.exec(value?.trim() ?? '')
  return match ? Number(match[1]) * 60 + Number(match[2]) : null
}

// ---------- 表单 ----------

export interface RoundTimesForm {
  mainLocalTime: string
  reason: string
}
export type RoundTimesFormErrors = Record<RoundKey | 'reason', string>
export const EMPTY_ERRORS: RoundTimesFormErrors = {
  mainLocalTime: '',
  reason: '',
}

export function formFromSettings(view: MonitoringRoundTimesSettings): RoundTimesForm {
  return {
    mainLocalTime: view.mainLocalTime,
    reason: '',
  }
}

/** 规则说明（页面与确认框共用）。 */
export function ruleLines(): string[] {
  return [
    '整分钟（HH:mm，24 小时制），按各品牌自己的时区执行。',
    '每天只有这一轮监控；1天1次 / 3天1次 / 1周1次 的目标都在这一时刻到期。',
  ]
}

/** 本地预检（与后端 MonitoringRoundTimes.Validate 一致：只校验 HH:mm 整分钟）；原因最多 500 字符。 */
export function validateForm(form: RoundTimesForm): RoundTimesFormErrors {
  const errors = { ...EMPTY_ERRORS }
  if (parseLocalTime(form.mainLocalTime) === null)
    errors.mainLocalTime = `请按 HH:mm 填写${roundLabel('mainLocalTime')}（例如 12:01）。`
  if (form.reason.trim().length > REASON_MAX) errors.reason = `原因最多 ${REASON_MAX} 个字符。`
  return errors
}
export const hasErrors = (errors: RoundTimesFormErrors) => Object.values(errors).some(Boolean)

/** 表单 → PUT 请求体：时刻去掉首尾空白；带上读取时的 updatedAt（为空时省略，后端不检查）；原因可选，空白不发送。 */
export function buildUpdateRequest(
  form: RoundTimesForm,
  view: MonitoringRoundTimesSettings,
): MonitoringRoundTimesUpdate {
  const body: MonitoringRoundTimesUpdate = {
    mainLocalTime: form.mainLocalTime.trim(),
  }
  if (view.updatedAt) body.expectedUpdatedAt = view.updatedAt
  const reason = form.reason.trim()
  if (reason) body.reason = reason
  return body
}

/** 相对保存值改了哪些时刻；只改原因不算修改。 */
export function changedRounds(
  form: RoundTimesForm,
  view: MonitoringRoundTimesSettings | null,
): Array<{ key: RoundKey; label: string; from: string; to: string }> {
  if (!view) return []
  return ROUNDS.filter((round) => form[round.key].trim() !== view[round.key]).map((round) => ({
    key: round.key,
    label: round.label,
    from: view[round.key],
    to: form[round.key].trim(),
  }))
}
export const isDirty = (form: RoundTimesForm, view: MonitoringRoundTimesSettings | null) =>
  changedRounds(form, view).length > 0

/** 表单是否等于默认值。 */
export function isDefault(times: MonitoringRoundTimes, defaults: MonitoringRoundTimes): boolean {
  return ROUNDS.every((round) => times[round.key].trim() === defaults[round.key])
}

/** 确认框里的影响说明（只有一个时刻，改了就同时影响官方接口与国内手机 App）。 */
export function impactLines(): string[] {
  return [
    '作用于所有团队、所有品牌的每日监控主计划与国内手机 App 计划（含已暂停的），按各品牌自己的时区执行；免费体检、公开品牌榜与自建计划不受影响。',
    '已有品牌从下一个时隙起按新时刻执行：今天还没执行的今天按新时刻执行（新时刻已过则立即补这一次），今天已执行的从明天开始。',
    '国内手机 App 在途周期的截止时间会同步移到新时刻（改早不会丢掉一轮）。',
    '保存写入审计日志；其他服务实例最多 30 秒后在展示上看到新时刻。',
  ]
}

/** 保存成功提示：对齐的计划数与调整的任务数。 */
export function saveSuccessMessage(result: MonitoringRoundTimesSaveResult): string {
  const plans = Number(result.alignedPlanCount) || 0
  const tasks = Number(result.adjustedTaskCount) || 0
  return `已保存：对齐了 ${plans} 个系统监控计划，${tasks} 个国内手机 App 任务的截止时间移到了新时刻。`
}

/** 两次读取的设置是否相同（时刻与最后修改时间都相同）。 */
export function sameSettings(
  a: MonitoringRoundTimesSettings | null,
  b: MonitoringRoundTimesSettings | null,
): boolean {
  if (!a || !b) return false
  return a.updatedAt === b.updatedAt && ROUNDS.every((round) => a[round.key] === b[round.key])
}

// ---------- 错误 ----------

export const NOT_MIGRATED_MESSAGE =
  '数据库未迁移 087，暂时不能查看或修改每日监控时刻；采集按默认时刻 12:01 运行。'
export const CONFLICT_REFRESHED_MESSAGE = '设置已被他人修改，已刷新。请核对后重新修改。'
export const CONFLICT_RETRY_MESSAGE = '保存时与正在执行的采集计划冲突，没有做任何修改，请稍后重试。'

export type SaveFailure =
  | { kind: 'field'; field: keyof RoundTimesFormErrors; message: string }
  | { kind: 'invalid'; message: string }
  | { kind: 'conflict' }
  | { kind: 'notMigrated'; message: string }
  | { kind: 'alert'; message: string }

/** 读取 / 保存失败归类：400 格式错误显示后端说明，原因超长落到原因字段；409 重新读取；503 视为未迁移 087。 */
export function describeSaveFailure(failure: unknown): SaveFailure {
  if (failure instanceof ApiError) {
    if (failure.code === INVALID_CODE) return { kind: 'invalid', message: failure.message }
    if (failure.code === 'INVALID_REASON')
      return { kind: 'field', field: 'reason', message: failure.message }
    if (failure.code === CONFLICT_CODE || failure.status === 409) return { kind: 'conflict' }
    if (failure.code === SCHEMA_NOT_MIGRATED || failure.status === 503)
      return { kind: 'notMigrated', message: NOT_MIGRATED_MESSAGE }
  }
  return { kind: 'alert', message: errorMessage(failure) }
}
