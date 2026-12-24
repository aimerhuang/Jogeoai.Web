import { computed, onScopeDispose, ref, shallowRef, watch } from 'vue'
import {
  contentApi,
  type ArticleDetail,
  type ArticleMonitoringParams,
  type ArticleMonitorStatus,
  type ArticlePublicationLink,
} from '@/api/content'
import { promptMonitoringApi, type PromptMonitoring } from '@/api/prompt-monitoring'
import { tagsApi, type Tag } from '@/api/tags'
import type { CursorPage, CursorParams, Schema } from '@/types'
import { citationNeedsRefresh } from '@/utils/citationDomains'
import { ApiError, errorMessage } from '@/utils/request'
import { articleStage, canEditArticle } from '../shared'
import {
  actionErrorText,
  buildEditRequest,
  buildLinkRequest,
  DOCX_MIME,
  editErrorText,
  editLanguage,
  exportFileName,
  isNotFound,
  isUuid,
  isVersionConflict,
  linkErrorText,
  mapTagNames,
  requireDocx,
  toNumber,
  trackingState,
  validateEditRequest,
  validateLinkUrl,
  type ArticleEditRequest,
  type ArticleLinkWrite,
  type LinkFailure,
  type MonitoringEvidence,
  type MonitoringSummary,
} from './logic'

/** 详情页用到的接口；默认指向 src/api，测试注入假实现。 */
export interface ArticleDetailApi {
  detail(siteId: string, articleId: string, signal?: AbortSignal): Promise<ArticleDetail>
  update(siteId: string, articleId: string, body: ArticleEditRequest): Promise<ArticleDetail>
  archive(siteId: string, articleId: string): Promise<unknown>
  restore(siteId: string, articleId: string): Promise<unknown>
  setMonitor(siteId: string, articleId: string, status: ArticleMonitorStatus): Promise<unknown>
  addPublicationLink(
    siteId: string,
    articleId: string,
    body: ArticleLinkWrite,
  ): Promise<ArticlePublicationLink>
  disablePublicationLink(siteId: string, articleId: string, linkId: string): Promise<unknown>
  exportMarkdown(siteId: string, articleId: string): Promise<Blob>
  exportDocx(siteId: string, articleId: string): Promise<Blob>
  monitoringSummary(
    siteId: string,
    params: ArticleMonitoringParams,
    signal?: AbortSignal,
  ): Promise<MonitoringSummary>
  monitoringEvidence(
    siteId: string,
    params: ArticleMonitoringParams & CursorParams,
    signal?: AbortSignal,
  ): Promise<CursorPage<MonitoringEvidence>>
  listTags(siteId: string, params?: CursorParams, signal?: AbortSignal): Promise<CursorPage<Tag>>
  createTag(siteId: string, body: Schema<'TagWrite'>): Promise<Tag>
  /** 只读查询每日监控计划（GET，不触发启动或计费）；缺省时不显示「没有运行中的监控」提示。 */
  monitoringPlan?(siteId: string, signal?: AbortSignal): Promise<PromptMonitoring>
}

export const defaultArticleDetailApi: ArticleDetailApi = {
  detail: contentApi.detail,
  update: contentApi.update,
  archive: contentApi.archive,
  restore: contentApi.restore,
  setMonitor: contentApi.setMonitor,
  addPublicationLink: contentApi.addPublicationLink,
  disablePublicationLink: contentApi.disablePublicationLink,
  exportMarkdown: contentApi.exportMarkdown,
  exportDocx: contentApi.exportDocx,
  monitoringSummary: contentApi.monitoringSummary,
  monitoringEvidence: contentApi.monitoringEvidence,
  listTags: tagsApi.list,
  createTag: tagsApi.create,
  monitoringPlan: promptMonitoringApi.get,
}

export interface Notifier {
  success(message: string): void
  error(message: string): void
  info(message: string): void
}

export interface ArticleDetailOptions {
  /** usePageScope().siteId：页面实例绑定的品牌。 */
  siteId: string
  /** usePageScope().key；为空时不发请求。 */
  contextKey: string
  articleId: () => string
  role: () => string | null | undefined
  userId: () => string | null | undefined
  notify: Notifier
  /** 404 / 不可见：由页面提示并返回列表。 */
  onNotFound: () => void
  api?: ArticleDetailApi
  /** 生成中轮询间隔，默认 10 秒。 */
  pollMs?: number
  isVisible?: () => boolean
  download?: (blob: Blob, filename: string) => void
  /**
   * 是否读取近 30 天引用结果（默认 true）。列表行操作弹框只用链接与标签能力，传 false 不发
   * monitoringSummary 请求。
   */
  withCitation?: boolean
}

export type BusyAction = '' | 'archive' | 'restore' | 'monitor' | 'link' | 'disable'

function browserVisible(): boolean {
  return typeof document === 'undefined' || document.visibilityState !== 'hidden'
}

/** 把导出结果作为文件下载（详情页、创作页与列表共用）；除 docx 外一律按 Markdown 文本保存。 */
export function downloadBlob(blob: Blob, filename: string) {
  const file = blob.type.startsWith(DOCX_MIME)
    ? blob
    : new Blob([blob], { type: 'text/markdown;charset=utf-8' })
  const url = URL.createObjectURL(file)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = filename
  anchor.rel = 'noopener'
  document.body.appendChild(anchor)
  anchor.click()
  anchor.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

/**
 * 文章详情：key = 页面上下文 + articleId，变化时取消在途请求、清空旧数据并忽略迟到响应。
 * 生成中文章在页面可见时每 10 秒静默重取，阶段变化后停止。所有编辑都走同一 PATCH（完整正文 + 全部标签 ID）。
 */
export function useArticleDetail(options: ArticleDetailOptions) {
  const api = options.api ?? defaultArticleDetailApi
  const pollMs = options.pollMs ?? 10_000
  const isVisible = options.isVisible ?? browserVisible
  const download = options.download ?? downloadBlob
  const withCitation = options.withCitation ?? true
  const { siteId, notify } = options

  const detail = shallowRef<ArticleDetail>()
  const loading = ref(false)
  const error = ref('')
  const notFound = ref(false)

  let disposed = false
  let articleGeneration = 0
  let loadGeneration = 0
  let loadController: AbortController | undefined
  let pollTimer: ReturnType<typeof setTimeout> | undefined

  const key = () => {
    const articleId = options.articleId()
    return options.contextKey && articleId ? `${options.contextKey}:${articleId}` : ''
  }

  const article = computed(() => detail.value?.article)
  const stageInfo = computed(() => (article.value ? articleStage(article.value) : null))
  const stage = computed(() => stageInfo.value?.stage ?? null)
  const legacyStage = computed(() => stageInfo.value?.legacy ?? false)
  const currentVersion = computed(() => detail.value?.currentVersion ?? null)
  const archived = computed(() => article.value?.status === 'archived')
  const canEdit = computed(
    () =>
      !!article.value && canEditArticle(options.role(), article.value.createdBy, options.userId()),
  )
  /** 有值时不能修改标题/正文/标签（无当前版本或已归档）。 */
  const editBlockedReason = computed(() => {
    if (!article.value) return '文章尚未加载'
    if (archived.value) return '文章已归档，恢复后才能编辑'
    if (!currentVersion.value) {
      if (stage.value === 'generating') return '文章生成完成后才能编辑'
      if (stage.value === 'generation_failed') return '生成失败的文章没有可编辑的正文'
      return '该文章没有可读取的正文版本，无法编辑'
    }
    return ''
  })
  const canModify = computed(() => canEdit.value && !editBlockedReason.value)
  const canManageLinks = computed(
    () =>
      canEdit.value &&
      !archived.value &&
      stage.value !== 'generating' &&
      stage.value !== 'generation_failed',
  )
  const tracking = computed(() => trackingState(stage.value, article.value?.monitorStatus))

  // ---- 加载与轮询 ----
  function clearPoll() {
    if (pollTimer) clearTimeout(pollTimer)
    pollTimer = undefined
  }
  function schedulePoll() {
    clearPoll()
    if (disposed || stage.value !== 'generating' || !isVisible()) return
    pollTimer = setTimeout(() => {
      pollTimer = undefined
      void load(true)
    }, pollMs)
  }
  function handleNotFound() {
    clearPoll()
    detail.value = undefined
    notFound.value = true
    options.onNotFound()
  }

  /** silent：保留当前数据（轮询、操作后刷新）；失败时只在没有数据时显示错误。 */
  async function load(silent = false): Promise<void> {
    loadController?.abort()
    clearPoll()
    const id = ++loadGeneration
    const articleId = options.articleId()
    if (!silent) error.value = ''
    if (!key()) {
      loading.value = false
      return
    }
    if (!isUuid(articleId)) {
      loading.value = false
      handleNotFound()
      return
    }
    const controller = new AbortController()
    loadController = controller
    if (!silent) loading.value = true
    try {
      const result = await api.detail(siteId, articleId, controller.signal)
      if (id !== loadGeneration) return
      detail.value = result
      error.value = ''
    } catch (failure) {
      if (id !== loadGeneration || controller.signal.aborted) return
      if (isNotFound(failure)) {
        handleNotFound()
        return
      }
      if (!silent || !detail.value) error.value = errorMessage(failure)
    } finally {
      if (id === loadGeneration) {
        loading.value = false
        schedulePoll()
      }
    }
  }

  /** 写操作返回的新详情直接替换，并作废在途的旧读取。 */
  function applyDetail(result: ArticleDetail) {
    loadController?.abort()
    loadGeneration++
    loading.value = false
    detail.value = result
    error.value = ''
    schedulePoll()
  }

  function onVisibilityChange() {
    if (!isVisible()) clearPoll()
    else if (stage.value === 'generating' && !pollTimer && !loading.value) void load(true)
  }
  if (typeof document !== 'undefined')
    document.addEventListener('visibilitychange', onVisibilityChange)

  // ---- 版本 ----
  const viewingVersionNo = ref<number | null>(null)
  const versions = computed(() => detail.value?.versions ?? [])
  const currentVersionNo = computed(() => toNumber(currentVersion.value?.versionNo))
  const displayedVersion = computed(() => {
    if (viewingVersionNo.value == null) return currentVersion.value
    return (
      versions.value.find((version) => toNumber(version.versionNo) === viewingVersionNo.value) ??
      currentVersion.value
    )
  })
  const viewingHistory = computed(
    () =>
      !!displayedVersion.value &&
      !!currentVersion.value &&
      displayedVersion.value.versionId !== currentVersion.value.versionId,
  )
  function viewVersion(versionNo: number | null) {
    if (editing.value) return
    viewingVersionNo.value =
      versionNo == null || versionNo === currentVersionNo.value ? null : versionNo
  }

  // ---- 标签目录（名称 → ID）----
  const tagCatalog = shallowRef<Tag[]>()
  const tagsLoading = ref(false)
  const tagsError = ref('')
  let tagsPending: Promise<Tag[] | null> | undefined

  async function fetchAllTags(): Promise<Tag[] | null> {
    tagsLoading.value = true
    tagsError.value = ''
    try {
      const all: Tag[] = []
      let cursor: string | undefined
      // 含已归档标签，便于区分「已归档」与「找不到」；按游标翻完全部页。
      for (let page = 0; page < 100; page++) {
        const result = await api.listTags(siteId, { limit: 100, cursor })
        all.push(...result.items)
        if (!result.nextCursor) break
        cursor = result.nextCursor
      }
      if (disposed) return null
      tagCatalog.value = all
      return all
    } catch (failure) {
      if (!disposed) tagsError.value = errorMessage(failure)
      return null
    } finally {
      tagsLoading.value = false
    }
  }
  async function ensureTags(force = false): Promise<Tag[] | null> {
    if (tagCatalog.value && !force) return tagCatalog.value
    if (!tagsPending || force) tagsPending = fetchAllTags()
    const pending = tagsPending
    const result = await pending
    if (tagsPending === pending) tagsPending = undefined
    return result
  }
  const tagMapping = computed(() =>
    article.value && tagCatalog.value ? mapTagNames(article.value.tags, tagCatalog.value) : null,
  )
  /** 新建标签；同名已存在时重新拉取目录并复用有效的同名标签。 */
  async function createTag(name: string): Promise<Tag | null> {
    const trimmed = name.trim()
    if (!trimmed) return null
    try {
      const tag = await api.createTag(siteId, { name: trimmed })
      tagCatalog.value = [...(tagCatalog.value ?? []), tag]
      return tag
    } catch (failure) {
      if (failure instanceof ApiError && failure.code === 'TAG_CONFLICT') {
        const catalog = await ensureTags(true)
        const existing = catalog?.find(
          (tag) => tag.name.trim().toLowerCase() === trimmed.toLowerCase(),
        )
        if (existing?.status === 'active') return existing
        notify.error(existing ? '同名标签已归档，请联系管理员恢复后使用' : errorMessage(failure))
        return null
      }
      notify.error(errorMessage(failure))
      return null
    }
  }

  // ---- 编辑与保存 ----
  const editing = ref(false)
  const draft = ref({ title: '', bodyMarkdown: '' })
  const saving = ref(false)
  /** 并发冲突时保留的本地草稿，用于「复制我的草稿」。 */
  const conflict = shallowRef<{ title: string; bodyMarkdown: string } | null>(null)
  const needsLanguage = computed(() => !!detail.value && !editLanguage(detail.value))
  const languageChoice = ref('zh-CN')
  const dirty = computed(
    () =>
      editing.value &&
      !!currentVersion.value &&
      (draft.value.title !== currentVersion.value.title ||
        draft.value.bodyMarkdown !== currentVersion.value.bodyMarkdown),
  )

  function resetLanguageChoice() {
    languageChoice.value = (detail.value && editLanguage(detail.value)) || 'zh-CN'
  }

  /**
   * 保存任意修改：标题/正文缺省沿用当前版本，tagIds 缺省为文章当前标签（按目录映射）。
   * 标签目录不可用时拒绝保存，否则 PATCH 会清空文章标签。
   */
  async function save(patch: {
    title?: string
    bodyMarkdown?: string
    tagIds?: string[]
  }): Promise<boolean> {
    const current = detail.value
    if (!current || saving.value) return false
    if (!canEdit.value) {
      notify.error('当前账号不能编辑这篇文章')
      return false
    }
    const version = current.currentVersion
    if (editBlockedReason.value || !version) {
      notify.error(editBlockedReason.value || '该文章没有可编辑的版本')
      return false
    }
    const generation = articleGeneration
    saving.value = true
    try {
      let tagIds = patch.tagIds
      if (!tagIds) {
        const catalog = await ensureTags()
        if (generation !== articleGeneration) return false
        if (!catalog) {
          notify.error('标签加载失败，暂不能保存（保存会同时写入文章标签），请重试')
          return false
        }
        tagIds = mapTagNames(current.article.tags, catalog).ids
      }
      const request = buildEditRequest(
        current,
        {
          title: patch.title ?? version.title,
          bodyMarkdown: patch.bodyMarkdown ?? version.bodyMarkdown,
          language: needsLanguage.value ? languageChoice.value : null,
        },
        tagIds,
      )
      const invalid = validateEditRequest(request)
      if (invalid) {
        notify.error(invalid)
        return false
      }
      try {
        const result = await api.update(siteId, current.article.articleId, request)
        if (generation !== articleGeneration) return false
        applyDetail(result)
        viewingVersionNo.value = null
        notify.success(`已保存为 v${toNumber(result.article.currentVersionNo) ?? ''}`)
        return true
      } catch (failure) {
        if (generation !== articleGeneration) return false
        if (isVersionConflict(failure)) {
          conflict.value = { title: request.title, bodyMarkdown: request.bodyMarkdown }
          return false
        }
        if (failure instanceof ApiError && failure.code === 'ARTICLE_ARCHIVED') void load(true)
        notify.error(editErrorText(failure))
        return false
      }
    } finally {
      if (generation === articleGeneration) saving.value = false
    }
  }

  function startEdit(): boolean {
    const version = currentVersion.value
    if (!canModify.value || !version) return false
    viewingVersionNo.value = null
    draft.value = { title: version.title, bodyMarkdown: version.bodyMarkdown }
    resetLanguageChoice()
    editing.value = true
    void ensureTags()
    return true
  }
  /** 直接退出（未保存修改的确认由页面负责）。 */
  function exitEdit() {
    editing.value = false
  }
  async function saveDraft(): Promise<boolean> {
    const saved = await save({ title: draft.value.title, bodyMarkdown: draft.value.bodyMarkdown })
    if (saved) editing.value = false
    return saved
  }
  const saveTitle = (title: string) => save({ title })
  const saveTags = (tagIds: string[]) => save({ tagIds })

  function dismissConflict() {
    conflict.value = null
  }
  /** 「重新加载」：丢弃本地草稿并载入最新版本。 */
  async function reloadAfterConflict() {
    conflict.value = null
    editing.value = false
    viewingVersionNo.value = null
    await load(true)
  }

  // ---- 归档 / 恢复 / 追踪 / 链接 ----
  const busyAction = ref<BusyAction>('')
  /** 「开启追踪」在登记链接后失败：链接已保留，阶段停留在发布中。 */
  const monitorEnableFailed = ref(false)

  async function runAction(
    kind: Exclude<BusyAction, ''>,
    action: (articleId: string) => Promise<unknown>,
    success: string,
  ): Promise<boolean> {
    const current = detail.value
    if (!current || busyAction.value) return false
    const generation = articleGeneration
    busyAction.value = kind
    try {
      await action(current.article.articleId)
      if (generation !== articleGeneration) return false
      notify.success(success)
      await load(true)
      return true
    } catch (failure) {
      if (generation === articleGeneration) notify.error(actionErrorText(failure))
      return false
    } finally {
      if (generation === articleGeneration) busyAction.value = ''
    }
  }

  const archive = () =>
    runAction('archive', (id) => api.archive(siteId, id), '文章已归档，历史版本与链接已保留')
  const restore = () => runAction('restore', (id) => api.restore(siteId, id), '文章已恢复')
  async function setMonitor(status: ArticleMonitorStatus): Promise<boolean> {
    const done = await runAction(
      'monitor',
      (id) => api.setMonitor(siteId, id, status),
      status === 'active' ? '已开启追踪' : '已暂停追踪',
    )
    if (done && status === 'active') monitorEnableFailed.value = false
    return done
  }
  async function disableLink(linkId: string): Promise<boolean> {
    const done = await runAction(
      'disable',
      (id) => api.disablePublicationLink(siteId, id, linkId),
      '链接已停用',
    )
    if (done) void loadCitation()
    return done
  }

  /**
   * 逐条登记发布链接（接口一次只收一条）；有成功的且追踪未开启时，最后开启一次追踪。
   * 返回没有登记成功的链接，空数组表示全部完成。开启追踪失败只提示，并保留「开启追踪」入口。
   */
  async function addLinks(urls: readonly string[]): Promise<LinkFailure[]> {
    const rejectAll = (message: string) => urls.map((url) => ({ url, message }))
    const current = detail.value
    if (!current) return rejectAll('文章尚未加载')
    if (!canManageLinks.value) return rejectAll('当前文章不能登记发布链接')
    if (busyAction.value) return rejectAll('有操作正在进行，请稍候')
    const generation = articleGeneration
    const articleId = current.article.articleId
    const versionId = current.currentVersion?.versionId ?? null
    const failures: LinkFailure[] = []
    let archivedElsewhere = false
    busyAction.value = 'link'
    try {
      for (const url of urls) {
        const invalid = validateLinkUrl(url)
        if (invalid) {
          failures.push({ url, message: invalid })
          continue
        }
        try {
          await api.addPublicationLink(siteId, articleId, buildLinkRequest(url, versionId))
        } catch (failure) {
          failures.push({ url, message: linkErrorText(failure) })
          if (failure instanceof ApiError && failure.code === 'ARTICLE_ARCHIVED')
            archivedElsewhere = true
        }
        // 已切换文章或离开页面：不再登记剩余链接。
        if (generation !== articleGeneration) return []
      }
      const added = urls.length - failures.length
      if (!added) {
        if (archivedElsewhere) void load(true)
        return failures
      }
      const summary = `已关联 ${added} 条链接${failures.length ? `，${failures.length} 条失败` : ''}`
      monitorEnableFailed.value = false
      const monitorStatus = detail.value?.article.monitorStatus ?? current.article.monitorStatus
      if (monitorStatus !== 'active') {
        try {
          await api.setMonitor(siteId, articleId, 'active')
          if (generation === articleGeneration) notify.success(`${summary}，已开启追踪`)
        } catch (failure) {
          if (generation === articleGeneration) {
            monitorEnableFailed.value = true
            notify.error(`${summary}，但开启追踪失败：${errorMessage(failure)}`)
          }
        }
      } else {
        notify.success(summary)
      }
      if (generation !== articleGeneration) return []
      await load(true)
      void loadCitation()
      return failures
    } finally {
      if (generation === articleGeneration) busyAction.value = ''
    }
  }

  // ---- 导出 ----
  const exporting = ref(false)
  async function exportArticle(format: 'docx' | 'markdown'): Promise<void> {
    const current = detail.value
    const version = current?.currentVersion
    if (!current || !version || exporting.value) return
    const generation = articleGeneration
    exporting.value = true
    try {
      const id = current.article.articleId
      const blob =
        format === 'docx'
          ? requireDocx(await api.exportDocx(siteId, id))
          : await api.exportMarkdown(siteId, id)
      if (generation !== articleGeneration) return
      download(blob, exportFileName(version.title, format === 'docx' ? 'docx' : 'md'))
      if (dirty.value) notify.info('有未保存的修改，导出的是最近保存的版本')
    } catch (failure) {
      if (generation === articleGeneration)
        notify.error(isNotFound(failure) ? '当前没有可导出的版本' : errorMessage(failure))
    } finally {
      if (generation === articleGeneration) exporting.value = false
    }
  }

  // ---- 引用结果（默认最近 30 天）----
  const citation = shallowRef<MonitoringSummary>()
  const citationLoading = ref(false)
  const citationError = ref('')
  let citationGeneration = 0
  let citationController: AbortController | undefined

  async function loadCitation(): Promise<void> {
    if (!withCitation) return
    citationController?.abort()
    const id = ++citationGeneration
    const articleId = options.articleId()
    citationError.value = ''
    if (!key() || !isUuid(articleId)) {
      citationLoading.value = false
      return
    }
    const controller = new AbortController()
    citationController = controller
    citationLoading.value = true
    try {
      const result = await api.monitoringSummary(siteId, { articleId }, controller.signal)
      if (id === citationGeneration) citation.value = result
    } catch (failure) {
      if (id !== citationGeneration || controller.signal.aborted || isNotFound(failure)) return
      citationError.value = errorMessage(failure)
    } finally {
      if (id === citationGeneration) citationLoading.value = false
    }
  }

  const evidence = shallowRef<MonitoringEvidence[]>([])
  const evidenceCursor = ref<string | null>(null)
  const evidenceLoading = ref(false)
  const evidenceLoaded = ref(false)
  const evidenceError = ref('')
  let evidenceGeneration = 0
  let evidenceController: AbortController | undefined
  let lastEvidenceRecovery = 0

  function resetEvidence() {
    evidenceController?.abort()
    evidenceGeneration++
    evidence.value = []
    evidenceCursor.value = null
    evidenceLoading.value = false
    evidenceLoaded.value = false
    evidenceError.value = ''
  }
  /** 证据分页：游标绑定快照；翻页遇到快照过期/游标失效时（10 秒内最多一次）重载第一页。 */
  async function loadEvidence(reset = false): Promise<void> {
    if (!reset && (evidenceLoading.value || !evidenceCursor.value)) return
    if (reset) resetEvidence()
    const articleId = options.articleId()
    if (!key() || !isUuid(articleId)) return
    const id = evidenceGeneration
    const cursor = reset ? undefined : (evidenceCursor.value ?? undefined)
    const controller = new AbortController()
    evidenceController = controller
    evidenceLoading.value = true
    evidenceError.value = ''
    try {
      const page = await api.monitoringEvidence(
        siteId,
        {
          articleId,
          snapshotToken: citation.value?.snapshotToken ?? undefined,
          cursor,
          limit: 20,
        },
        controller.signal,
      )
      if (id !== evidenceGeneration) return
      evidence.value = reset ? page.items : [...evidence.value, ...page.items]
      evidenceCursor.value = page.nextCursor
      evidenceLoaded.value = true
    } catch (failure) {
      if (id !== evidenceGeneration || controller.signal.aborted) return
      if (citationNeedsRefresh(failure) && Date.now() - lastEvidenceRecovery > 10_000) {
        lastEvidenceRecovery = Date.now()
        await loadCitation()
        if (id !== evidenceGeneration || citationError.value) return
        notify.info('数据已刷新')
        void loadEvidence(true)
        return
      }
      evidenceError.value = errorMessage(failure)
    } finally {
      if (id === evidenceGeneration) evidenceLoading.value = false
    }
  }

  // ---- 每日监控计划（只读）----
  const monitoringPlanActive = ref<boolean | null>(null)
  async function loadMonitoringPlan() {
    // 换品牌重定向（articleId 为空）或没有上下文时不查询。
    if (!api.monitoringPlan || !key() || !siteId) return
    try {
      const view = await api.monitoringPlan(siteId)
      if (!disposed)
        monitoringPlanActive.value = view.schedule?.enabled === true && view.promptIds.length > 0
    } catch {
      // 查询失败时状态未知，不显示提示。
    }
  }

  // ---- 生命周期 ----
  watch(
    key,
    () => {
      articleGeneration++
      clearPoll()
      loadController?.abort()
      detail.value = undefined
      notFound.value = false
      editing.value = false
      saving.value = false
      conflict.value = null
      busyAction.value = ''
      exporting.value = false
      monitorEnableFailed.value = false
      viewingVersionNo.value = null
      citationController?.abort()
      citationGeneration++
      citation.value = undefined
      citationLoading.value = false
      citationError.value = ''
      resetEvidence()
      void load()
      void loadCitation()
    },
    { immediate: true, flush: 'sync' },
  )
  void loadMonitoringPlan()

  onScopeDispose(() => {
    disposed = true
    articleGeneration++
    loadGeneration++
    citationGeneration++
    evidenceGeneration++
    clearPoll()
    loadController?.abort()
    citationController?.abort()
    evidenceController?.abort()
    if (typeof document !== 'undefined')
      document.removeEventListener('visibilitychange', onVisibilityChange)
  })

  return {
    detail,
    loading,
    error,
    notFound,
    reload: () => load(false),
    refresh: () => load(true),
    article,
    stage,
    legacyStage,
    currentVersion,
    archived,
    canEdit,
    canModify,
    canManageLinks,
    editBlockedReason,
    tracking,
    // 版本
    versions,
    currentVersionNo,
    displayedVersion,
    viewingHistory,
    viewVersion,
    // 标签
    tagCatalog,
    tagsLoading,
    tagsError,
    tagMapping,
    ensureTags,
    createTag,
    // 编辑
    editing,
    draft,
    dirty,
    saving,
    needsLanguage,
    languageChoice,
    resetLanguageChoice,
    conflict,
    startEdit,
    exitEdit,
    saveDraft,
    saveTitle,
    saveTags,
    save,
    dismissConflict,
    reloadAfterConflict,
    // 操作
    busyAction,
    monitorEnableFailed,
    archive,
    restore,
    setMonitor,
    addLinks,
    disableLink,
    exporting,
    exportArticle,
    // 引用
    citation,
    citationLoading,
    citationError,
    loadCitation,
    evidence,
    evidenceCursor,
    evidenceLoading,
    evidenceLoaded,
    evidenceError,
    loadEvidence,
    monitoringPlanActive,
  }
}

export type ArticleDetailState = ReturnType<typeof useArticleDetail>
