import request from '@/utils/request'
import type { CursorParams, Schema } from '@/types'
export const collectionApi = {
  catalog: (signal?: AbortSignal) =>
    request.get<Schema<'CollectionTargetView'>[]>('/collection-targets', { signal }),
  targets: (siteId: string, signal?: AbortSignal) =>
    request.get<Schema<'SiteTargetsView'>>(`/sites/${siteId}/targets`, { signal }),
  updateTargets: (siteId: string, body: Schema<'SiteTargetsWrite'>) =>
    request.put<Schema<'SiteTargetsView'>>(`/sites/${siteId}/targets`, body),
  /** 监控目标草稿的每周 / 下一轮检测与积分预估（只计算，不保存）。 */
  estimateTargets: (
    siteId: string,
    body: Schema<'MonitoringTargetsEstimateRequest'>,
    signal?: AbortSignal,
  ) =>
    request.post<Schema<'MonitoringTargetsEstimateView'>>(
      `/sites/${siteId}/targets/estimate`,
      body,
      {
        signal,
      },
    ),
  /** 品牌恢复跟随团队默认监控配置（expectedVersion 为品牌目标配置版本，不符 409）。 */
  followTeamDefault: (siteId: string, body: Schema<'FollowTeamDefaultRequest'>) =>
    request.post<Schema<'SiteTargetsView'>>(`/sites/${siteId}/targets/follow-default`, body),
  preview: (siteId: string, body: Schema<'CollectionSelection'>) =>
    request.post<Schema<'CollectionPreviewView'>>(`/sites/${siteId}/collection-previews`, body),
  /** 当前周期的采集完成度（API 渠道按品牌本地今天，含当天每日监控主时隙状态，时刻见后台「系统设置」）；只读，所有角色可读。 */
  coverage: (siteId: string, signal?: AbortSignal) =>
    request.get<Schema<'CollectionCoverageView'>>(
      `/sites/${encodeURIComponent(siteId)}/collection-coverage`,
      { signal },
    ),
  schedules: (siteId: string, params: CursorParams = {}) =>
    request.get<Schema<'CursorPageOfCollectionScheduleView'>>(
      `/sites/${siteId}/collection-schedules`,
      { params },
    ),
}
