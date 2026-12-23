import type { Schema } from '@/types'
import request from '@/utils/request'

/** 每日监控时刻（HH:mm，按各计划自己的时区解释）。每天只有一轮监控，官方接口与手机 App 共用。 */
export type MonitoringRoundTimes = Schema<'MonitoringRoundTimesPublicView'>
/** 后台读取的设置：当前时刻、最后修改人与时间、默认值。 */
export type MonitoringRoundTimesSettings = Schema<'MonitoringRoundTimesSettingsResponse'>
export type MonitoringRoundTimesSaveResult = Schema<'MonitoringRoundTimesSaveResponse'>
export type MonitoringRoundTimesUpdate = Schema<'MonitoringRoundTimesUpdateRequest'>

/** 默认时刻（后端 MonitoringRoundTimes.Default）：读取失败时用于显示。 */
export const DEFAULT_ROUND_TIMES: Readonly<MonitoringRoundTimes> = Object.freeze({
  mainLocalTime: '12:01',
})

const adminPath = '/admin/system-settings/monitoring-round-times'

/**
 * 每日监控时刻（迁移 087）。
 * - 后台（仅系统管理员）：401 AUTHENTICATION_REQUIRED；403 ADMIN_REQUIRED；503 MONITORING_ROUND_TIMES_SCHEMA_NOT_MIGRATED。
 * - 租户只读：任何已登录会话可读，未迁移时返回默认值，只读视角下可读；值最多缓存 30 秒。
 */
export const monitoringRoundTimesApi = {
  getSettings: (signal?: AbortSignal) =>
    request.get<MonitoringRoundTimesSettings>(adminPath, { signal }),
  /**
   * 保存每日监控时刻；返回保存后的设置与对齐的计划数、调整截止的任务数。值没变时两个计数为 0、不写审计。
   * 400 MONITORING_ROUND_TIMES_INVALID（不是 HH:mm 整分钟）/ INVALID_REASON / INVALID_REQUEST；
   * 409 MONITORING_ROUND_TIMES_CONFLICT（expectedUpdatedAt 过期，或与正在执行的计划冲突、未做任何修改）。
   */
  saveSettings: (body: MonitoringRoundTimesUpdate) =>
    request.put<MonitoringRoundTimesSaveResult>(adminPath, body),
  /** 租户只读：GET /monitoring/round-times。 */
  get: (signal?: AbortSignal) =>
    request.get<MonitoringRoundTimes>('/monitoring/round-times', { signal }),
}
