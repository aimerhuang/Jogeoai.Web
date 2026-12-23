import type { Schema } from '@/types'
import type { ModelGroup } from '@/utils/modelGroup'
import type { MatrixRow } from '@/views/Team/monitoringMatrix'

/** 候选问题（AI 推荐与核心词拓展共用）。 */
export interface Candidate {
  key: string
  content: string
  groupName: string
  branded: boolean
  note?: string | null
  /** 已在已选清单中。 */
  added?: boolean
}

/** 加入已选清单的候选。 */
export interface CandidatePick {
  content: string
  groupName: string
  branded: boolean
}

/** 核心词拓展结果：5 个行业词 + 5 个品牌口碑问题；不足时 partial=true。 */
export type KeywordSuggestion = Schema<'KeywordSuggestion'>
export type KeywordExpansion = Schema<'KeywordExpansionView'>

/** 平台范围选择项：品牌已启用的「模型 × 回答模式」单元格（站点目标中可参与每日监控的条目，安卓目标除外）。 */
export interface ScopeTarget extends Pick<MatrixRow, 'engine' | 'rowKey' | 'channel'> {
  targetKey: string
  displayName: string
  /** 国内大模型 / 国外大模型（modelGroupOf 判定），平台范围按此分两组列出。 */
  group: ModelGroup
  availability: string
  mode: Schema<'AnswerMode'>
  /** 同一模型两种模式都启用时显示「快速」/「深度」；否则为 null。 */
  modeTag: string | null
}

/** 服务端预估（POST /prompt-monitoring/estimate），口径与每日监控预留一致。 */
export type MonitoringEstimate = Schema<'PromptMonitoringEstimateView'>
