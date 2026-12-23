import type { PlanCode, PlanCodeListParams, PlanCodeStatus } from '@/api/planCodes'
import type { SubscriptionPlan } from '@/api/subscription'

export const MONTHS_MIN = 1
export const MONTHS_MAX = 36
export const QUANTITY_MIN = 1
export const QUANTITY_MAX = 500
export const NOTE_MAX = 200
export const REASON_MAX = 500
export const PAGE_SIZE = 50

export const STATUS_LABELS: Record<PlanCodeStatus, string> = {
  unused: '未使用',
  redeemed: '已使用',
  revoked: '已作废',
  expired: '已过期',
}
export const STATUS_OPTIONS: { value: PlanCodeStatus; label: string }[] = (
  Object.keys(STATUS_LABELS) as PlanCodeStatus[]
).map((value) => ({ value, label: STATUS_LABELS[value] }))

export function statusLabel(status: string): string {
  return (STATUS_LABELS as Record<string, string>)[status] ?? status
}

/** expired 为派生状态；后端已派生，但旧行 unused + 已过截止时间时前端再兜底一次。 */
export function derivedStatus(code: PlanCode, now = Date.now()): PlanCodeStatus {
  if (code.status === 'unused' && code.expiresAt && Date.parse(code.expiresAt) <= now)
    return 'expired'
  return code.status
}

export function canRevoke(code: PlanCode, now = Date.now()): boolean {
  return derivedStatus(code, now) === 'unused'
}

/** 可生成卡密的套餐：目录中启用且非免费体验版。 */
export function batchPlanOptions(plans: SubscriptionPlan[]): SubscriptionPlan[] {
  return plans
    .filter((plan) => plan.enabled && plan.code !== 'free_trial')
    .sort((a, b) => Number(a.sortOrder) - Number(b.sortOrder))
}

export interface BatchForm {
  planCode: string
  months: string
  quantity: string
  /** datetime-local 的值（本地时间），空串表示不限。 */
  expiresAt: string
  note: string
  /** 操作原因：只写入后台审计记录，不显示在卡密列表里（与备注区分）。 */
  reason: string
}
export const EMPTY_BATCH_FORM: BatchForm = {
  planCode: '',
  months: '12',
  quantity: '10',
  expiresAt: '',
  note: '',
  reason: '',
}

export interface BatchValidation {
  errors: Partial<Record<keyof BatchForm, string>>
  body: {
    planCode: string
    months: number
    quantity: number
    expiresAt?: string
    note?: string
    reason?: string
  } | null
}
/** 表单字段可能是字符串或由 type="number" 输入框产出的数字；统一按文本校验。 */
function integerIn(value: string | number, min: number, max: number): number | null {
  const text = String(value ?? '').trim()
  if (!/^\d+$/.test(text)) return null
  const number = Number(text)
  return number >= min && number <= max ? number : null
}
/** 原因：去首尾空白，按字符数（非 UTF-16 长度）最多 500；空串不发送。 */
export function reasonError(input: string | undefined): { value: string; error?: string } {
  const value = (input ?? '').trim()
  return [...value].length > REASON_MAX ? { value, error: `原因最多 ${REASON_MAX} 字` } : { value }
}

/** 表单校验与请求体：expiresAt 转 ISO（本地时间解释），note 去首尾空白后为空则不发送。 */
export function validateBatch(form: BatchForm, now = Date.now()): BatchValidation {
  const errors: BatchValidation['errors'] = {}
  if (!form.planCode) errors.planCode = '请选择套餐'
  const months = integerIn(form.months, MONTHS_MIN, MONTHS_MAX)
  if (months === null) errors.months = `月数须为 ${MONTHS_MIN}–${MONTHS_MAX} 的整数`
  const quantity = integerIn(form.quantity, QUANTITY_MIN, QUANTITY_MAX)
  if (quantity === null) errors.quantity = `数量须为 ${QUANTITY_MIN}–${QUANTITY_MAX} 的整数`
  let expiresAt: string | undefined
  if (form.expiresAt.trim()) {
    const time = Date.parse(form.expiresAt)
    if (Number.isNaN(time)) errors.expiresAt = '有效期格式不正确'
    else if (time <= now) errors.expiresAt = '有效期必须晚于现在'
    else expiresAt = new Date(time).toISOString()
  }
  const note = form.note.trim()
  if ([...note].length > NOTE_MAX) errors.note = `备注最多 ${NOTE_MAX} 字`
  const reason = reasonError(form.reason)
  if (reason.error) errors.reason = reason.error
  if (Object.keys(errors).length || months === null || quantity === null)
    return { errors, body: null }
  return {
    errors,
    body: {
      planCode: form.planCode,
      months,
      quantity,
      ...(expiresAt ? { expiresAt } : {}),
      ...(note ? { note } : {}),
      ...(reason.value ? { reason: reason.value } : {}),
    },
  }
}

/** CSV：首行表头，每行一张卡密；带 BOM 便于 Excel 识别 UTF-8。 */
export function codesCsv(
  codes: string[],
  batch: { batchId: string; planCode: string; months: number | string; expiresAt: string | null },
): string {
  const escape = (value: string) => `"${value.replace(/"/g, '""')}"`
  const rows = codes.map((code) =>
    [code, batch.planCode, String(batch.months), batch.expiresAt ?? '', batch.batchId]
      .map(escape)
      .join(','),
  )
  return `﻿code,planCode,months,expiresAt,batchId\n${rows.join('\n')}\n`
}

export function csvFileName(batchId: string, now = new Date()): string {
  const stamp = now.toISOString().slice(0, 10).replace(/-/g, '')
  return `plan-codes-${stamp}-${batchId.slice(0, 8)}.csv`
}

export interface CodeFilters {
  batchId: string
  status: '' | PlanCodeStatus
  planCode: string
}
export const EMPTY_FILTERS: CodeFilters = { batchId: '', status: '', planCode: '' }

/** 空筛选不发送；batchId 去空白。 */
export function filterParams(filters: CodeFilters): PlanCodeListParams {
  const params: PlanCodeListParams = {}
  const batchId = filters.batchId.trim()
  if (batchId) params.batchId = batchId
  if (filters.status) params.status = filters.status
  if (filters.planCode) params.planCode = filters.planCode
  return params
}

export function filtersKey(filters: CodeFilters): string {
  return JSON.stringify(filterParams(filters))
}

/** 作废后局部更新行。 */
export function replaceCode(items: PlanCode[], updated: PlanCode): PlanCode[] {
  return items.map((item) => (item.codeId === updated.codeId ? updated : item))
}
