import request from '@/utils/request'
import type { CursorPage, CursorParams, Schema } from '@/types'

export type Tag = Schema<'TagView'>

export const tagsApi = {
  list: (siteId: string, params: CursorParams = {}, signal?: AbortSignal) =>
    request.get<CursorPage<Tag>>(`/sites/${siteId}/tags`, { params, signal }),
  create: (siteId: string, body: Schema<'TagWrite'>) =>
    request.post<Tag>(`/sites/${siteId}/tags`, body),
  /** 改名或归档（status=archived）；expectedVersion 防并发覆盖。 */
  update: (siteId: string, tagId: string, body: Schema<'TagPatch'>) =>
    request.patch<Tag>(`/sites/${siteId}/tags/${tagId}`, body),
}
