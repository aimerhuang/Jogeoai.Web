import request from '@/utils/request'
import type { Schema } from '@/types'

/** 一类系统告警（同类合并成一条，累计次数）。 */
export type SystemAlert = Schema<'SystemAlertView'>
export type SystemAlertPage = Schema<'SystemAlertPage'>
export type SystemAlertSummary = Schema<'SystemAlertSummary'>
export type SystemAlertStatus = 'open' | 'resolved'
export type SystemAlertSeverity = 'error' | 'warning'
export type SystemAlertSource = 'api' | 'analysis'

/** 查询条件；省略的条件不过滤。 */
export interface SystemAlertQuery {
  status?: SystemAlertStatus
  severity?: SystemAlertSeverity
  source?: SystemAlertSource
  cursor?: string
  limit?: number
}

const basePath = '/admin/system-alerts'

/** 系统管理员的系统告警；非管理员 401 / 403，未迁移 095 时 503 SYSTEM_ALERT_SCHEMA_NOT_MIGRATED。 */
export const systemAlertsApi = {
  /** 按最近发生时间倒序，游标翻页（limit 1–100）。 */
  list: (params: SystemAlertQuery = {}, signal?: AbortSignal) =>
    request.get<SystemAlertPage>(basePath, { params, signal }),
  /** 未处理数量，角标用。 */
  summary: (signal?: AbortSignal) =>
    request.get<SystemAlertSummary>(`${basePath}/summary`, { signal }),
  /** 标记已处理（可带说明）或重新打开；返回修改后的告警，状态没变时原样返回。 */
  setStatus: (id: string, status: SystemAlertStatus, note?: string) =>
    request.patch<SystemAlert>(`${basePath}/${encodeURIComponent(id)}`, {
      status,
      note: note || undefined,
    }),
}
