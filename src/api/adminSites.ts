import request from '@/utils/request'
import type { Schema } from '@/types'

export type AdminSite = Schema<'AdminSiteListItem'>
export type AdminSiteTodayChecks = Schema<'AdminSiteTodayChecksView'>
export interface AdminSitePage {
  items: AdminSite[]
  nextCursor: string | null
}

/** 列表条件；省略的条件不过滤。q 最多 200 字符（品牌名或主域名），limit 1–100（默认 50）。 */
export interface AdminSiteQuery {
  q?: string
  tenantId?: string
  status?: 'active' | 'archived'
  /** true：每日监控开启；false：已暂停或从未建立。 */
  monitoringEnabled?: boolean
  /** 最近 24 小时内是否有检测失败或未采集。 */
  hasFailure24h?: boolean
  cursor?: string
  limit?: number
}

/**
 * 系统管理员的全局品牌目录（只读）。非管理员 401 / 403 ADMIN_REQUIRED。
 * 今日检测数按北京时间自然日统计，不套用模型显示开关和渠道开关。
 */
export const adminSitesApi = {
  list: (params: AdminSiteQuery = {}, signal?: AbortSignal) =>
    request.get<AdminSitePage>('/admin/sites', { params, signal }),
}
