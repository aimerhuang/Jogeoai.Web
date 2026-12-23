/** admin-view-fixture.mjs 中被 TypeScript 测试导入的导出（夹具本身是无类型的 Node 模块，供冒烟服务与测试共用）。 */
import type { FixtureResponse } from './reputation-fixture.mjs'

/** 只读视角请求头（小写，与 Node 的 rawHeaders 比较时用）。 */
export const ADMIN_VIEW_HEADER: string

/** 放行清单：后端带 [AdminViewReadable] 的 GET 路由模板（相对 /api/v1，{x} 为一个路径段）。 */
export const ADMIN_VIEW_ALLOWED_ROUTES: readonly string[]

/** 路径（不带 /api/v1）是否在放行清单内。 */
export function isAdminViewAllowed(path: string): boolean

export interface AdminViewFixtureContext {
  isAdmin: boolean
  userId: string
}

/**
 * 两个视图会话接口与带只读头的请求；返回 null 表示不属于本夹具（没有只读头的请求、放行的只读请求）。
 * path 不带 /api/v1，rawHeaders 为 Node 的 request.rawHeaders。
 */
export type AdminViewFixtureHandler = <T = unknown>(
  method: string,
  path: string,
  rawHeaders: readonly string[],
  body: unknown,
  context: AdminViewFixtureContext,
) => FixtureResponse<T> | null

export interface AdminViewFixtureOptions {
  /** 视图会话时长（秒），默认 3600。 */
  ttlSeconds?: number
  /** 模拟视图会话表未迁移（503 ADMIN_VIEW_SCHEMA_NOT_MIGRATED）。 */
  unmigrated?: boolean
  now?: () => number
  tenant?: (
    tenantId: string,
  ) => { tenantId: string; name: string; status: string; isSystemTenant: boolean } | null
  siteBelongs?: (tenantId: string, siteId: string) => boolean
  audit?: (record: Record<string, unknown>) => void
}

/** 创建一个夹具实例（测试注入时钟、开关和依赖）。 */
export function createAdminViewFixture(options?: AdminViewFixtureOptions): {
  handle: AdminViewFixtureHandler
  sessions: Map<string, Record<string, unknown>>
}

/** 冒烟服务器入口：按环境变量创建的默认实例。 */
export const handleAdminView: AdminViewFixtureHandler
