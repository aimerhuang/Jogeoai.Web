/** team-fixture.mjs 中被 TypeScript 测试导入的导出（夹具本身是无类型的 Node 模块，供冒烟服务与测试共用）。 */
import type { CollectionPlatformWire, PlatformFrequency } from '../src/api/platformContract'
import type { FixtureResponse } from './reputation-fixture.mjs'

/** 团队、品牌、监控配置与积分用量路由；不属于本夹具的路径运行时返回 null。 */
export function handleTeam<T = any>(
  method: string,
  path: string,
  url: URL,
  body: unknown,
): FixtureResponse<T>

export const platformCatalog: CollectionPlatformWire[]
/** 对外目录：不含全系统停用的平台。 */
export const listedPlatforms: CollectionPlatformWire[]
/** 品牌已启用的平台；includeUnavailable = false 时只留当前可采集的。 */
export function monitoringTargets(siteId: string, includeUnavailable?: boolean): string[]
/** 一条提问在该平台每轮的检测次数；未启用或暂不可用的平台为 0。 */
export function platformChecks(siteId: string, platformKey: string): number
/** 存储形态的平台行（含国外平台的设备行）。 */
export function storedTargets(siteId: string): {
  platformKey: string
  enabled: boolean
  frequency: PlatformFrequency
  frequencyAnchor: string | null
  devices: string[]
}[]
