import request from '@/utils/request'
import type { CursorPage, CursorParams, Schema } from '@/types'
import {
  withModelGroups,
  type CollectionCoverageWire,
  type CollectionPlatformCatalogWire,
  type CollectionPlatformWire,
  type CollectionSchedule,
  type PlatformCoverageWire,
  type PlatformEstimateWire,
  type SitePlatformWire,
  type SiteTargetsWire,
  type SiteTargetsWrite,
  type TargetsEstimateRequest,
  type TargetsEstimateWire,
  type WithModelGroup,
} from './platformContract'

export type {
  ExcludedPrompts,
  InstantCollection,
  PlatformFrequency,
  ReasonCount,
  SitePlatformWrite,
  SiteTargetsWrite,
  TargetsEstimateRequest,
} from './platformContract'

// 接口层把后端分组 global 换成界面使用的 international，页面只见 ModelGroup。
export type CollectionPlatform = WithModelGroup<CollectionPlatformWire>
export type SitePlatform = WithModelGroup<SitePlatformWire>
export type SiteTargets = Omit<SiteTargetsWire, 'platforms'> & { platforms: SitePlatform[] }
export type PlatformEstimate = WithModelGroup<PlatformEstimateWire>
export type TargetsEstimate = Omit<TargetsEstimateWire, 'platforms'> & {
  platforms: PlatformEstimate[]
}
export type PlatformCoverage = WithModelGroup<PlatformCoverageWire>
export type CollectionCoverage = Omit<CollectionCoverageWire, 'platforms'> & {
  platforms: PlatformCoverage[]
}

const adapt = <T extends { platforms: Parameters<typeof withModelGroups>[0] }>(view: T) => ({
  ...view,
  platforms: withModelGroups(view.platforms) as WithModelGroup<T['platforms'][number]>[],
})

export const collectionApi = {
  /** 平台目录（每个平台一项，不可用的也返回），顺序即展示顺序。 */
  catalog: async (signal?: AbortSignal): Promise<CollectionPlatform[]> =>
    adapt(await request.get<CollectionPlatformCatalogWire>('/collection-targets', { signal }))
      .platforms,
  targets: async (siteId: string, signal?: AbortSignal): Promise<SiteTargets> =>
    adapt(await request.get<SiteTargetsWire>(`/sites/${siteId}/targets`, { signal })),
  /**
   * 保存监控配置。409 CONFIG_VERSION_CONFLICT 版本冲突、409 CONFIG_FORMAT_CHANGED 页面过旧需刷新、
   * 503 PLATFORM_CONVERSION_PENDING 配置升级中、400 PLATFORM_UNAVAILABLE 新启用了不可用的平台、
   * 400 TARGET_NOT_ALLOWED 未知平台。响应的 instantCollection 只含国内平台。
   */
  updateTargets: async (siteId: string, body: SiteTargetsWrite): Promise<SiteTargets> =>
    adapt(await request.put<SiteTargetsWire>(`/sites/${siteId}/targets`, body)),
  /** 监控目标草稿的每周 / 下一轮检测与积分预估（只计算，不保存）。 */
  estimateTargets: async (
    siteId: string,
    body: TargetsEstimateRequest,
    signal?: AbortSignal,
  ): Promise<TargetsEstimate> =>
    adapt(
      await request.post<TargetsEstimateWire>(`/sites/${siteId}/targets/estimate`, body, {
        signal,
      }),
    ),
  /** 品牌恢复跟随团队默认监控配置（expectedVersion 为品牌目标配置版本，不符 409）。 */
  followTeamDefault: async (
    siteId: string,
    body: Schema<'FollowTeamDefaultRequest'>,
  ): Promise<SiteTargets> =>
    adapt(await request.post<SiteTargetsWire>(`/sites/${siteId}/targets/follow-default`, body)),
  /** 采集预览只支持国外平台；包含国内平台时 400 PLATFORM_MANUAL_RUN_UNSUPPORTED。 */
  preview: (
    siteId: string,
    body: Schema<'CollectionSelection'> & { platformKeys?: string[] | null },
  ) =>
    request.post<Omit<Schema<'CollectionPreviewView'>, 'targets'> & { platformKeys: string[] }>(
      `/sites/${siteId}/collection-previews`,
      body,
    ),
  /** 当前周期的采集完成度，按平台返回（任一渠道采到即算已采集）；只读，所有角色可读。 */
  coverage: async (siteId: string, signal?: AbortSignal): Promise<CollectionCoverage> =>
    adapt(
      await request.get<CollectionCoverageWire>(
        `/sites/${encodeURIComponent(siteId)}/collection-coverage`,
        { signal },
      ),
    ),
  schedules: (siteId: string, params: CursorParams = {}) =>
    request.get<CursorPage<CollectionSchedule>>(`/sites/${siteId}/collection-schedules`, {
      params,
    }),
}
