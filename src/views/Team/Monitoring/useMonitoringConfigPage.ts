import { computed, onScopeDispose, ref, watch } from 'vue'
import {
  onBeforeRouteLeave,
  onBeforeRouteUpdate,
  useRoute,
  useRouter,
  type LocationQuery,
} from 'vue-router'
import { toast } from 'vue-sonner'
import { collectionApi } from '@/api/collection'
import { teamApi, type TeamMonitoringConfig } from '@/api/team'
import { usePlanLimit } from '@/composables/usePlanLimit'
import { useResource } from '@/composables/useResource'
import { useBrandStore } from '@/stores/brand'
import { useUserStore } from '@/stores/user'
import { errorMessage } from '@/utils/request'
import { useBrandTargetsEditor } from '../useBrandTargetsEditor'
import {
  TEAM_MONITORING_TEXT,
  canEditBrandTargets,
  defaultBrandId,
  querySiteId,
  resolveSubject,
  type TeamMonitoringBrand,
} from './logic'
import { useFrequencyMode } from './useFrequencyMode'

/** 替换查询参数中的 siteId（保留其他深链参数）。 */
function withSiteId(query: LocationQuery, siteId: string | null): LocationQuery {
  const next: LocationQuery = { ...query }
  if (siteId) next.siteId = siteId
  else delete next.siteId
  return next
}

/**
 * 「大模型监控配置」页数据流：每个品牌单独配置，没有团队默认配置选项。品牌列表来自 GET /team/monitoring-config，
 * 目标目录按团队加载；配置对象来自查询参数 siteId，没有时默认打开顶栏当前品牌（不在列表中则第一个品牌），
 * 团队没有品牌时显示空状态。有未保存修改时切换品牌、离开页面或刷新先确认；切换团队时取消请求并去掉 siteId，不弹确认。
 * 写入后用 refresh() 原地替换品牌列表（不闪回加载态）。
 */
export function useMonitoringConfigPage() {
  const user = useUserStore()
  const brandStore = useBrandStore()
  const planLimit = usePlanLimit()
  const route = useRoute()
  const router = useRouter()

  const config = useResource(
    () => user.contextKey,
    (signal) => teamApi.monitoringConfig(signal),
  )
  const catalog = useResource(
    () => user.contextKey,
    (signal) => collectionApi.catalog(signal),
  )
  const view = computed<TeamMonitoringConfig | null>(() => config.data.value ?? null)
  /** 品牌监控配置：owner / admin / member。 */
  const canEditBrand = computed(() => canEditBrandTargets(user.currentTenant?.role))

  // ---------- 原地刷新 ----------
  /**
   * 写入后原地刷新（失败只提示，保留现有数据）。新的刷新或切换团队时取消上一次刷新，
   * 迟到响应按团队丢弃，避免较早的响应覆盖较新的数据。
   */
  let refreshController: AbortController | null = null
  function cancelRefresh() {
    refreshController?.abort()
    refreshController = null
  }
  async function refresh() {
    cancelRefresh()
    const controller = new AbortController()
    refreshController = controller
    const key = user.contextKey
    try {
      const next = await teamApi.monitoringConfig(controller.signal)
      if (!controller.signal.aborted && key === user.contextKey) config.data.value = next
    } catch (failure) {
      if (!controller.signal.aborted && key === user.contextKey) toast.error(errorMessage(failure))
    } finally {
      if (refreshController === controller) refreshController = null
    }
  }

  // ---------- 配置对象（品牌） ----------
  const resolution = computed(() => resolveSubject(route.query.siteId, view.value?.brands))
  const currentBrand = computed<TeamMonitoringBrand | null>(() =>
    resolution.value.kind === 'brand' ? resolution.value.brand : null,
  )
  const brandSiteId = computed(() => currentBrand.value?.siteId ?? '')
  const brandCount = computed(() => view.value?.brands.length ?? 0)
  /** 团队没有品牌（品牌列表已加载）。 */
  const noBrands = computed(() => view.value !== null && brandCount.value === 0)
  /** 品牌尚未选定（列表未加载、正在跳转到默认品牌或品牌不存在）。 */
  const subjectPending = computed(() => currentBrand.value === null && !noBrands.value)
  /** 跳过未保存确认（切换团队、页面自身的修正跳转）。 */
  let bypassGuard = false
  async function replaceQuery(siteId: string | null) {
    bypassGuard = true
    try {
      await router.replace({ query: withSiteId(route.query, siteId) })
    } finally {
      bypassGuard = false
    }
  }
  // 查询参数中的品牌不在本团队品牌列表中：提示并去掉 siteId（随后打开默认品牌）。
  watch(
    () => (resolution.value.kind === 'missing' ? resolution.value.siteId : ''),
    (missing) => {
      if (!missing) return
      toast.error(TEAM_MONITORING_TEXT.subjectMissing)
      void replaceQuery(null)
    },
    { immediate: true },
  )
  // 没有指定 siteId：打开顶栏当前品牌（不在本团队监控品牌列表中时取第一个品牌）。
  watch(
    [
      () => view.value?.brands,
      () => brandStore.currentBrandId,
      () => querySiteId(route.query.siteId),
    ],
    ([brands, currentId, siteId]) => {
      if (!brands || siteId) return
      const next = defaultBrandId(brands, currentId)
      if (next) void replaceQuery(next)
    },
    { immediate: true },
  )
  /** 切换品牌：写入 URL（可后退、可分享），未保存确认由路由守卫负责。 */
  function selectSubject(siteId: string) {
    if (siteId === querySiteId(route.query.siteId)) return
    void router.push({ query: withSiteId(route.query, siteId) })
  }
  /** 品牌时区（执行时间说明）；全局品牌列表中找不到时为 null。 */
  const brandTimeZone = computed(() => {
    const id = brandSiteId.value
    if (!id) return null
    return brandStore.brandList.find((item) => item.siteId === id)?.timeZone || null
  })

  // ---------- 编辑器 ----------
  const brandTargets = useResource(
    () => (brandSiteId.value ? `${user.contextKey}:${brandSiteId.value}` : ''),
    (signal) => collectionApi.targets(brandSiteId.value, signal),
  )
  const brandEditor = useBrandTargetsEditor({
    siteId: () => brandSiteId.value,
    targets: brandTargets,
    catalog,
    canEdit: () => canEditBrand.value,
    active: () => currentBrand.value !== null,
    onSaved: () => void refresh(),
    // 品牌目标已被他人修改：品牌列表一并刷新。
    onConflict: () => void refresh(),
    onError: (failure) => {
      if (!planLimit.notify(failure)) toast.error(errorMessage(failure))
    },
  })
  const baseline = brandEditor.baseline
  const draft = computed({
    get: () => brandEditor.draft.value,
    set: (value) => {
      // 保存中不接受修改：保存成功后草稿按服务端配置重置，期间的修改会被静默丢弃。
      if (!brandEditor.canEdit.value || brandEditor.saving.value) return
      brandEditor.draft.value = value
    },
  })
  const { canEdit, dirty, canSave, saving, selected } = brandEditor
  const editorLoading = brandEditor.loading
  const editorError = brandEditor.error
  /** 保存按钮旁的禁用原因（只在有修改时给出）。 */
  const saveHint = computed(() => {
    if (!canEdit.value || !dirty.value || saving.value) return ''
    if (selected.value === 0) return TEAM_MONITORING_TEXT.minSelection
    if (brandEditor.blocked.value) return '预估提示当前配置无法保存，请按提示调整'
    return ''
  })

  const frequency = useFrequencyMode({
    baseline: () => baseline.value,
    draft,
    resetKey: () => `brand:${brandSiteId.value}:${brandEditor.generation.value}`,
  })

  async function save() {
    if (!canSave.value) return
    // 已保存配置频率不一致时，保存为设置区所选的统一频率，与页面提示一致。
    frequency.unify()
    await brandEditor.save()
  }
  function cancel() {
    brandEditor.reset()
  }

  // ---------- 未保存拦截 ----------
  const discardOpen = ref(false)
  let discardResolve: ((ok: boolean) => void) | null = null
  /** 弹出「放弃未保存的修改？」；返回是否放弃。 */
  function confirmDiscard(): Promise<boolean> {
    discardResolve?.(false)
    discardOpen.value = true
    return new Promise((resolve) => {
      discardResolve = resolve
    })
  }
  function answerDiscard(ok: boolean) {
    discardOpen.value = false
    const resolve = discardResolve
    discardResolve = null
    resolve?.(ok)
  }
  /** 有未保存修改时确认；放弃后把离开的编辑器恢复为已保存配置（切回该品牌时不再带着旧草稿）。 */
  async function guard(): Promise<boolean> {
    if (bypassGuard || !dirty.value) return true
    const ok = await confirmDiscard()
    if (ok) cancel()
    return ok
  }
  onBeforeRouteUpdate(async (to, from) => {
    if (querySiteId(to.query.siteId) === querySiteId(from.query.siteId)) return true
    return guard()
  })
  onBeforeRouteLeave(() => guard())
  function onBeforeUnload(event: BeforeUnloadEvent) {
    if (!dirty.value) return
    event.preventDefault()
    // 旧浏览器需要设置 returnValue 才会提示。
    event.returnValue = ''
  }
  if (typeof window !== 'undefined') window.addEventListener('beforeunload', onBeforeUnload)

  // ---------- 切换团队 ----------
  function resetTransient() {
    cancelRefresh()
    answerDiscard(false)
    if (querySiteId(route.query.siteId)) void replaceQuery(null)
  }
  watch(() => user.contextKey, resetTransient, { flush: 'sync' })
  onScopeDispose(() => {
    cancelRefresh()
    answerDiscard(false)
    if (typeof window !== 'undefined') window.removeEventListener('beforeunload', onBeforeUnload)
  })

  return {
    config,
    catalog,
    view,
    subjectPending,
    noBrands,
    currentBrand,
    brandTimeZone,
    selectSubject,
    brandTargets,
    brandEditor,
    baseline,
    draft,
    canEdit,
    dirty,
    canSave,
    saving,
    selected,
    saveHint,
    editorLoading,
    editorError,
    frequency,
    save,
    cancel,
    discardOpen,
    answerDiscard,
    refresh,
  }
}
