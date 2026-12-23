import type { Schema } from '@/types'
import request from '@/utils/request'

/** 后端 Cloro 连通性测试的等待上限（秒），超时即判定不可用。 */
export const CLORO_TEST_SECONDS = 30

export type AnswerId = 'doubao' | 'deepseek' | 'qwen' | 'glm' | 'kimi' | 'yuanbao'
export type CollectionId = 'cloro' | AnswerId
export type ResearchId = 'openai-compatible' | 'deepseek-article'
export type AnswerSettings = Schema<'AnswerProviderSettingsView'>
export type CloroSettings = Schema<'CloroSettingsResponse'>
export type ResearchSettings = Schema<'ResearchProviderSettingsView'>
export type CloroKey = Schema<'CloroKeyView'>
export type CloroPool = Schema<'CloroKeyPoolSummary'>
export type CloroModel = Schema<'CloroModel'>
export type KeyCreate = Pick<Schema<'CreateCloroKeyRequest'>, 'accountLabel' | 'apiKey'>
export type AnswerWrite = Schema<'SaveAnswerProviderSettingsRequest'>
// Nullable constructor parameters can be omitted by these controllers. Cloro keys use the pool.
export type CloroWrite = Omit<Schema<'SaveCloroSettingsRequest'>, 'apiKey'>
type ResearchWriteDto = Schema<'SaveResearchProviderSettingsRequest'>
export type ResearchWrite = Omit<ResearchWriteDto, 'credential'> &
  Partial<Pick<ResearchWriteDto, 'credential'>>
/** 文章写作模型（迁移 058）：按优先级依次调用，失败自动改用下一个。 */
export type ArticleModel = Schema<'ArticleModelView'>
/** 新增时 credential 必填；修改时为空表示保留原 Key。 */
export type ArticleModelWrite = Schema<'ArticleModelWrite'>

const cloroPath = '/providers/cloro'
const keysPath = `${cloroPath}/keys`
const researchPath = '/research/providers'
const articleModelsPath = '/admin/article-models'
const articleModelPath = (id: string) => `${articleModelsPath}/${encodeURIComponent(id)}`
const keyPath = (id: string) => `${keysPath}/${encodeURIComponent(id)}`
const answerPath = (id: AnswerId) =>
  `/providers/${id === 'doubao' || id === 'deepseek' ? id : `packy/${id}`}`

export const modelConfigApi = {
  getCloro: (signal?: AbortSignal) =>
    request.get<CloroSettings>(`${cloroPath}/settings`, { signal }),
  saveCloro: (body: CloroWrite, signal?: AbortSignal) =>
    request.put<CloroSettings>(`${cloroPath}/settings`, body, { signal }),
  getAnswer: (id: AnswerId, signal?: AbortSignal) =>
    request.get<AnswerSettings>(`${answerPath(id)}/settings`, { signal }),
  saveAnswer: (id: AnswerId, body: AnswerWrite, signal?: AbortSignal) =>
    request.put<AnswerSettings>(`${answerPath(id)}/settings`, body, { signal }),
  getResearch: (signal?: AbortSignal) => request.get<ResearchSettings[]>(researchPath, { signal }),
  saveResearch: (id: ResearchId, body: ResearchWrite, signal?: AbortSignal) =>
    request.put<void>(`${researchPath}/${id}`, body, { signal }),
  listArticleModels: (signal?: AbortSignal) =>
    request.get<ArticleModel[]>(articleModelsPath, { signal }),
  createArticleModel: (body: ArticleModelWrite, signal?: AbortSignal) =>
    request.post<ArticleModel>(articleModelsPath, body, { signal }),
  updateArticleModel: (id: string, body: ArticleModelWrite, signal?: AbortSignal) =>
    request.put<ArticleModel>(articleModelPath(id), body, { signal }),
  deleteArticleModel: (id: string, signal?: AbortSignal) =>
    request.delete<void>(articleModelPath(id), { signal }),
  getKeys: (signal?: AbortSignal) => request.get<CloroKey[]>(keysPath, { signal }),
  getPool: (signal?: AbortSignal) => request.get<CloroPool>(`${cloroPath}/pool`, { signal }),
  addKey: (body: KeyCreate, signal?: AbortSignal) =>
    request.post<CloroKey>(keysPath, body, { signal }),
  setKeyEnabled: (id: string, enabled: boolean, signal?: AbortSignal) =>
    request.patch<CloroKey>(keyPath(id), { enabled } satisfies Schema<'UpdateCloroKeyRequest'>, {
      signal,
    }),
  archiveKey: (id: string, signal?: AbortSignal) => request.delete<void>(keyPath(id), { signal }),
  refreshKey: (id: string, signal?: AbortSignal) =>
    request.post<CloroKey>(`${keyPath(id)}/refresh-credits`, undefined, { signal }),
  refreshKeys: (signal?: AbortSignal) =>
    // The server refreshes up to 100 accounts serially with a 10-second external deadline each.
    request.post<CloroKey[]>(`${keysPath}/refresh-credits`, undefined, {
      signal,
      timeout: (100 * 10 + 30) * 1000,
    }),
  async test(
    id: CollectionId,
    timeoutSeconds: number | string | null,
    signal?: AbortSignal,
    cloroModel: CloroModel = 'chatgpt',
  ) {
    // The API gives up on a Cloro test after CLORO_TEST_SECONDS (504) and judges it unavailable;
    // wait a few seconds longer so that verdict, not a client timeout, reaches the page.
    const timeout =
      id === 'cloro'
        ? (CLORO_TEST_SECONDS + 10) * 1000
        : Math.min(Number(timeoutSeconds ?? 600) + 30, 660) * 1000
    const prompt = '请用一句话回复，以确认模型连接正常。'
    const started = performance.now()
    const options = { signal, timeout }
    const response =
      id === 'cloro'
        ? await request.post<Schema<'CloroTestResult'>>(
            `${cloroPath}/test`,
            { prompt, model: cloroModel } satisfies Schema<'CloroTestRequest'>,
            options,
          )
        : await request.post<
            Schema<'DoubaoTestResult'> | Schema<'DeepSeekTestResult'> | Schema<'PackyTestResult'>
          >(`${answerPath(id)}/test`, { prompt } satisfies Schema<'PackyTestRequest'>, options)
    const answer = response.textContent.trim()
    return {
      answerPresent:
        answer.length > 0 && (!('answerPresent' in response) || response.answerPresent),
      answerLength: answer.length,
      elapsedMs: Math.round(performance.now() - started),
    }
  },
}
