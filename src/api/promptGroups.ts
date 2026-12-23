import request from '@/utils/request'
import type { CursorParams, Schema } from '@/types'
import type { PromptViewWithGroup } from './prompts'

/** Prompt grouping endpoints use a dedicated contract while generated OpenAPI catches up. */
export type PromptGroup = Schema<'PromptGroupView'>
export type PromptGroupCounts = Schema<'PromptGroupCounts'>
export type PromptGroupsPage = Schema<'PromptGroupPage'>

export interface PromptGroupListParams extends CursorParams {
  search?: string
  tagId?: string
}

export type PromptGroupWrite = Schema<'PromptGroupWrite'>
export type PromptGroupPatch = Schema<'PromptGroupPatch'>

export const promptGroupsApi = {
  list: (siteId: string, params?: PromptGroupListParams, signal?: AbortSignal) =>
    request.get<PromptGroupsPage>(`/sites/${siteId}/prompt-groups`, { params, signal }),

  create: (siteId: string, data: PromptGroupWrite, signal?: AbortSignal) =>
    request.post<PromptGroup>(`/sites/${siteId}/prompt-groups`, data, { signal }),

  update: (siteId: string, groupId: string, data: PromptGroupPatch, signal?: AbortSignal) =>
    request.patch<PromptGroup>(`/sites/${siteId}/prompt-groups/${groupId}`, data, { signal }),

  listPrompts: (
    siteId: string,
    groupId: string | null,
    params?: Omit<PromptGroupListParams, 'cursor'> & { cursor?: string },
    signal?: AbortSignal,
  ) =>
    request.get<{ items: PromptViewWithGroup[]; nextCursor: string | null }>(
      `/sites/${siteId}/prompts`,
      {
        params: { ...params, ...(groupId ? { groupId } : { ungrouped: true }) },
        signal,
      },
    ),
}
