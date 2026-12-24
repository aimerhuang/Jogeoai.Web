/** answer-records-fixture.mjs 中被 TypeScript 测试导入的导出（夹具本身是无类型的 Node 模块，供冒烟服务与测试共用）。 */
import type { CollectionCoverageWire } from '../src/api/platformContract'
import type { FixtureResponse } from './reputation-fixture.mjs'

/** 夹具全部回答（已规范化、按采集时间倒序）。 */
export function answerRecordList(): readonly unknown[]

/** GET /sites/brand-a/monitoring/records → { status, body }。 */
export function answerRecords<T = unknown>(params: URLSearchParams): FixtureResponse<T>

/** GET /sites/brand-a/monitoring/task-status → { status, body }；options.arrivals 为模拟的新到达回答数（窗口终点不早于当前时间且有排队或执行中的任务时计入已完成）。 */
export function answerTaskStatus<T = unknown>(
  params: URLSearchParams,
  options?: { arrivals?: number },
): FixtureResponse<T>

/** GET /sites/brand-a/monitoring/records/{checkId}?snapshotToken=… → { status, body }。 */
export function answerDetail<T = unknown>(checkId: string, params: URLSearchParams): FixtureResponse<T>

/** GET /sites/brand-a/monitoring/records/{checkId}/screenshot：200 时 body 是 PNG 字节，304 时为 null，其余为 JSON 错误体。 */
export function answerScreenshot(
  checkId: string,
  ifNoneMatch?: string,
): FixtureResponse<unknown> & { headers?: Record<string, string> }

export const ANSWER_SNAPSHOT: string

/** GET /sites/brand-a/collection-coverage 的响应体；scenario 见夹具的 COVERAGE_CASES。 */
export function answerCoverage(scenario?: string): CollectionCoverageWire
