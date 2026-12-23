// 文章创作两步页状态：第 1 步 prepare（只在选中问题、显式刷新、调整配置后稿件变化与 STALE 恢复时请求，
// 因为传 promptId 的 prepare 每次都会写一条素材预览）；提交带 Idempotency-Key，结果未知时用原请求原键重放；
// 第 2 步每 3 秒轮询任务直到终态，成功后读取文章当前版本。页面作用域销毁（切换团队/品牌）时取消全部请求与定时器。
import { computed, onScopeDispose, ref, shallowRef, watch } from 'vue'
import { toast } from 'vue-sonner'
import { contentApi, type ArticleDetail } from '@/api/content'
import { creditsChanged } from '@/composables/creditBalance'
import { ApiError, errorMessage } from '@/utils/request'
import {
  articleTypeNotice as typeNotice,
  articleTypeOfStrategy,
  buildStudioRequest,
  competitorState,
  CONFIRMED_REJECTION_CODES,
  effectiveArticleType,
  errorCode,
  isTerminal,
  knowledgeState,
  randomKey,
  readiness,
  REQUIREMENTS_MAX,
  requirementsCount,
  STUDIO_ERROR_TEXT,
  STUDIO_POLL_MS,
  studioErrorText,
  studioInputKey,
  type ArticleType,
  type StudioAccepted,
  type StudioGeneration,
  type StudioPrepare,
  type StudioQuery,
  type StudioRequest,
  type StudioSelected,
} from './logic'

export interface ArticleStudioApi {
  prepare: (siteId: string, promptId: string | undefined, signal?: AbortSignal) => Promise<StudioPrepare>
  generate: (siteId: string, body: StudioRequest, idempotencyKey: string) => Promise<StudioAccepted>
  generation: (siteId: string, taskId: string, signal?: AbortSignal) => Promise<StudioGeneration>
  article: (siteId: string, articleId: string, signal?: AbortSignal) => Promise<ArticleDetail>
}

const defaultApi: ArticleStudioApi = {
  prepare: (siteId, promptId, signal) => contentApi.studioPrepare(siteId, promptId, signal),
  generate: (siteId, body, key) => contentApi.studioGenerate(siteId, body, key),
  generation: (siteId, taskId, signal) => contentApi.studioGeneration(siteId, taskId, signal),
  article: (siteId, articleId, signal) => contentApi.detail(siteId, articleId, signal),
}

export interface ArticleStudioDeps {
  /** 页面作用域 key（usePageScope().contextKey）；空串表示没有可用品牌，不发请求。 */
  contextKey: () => string
  siteId: () => string
  canWrite: () => boolean
  /** 进入页面时的 URL 参数（已校验 UUID；切换品牌后由调用方清空）。 */
  initial: StudioQuery
  /** 状态变化时同步 URL（router.replace）。 */
  syncQuery?: (query: StudioQuery) => void
  /** 页面不可见时轮询只续期不请求；默认总是可见。 */
  isVisible?: () => boolean
  api?: Partial<ArticleStudioApi>
  uuid?: () => string
  notify?: (message: string) => void
  /** 积分余额可能变了：提交有结果（预占）、任务结束（失败时退回）。 */
  onCreditsChanged?: () => void
  pollMs?: number
  setTimer?: (fn: () => void, ms: number) => unknown
  clearTimer?: (handle: unknown) => void
}

interface UnconfirmedSubmission {
  inputKey: string
  request: StudioRequest
  idempotencyKey: string
}

/** 轮询失败后的退避上限。 */
const POLL_BACKOFF_MAX_MS = 15_000

export function useArticleStudio(deps: ArticleStudioDeps) {
  const api: ArticleStudioApi = { ...defaultApi, ...deps.api }
  const uuid = deps.uuid ?? randomKey
  const notify = deps.notify ?? ((message: string) => void toast(message))
  const onCreditsChanged = deps.onCreditsChanged ?? creditsChanged
  const pollMs = deps.pollMs ?? STUDIO_POLL_MS
  const setTimer = deps.setTimer ?? ((fn: () => void, ms: number) => setTimeout(fn, ms))
  const clearTimer =
    deps.clearTimer ?? ((handle: unknown) => clearTimeout(handle as ReturnType<typeof setTimeout>))

  const boundKey = deps.contextKey()
  let disposed = false
  const alive = () => !disposed && !!boundKey && deps.contextKey() === boundKey

  // ---------- 状态 ----------
  const step = ref<1 | 2>(deps.initial.taskId ? 2 : 1)
  const prepare = shallowRef<StudioPrepare | null>(null)
  const listLoading = ref(false)
  const listError = ref('')

  const promptId = ref(deps.initial.promptId)
  /** 用户明确要重新生成的文章（列表「重新生成」或第 2 步「调整配置」带入）；换问题时清空。 */
  const explicitArticleId = ref(deps.initial.articleId)
  const selected = shallowRef<StudioSelected | null>(null)
  const selectedLoading = ref(false)
  const selectedError = ref('')
  /** 生成后 existingArticle 已变化；回到第 1 步时需要重新 prepare。 */
  let selectedOutdated = false

  /** 用户选过的文章类型（或「调整配置」从文章恢复的）；空表示跟随推荐。换问题时清空。 */
  const wantedType = ref<ArticleType | null>(null)
  /** 用户对竞品开关的意愿；类型要求加入竞品时不改写它，切回后恢复。 */
  const competitorsWish = ref(true)
  const requirements = ref('')

  const taskId = ref(deps.initial.taskId)
  const generation = shallowRef<StudioGeneration | null>(null)
  const generationLoading = ref(false)
  const generationError = ref('')
  const generationMissing = ref(false)
  /** 当前任务使用的文章类型：本页提交的直接记下，其余从文章的生成任务读取（编辑后的版本不带策略）。 */
  let taskType: ArticleType | null = null
  /** 已恢复过配置的任务：再次回到第 1 步时不覆盖用户之后的改动。 */
  let restoredTaskId = ''

  const article = shallowRef<ArticleDetail | null>(null)
  const articleLoading = ref(false)
  const articleError = ref('')

  const submitting = ref(false)
  const submitError = ref('')
  const unconfirmed = shallowRef<UnconfirmedSubmission | null>(null)

  let prepareController: AbortController | undefined
  let pollController: AbortController | undefined
  let articleController: AbortController | undefined
  let pollTimer: unknown
  let pollFailures = 0

  // ---------- 派生 ----------
  const prompts = computed(() => prepare.value?.prompts ?? [])
  const currentPrompt = computed(
    () => prompts.value.find((prompt) => prompt.promptId === promptId.value) ?? null,
  )
  const promptText = computed(
    () =>
      (selected.value?.promptId === promptId.value ? selected.value?.text : undefined) ??
      currentPrompt.value?.text ??
      '',
  )
  const unitPrice = computed(() => prepare.value?.unitPrice ?? 0)
  const availableCredits = computed(() => prepare.value?.availableCredits ?? 0)
  const requirementsMax = computed(() => {
    const max = Number(prepare.value?.requirementsMaxLength)
    return Number.isFinite(max) && max > 0 ? max : REQUIREMENTS_MAX
  })
  const requirementsInfo = computed(() =>
    requirementsCount(requirements.value, requirementsMax.value),
  )
  const knowledge = computed(() => knowledgeState(selected.value?.knowledge))
  const competitors = computed(() => competitorState(selected.value?.competitors))
  const articleTypes = computed(() => selected.value?.articleType ?? null)
  const articleType = computed(() => effectiveArticleType(articleTypes.value, wantedType.value))
  const articleTypeNotice = computed(() => typeNotice(articleTypes.value, wantedType.value))
  const needsCompetitors = (type: ArticleType | null) =>
    !!type &&
    articleTypes.value?.options.find((option) => option.type === type)?.requiresCompetitors === true
  const competitorsLocked = computed(
    () => competitors.value.available && needsCompetitors(articleType.value),
  )
  const includeCompetitors = computed(
    () => competitors.value.available && (competitorsLocked.value || competitorsWish.value),
  )
  const existingArticle = computed(() => selected.value?.existingArticle ?? null)
  const targetArticleId = computed(
    () => explicitArticleId.value || existingArticle.value?.articleId || '',
  )
  const existingInProgress = computed(() => {
    const status = existingArticle.value?.latestTaskStatus
    return (
      !!existingArticle.value &&
      existingArticle.value.articleId === targetArticleId.value &&
      (status === 'pending' || status === 'running')
    )
  })
  const input = computed(() => ({
    promptId: promptId.value,
    includeCompetitors: includeCompetitors.value,
    requirements: requirements.value,
    articleId: targetArticleId.value,
    articleType: articleType.value,
  }))
  const inputKey = computed(() => studioInputKey(input.value))
  const replayable = computed(() =>
    unconfirmed.value?.inputKey === inputKey.value ? unconfirmed.value : null,
  )
  const status = computed(() =>
    readiness({
      hasPrompt: !!promptId.value,
      preparing: selectedLoading.value || (!selected.value && listLoading.value),
      prepareError: selectedError.value,
      canWrite: deps.canWrite(),
      providerConfigured: prepare.value?.providerConfigured === true,
      unitPrice: unitPrice.value,
      availableCredits: availableCredits.value,
      requirementsOver: requirementsInfo.value.over,
      inProgress: existingInProgress.value,
    }),
  )
  const selectedReady = computed(
    () => !!selected.value && selected.value.promptId === promptId.value,
  )
  const canSubmit = computed(
    () =>
      !submitting.value &&
      !requirementsInfo.value.over &&
      (!!replayable.value || (selectedReady.value && status.value.ready)),
  )

  // ---------- URL ----------
  function sync() {
    deps.syncQuery?.({
      promptId: promptId.value,
      articleId: step.value === 2 ? (generation.value?.articleId ?? explicitArticleId.value) : explicitArticleId.value,
      taskId: step.value === 2 ? taskId.value : '',
    })
  }

  // ---------- 第 1 步：prepare ----------
  async function load(target: string | undefined): Promise<boolean> {
    const siteId = deps.siteId()
    prepareController?.abort()
    if (!alive() || !siteId) {
      listError.value = '当前没有可用品牌，无法创作文章'
      return false
    }
    const controller = new AbortController()
    prepareController = controller
    if (target) {
      selectedLoading.value = true
      selectedError.value = ''
    } else {
      listLoading.value = true
      listError.value = ''
    }
    try {
      const result = await api.prepare(siteId, target, controller.signal)
      if (!alive() || controller.signal.aborted) return false
      prepare.value = result
      if (target) {
        selected.value = result.selected
        selectedOutdated = false
      }
      return true
    } catch (failure) {
      if (!alive() || controller.signal.aborted) return false
      if (target) {
        // 问题不存在或已停用（例如 URL 来自旧数据）：清空选择并回到问题列表。
        if (failure instanceof ApiError && failure.status === 404 && !prepare.value) {
          promptId.value = ''
          explicitArticleId.value = ''
          sync()
          void load(undefined)
          notify('URL 中的监测问题不可用，请重新选择')
          return false
        }
        selectedError.value = errorMessage(failure)
      } else listError.value = errorMessage(failure)
      return false
    } finally {
      if (prepareController === controller) {
        prepareController = undefined
        if (alive()) {
          if (target) selectedLoading.value = false
          else listLoading.value = false
        }
      }
    }
  }

  /** 新问题跟随它自己的推荐类型，竞品默认开启。 */
  function resetChoices() {
    wantedType.value = null
    competitorsWish.value = true
  }

  /** 选择或更换问题：每次选中都会请求一次 prepare（创建素材预览）。 */
  function selectPrompt(id: string) {
    if (!id || (id === promptId.value && selectedReady.value)) return
    if (id !== promptId.value) {
      explicitArticleId.value = ''
      resetChoices()
    }
    promptId.value = id
    submitError.value = ''
    sync()
    void load(id)
  }

  /** 显式刷新创作资料（失败重试、知识库更新后）。 */
  function refreshSelected() {
    if (promptId.value) void load(promptId.value)
    else void load(undefined)
  }

  function setIncludeCompetitors(value: boolean) {
    if (!competitorsLocked.value) competitorsWish.value = value
  }

  function setArticleType(type: ArticleType) {
    if (!deps.canWrite()) return
    if (articleTypes.value?.options.some((option) => option.type === type && option.available))
      wantedType.value = type
  }

  // ---------- 提交 ----------
  async function submit(): Promise<StudioAccepted | null> {
    if (!canSubmit.value) return null
    let submission = replayable.value
    if (!submission) {
      submission = {
        inputKey: inputKey.value,
        request: buildStudioRequest(
          input.value,
          selected.value?.knowledge?.materialPreviewId,
        ),
        idempotencyKey: uuid(),
      }
      // 发出前先记下：网络错误、超时或 5xx 时结果未知，输入不变的重试必须重放同一请求与同一键。
      unconfirmed.value = submission
    }
    submitting.value = true
    submitError.value = ''
    try {
      const accepted = await api.generate(
        deps.siteId(),
        submission.request,
        submission.idempotencyKey,
      )
      if (!alive()) return null
      unconfirmed.value = null
      if (accepted.regeneratedAsNew) notify('原文章已有发布链接，本次已新建一篇文章')
      enterGeneration(accepted.taskId, accepted.articleId)
      taskType = submission.request.articleType ?? null
      return accepted
    } catch (failure) {
      if (!alive()) return null
      const code = errorCode(failure)
      submitError.value = studioErrorText(failure)
      if (CONFIRMED_REJECTION_CODES.has(code)) unconfirmed.value = null
      if (code === 'KNOWLEDGE_CONTEXT_STALE' && promptId.value) void load(promptId.value)
      if (code === 'ARTICLE_TYPE_UNAVAILABLE' || code === 'ARTICLE_TYPE_REQUIRES_COMPETITORS') {
        // 记下刚提交的类型：重新读取后若已不可用，页面会说明改用了哪一种，不会悄悄换掉。
        wantedType.value = submission.request.articleType ?? null
        if (promptId.value) void load(promptId.value)
      }
      if (code === 'ARTICLE_PROVIDER_UNAVAILABLE' && prepare.value)
        prepare.value = { ...prepare.value, providerConfigured: false }
      return null
    } finally {
      onCreditsChanged()
      if (alive()) submitting.value = false
    }
  }

  // ---------- 第 2 步：轮询 ----------
  function stopPolling() {
    clearTimer(pollTimer)
    pollTimer = undefined
    pollController?.abort()
    pollController = undefined
  }

  function schedulePoll(delay: number) {
    clearTimer(pollTimer)
    pollTimer = setTimer(() => void poll(), delay)
  }

  async function poll() {
    pollTimer = undefined
    const id = taskId.value
    const siteId = deps.siteId()
    if (!alive() || !id || !siteId || step.value !== 2) return
    if (deps.isVisible && !deps.isVisible()) {
      schedulePoll(pollMs)
      return
    }
    pollController?.abort()
    const controller = new AbortController()
    pollController = controller
    generationLoading.value = !generation.value
    try {
      const result = await api.generation(siteId, id, controller.signal)
      if (!alive() || controller.signal.aborted || taskId.value !== id) return
      pollFailures = 0
      generationError.value = ''
      generation.value = result
      if (result.promptId && !promptId.value) promptId.value = result.promptId
      if (isTerminal(result.status)) {
        selectedOutdated = true
        onCreditsChanged()
        // 失败的任务也要读一次：「重新生成」需要知道它用的文章类型。
        if (result.status === 'succeeded' || result.versionId || !taskType)
          void loadArticle(result.articleId)
        sync()
        return
      }
      schedulePoll(pollMs)
    } catch (failure) {
      if (!alive() || controller.signal.aborted || taskId.value !== id) return
      if (failure instanceof ApiError && failure.status === 404) {
        generationMissing.value = true
        generationError.value = '生成任务不存在或不属于当前品牌'
        return
      }
      if (errorCode(failure) === 'ARTICLE_STUDIO_SCHEMA_NOT_MIGRATED') {
        generationError.value = STUDIO_ERROR_TEXT.ARTICLE_STUDIO_SCHEMA_NOT_MIGRATED!
        return
      }
      pollFailures++
      generationError.value = errorMessage(failure)
      schedulePoll(Math.min(pollMs * 2 ** pollFailures, POLL_BACKOFF_MAX_MS))
    } finally {
      if (pollController === controller) {
        pollController = undefined
        if (alive()) generationLoading.value = false
      }
    }
  }

  /** 页面重新可见或用户点「重试」：立即轮询一次（终态后不再请求）。 */
  function pollNow() {
    if (step.value !== 2 || !taskId.value || generationMissing.value) return
    if (generation.value && isTerminal(generation.value.status)) return
    schedulePoll(0)
  }

  async function loadArticle(id: string) {
    const siteId = deps.siteId()
    articleController?.abort()
    if (!alive() || !id || !siteId) return
    const controller = new AbortController()
    articleController = controller
    articleLoading.value = true
    articleError.value = ''
    try {
      const result = await api.article(siteId, id, controller.signal)
      if (!alive() || controller.signal.aborted) return
      if (result.generation?.taskId === taskId.value)
        taskType ??= articleTypeOfStrategy(result.generation.strategy)
      const task = generation.value
      if (task?.status === 'succeeded' || task?.versionId) article.value = result
    } catch (failure) {
      if (alive() && !controller.signal.aborted) articleError.value = errorMessage(failure)
    } finally {
      if (articleController === controller) {
        articleController = undefined
        if (alive()) articleLoading.value = false
      }
    }
  }

  function reloadArticle() {
    const id = generation.value?.articleId
    if (id) void loadArticle(id)
  }

  function enterGeneration(id: string, articleId: string) {
    stopPolling()
    articleController?.abort()
    taskId.value = id
    taskType = null
    explicitArticleId.value = articleId
    generation.value = null
    generationError.value = ''
    generationMissing.value = false
    article.value = null
    articleError.value = ''
    pollFailures = 0
    step.value = 2
    selectedOutdated = true
    sync()
    schedulePoll(0)
  }

  // ---------- 步骤切换 ----------
  /** 「调整配置」：回第 1 步，保留问题、要求、文章类型和开关；以本次文章为重新生成目标。 */
  function adjustConfig() {
    stopPolling()
    const current = generation.value
    if (current?.articleId) explicitArticleId.value = current.articleId
    if (current?.promptId && current.promptId !== promptId.value) {
      promptId.value = current.promptId
      selected.value = null
      resetChoices()
    }
    const first = !!current && current.taskId !== restoredTaskId
    if (taskType && (first || !wantedType.value)) wantedType.value = taskType
    if (current && first) {
      restoredTaskId = current.taskId
      // 类型要求加入竞品的任务总是开启，看不出用户的意愿。
      if (!current.includeCompetitors) competitorsWish.value = false
      else if (!needsCompetitors(articleType.value)) competitorsWish.value = true
    }
    step.value = 1
    submitError.value = ''
    sync()
    if (promptId.value && (!selectedReady.value || selectedOutdated)) void load(promptId.value)
    else if (!prepare.value) void load(undefined)
  }

  /** 「返回当前稿件」：打开该问题最近一篇稿件的最近任务（第 2 步）。 */
  function openExisting() {
    const existing = existingArticle.value
    if (!existing) return
    enterGeneration(existing.latestTaskId, existing.articleId)
  }

  /** 步骤条点「写作与编辑」：回到本页最近的任务；没有时打开该问题的当前稿件。 */
  function openStep2() {
    if (taskId.value) {
      step.value = 2
      submitError.value = ''
      sync()
      if (!generation.value || !isTerminal(generation.value.status)) schedulePoll(0)
      return
    }
    openExisting()
  }
  const canOpenStep2 = computed(() => !!taskId.value || !!existingArticle.value)

  // ---------- 生命周期 ----------
  function stop() {
    disposed = true
    stopPolling()
    prepareController?.abort()
    articleController?.abort()
    prepareController = articleController = undefined
  }
  onScopeDispose(stop)

  // 输入变化后旧的未确认请求不再匹配；提交错误随输入清除。
  watch(inputKey, () => {
    if (submitError.value && !submitting.value) submitError.value = ''
  })

  /** 首次进入：第 2 步只取问题列表（不创建素材预览）并开始轮询；第 1 步按 URL 中的问题 prepare。 */
  function start() {
    if (!alive() || !deps.siteId()) {
      listError.value = '当前没有可用品牌，无法创作文章'
      return
    }
    if (step.value === 2) {
      void load(undefined)
      schedulePoll(0)
    } else void load(promptId.value || undefined)
  }

  return {
    step,
    prepare,
    listLoading,
    listError,
    prompts,
    promptId,
    promptText,
    currentPrompt,
    selected,
    selectedReady,
    selectedLoading,
    selectedError,
    selectPrompt,
    refreshSelected,
    knowledge,
    competitors,
    includeCompetitors,
    competitorsLocked,
    setIncludeCompetitors,
    articleTypes,
    articleType,
    articleTypeNotice,
    setArticleType,
    requirements,
    requirementsInfo,
    requirementsMax,
    unitPrice,
    availableCredits,
    existingArticle,
    targetArticleId,
    explicitArticleId,
    status,
    canSubmit,
    replayable,
    submitting,
    submitError,
    submit,
    taskId,
    generation,
    generationLoading,
    generationError,
    generationMissing,
    pollNow,
    article,
    articleLoading,
    articleError,
    reloadArticle,
    adjustConfig,
    openExisting,
    openStep2,
    canOpenStep2,
    start,
    stop,
  }
}

export type ArticleStudio = ReturnType<typeof useArticleStudio>
