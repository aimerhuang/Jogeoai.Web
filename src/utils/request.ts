import axios, { AxiosHeaders } from 'axios'
import type { AxiosInstance, AxiosRequestConfig } from 'axios'

export class ApiError extends Error {
  readonly status: number
  readonly code: string
  readonly fields: Record<string, string[]>
  /** 业务错误体 `error.details`（如 PLAN_LIMIT_EXCEEDED 的上限信息）；没有时为空对象。 */
  readonly details: Record<string, unknown>
  /** 响应头 `Retry-After` 换算成的等待秒数（如 429 RATE_LIMITED）；没有或无法解析时为 null。 */
  readonly retryAfterSeconds: number | null
  constructor(
    message: string,
    status: number,
    code: string,
    fields: Record<string, string[]> = {},
    details: Record<string, unknown> = {},
    retryAfterSeconds: number | null = null,
  ) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.code = code
    this.fields = fields
    this.details = details
    this.retryAfterSeconds = retryAfterSeconds
  }
}
/** 解析 `Retry-After`：非负整数秒或 HTTP 日期（换算为距 now 的秒数，向上取整、不小于 0）；其他值返回 null。 */
export function parseRetryAfter(value: unknown, now: number = Date.now()): number | null {
  if (typeof value === 'number')
    return Number.isFinite(value) && value >= 0 ? Math.ceil(value) : null
  if (typeof value !== 'string') return null
  const text = value.trim()
  if (/^\d+$/.test(text)) return Number(text)
  // HTTP 日期总带星期与月份的英文缩写；不含字母的值（如 -5）不交给 Date.parse，它会把这类数字当成年份。
  const at = /[a-z]/i.test(text) ? Date.parse(text) : NaN
  return Number.isNaN(at) ? null : Math.max(0, Math.ceil((at - now) / 1000))
}
export interface RequestOptions extends AxiosRequestConfig {
  skipTenant?: boolean
  handleUnauthorized?: boolean
}
/** 冻结团队的成员调用租户侧写接口时的错误码（403）。 */
export const TENANT_FROZEN_CODE = 'TENANT_FROZEN'
/** 后端对 TENANT_FROZEN 返回的固定文案；响应体没有文案时由前端补上同一句。 */
export const TENANT_FROZEN_MESSAGE = '团队已被冻结，暂时无法进行修改，请联系客服'
/** 系统管理员只读视角的请求头：值为目标租户；带它时不发 X-Tenant-Id。 */
export const ADMIN_VIEW_TENANT_HEADER = 'X-Admin-View-Tenant-Id'
/** 只读视角没有有效的视图会话（到期、已结束）：403。 */
export const ADMIN_VIEW_SESSION_REQUIRED_CODE = 'ADMIN_VIEW_SESSION_REQUIRED'
/** 只读视角下的写请求：403。 */
export const ADMIN_VIEW_READ_ONLY_CODE = 'ADMIN_VIEW_READ_ONLY'
/** 接口不在只读视角的放行清单内：403。 */
export const ADMIN_VIEW_NOT_AVAILABLE_CODE = 'ADMIN_VIEW_NOT_AVAILABLE'
/** 三个只读码的固定文案：所有页面一致，不采用响应体里的文案。页面不得为这三个码另写分支、提示或禁用逻辑。 */
export const ADMIN_VIEW_MESSAGES: Readonly<Record<string, string>> = {
  [ADMIN_VIEW_SESSION_REQUIRED_CODE]: '只读视角已到期，请续期后继续。',
  [ADMIN_VIEW_READ_ONLY_CODE]: '当前是只读管理员视角，不能进行修改。',
  [ADMIN_VIEW_NOT_AVAILABLE_CODE]: '只读管理员视角暂不提供这项内容。',
}
/** 带只读头的请求收到这些「状态码 + 错误码」时，只读视角已无法继续（续期也不会成功），只能退出。 */
const ADMIN_VIEW_UNAVAILABLE: ReadonlyArray<readonly [number, string]> = [
  [403, 'ADMIN_REQUIRED'],
  [404, 'TENANT_NOT_FOUND'],
  [503, 'ADMIN_VIEW_SCHEMA_NOT_MIGRATED'],
]
interface ApiContext {
  tenantId: () => string
  key: () => string
  /** 收到 401 时调用；附带失败的接口，便于在会话仍有效时定位误报 401 的接口。 */
  unauthorized: (failure: ApiError, request: { method: string; url: string }) => void
  /** 收到 403 TENANT_FROZEN 时调用，参数是发出这次请求时所在的团队；只用来点亮冻结提示，错误照常抛给调用方。 */
  tenantFrozen?: (tenantId: string) => void
  /** 只读视角的目标租户；非空时发 X-Admin-View-Tenant-Id，不发 X-Tenant-Id。 */
  adminViewTenantId?: () => string
  /** 带只读头的请求返回 403 ADMIN_VIEW_SESSION_REQUIRED（且上下文没变）。参数是发出时的目标租户。 */
  adminViewSessionRequired?: (tenantId: string) => void
  /** 带只读头的请求返回 403 ADMIN_REQUIRED、404 TENANT_NOT_FOUND 或 503 ADMIN_VIEW_SCHEMA_NOT_MIGRATED。 */
  adminViewUnavailable?: (tenantId: string, code: string) => void
}
const context: ApiContext = { tenantId: () => '', key: () => '', unauthorized: () => {} }
export function configureApiContext(value: ApiContext) {
  Object.assign(context, value)
}
function record(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' ? (value as Record<string, unknown>) : {}
}
export function normalizeApiError(error: unknown): ApiError {
  if (error instanceof ApiError) return error
  if (!axios.isAxiosError(error)) return new ApiError('操作失败，请重试。', 0, 'UNKNOWN_ERROR')
  const status = error.response?.status ?? 0
  const body = record(error.response?.data)
  const business = record(body.error)
  const fields: Record<string, string[]> = {}
  for (const [key, value] of Object.entries(record(body.errors))) {
    if (Array.isArray(value))
      fields[key] = value.filter((item): item is string => typeof item === 'string')
  }
  const fallback =
    status === 401
      ? '登录已过期，请重新登录。'
      : status === 403
        ? '当前账号没有访问权限。'
        : status === 409
          ? '数据已更新，请刷新后重试。'
          : status === 429
            ? '请求过于频繁，请稍后重试。'
            : status >= 500
              ? '服务暂时不可用，请稍后重试。'
              : error.code === 'ECONNABORTED'
                ? '请求超时，请稍后重试。'
                : !status
                  ? '无法连接当前站点的 API，请确认前端服务与后端 API 均在运行后重试。'
                  : '请求失败，请重试。'
  const message =
    [business.message, Object.values(fields).flat().join('；'), body.detail, body.title].find(
      (value): value is string => typeof value === 'string' && value.length > 0,
    ) ?? (business.code === TENANT_FROZEN_CODE ? TENANT_FROZEN_MESSAGE : fallback)
  // 响应头可能是 AxiosHeaders 实例或普通对象（测试替身）；统一转成 AxiosHeaders 后按名称大小写不敏感地读取。
  const headers = error.response?.headers as AxiosHeaders | Record<string, string> | undefined
  return new ApiError(
    message,
    status,
    typeof business.code === 'string' ? business.code : `HTTP_${status}`,
    fields,
    record(business.details),
    headers ? parseRetryAfter(AxiosHeaders.from(headers).get('retry-after')) : null,
  )
}
/** 三个只读码换成前端固定文案，其余原样返回。 */
function adminViewFailure(failure: ApiError): ApiError {
  const message = ADMIN_VIEW_MESSAGES[failure.code]
  if (!message || failure.status !== 403 || failure.message === message) return failure
  return new ApiError(
    message,
    failure.status,
    failure.code,
    failure.fields,
    failure.details,
    failure.retryAfterSeconds,
  )
}
/**
 * responseType 为 blob 的请求（如回答长截图）失败时，axios 把错误体也交成 Blob；JSON 错误体先读成对象，
 * 这样业务码、只读视角码与冻结码照常识别。读不出或不是 JSON 时保持原样，按状态码给通用文案。
 */
async function decodeBlobErrorBody(error: unknown): Promise<void> {
  if (!axios.isAxiosError(error) || !error.response) return
  const data: unknown = error.response.data
  if (typeof Blob === 'undefined' || !(data instanceof Blob) || !/json/i.test(data.type)) return
  try {
    error.response.data = JSON.parse(await data.text())
  } catch {
    // 不是合法 JSON：保持原样。
  }
}
export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : '操作失败，请重试。'
}
// 保持 Axios 自己的响应类型不变，在此解包响应；后端没有 data 外壳。
export function createApiClient(transport: AxiosInstance, current: ApiContext = context) {
  async function execute<T>(options: RequestOptions): Promise<T> {
    const { skipTenant, handleUnauthorized = true, ...config } = options
    const key = current.key()
    const tenantId = current.tenantId()
    // 发出时的上下文：只读视角与自己的团队各管一个头，二选一；skipTenant 时两个都不发。
    const adminViewTenantId = current.adminViewTenantId?.() ?? ''
    const viewTenantId = skipTenant ? '' : adminViewTenantId
    try {
      const response = await transport.request<T>({
        ...config,
        headers: {
          ...(viewTenantId ? { [ADMIN_VIEW_TENANT_HEADER]: viewTenantId } : {}),
          ...(!skipTenant && !adminViewTenantId && tenantId ? { 'X-Tenant-Id': tenantId } : {}),
          ...config.headers,
        },
      })
      return response.data
    } catch (error) {
      if (axios.isCancel(error)) throw error
      await decodeBlobErrorBody(error)
      const failure = adminViewFailure(normalizeApiError(error))
      if (viewTenantId) {
        if (failure.status === 403 && failure.code === ADMIN_VIEW_SESSION_REQUIRED_CODE) {
          // 续期会让 key 变化：续期前发出的请求迟到的 403 不再弹出对话框。
          if (current.key() === key) current.adminViewSessionRequired?.(viewTenantId)
        } else if (
          ADMIN_VIEW_UNAVAILABLE.some(
            ([status, code]) => failure.status === status && failure.code === code,
          )
        )
          current.adminViewUnavailable?.(viewTenantId, failure.code)
      }
      // 旧租户/旧会话的迟到响应不能清空当前会话。
      if (failure.status === 401 && handleUnauthorized && current.key() === key)
        current.unauthorized(failure, {
          method: (config.method ?? 'GET').toUpperCase(),
          url: config.url ?? '',
        })
      // 团队已冻结：通知会话层点亮提示。用的是发出请求时的团队，请求途中切了团队也不会标错；不弹提示、不吞错误。
      // 只读视角下不调用：冻结提示来自视图会话响应，不能去改管理员自己的成员关系。
      if (
        failure.status === 403 &&
        failure.code === TENANT_FROZEN_CODE &&
        tenantId &&
        !adminViewTenantId
      )
        current.tenantFrozen?.(tenantId)
      throw failure
    }
  }
  return {
    get: <T>(url: string, options: RequestOptions = {}) =>
      execute<T>({ ...options, method: 'GET', url }),
    post: <T>(url: string, data?: unknown, options: RequestOptions = {}) =>
      execute<T>({ ...options, method: 'POST', url, data }),
    patch: <T>(url: string, data: unknown, options: RequestOptions = {}) =>
      execute<T>({ ...options, method: 'PATCH', url, data }),
    put: <T>(url: string, data: unknown, options: RequestOptions = {}) =>
      execute<T>({ ...options, method: 'PUT', url, data }),
    delete: <T>(url: string, options: RequestOptions = {}) =>
      execute<T>({ ...options, method: 'DELETE', url }),
  }
}
/** 同源 API 前缀；`<img>` 等非 axios 请求（如站点图标）也用它拼接地址。 */
export const API_BASE_URL: string = import.meta.env.VITE_API_BASE_URL || '/api/v1'

export default createApiClient(
  axios.create({
    baseURL: API_BASE_URL,
    timeout: 30000,
    withCredentials: true,
    paramsSerializer: { indexes: null },
  }),
)
