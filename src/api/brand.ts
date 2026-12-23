import request from '@/utils/request'
import type { Brand, CursorPage, CursorParams, Schema } from '@/types'

export type Competitor = Schema<'CompetitorView'>

export const brandApi = {
  list: (params: CursorParams = {}, signal?: AbortSignal) =>
    request.get<CursorPage<Brand>>('/sites', { params, signal }),
  get: (siteId: string) => request.get<Brand>(`/sites/${siteId}`),
  create: (body: Schema<'BrandWrite'>, signal?: AbortSignal) =>
    request.post<Brand>('/sites', body, { signal }),
  /** 智能识别仅返回建议，不创建品牌；单次有界长请求不修改全局超时。 */
  recognize: (body: Schema<'BrandRecognitionRequest'>, signal?: AbortSignal) =>
    request.post<Schema<'BrandRecognitionView'>>('/brands/recognize', body, {
      signal,
      timeout: 150000,
    }),
  update: (siteId: string, body: Schema<'BrandPatch'>) =>
    request.patch<Brand>(`/sites/${siteId}`, body),
  competitors: (siteId: string, params: CursorParams = {}) =>
    request.get<Schema<'CursorPageOfCompetitorView'>>(`/sites/${siteId}/competitors`, { params }),
  /** 新增竞品；超出套餐上限返回 409 `PLAN_LIMIT_EXCEEDED`。 */
  createCompetitor: (siteId: string, body: Schema<'CompetitorWrite'>) =>
    request.post<Competitor>(`/sites/${siteId}/competitors`, body),
  /** 修改或停用竞品（`status: 'archived'`）；需携带当前 `expectedVersion`。 */
  updateCompetitor: (siteId: string, competitorId: string, body: Schema<'CompetitorPatch'>) =>
    request.patch<Competitor>(`/sites/${siteId}/competitors/${competitorId}`, body),
}
