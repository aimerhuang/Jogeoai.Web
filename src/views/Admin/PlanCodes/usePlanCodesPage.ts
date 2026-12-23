import { computed, ref, watch } from 'vue'
import { toast } from 'vue-sonner'
import { planCodesApi, type PlanCode, type PlanCodeBatchResult } from '@/api/planCodes'
import { useCursorList } from '@/composables/useCursorList'
import { useSubscriptionStore } from '@/stores/subscription'
import { useUserStore } from '@/stores/user'
import { errorMessage } from '@/utils/request'
import {
  batchPlanOptions,
  EMPTY_FILTERS,
  filterParams,
  filtersKey,
  PAGE_SIZE,
  reasonError,
  replaceCode,
  validateBatch,
  type BatchForm,
  type CodeFilters,
} from './logic'

/** 兑换码管理页（系统管理员）。明文卡密只保存在 reveal 的内存引用里，关闭对话框即丢弃。 */
export function usePlanCodesPage() {
  const user = useUserStore()
  const subscription = useSubscriptionStore()
  const filters = ref<CodeFilters>({ ...EMPTY_FILTERS })
  const planOptions = computed(() => batchPlanOptions(subscription.plans))
  void subscription.ensure()

  const list = useCursorList<PlanCode>(
    () => `${user.contextKey}:${filtersKey(filters.value)}`,
    (params, signal) =>
      planCodesApi.list(
        { ...filterParams(filters.value), cursor: params.cursor, limit: PAGE_SIZE },
        signal,
      ),
  )

  // ---------- 生成批次 ----------
  const batchOpen = ref(false)
  const creating = ref(false)
  const batchErrors = ref<ReturnType<typeof validateBatch>['errors']>({})
  const reveal = ref<PlanCodeBatchResult | null>(null)

  async function createBatch(form: BatchForm): Promise<boolean> {
    const { errors, body } = validateBatch(form)
    batchErrors.value = errors
    if (!body) return false
    creating.value = true
    try {
      const created = await planCodesApi.createBatch(body)
      reveal.value = created
      batchOpen.value = false
      // 列表切到新批次；筛选变化会触发重新加载。
      filters.value = { ...filters.value, batchId: created.batch.batchId }
      return true
    } catch (failure) {
      toast.error(errorMessage(failure))
      return false
    } finally {
      creating.value = false
    }
  }
  function closeReveal() {
    reveal.value = null
  }

  // ---------- 作废 ----------
  const revokeTarget = ref<PlanCode | null>(null)
  const revoking = ref(false)
  const revokeReasonError = ref('')
  async function confirmRevoke(reason = ''): Promise<void> {
    const target = revokeTarget.value
    if (!target || revoking.value) return
    const checked = reasonError(reason)
    revokeReasonError.value = checked.error ?? ''
    if (checked.error) return
    revoking.value = true
    try {
      const updated = await planCodesApi.revoke(target.codeId, checked.value || undefined)
      list.items.value = replaceCode(list.items.value, updated)
      toast.success(`卡密 …${updated.codeHint} 已作废`)
      revokeTarget.value = null
    } catch (failure) {
      toast.error(errorMessage(failure))
    } finally {
      revoking.value = false
    }
  }

  watch(revokeTarget, () => {
    revokeReasonError.value = ''
  })
  watch(
    () => user.contextKey,
    () => {
      filters.value = { ...EMPTY_FILTERS }
      reveal.value = null
      revokeTarget.value = null
    },
  )

  return {
    filters,
    planOptions,
    list,
    batchOpen,
    creating,
    batchErrors,
    reveal,
    createBatch,
    closeReveal,
    revokeTarget,
    revokeReasonError,
    revoking,
    confirmRevoke,
    resetFilters: () => {
      filters.value = { ...EMPTY_FILTERS }
    },
  }
}
