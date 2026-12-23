import { computed, onScopeDispose, ref, shallowRef, watch } from 'vue'
import { toast } from 'vue-sonner'
import {
  knowledgeItemsApi,
  type BrandKnowledgeItem,
  type BrandKnowledgeItemWrite,
} from '@/api/knowledgeItems'
import type { PageScope } from '@/composables/usePageScope'
import { errorMessage } from '@/utils/request'
import {
  errorCodeOf,
  knowledgeItemErrorText,
  needsBoardRefresh,
  normalizeBoard,
  quotaReached,
  remainingQuota,
  removeItem,
  upsertItem,
  type KnowledgeBoardData,
} from './logic'

/**
 * 品牌知识条目：一次取回当前品牌全部条目（≤ 上限，不分页）与 6 个维度的计数，
 * 维度筛选在本地完成，切换筛选不发请求。
 *
 * 页面实例绑定 `usePageScope()`：品牌或团队切换时 AppShell 重建页面，旧实例在 scope 销毁时
 * 取消在途读取并忽略迟到的写入结果。写入成功后先本地合并（计数即时更新），再静默刷新以服务端为准。
 */
export function useKnowledgeItems(scope: PageScope) {
  const board = shallowRef<KnowledgeBoardData | null>(null)
  const loading = ref(false)
  const error = ref('')
  let generation = 0
  let controller: AbortController | undefined
  let disposed = false

  /** silent：保留当前数据，不显示加载态（写入后的对账刷新）。 */
  async function load(silent = false) {
    controller?.abort()
    const id = ++generation
    if (!silent) {
      board.value = null
      error.value = ''
    }
    loading.value = false
    if (!scope.key) return
    controller = new AbortController()
    const signal = controller.signal
    loading.value = !silent
    try {
      const result = normalizeBoard(await knowledgeItemsApi.list(scope.siteId, {}, signal))
      if (id === generation) {
        board.value = result
        error.value = ''
      }
    } catch (failure) {
      if (id !== generation || signal.aborted) return
      // 静默刷新失败时保留已有数据，只提示一次。
      if (silent && board.value) toast.error(`列表刷新失败：${errorMessage(failure)}`)
      else error.value = knowledgeItemErrorText(failure)
    } finally {
      if (id === generation) loading.value = false
    }
  }

  watch(
    scope.contextKey,
    () => {
      void load()
    },
    { immediate: true, flush: 'sync' },
  )
  onScopeDispose(() => {
    disposed = true
    generation++
    controller?.abort()
  })

  const items = computed(() => board.value?.items ?? [])
  const total = computed(() => board.value?.total ?? 0)
  const limit = computed(() => board.value?.limit ?? 0)
  const remaining = computed(() => (board.value ? remainingQuota(total.value, limit.value) : 0))
  /** 未加载时不判定为已满，由加载态控制按钮。 */
  const full = computed(() => !!board.value && quotaReached(total.value, limit.value))

  function apply(next: (current: KnowledgeBoardData) => KnowledgeBoardData) {
    if (disposed || !board.value) return
    board.value = next(board.value)
  }

  /** 失败时：列表已过时的错误（版本冲突、已删除、已满）提示并刷新；错误照常抛给调用方。 */
  function handleWriteFailure(failure: unknown): never {
    if (!disposed && needsBoardRefresh(failure)) {
      if (errorCodeOf(failure) !== 'KNOWLEDGE_ITEM_LIMIT')
        toast.error(knowledgeItemErrorText(failure))
      void load(true)
    }
    throw failure
  }

  async function create(write: BrandKnowledgeItemWrite): Promise<BrandKnowledgeItem> {
    try {
      const item = await knowledgeItemsApi.create(scope.siteId, write)
      apply((current) => upsertItem(current, item))
      if (!disposed) void load(true)
      return item
    } catch (failure) {
      handleWriteFailure(failure)
    }
  }

  async function update(
    item: BrandKnowledgeItem,
    write: BrandKnowledgeItemWrite,
  ): Promise<BrandKnowledgeItem> {
    try {
      const saved = await knowledgeItemsApi.update(scope.siteId, item.itemId, {
        ...write,
        expectedVersion: item.version,
      })
      apply((current) => upsertItem(current, saved))
      if (!disposed) void load(true)
      return saved
    } catch (failure) {
      handleWriteFailure(failure)
    }
  }

  async function remove(item: BrandKnowledgeItem): Promise<void> {
    try {
      await knowledgeItemsApi.remove(scope.siteId, item.itemId)
      apply((current) => removeItem(current, item.itemId))
      if (!disposed) {
        toast.success('已删除')
        void load(true)
      }
    } catch (failure) {
      handleWriteFailure(failure)
    }
  }

  return {
    board,
    items,
    total,
    limit,
    remaining,
    full,
    loading,
    error,
    reload: () => load(),
    refresh: () => load(true),
    create,
    update,
    remove,
  }
}
