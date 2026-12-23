import { computed, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { toast } from 'vue-sonner'
import { brandApi } from '@/api/brand'
import { collectionApi } from '@/api/collection'
import { usePlanLimit } from '@/composables/usePlanLimit'
import { useResource } from '@/composables/useResource'
import { useBrandStore } from '@/stores/brand'
import { useSubscriptionStore } from '@/stores/subscription'
import { useUserStore } from '@/stores/user'
import { ApiError, errorMessage } from '@/utils/request'
import type { Brand } from '@/types'
import {
  brandLimit,
  competitorLimit,
  emptyForm,
  enabledEngines,
  filterBrands,
  patchHasChanges,
  REANALYSIS_NOTICE,
  subjectConfigChanged,
  toCompetitorForm,
  toCompetitorWrite,
  toForm,
  toPatch,
  validateCompetitor,
  validateForm,
  type BrandForm,
  type BrandFormErrors,
  type Competitor,
  type CompetitorForm,
  type CompetitorFormErrors,
} from './logic'

const CONFLICT_MESSAGE = '品牌信息已被更新，请刷新后重试'

/**
 * 品牌管理页数据流：自行拉取 active 品牌列表 → 选中品牌（路由参数 > 当前品牌 > 第一个）→
 * 并行加载品牌详情、竞品与监控目标（只展示已启用模型与跟随标记，配置入口跳转团队监控页）；所有写操作带 expectedVersion，
 * 409 版本冲突提示并重载，PLAN_LIMIT_EXCEEDED 交给 usePlanLimit。
 */
export function useBrandManagement() {
  const route = useRoute()
  const router = useRouter()
  const user = useUserStore()
  const brandStore = useBrandStore()
  const subscription = useSubscriptionStore()
  const planLimit = usePlanLimit()
  void subscription.ensure()

  const canEdit = computed(() => user.currentTenant?.role !== 'viewer')

  // ---------- 品牌列表 ----------
  const list = useResource(
    () => user.contextKey,
    async (signal) => {
      const items: Brand[] = []
      let cursor: string | undefined
      do {
        const page = await brandApi.list({ limit: 100, cursor }, signal)
        items.push(...page.items.filter((item) => item.status === 'active'))
        cursor = page.nextCursor ?? undefined
      } while (cursor)
      return items
    },
  )
  const brands = computed(() => list.data.value ?? [])
  const query = ref('')
  const filtered = computed(() => filterBrands(brands.value, query.value))

  const routeSiteId = computed(() =>
    typeof route.params.siteId === 'string' ? route.params.siteId : '',
  )
  const selectedId = computed(() => {
    const items = brands.value
    if (!items.length) return ''
    const preferred = [routeSiteId.value, brandStore.currentBrandId].find(
      (id) => id && items.some((brand) => brand.siteId === id),
    )
    return preferred ?? items[0]!.siteId
  })
  const onBrandsRoute = () => route.name === 'TeamBrands' || route.name === 'TeamBrandDetail'
  // 选中结果回写路由，便于刷新 / 分享时停留在同一品牌。
  watch(
    selectedId,
    (id) => {
      if (id && id !== routeSiteId.value && onBrandsRoute())
        void router.replace({ name: 'TeamBrandDetail', params: { siteId: id } })
    },
    { immediate: true },
  )
  function select(siteId: string) {
    if (siteId === selectedId.value) return
    void router.replace({ name: 'TeamBrandDetail', params: { siteId } })
  }

  // ---------- 选中品牌的资源 ----------
  const detailKey = () => (selectedId.value ? `${user.contextKey}:${selectedId.value}` : '')
  const detail = useResource(detailKey, () => brandApi.get(selectedId.value))
  const competitors = useResource(detailKey, async () => {
    const siteId = selectedId.value
    const items: Competitor[] = []
    let cursor: string | undefined
    do {
      const page = await brandApi.competitors(siteId, { limit: 100, cursor })
      items.push(...page.items)
      cursor = page.nextCursor ?? undefined
    } while (cursor)
    return items
  })
  const targets = useResource(detailKey, (signal) =>
    collectionApi.targets(selectedId.value, signal),
  )

  const brand = computed(
    () =>
      detail.data.value ?? brands.value.find((item) => item.siteId === selectedId.value) ?? null,
  )
  const activeCompetitors = computed(() =>
    (competitors.data.value ?? []).filter((item) => item.status === 'active'),
  )
  const brandLimitState = computed(() => brandLimit(subscription.current?.usage))
  const competitorLimitState = computed(() =>
    competitorLimit(
      subscription.current?.usage,
      selectedId.value,
      competitors.data.value ? activeCompetitors.value.length : undefined,
    ),
  )
  // 目录只用于标记已启用渠道是否已关闭；加载失败时不置灰，不影响摘要本身。
  const catalog = useResource(
    () => user.contextKey,
    (signal) => collectionApi.catalog(signal).catch(() => null),
  )
  const engines = computed(() => enabledEngines(targets.data.value, catalog.data.value))
  const dailyLimit = computed(() => {
    const value = Number(subscription.current?.plan.dailyMonitoringLimit)
    return Number.isFinite(value) ? value : null
  })
  const memberCount = computed(() => {
    const value = Number(subscription.current?.usage.members.current)
    return Number.isFinite(value) ? value : null
  })

  function reloadBrand() {
    void detail.reload()
    void competitors.reload()
    void targets.reload()
  }
  /** 409 优先判限额（也是 409），再按版本冲突处理；其余错误 toast 原文。 */
  function handleWriteError(failure: unknown) {
    if (planLimit.notify(failure)) return
    if (failure instanceof ApiError && failure.status === 409) {
      toast.error(CONFLICT_MESSAGE)
      reloadBrand()
      return
    }
    toast.error(errorMessage(failure))
  }
  function replaceBrand(updated: Brand) {
    detail.data.value = updated
    list.data.value = brands.value.map((item) => (item.siteId === updated.siteId ? updated : item))
    brandStore.updateBrand(updated)
  }

  // ---------- 品牌信息编辑 ----------
  const editing = ref(false)
  const form = ref<BrandForm>(emptyForm())
  const errors = ref<BrandFormErrors>({})
  const saving = ref(false)
  function startEdit() {
    if (!brand.value || !canEdit.value) return
    form.value = toForm(brand.value)
    errors.value = {}
    editing.value = true
  }
  function cancelEdit() {
    editing.value = false
    errors.value = {}
  }
  async function saveBrand() {
    const current = brand.value
    if (!current || saving.value) return
    errors.value = validateForm(form.value)
    if (Object.keys(errors.value).length) return
    const patch = toPatch(form.value, current)
    if (!patchHasChanges(patch)) {
      editing.value = false
      return
    }
    saving.value = true
    try {
      const updated = await brandApi.update(current.siteId, patch)
      replaceBrand(updated)
      editing.value = false
      toast.success(
        '品牌信息已保存',
        subjectConfigChanged(current.subjectConfigVersion, updated.subjectConfigVersion)
          ? { description: REANALYSIS_NOTICE }
          : undefined,
      )
    } catch (failure) {
      handleWriteError(failure)
    } finally {
      saving.value = false
    }
  }
  // ---------- 竞品 ----------
  const competitorsEditing = ref(false)
  // 切换品牌时丢弃未保存的编辑。
  watch(selectedId, () => {
    editing.value = false
    competitorsEditing.value = false
  })
  const competitorDialog = ref(false)
  const competitorTarget = ref<Competitor | null>(null)
  const competitorForm = ref<CompetitorForm>(toCompetitorForm(null))
  const competitorErrors = ref<CompetitorFormErrors>({})
  const competitorSaving = ref(false)
  const archiveTarget = ref<Competitor | null>(null)
  const archiving = ref(false)

  function openCompetitor(target: Competitor | null) {
    if (!canEdit.value) return
    if (!target && competitorLimitState.value.reached) return
    competitorTarget.value = target
    competitorForm.value = toCompetitorForm(target)
    competitorErrors.value = {}
    competitorDialog.value = true
  }
  async function afterCompetitorWrite(message: string) {
    // 竞品写入总会递增主体配置版本，Worker 随后自动重新分析。
    toast.success(message, { description: REANALYSIS_NOTICE })
    // 竞品属于主体配置：版本已递增，需重读品牌；用量计数随订阅刷新。
    void detail.reload()
    void competitors.reload()
    if (subscription.current) void subscription.refresh()
  }
  async function saveCompetitor() {
    const current = brand.value
    if (!current || competitorSaving.value) return
    competitorErrors.value = validateCompetitor(competitorForm.value)
    if (Object.keys(competitorErrors.value).length) return
    const body = toCompetitorWrite(competitorForm.value, current.subjectConfigVersion)
    competitorSaving.value = true
    try {
      const target = competitorTarget.value
      if (target) await brandApi.updateCompetitor(current.siteId, target.competitorId, body)
      else await brandApi.createCompetitor(current.siteId, body)
      competitorDialog.value = false
      await afterCompetitorWrite(target ? '竞品已更新' : '竞品已添加')
    } catch (failure) {
      handleWriteError(failure)
    } finally {
      competitorSaving.value = false
    }
  }
  function requestArchive(target: Competitor) {
    if (canEdit.value) archiveTarget.value = target
  }
  async function confirmArchive() {
    const current = brand.value
    const target = archiveTarget.value
    if (!current || !target || archiving.value) return
    archiving.value = true
    try {
      await brandApi.updateCompetitor(current.siteId, target.competitorId, {
        status: 'archived',
        expectedVersion: current.subjectConfigVersion,
      })
      archiveTarget.value = null
      await afterCompetitorWrite('竞品已停用')
    } catch (failure) {
      handleWriteError(failure)
    } finally {
      archiving.value = false
    }
  }

  // ---------- 监控目标（只读展示；配置在 /team/monitoring?siteId=…） ----------
  /** 品牌当前跟随团队默认监控配置；目标未加载时为 null。 */
  const targetsFollowing = computed(() =>
    targets.data.value ? targets.data.value.followsTeamDefault === true : null,
  )

  // ---------- 页头动作 ----------
  function addBrand() {
    if (!canEdit.value || brandLimitState.value.reached) return
    void router.push('/team/brands/new')
  }
  function enterWorkspace() {
    const current = brand.value
    if (!current) return
    if (brandStore.brandList.some((item) => item.siteId === current.siteId))
      brandStore.setCurrentBrand(current.siteId)
    else brandStore.addBrand(current)
    void router.push('/overview')
  }

  return {
    canEdit,
    list,
    brands,
    filtered,
    query,
    selectedId,
    select,
    detail,
    competitors,
    targets,
    brand,
    activeCompetitors,
    brandLimitState,
    competitorLimitState,
    engines,
    dailyLimit,
    memberCount,
    targetsFollowing,
    reloadBrand,
    editing,
    form,
    errors,
    saving,
    startEdit,
    cancelEdit,
    saveBrand,
    competitorsEditing,
    competitorDialog,
    competitorTarget,
    competitorForm,
    competitorErrors,
    competitorSaving,
    archiveTarget,
    archiving,
    openCompetitor,
    saveCompetitor,
    requestArchive,
    confirmArchive,
    addBrand,
    enterWorkspace,
  }
}
