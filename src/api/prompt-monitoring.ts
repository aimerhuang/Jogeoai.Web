import request from '@/utils/request'
import type { PromptMonitoring } from './platformContract'

export type { PromptMonitoring } from './platformContract'

export const promptMonitoringApi = {
  /**
   * 开启每日监控（幂等，已开启时等同读取）。首次开启且已保存的平台都暂不可用时 503 MONITORING_PROVIDER_UNAVAILABLE，
   * 不会改用默认平台；恢复后再次调用即可开启。本次有要立即采集的内容时响应带 `instantCollection`。
   */
  start: (siteId: string, signal?: AbortSignal) =>
    request.post<PromptMonitoring>(`/sites/${siteId}/prompt-monitoring`, undefined, { signal }),
  get: (siteId: string, signal?: AbortSignal) =>
    request.get<PromptMonitoring>(`/sites/${siteId}/prompt-monitoring`, { signal }),
}
