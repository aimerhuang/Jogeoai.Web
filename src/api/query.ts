import request from '@/utils/request'
import type { CursorParams, Schema } from '@/types'
export const promptApi = {
  list: (
    siteId: string,
    params: CursorParams & { search?: string; tagId?: string } = {},
    signal?: AbortSignal,
  ) =>
    request.get<Schema<'CursorPageOfPromptView'>>(`/sites/${siteId}/prompts`, { params, signal }),
  create: (siteId: string, body: Schema<'PromptWrite'>) =>
    request.post<Schema<'PromptView'>>(`/sites/${siteId}/prompts`, body),
  update: (siteId: string, promptId: string, body: Schema<'PromptPatch'>) =>
    request.patch<Schema<'PromptView'>>(`/sites/${siteId}/prompts/${promptId}`, body),
  tags: (siteId: string, params: CursorParams = {}) =>
    request.get<Schema<'CursorPageOfTagView'>>(`/sites/${siteId}/tags`, { params }),
}
