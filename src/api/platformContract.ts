/**
 * 平台级接口契约（国内平台不再区分采集渠道）：`platformKey` 就是模型代码（engine），每个平台只有一项。
 *
 * 类型都是 OpenAPI 生成类型的别名，本文件只补 `group` 的换算。
 */
import type { Schema } from '@/types'
import type { ModelGroup } from '@/utils/modelGroup'

/** 与生成类型一致：int64 / double 可能以字符串返回，使用前自行 Number()。 */
export type WireNumber = number | string

export type PlatformFrequency = Schema<'MonitoringFrequency'>

/** 后端的平台分组；界面沿用 `ModelGroup`（国外为 international），在接口层换算。 */
export type PlatformGroupWire = Schema<'PlatformGroup'>

/** 接口对象换算分组后的形态。 */
export type WithModelGroup<T extends { group: PlatformGroupWire }> = Omit<T, 'group'> & {
  group: ModelGroup
}

export function toModelGroup(group: PlatformGroupWire): ModelGroup {
  return group === 'global' ? 'international' : 'domestic'
}

/** `platforms[]` 的分组换算；顺序与其他字段不变。 */
export function withModelGroups<T extends { group: PlatformGroupWire }>(
  platforms: readonly T[],
): WithModelGroup<T>[] {
  return platforms.map((platform) => ({ ...platform, group: toModelGroup(platform.group) }))
}

// ---------- 目录与品牌监控配置 ----------

/** 目录中的一个平台；不可用的平台也返回，`unavailableMessage` 只在不可用时有值。 */
export type CollectionPlatformWire = Schema<'CollectionPlatformView'>
/** `GET /collection-targets` */
export type CollectionPlatformCatalogWire = Schema<'CollectionPlatformCatalogView'>
/** 品牌配置中的一个平台：从未保存过的平台 `frequency` 与 `frequencyAnchor` 为空。 */
export type SitePlatformWire = Schema<'SitePlatformView'>
/**
 * `GET /sites/{id}/targets`；保存与恢复跟随的响应相同，另可带立即采集结果
 * （品牌还没开始监控时不返回）。
 */
export type SiteTargetsWire = Schema<'SitePlatformsView'>
export type SitePlatformWrite = Schema<'SitePlatformWrite'>
/**
 * `PUT /sites/{id}/targets`：整组替换，省略的可用平台会停用；
 * 已启用但暂不可用的平台只有 `enabled: false` 才停用。
 */
export type SiteTargetsWrite = Schema<'SitePlatformsWrite'>
export type ReasonCount = Schema<'ExcludedPromptReason'>
/** 不采集国内平台的提问（提问规则或人工排除），每条提问只计一次。 */
export type ExcludedPrompts = Schema<'ExcludedPromptsView'>
export type TargetsEstimateRequest = Schema<'PlatformsEstimateRequest'>
/** `expectedUncollected`：产能不足时预计采不到的条数；未采到的不扣积分。 */
export type PlatformEstimateWire = Schema<'PlatformEstimateView'>
/** `POST /sites/{id}/targets/estimate`：合计含国内与国外；不可用的平台不计入。 */
export type TargetsEstimateWire = Schema<'PlatformsEstimateView'>
/**
 * 立即采集结果。新增提问、给提问加平台时只统计本次的提问，各数合计国内与国外；开启监控时是整个品牌；
 * 保存监控配置时只含国内平台（国外平台保存后不立即采集，从下一轮开始）。`skippedForCredits` 在 `started` 时也可能大于 0。
 */
export type InstantCollection = Schema<'InstantCollectionView'>

// ---------- 采集完成度 ----------

export type PlatformCoverageWire = Schema<'CollectionCoveragePlatformView'>
/** `GET /sites/{id}/collection-coverage`；`estimatedBackfillCredits` 对只读角色为空。 */
export type CollectionCoverageWire = Schema<'CollectionCoverageView'>

// ---------- 计划 ----------

/** 采集计划（国内与主计划的合并视图）。 */
export type CollectionSchedule = Schema<'PlatformScheduleView'>
export type VisibilityRunSummary = Schema<'VisibilityRunSummary'>
/** `GET | POST /sites/{id}/prompt-monitoring` */
export type PromptMonitoring = Schema<'PromptMonitoringView'>

// ---------- 团队 ----------

export type TeamPlatform = Schema<'TeamBrandTarget'>
/** 团队默认与各品牌的监控配置：只列已启用的平台，`enabled` 恒为 true。 */
export type TeamMonitoringPlatform = Schema<'TeamMonitoringPlatformView'>
export type TeamMonitoringBrand = Schema<'TeamMonitoringBrandView'>
/** `GET | PUT /team/monitoring-config` */
export type TeamMonitoringConfig = Schema<'TeamMonitoringConfigView'>
export type TeamMonitoringConfigWrite = Schema<'TeamMonitoringPlatformsWrite'>
export type TeamMonitoringEstimate = Schema<'TeamMonitoringEstimateView'>
export type TeamBrandRow = Schema<'TeamBrandRow'>
/** `GET /team/summary`；`enabledEngines` 由后端按平台去重。 */
export type TeamSummary = Schema<'TeamSummaryView'>

// ---------- 积分用量 ----------

/** 按「类型 + 平台」分条；`platformKey` 只有提问监控有值，取不到平台时为空。 */
export type CreditUsageItem = Schema<'CreditUsageItem'>
export type CreditUsageLatest = Schema<'CreditUsageLatest'>
export type CreditUsage = Schema<'CreditUsageView'>

// ---------- 提问 ----------

export type DomesticIneligibleReason = Schema<'DomesticIneligibleReason'>
/** 提问能否采集国内平台；可采集时 `reasonCode` 为空。 */
export type DomesticEligibility = Schema<'DomesticPromptEligibility'>
/** `platformKeys` 在 `targetScope = custom` 时有值；空数组表示当前没有可用平台，不等于全部。 */
export type PromptView = Schema<'PromptView'>
export type PromptWrite = Schema<'PromptWrite'>
export type PromptPatch = Schema<'PromptPatch'>
export type PromptImportResult = Schema<'PromptImportResult'>
/** `domesticIneligibleCount`：不能采集国内平台的新提问数（0 到 `newPromptCount`），省略为 0。 */
export type PromptMonitoringEstimateRequest = Schema<'PromptMonitoringEstimateRequest'>
export type PromptMonitoringEstimate = Schema<'PromptMonitoringEstimateView'>

// ---------- 分析与回答记录 ----------

/** 快照对外的筛选条件：不含采集渠道口径。 */
export type AnalyticsFilter = Schema<'PublicAnalyticsFilter'>
export type AnalyticsMeta = Schema<'AnalyticsMeta'>
export type PromptMatrixPlatform = Schema<'PromptMatrixPlatform'>
/** `GET /sites/{id}/analytics/prompt-matrix`：每个平台一列，单元格按 `platformKey` 对应。 */
export type PromptMatrix = Schema<'PromptMatrixView'>
export type ReputationPlatform = Schema<'ReputationPlatformView'>
export type ReputationPlatformWithoutData = Schema<'ReputationPlatformWithoutData'>
/** `GET /sites/{id}/analytics/reputation`：每个平台一项。 */
export type ReputationSummary = Schema<'ReputationSummaryView'>
/**
 * 引用来源概况。`read` 已读到；`absent` 平台没有给引用；`unreadable` 有来源但没读到；
 * `unknown` 国外平台、未声明或没有该证据的历史回答。`displayed` 为空表示平台不显示总数。
 */
export type CitationSummary = Schema<'CitationSummaryView'>
/** 还没有采到回答的检测 `citationSummary` 为空。 */
export type MonitoringRecord = Schema<'MonitoringRecordView'>
export type MonitoringRecordPage = Schema<'MonitoringRecordPage'>
export type MonitoringAnswerDetail = Schema<'MonitoringAnswerDetailView'>
export type MonitoringModel = Schema<'MonitoringModelView'>
/** 提问表现的一行：同一提问的不同版本、不同平台各一行。 */
export type PromptPerformance = Schema<'PromptPerformanceView'>
/** `GET /sites/{id}/analytics/prompts` */
export type PromptPerformancePage = Schema<'AnalyticsPageOfPromptPerformanceView'>

// ---------- 引用与文章监控 ----------

export type CitationDomainMeta = Schema<'CitationDomainMeta'>
export type ArticleDiscovery = Schema<'ArticleDiscoverySummary'>
export type ArticleMonitoringEvidence = Schema<'ArticleMonitoringEvidenceView'>
/** `GET /sites/{id}/article-monitoring/summary`：不再按来源拆分。 */
export type ArticleMonitoringSummary = Schema<'ArticleMonitoringSummaryView'>

// ---------- 文章生成 ----------

/** 文章生成的目标平台；`targetId` 是提交时使用的不透明标识，不要解析其内容，历史快照可能为空。 */
export type ArticleTarget = Schema<'ArticleTargetSummary'>
/** `GET /sites/{id}/article-generation/options`：`targets` 只列品牌已启用的平台。 */
export type ArticleGenerationOptions = Schema<'ArticleGenerationOptionsView'>
/** 文章详情里的生成依据。 */
export type ArticleGenerationBasis = Schema<'ArticleGenerationBasisView'>
