import { computed, onMounted, onScopeDispose, ref } from 'vue'
import { creditsApi, type CreditUsage } from '@/api/credits'
import { teamApi } from '@/api/team'
import { useResource } from '@/composables/useResource'
import { useBrandStore } from '@/stores/brand'
import { useSubscriptionStore } from '@/stores/subscription'
import { useUserStore } from '@/stores/user'
import { ApiError } from '@/utils/request'
import {
  breakdownRows,
  creditProgress,
  DEFAULT_TIME_ZONE,
  latestText,
  localDay,
  lowBalance,
  nextPlan,
  periodWindow,
  planStatus,
  quotaCards,
  typeChips,
  unlockEngines,
  usageSeries,
  usageStats,
  type PeriodPreset,
  type TypeFilter,
} from './logic'

/**
 * 计量中心：订阅 store（套餐、周期、用量）+ `/team/summary`（只取 enabledEngines）+ `/credits/usage`。
 * viewer 不请求用量；其他角色遇 403 记为 usageForbidden，积分卡与用量区显示角色受限说明而不报错。
 */
export function useMetering() {
  const store = useSubscriptionStore()
  const brand = useBrandStore()
  const user = useUserStore()

  // 相对时间与「今天」每分钟刷新一次；窗口 key 只在跨日时变化。
  const now = ref(new Date())
  const timer = setInterval(() => {
    now.value = new Date()
  }, 60_000)
  onScopeDispose(() => clearInterval(timer))

  onMounted(() => {
    void store.ensure()
  })

  const role = computed(() => user.currentTenant?.role ?? '')
  const isViewer = computed(() => role.value === 'viewer')
  const timeZone = computed(
    () =>
      brand.brandList[0]?.timeZone ||
      Intl.DateTimeFormat().resolvedOptions().timeZone ||
      DEFAULT_TIME_ZONE,
  )

  const current = computed(() => store.current)
  const status = computed(() => (current.value ? planStatus(current.value, now.value) : null))
  const next = computed(() => nextPlan(store.plans, current.value?.plan.code ?? null))
  const unlock = computed(() => unlockEngines(current.value?.plan ?? null, next.value))
  const quotas = computed(() => quotaCards(current.value?.usage))
  const progress = computed(() => creditProgress(current.value))
  const low = computed(() => lowBalance(current.value))
  const resetDay = computed(() =>
    progress.value?.resetAt ? localDay(progress.value.resetAt, timeZone.value) : null,
  )

  // 监控卡只需去重引擎列表；默认范围即可，不因周期切换重新请求。
  const summary = useResource(
    () => (user.contextKey && user.tenantId ? `${user.contextKey}:team-summary` : ''),
    (signal) => teamApi.summary({}, signal),
  )
  const enabledEngines = computed(() => summary.data.value?.enabledEngines ?? [])

  const hasPeriod = computed(() => !!current.value?.period)
  const preset = ref<PeriodPreset>('period')
  const window = computed(() =>
    current.value
      ? periodWindow(
          current.value,
          now.value,
          timeZone.value,
          hasPeriod.value ? preset.value : 'last30',
        )
      : null,
  )

  const typeFilter = ref<TypeFilter>('all')
  const usageForbidden = ref(false)
  const usage = useResource<CreditUsage | null>(
    () =>
      !isViewer.value && window.value && user.contextKey
        ? `${user.contextKey}:${window.value.from}:${window.value.to}:${timeZone.value}`
        : '',
    async (signal) => {
      try {
        const view = await creditsApi.usage(
          { from: window.value!.from, to: window.value!.to, timeZone: timeZone.value },
          signal,
        )
        usageForbidden.value = false
        return view
      } catch (failure) {
        if (failure instanceof ApiError && failure.status === 403) {
          usageForbidden.value = true
          return null
        }
        throw failure
      }
    },
  )
  const view = computed(() => usage.data.value ?? null)
  /** viewer 或后端 403：积分卡与用量区显示角色受限说明。 */
  const restricted = computed(() => isViewer.value || usageForbidden.value)

  const chips = computed(() => typeChips(view.value))
  const series = computed(() => usageSeries(view.value, typeFilter.value))
  const stats = computed(() => usageStats(view.value, typeFilter.value))
  const rows = computed(() => breakdownRows(view.value))
  const latest = computed(() => latestText(view.value?.latest, now.value))

  function setTypeFilter(value: TypeFilter) {
    typeFilter.value = chips.value.some((chip) => chip.value === value) ? value : 'all'
  }
  function setPreset(value: PeriodPreset) {
    preset.value = value
    typeFilter.value = 'all'
  }

  function reload() {
    now.value = new Date()
    void store.refresh()
    summary.reload()
    void usage.reload()
  }

  return {
    store,
    now,
    timeZone,
    isViewer,
    restricted,
    current,
    status,
    next,
    unlock,
    quotas,
    progress,
    low,
    resetDay,
    summary,
    enabledEngines,
    hasPeriod,
    preset,
    setPreset,
    window,
    typeFilter,
    setTypeFilter,
    chips,
    usage,
    view,
    series,
    stats,
    rows,
    latest,
    reload,
  }
}
