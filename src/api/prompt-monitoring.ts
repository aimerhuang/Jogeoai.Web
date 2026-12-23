import request from '@/utils/request'
import type { Schema } from '@/types'

export const promptMonitoringApi = {
  start: (siteId: string, signal?: AbortSignal) =>
    request.post<Schema<'PromptMonitoringView'>>(`/sites/${siteId}/prompt-monitoring`, undefined, {
      signal,
    }),
  get: (siteId: string, signal?: AbortSignal) =>
    request.get<Schema<'PromptMonitoringView'>>(`/sites/${siteId}/prompt-monitoring`, { signal }),
}
