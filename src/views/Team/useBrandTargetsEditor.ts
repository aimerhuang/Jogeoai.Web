import { computed, onScopeDispose, ref, watch } from 'vue'
import { toast } from 'vue-sonner'
import { collectionApi } from '@/api/collection'
import { usePlanLimit } from '@/composables/usePlanLimit'
import type { useResource } from '@/composables/useResource'
import { formatDate } from '@/utils/format'
import { ApiError } from '@/utils/request'
import type { Schema } from '@/types'
import {
  buildMonitoringMatrix,
  withoutUnavailable,
  estimateBlockers,
  matrixSignature,
  matrixSummary,
  monitoringSaveErrorMessage,
  toMonitoringTargetsWrite,
  type MonitoringMatrix,
} from './monitoringMatrix'

type SiteTargets = Schema<'SiteTargetsView'>
type CollectionTarget = Schema<'CollectionTargetView'>
type EstimateView = Schema<'MonitoringTargetsEstimateView'>
type Resource<T> = Pick<ReturnType<typeof useResource<T>>, 'data' | 'error' | 'reload'>

export const TARGETS_CONFLICT_MESSAGE = '配置已被他人修改，已加载最新配置'
const ESTIMATE_DELAY = 400

/** 品牌保存成功提示：带下一次执行时间（来自与草稿一致的预估）。 */
export function brandSavedMessage(nextSlotAt: string | null | undefined): string {
  const time = nextSlotAt ? formatDate(nextSlotAt) : ''
  return time && time !== '—' ? `已保存，${time}起生效` : '已保存，下一次执行起生效'
}

export interface BrandTargetsEditorOptions {
  /** 当前编辑的品牌；变化时清空草稿并丢弃预估。 */
  siteId: () => string
  /** 该品牌的站点目标与目标目录（调用方的资源；409 时由本函数重新加载）。 */
  targets: Resource<SiteTargets>
  catalog: Resource<CollectionTarget[]>
  canEdit: () => boolean
  /** 预估门禁：当前配置对象就是该品牌（页面在团队默认视图时不请求）。 */
  active: () => boolean
  /** 保存成功（已写回 targets.data 并提示）之后。 */
  onSaved?: (view: SiteTargets) => void
  /** 版本冲突（已提示并重新加载 targets / catalog）之后；团队页用于刷新品牌列表。 */
  onConflict?: () => void
  /** 版本冲突以外的保存失败（限额、校验等）。 */
  onError: (failure: unknown) => void
}

/**
 * 品牌监控配置编辑器（团队监控页的品牌视图）：已保存配置构成 baseline，草稿是唯一可编辑矩阵；
 * 草稿积分预估（防抖 400 ms，新草稿取消旧请求，迟到响应按签名与品牌丢弃，失败不阻止保存）、
 * 保存（scope=monitoring，带上目录中的手机 App 与网页端项）与 409 冲突重载（以服务端配置重置草稿）。
 */
export function useBrandTargetsEditor(options: BrandTargetsEditorOptions) {
  const { targets, catalog } = options
  const planLimit = usePlanLimit()

  const saving = ref(false)
  const baseline = computed(() =>
    withoutUnavailable(buildMonitoringMatrix(catalog.data.value ?? [], targets.data.value)),
  )
  const error = computed(() => catalog.error.value || targets.error.value)
  const loading = computed(() => !error.value && (!catalog.data.value || !targets.data.value))
  const ready = computed(() => !loading.value && !error.value)
  /** 品牌当前跟随团队默认配置：保存后将改为单独配置。 */
  const following = computed(() => targets.data.value?.followsTeamDefault === true)
  const canEdit = computed(() => options.canEdit())

  // ---------- 草稿 ----------
  const draft = ref<MonitoringMatrix>([])
  /** 草稿每次从已保存配置重置时递增（页面据此重置频率模式）。 */
  const generation = ref(0)
  let loadedKey = ''
  function resetDraft() {
    draft.value = baseline.value
    generation.value++
  }
  /** 目录或目标重新返回时，只在品牌、版本或已保存矩阵变化时重置草稿；目录同内容重载保留未保存的修改。 */
  function syncDraft() {
    const version = targets.data.value?.configVersion
    if (!ready.value || version === undefined) return
    const key = JSON.stringify([options.siteId(), version, baseline.value])
    if (key === loadedKey) return
    loadedKey = key
    resetDraft()
  }
  watch([baseline, () => targets.data.value?.configVersion, ready], syncDraft, {
    immediate: true,
  })
  const draftSignature = computed(() => matrixSignature(draft.value))
  const dirty = computed(
    () => ready.value && draftSignature.value !== matrixSignature(baseline.value),
  )
  const selected = computed(() => matrixSummary(draft.value, null).enabledCount)

  // ---------- 预估 ----------
  const estimate = ref<EstimateView | null>(null)
  const estimateFor = ref('')
  const estimateLoading = ref(false)
  const estimateFailed = ref(false)
  let estimateTimer: ReturnType<typeof setTimeout> | undefined
  let estimateController: AbortController | null = null
  function cancelEstimate() {
    clearTimeout(estimateTimer)
    estimateController?.abort()
    estimateController = null
    estimateLoading.value = false
  }
  function clearEstimate() {
    cancelEstimate()
    estimate.value = null
    estimateFor.value = ''
    estimateFailed.value = false
  }
  function estimateDraft() {
    cancelEstimate()
    const siteId = options.siteId()
    if (!siteId || !options.active() || !options.canEdit() || !ready.value) return
    const current = draft.value
    if (matrixSummary(current, null).enabledCount === 0) return
    const signature = matrixSignature(current)
    const body = { targets: toMonitoringTargetsWrite(current, 0).targets }
    estimateLoading.value = true
    estimateFailed.value = false
    estimateTimer = setTimeout(async () => {
      const controller = new AbortController()
      estimateController = controller
      try {
        const view = await collectionApi.estimateTargets(siteId, body, controller.signal)
        if (controller.signal.aborted || siteId !== options.siteId()) return
        estimate.value = view
        estimateFor.value = signature
        estimateFailed.value = false
      } catch {
        if (controller.signal.aborted || siteId !== options.siteId()) return
        estimateFailed.value = true
      } finally {
        if (!controller.signal.aborted) estimateLoading.value = false
      }
    }, ESTIMATE_DELAY)
  }
  /** 与当前草稿一致的预估；草稿已变化时不显示旧数字。 */
  const currentEstimate = computed(() =>
    estimate.value && estimateFor.value === draftSignature.value ? estimate.value : null,
  )
  /** 与当前草稿一致的预估含阻断项（超规模 / 无可采集项）时不能保存。 */
  const blocked = computed(() =>
    estimateBlockers(currentEstimate.value?.blockers).some((item) => item.blocking),
  )
  watch(
    [draftSignature, () => options.active(), ready, () => options.canEdit()],
    () => estimateDraft(),
    { immediate: true },
  )
  // 切换品牌时清空草稿并丢弃上一品牌的预估。
  watch(options.siteId, () => {
    loadedKey = ''
    draft.value = []
    generation.value++
    clearEstimate()
    syncDraft()
  })
  onScopeDispose(cancelEstimate)

  const canSave = computed(
    () =>
      canEdit.value &&
      dirty.value &&
      !saving.value &&
      ready.value &&
      draft.value.length > 0 &&
      selected.value > 0 &&
      !blocked.value,
  )

  /** 保存当前草稿；成功返回 true。保存期间品牌已切换时丢弃响应，不提示。 */
  async function save(): Promise<boolean> {
    const siteId = options.siteId()
    const version = targets.data.value?.configVersion
    if (!siteId || version == null || saving.value || !ready.value || !options.canEdit())
      return false
    // nextSlotAt 是官方接口的下一轮；只选了手机 App / 网页端（下一轮 0 次检测）时它不是生效时间，提示不带时间。
    const nextSlotAt =
      Number(currentEstimate.value?.nextSlotChecks) > 0 ? currentEstimate.value?.nextSlotAt : null
    saving.value = true
    try {
      const view = await collectionApi.updateTargets(
        siteId,
        toMonitoringTargetsWrite(draft.value, version),
      )
      // 保存期间品牌已切换（如切换团队或配置对象）：写入已在服务端生效，但不回写新品牌的目标，
      // 也不提示「已保存」以免被误认为是当前品牌的结果。
      if (siteId !== options.siteId()) return false
      targets.data.value = view
      toast.success(brandSavedMessage(nextSlotAt))
      options.onSaved?.(view)
      return true
    } catch (failure) {
      if (siteId !== options.siteId()) return false
      // 版本冲突：提示并重新加载，以最新配置重置草稿。
      if (failure instanceof ApiError && failure.status === 409 && !planLimit.message(failure)) {
        toast.error(TARGETS_CONFLICT_MESSAGE)
        void targets.reload()
        void catalog.reload()
        options.onConflict?.()
        return false
      }
      // 新勾选的手机 App 或网页端平台已不可用等：显示中文说明，不交给调用方显示后端原文。
      const message = monitoringSaveErrorMessage(failure)
      if (message) toast.error(message)
      else options.onError(failure)
      return false
    } finally {
      saving.value = false
    }
  }

  /** 取消：恢复为已保存配置。 */
  function reset() {
    if (ready.value) resetDraft()
  }

  return {
    baseline,
    draft,
    generation,
    dirty,
    selected,
    canEdit,
    canSave,
    saving,
    loading,
    error,
    following,
    estimate,
    estimateFor,
    estimateLoading,
    estimateFailed,
    currentEstimate,
    blocked,
    retryEstimate: estimateDraft,
    save,
    reset,
  }
}
