import request from '@/utils/request'
import type { CursorPage, CursorParams, Schema } from '@/types'
import type { PromptPatch, PromptView, PromptWrite } from './platformContract'

export const promptApi = {
  list: (
    siteId: string,
    params: CursorParams & { search?: string; tagId?: string } = {},
    signal?: AbortSignal,
  ) => request.get<CursorPage<PromptView>>(`/sites/${siteId}/prompts`, { params, signal }),
  create: (siteId: string, body: PromptWrite) =>
    request.post<PromptView>(`/sites/${siteId}/prompts`, body),
  update: (siteId: string, promptId: string, body: PromptPatch) =>
    request.patch<PromptView>(`/sites/${siteId}/prompts/${promptId}`, body),
  tags: (siteId: string, params: CursorParams = {}) =>
    request.get<Schema<'CursorPageOfTagView'>>(`/sites/${siteId}/tags`, { params }),
}
