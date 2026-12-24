import type { Schema } from '@/types'
import request from '@/utils/request'

// 响应与请求体引用 OpenAPI 生成类型；查询参数在生成类型里只是 string，下面的查询类型是前端收窄。

/** 国内平台的采集渠道：app = 手机 App，web = 网页端。 */
export type RouteChannel = Schema<'PlatformRouteChannel'>
/** 渠道不可用的原因；同时有多个时后端按 entry_disabled、switch_off、paused、no_account 的顺序取第一个。 */
export type RouteUnavailableReason = Schema<'PlatformChannelUnavailableReason'>
/** 系统初始设置没有修改人。 */
export type RouteEditor = Schema<'PlatformRouteEditor'>
/** `accounts` 为已启用的账号数；暂时离线、会自动恢复的也计入。 */
export type RouteChannelState = Schema<'PlatformRouteChannelView'>
/** 一个国内平台的主备设置与两个渠道此刻的状态；没有备用时 `backupChannel` 为空，`trial` 只作标记。 */
export type PlatformRoute = Schema<'PlatformRouteView'>
/** `switchAfterHours`：主渠道任务生成后多少小时仍未采到就转备用（1–12），全部平台共用。 */
export type PlatformRouteSettings = Schema<'PlatformRouteSettingsView'>
export type PlatformRouteList = Schema<'PlatformRouteListView'>
export type PlatformRouteUpdate = Schema<'PlatformRouteUpdateRequest'>
export type PlatformRouteSettingsUpdate = Schema<'PlatformRouteSettingsUpdateRequest'>

/** 近 `windowDays` 天的指标；比率为 0–1，没有样本时为 null。只供参考，不限制设置。 */
export type RouteChannelMetrics = Schema<'PlatformRouteChannelMetrics'>
/** `capacityBeforeSwitch`：切换时刻前主渠道约可完成的任务数。 */
export type PlatformRouteMetrics = Schema<'PlatformRoutePlatformMetrics'>
export type PlatformRouteMetricsView = Schema<'PlatformRouteMetricsView'>

export type CitationVerdict = Schema<'CitationVerdict'>
/** 引用判定明细的一行：一次采集尝试。`basis` 为 submitted_partial 表示采集端没有上报展示总数。 */
export type CitationCheck = Schema<'CitationCheckItem'>
export type CitationCheckPage = Schema<'CitationCheckPage'>
export interface CitationChecksQuery {
  platformKey: string
  channel?: RouteChannel
  /** 省略时只返回不合格的。 */
  verdict?: CitationVerdict
  /** 省略时为近 7 天；最多 31 天。 */
  from?: string
  to?: string
  cursor?: string
  limit?: number
}

const basePath = '/admin/platform-routes'

/**
 * 国内平台的主备渠道与切换时刻（仅系统管理员）。未执行迁移 093 时 503 PLATFORM_ROUTE_SCHEMA_NOT_MIGRATED。
 * 两个 PUT 都带读取时的版本号，过期时 409 PLATFORM_ROUTE_CONFLICT；修改从下一轮起生效。
 */
export const platformRoutesApi = {
  list: (signal?: AbortSignal) => request.get<PlatformRouteList>(basePath, { signal }),
  /**
   * 400 ROUTE_CHANNEL_SAME / ROUTE_ENTRY_DISABLED / ROUTE_CHANNEL_SWITCH_OFF（只校验改变的渠道），
   * 404 PLATFORM_NOT_FOUND。
   */
  update: (platformKey: string, body: PlatformRouteUpdate, signal?: AbortSignal) =>
    request.put<PlatformRoute>(`${basePath}/${encodeURIComponent(platformKey)}`, body, { signal }),
  /** 超出 1–12 时 400 INVALID_SWITCH_HOURS。 */
  updateSettings: (body: PlatformRouteSettingsUpdate, signal?: AbortSignal) =>
    request.put<PlatformRouteSettings>(`${basePath}/settings`, body, { signal }),
  metrics: (signal?: AbortSignal) =>
    request.get<PlatformRouteMetricsView>(`${basePath}/metrics`, { signal }),
  /** 引用判定明细：按领取时间倒序的游标分页。 */
  citationChecks: (params: CitationChecksQuery, signal?: AbortSignal) =>
    request.get<CitationCheckPage>(`${basePath}/citation-checks`, { params, signal }),
}
