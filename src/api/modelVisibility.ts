import type { Schema } from '@/types'
import request from '@/utils/request'

export type ModelVisibility = Schema<'ModelVisibilityView'>
export type ModelVisibilityList = Schema<'ModelVisibilityListView'>
export type ModelGroup = Schema<'ModelGroup'>
export type ModelVisibilityUpdate = Schema<'ModelVisibilityUpdateRequest'>
export type ModelBackfillToday = Schema<'ModelBackfillTodayView'>
export type ModelBackfillTodayItem = Schema<'ModelBackfillTodayItem'>
export type ModelBackfillChannelResult = Schema<'ModelBackfillChannelResult'>
export type ModelBackfillChannelStatus = Schema<'ModelBackfillChannelStatus'>
export type ModelBackfillTodayRequest = Schema<'ModelBackfillTodayRequest'>

const basePath = '/admin/model-visibility'
/**
 * 「补采今日」与「全局补采」在服务端逐个品牌同步处理（每个品牌最多等 5 秒品牌锁），品牌多时远超默认 30 秒；
 * 超时后服务端可能仍在执行，用同一个 Idempotency-Key 重试不会重复下发。
 */
export const MODEL_BACKFILL_TIMEOUT_MS = 10 * 60 * 1000

/**
 * 采集模型的全系统可见性（系统管理员）；非管理员 401 / 403（ADMIN_REQUIRED），未迁移 057 时 503
 * MODEL_VISIBILITY_SCHEMA_NOT_MIGRATED。与编辑弹窗中的连接开关相互独立。
 */
export const modelVisibilityApi = {
  list: (signal?: AbortSignal) => request.get<ModelVisibilityList>(basePath, { signal }),
  /** 未知模型 404 MODEL_NOT_FOUND；expectedUpdatedAt 与当前不一致时 409 MODEL_VISIBILITY_CONFLICT。 */
  update: (engine: string, body: ModelVisibilityUpdate, signal?: AbortSignal) =>
    request.put<ModelVisibility>(`${basePath}/${encodeURIComponent(engine)}`, body, { signal }),
  /**
   * 对用到该模型的品牌，补采该模型当前周期还没采到结果的组合（API、App 与网页渠道，只补该模型；文心可能只有网页部分）；2026-12-17 起不限次数。
   * idempotencyKey 每次点击生成一个（8–191 个字符），超时 / 网络失败后的重试沿用同一个键，服务端返回已下发的结果。
   * 模型当前停用 400 MODEL_DISABLED；原因超长 400 INVALID_REASON；键长度不符 400 INVALID_IDEMPOTENCY_KEY；
   * 未知模型 404 MODEL_NOT_FOUND。请求体可省略，这里总是发送 JSON 对象，避免空请求体没有 Content-Type。
   */
  backfillToday: (
    engine: string,
    idempotencyKey: string,
    body?: ModelBackfillTodayRequest,
    signal?: AbortSignal,
  ) =>
    request.post<ModelBackfillToday>(
      `${basePath}/${encodeURIComponent(engine)}/backfill-today`,
      body ?? {},
      {
        signal,
        timeout: MODEL_BACKFILL_TIMEOUT_MS,
        headers: { 'Idempotency-Key': idempotencyKey },
      },
    ),
}
