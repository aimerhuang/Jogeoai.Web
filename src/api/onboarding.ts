import request from '@/utils/request'
import type { Schema } from '@/types'
export const onboardingApi = {
  summary: (signal?: AbortSignal) =>
    request.get<Schema<'OnboardingSummaryView'>>('/onboarding', { signal }),
  team: (name: string) => request.put<void>('/onboarding/team', { name }),
  saveDraft: (siteId: string, body: Schema<'OnboardingDraftWrite'>) =>
    request.put<Schema<'OnboardingProgressView'>>(`/onboarding/${siteId}/draft`, body),
  progress: (siteId: string) =>
    request.get<Schema<'OnboardingProgressView'>>(`/onboarding/${siteId}`),
  complete: (siteId: string, body: Schema<'OnboardingCompletionRequest'>) =>
    request.post<Schema<'OnboardingCompletionView'>>(`/onboarding/brands/${siteId}/complete`, body),
  research: (siteId: string, body: Schema<'StartBrandResearchRequest'>, signal?: AbortSignal) =>
    request.post<Schema<'BrandResearchAccepted'>>(`/sites/${siteId}/brand-research`, body, {
      signal,
    }),
  researchStatus: (siteId: string, jobId: string, signal?: AbortSignal) =>
    request.get<Schema<'BrandResearchJobView'>>(`/sites/${siteId}/brand-research/${jobId}`, {
      signal,
    }),
  cancelResearch: (siteId: string, jobId: string) =>
    request.post<void>(`/sites/${siteId}/brand-research/${jobId}/cancel`),
  // 引导快速推荐：一次模型调用同步返回（服务端总预算 28 秒），不读官网、不走研究任务。
  quickPrompts: (
    siteId: string,
    body: Schema<'QuickPromptSuggestionRequest'>,
    signal?: AbortSignal,
  ) =>
    request.post<Schema<'QuickPromptSuggestionView'>>(
      `/sites/${siteId}/prompt-suggestions/quick`,
      body,
      {
        signal,
        timeout: 32000,
      },
    ),
  suggestCompetitors: (
    siteId: string,
    body: Schema<'CompetitorSuggestionRequest'>,
    signal?: AbortSignal,
  ) =>
    request.post<Schema<'CompetitorSuggestionView'>>(
      `/sites/${siteId}/competitor-suggestions`,
      body,
      {
        signal,
        timeout: 32000,
      },
    ),
}
