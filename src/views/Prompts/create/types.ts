import type { PromptMonitoringEstimate } from '@/api/prompts'
import type { Schema } from '@/types'
import type { ModelGroup } from '@/utils/modelGroup'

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

/** 平台范围选择项：品牌已启用的平台，每个平台一项（含暂不可用的，恢复后自动采集）。 */
export interface ScopeTarget {
  platformKey: string
  displayName: string
  /** 国内大模型 / 国外大模型，平台范围按此分两组列出。 */
  group: ModelGroup
  available: boolean
  creditsPerAnswer: number
  /** 每条提问每轮的检测次数（已含采样数）。 */
  checksPerPrompt: number
}

/** 服务端预估（POST /prompt-monitoring/estimate），口径与每日监控预留一致。 */
export type MonitoringEstimate = PromptMonitoringEstimate
