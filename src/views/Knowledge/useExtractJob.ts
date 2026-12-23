import { computed, onScopeDispose, ref, shallowRef } from 'vue'
import {
  knowledgeItemsApi,
  type BrandKnowledgeItem,
  type KnowledgeExtractJob,
  type KnowledgeExtractRequest,
  type KnowledgeExtractSaveRequest,
} from '@/api/knowledgeItems'
import type { PageScope } from '@/composables/usePageScope'
import { errorMessage } from '@/utils/request'
import {
  extractFailureAction,
  extractJobActive,
  extractView,
  nextExtractPollDelay,
} from './extractLogic'
import { errorCodeOf } from './logic'

export type ExtractJobApi = Pick<
  typeof knowledgeItemsApi,
  | 'currentExtract'
  | 'startExtract'
  | 'getExtract'
  | 'cancelExtract'
  | 'saveExtract'
  | 'discardExtract'
>

export interface ExtractJobOptions {
  /** 测试注入；缺省使用 knowledgeItemsApi。 */
  api?: Partial<ExtractJobApi>
  /** 创建时是否读取 current 恢复任务（viewer 不需要）。默认 true。 */
  resume?: boolean
  /** 保存成功后回调（刷新条目列表）。 */
  onSaved?: (items: BrandKnowledgeItem[]) => void
  /** 保存因条数上限失败时回调（列表计数已过时，刷新列表）。 */
  onBoardStale?: () => void
}

/**
 * 网址识别任务（每品牌同一时间只有一个）：
 * - 创建时读取 `extract-jobs/current` 恢复进行中或待确认的任务（204 → null）；
 * - 进行中时轮询：2 s 起指数退避到 10 s；页面隐藏时暂停，回到前台立即补一次；终态停止；
 * - 取消 / 保存 / 放弃；失败时按错误码清空、重读任务或通知列表刷新，错误照常抛给调用方显示。
 *
 * 绑定 `usePageScope()`：品牌或团队切换时页面重建，旧实例在 scope 销毁时停止轮询、取消在途请求并忽略迟到结果。
 */
export function useExtractJob(scope: PageScope, options: ExtractJobOptions = {}) {
  const api: ExtractJobApi = { ...knowledgeItemsApi, ...options.api }
  const job = shallowRef<KnowledgeExtractJob | null>(null)
  const resuming = ref(false)
  const starting = ref(false)
  const cancelling = ref(false)
  const saving = ref(false)
  const discarding = ref(false)
  const polling = ref(false)
  /** 最近一次轮询失败的原因；下一轮成功后清空。 */
  const pollError = ref('')
  /** 过期判断用的「当前时间」，任务候选就绪时每分钟刷新一次。 */
  const now = ref(Date.now())

  let disposed = false
  let loadGeneration = 0
  let loadController: AbortController | undefined
  let pollGeneration = 0
  let pollTimer: ReturnType<typeof setTimeout> | undefined
  let pollController: AbortController | undefined
  let delay = 0
  let pausedHidden = false
  let clock: ReturnType<typeof setInterval> | undefined

  const isHidden = () => typeof document !== 'undefined' && document.hidden === true

  function stopPolling() {
    pollGeneration++
    clearTimeout(pollTimer)
    pollTimer = undefined
    pollController?.abort()
    pollController = undefined
    delay = 0
    pausedHidden = false
    polling.value = false
  }

  function schedule(id: number) {
    delay = nextExtractPollDelay(delay)
    pollTimer = setTimeout(() => void tick(id), delay)
  }

  async function tick(id: number) {
    pollTimer = undefined
    const current = job.value
    if (id !== pollGeneration || disposed || !current || !extractJobActive(current)) return
    if (isHidden()) {
      pausedHidden = true
      return
    }
    const controller = new AbortController()
    pollController = controller
    try {
      const next = await api.getExtract(scope.siteId, current.jobId, controller.signal)
      if (id !== pollGeneration || disposed) return
      pollError.value = ''
      setJob(next)
      if (!extractJobActive(next)) return
    } catch (failure) {
      if (id !== pollGeneration || disposed || controller.signal.aborted) return
      if (errorCodeOf(failure) === 'KNOWLEDGE_EXTRACT_NOT_FOUND') {
        setJob(null)
        return
      }
      pollError.value = errorMessage(failure)
    }
    if (id === pollGeneration) schedule(id)
  }

  function syncClock(value: KnowledgeExtractJob | null) {
    now.value = Date.now()
    if (value?.status === 'done') {
      clock ??= setInterval(() => (now.value = Date.now()), 60000)
    } else if (clock) {
      clearInterval(clock)
      clock = undefined
    }
  }

  /** 替换本地任务：进行中则（重新）开始轮询，否则停止。 */
  function setJob(value: KnowledgeExtractJob | null) {
    if (disposed) return
    const wasPolling = polling.value && job.value?.jobId === value?.jobId
    job.value = value
    syncClock(value)
    if (!extractJobActive(value)) {
      stopPolling()
      pollError.value = ''
    } else if (!wasPolling) {
      stopPolling()
      polling.value = true
      schedule(pollGeneration)
    }
  }

  function onVisibilityChange() {
    if (isHidden() || !pausedHidden || !polling.value || disposed) return
    pausedHidden = false
    void tick(pollGeneration)
  }
  if (typeof document !== 'undefined')
    document.addEventListener('visibilitychange', onVisibilityChange)

  /** 读取当前任务；失败时静默（不影响列表），下次进入页面再恢复。 */
  async function resume() {
    loadController?.abort()
    const id = ++loadGeneration
    if (!scope.key) return
    const controller = new AbortController()
    loadController = controller
    resuming.value = true
    try {
      const current = await api.currentExtract(scope.siteId, controller.signal)
      if (id === loadGeneration && !disposed) setJob(current)
    } catch {
      // 恢复失败不打断页面；用户发起识别时若已有任务会收到 IN_PROGRESS 并再次恢复。
    } finally {
      if (id === loadGeneration) resuming.value = false
    }
  }

  /** 重新读取当前任务（状态冲突后对齐服务端）。 */
  async function reload() {
    const current = job.value
    if (!current) return resume()
    try {
      const next = await api.getExtract(scope.siteId, current.jobId)
      if (job.value?.jobId === current.jobId) setJob(next)
    } catch (failure) {
      if (
        errorCodeOf(failure) === 'KNOWLEDGE_EXTRACT_NOT_FOUND' &&
        job.value?.jobId === current.jobId
      )
        setJob(null)
    }
  }

  function handleActionFailure(failure: unknown) {
    if (disposed) return
    switch (extractFailureAction(errorCodeOf(failure))) {
      case 'reset':
        setJob(null)
        break
      case 'reload':
        void reload()
        break
      case 'refresh-board':
        options.onBoardStale?.()
        break
    }
  }

  async function start(request: KnowledgeExtractRequest): Promise<KnowledgeExtractJob | null> {
    if (starting.value || !scope.key) return null
    starting.value = true
    try {
      const created = await api.startExtract(scope.siteId, request)
      // 发起成功后，在途的恢复请求结果已过时。
      loadGeneration++
      loadController?.abort()
      resuming.value = false
      setJob(created)
      return created
    } catch (failure) {
      // 已有任务（例如另一个标签页发起的）：恢复它，弹窗随之切到对应状态。
      if (!disposed && errorCodeOf(failure) === 'KNOWLEDGE_EXTRACT_IN_PROGRESS') void resume()
      throw failure
    } finally {
      starting.value = false
    }
  }

  async function cancel(): Promise<void> {
    const current = job.value
    if (!current || cancelling.value) return
    cancelling.value = true
    try {
      const result = await api.cancelExtract(scope.siteId, current.jobId)
      if (job.value?.jobId === current.jobId) setJob(result)
    } catch (failure) {
      handleActionFailure(failure)
      throw failure
    } finally {
      cancelling.value = false
    }
  }

  async function save(request: KnowledgeExtractSaveRequest): Promise<BrandKnowledgeItem[]> {
    const current = job.value
    if (!current || saving.value) return []
    saving.value = true
    try {
      const items = await api.saveExtract(scope.siteId, current.jobId, request)
      if (!disposed) {
        if (job.value?.jobId === current.jobId) setJob(null)
        options.onSaved?.(items)
      }
      return items
    } catch (failure) {
      handleActionFailure(failure)
      throw failure
    } finally {
      saving.value = false
    }
  }

  async function discard(): Promise<void> {
    const current = job.value
    if (!current || discarding.value) return
    discarding.value = true
    try {
      await api.discardExtract(scope.siteId, current.jobId)
      if (job.value?.jobId === current.jobId) setJob(null)
    } catch (failure) {
      handleActionFailure(failure)
      throw failure
    } finally {
      discarding.value = false
    }
  }

  onScopeDispose(() => {
    disposed = true
    loadGeneration++
    loadController?.abort()
    stopPolling()
    if (clock) clearInterval(clock)
    if (typeof document !== 'undefined')
      document.removeEventListener('visibilitychange', onVisibilityChange)
  })

  if (options.resume !== false) void resume()

  const view = computed(() => extractView(job.value, now.value))

  return {
    job,
    view,
    now,
    resuming,
    starting,
    cancelling,
    saving,
    discarding,
    polling,
    pollError,
    resume,
    start,
    cancel,
    save,
    discard,
  }
}

export type ExtractJobState = ReturnType<typeof useExtractJob>
