import { computed, onScopeDispose, ref, shallowRef, watch } from 'vue'
import { toast } from 'vue-sonner'
import { useRoute, useRouter } from 'vue-router'
import { adminTenantsApi, type AdminTenant } from '@/api/adminTenants'
import { subscriptionApi } from '@/api/subscription'
import { useCursorList } from '@/composables/useCursorList'
import { useUserStore } from '@/stores/user'
import { PAGE_SIZE } from '@/views/Admin/Users/logic'
import {
  buildQuery,
  DEFAULT_DAYS,
  EMPTY_FILTERS,
  FALLBACK_PLAN_OPTIONS,
  filtersFromQuery,
  filtersKey,
  hasFilters,
  normalizeFilters,
  pageQuery,
  replaceRow,
  selectedFromQuery,
  tenantErrorCode,
  tenantErrorMessage,
  type TenantFilters,
} from './logic'

/**
 * 后台租户列表：筛选与打开的抽屉（`?tenant=`）同步到 URL，游标分页「加载更多」。
 * 筛选或会话变化即重置列表，迟到响应由 useCursorList 丢弃。
 */
export function useTenantsPage() {
  const user = useUserStore()
  const route = useRoute()
  const router = useRouter()
  const filters = ref<TenantFilters>(filtersFromQuery(route.query))
  /** 打开详情的租户；GUID 时写入 URL，夹具会话团队的非 GUID ID 只保留在内存里。 */
  const selectedId = ref<string | null>(selectedFromQuery(route.query))
  const loadedKey = ref('')
  const currentKey = () => `${user.contextKey}:${filtersKey(filters.value)}`

  // 筛选和抽屉一起写回，筛选变化不会丢掉 tenant。
  function syncUrl() {
    const query = pageQuery(filters.value, selectedId.value)
    const current = pageQuery(filtersFromQuery(route.query), selectedFromQuery(route.query))
    if (JSON.stringify(query) !== JSON.stringify(current)) void router.replace({ query })
  }
  watch([filters, selectedId], syncUrl, { deep: true })

  const list = useCursorList<AdminTenant>(
    () => (user.userInfo?.userId ? currentKey() : ''),
    async (params, signal) => {
      const key = currentKey()
      const page = await adminTenantsApi.list(
        { ...buildQuery(filters.value), cursor: params.cursor, limit: PAGE_SIZE },
        signal,
      )
      if (key === currentKey()) loadedKey.value = key
      return page
    },
  )

  const loaded = computed(
    () => !!user.userInfo?.userId && loadedKey.value === currentKey() && !list.error.value,
  )
  const active = computed(() => hasFilters(filters.value))
  const errorText = computed(() =>
    list.failure.value ? tenantErrorMessage(list.failure.value) : '',
  )
  const errorCode = computed(() => tenantErrorCode(list.failure.value))

  watch(errorCode, (code) => {
    if (code !== 'INVALID_CURSOR') return
    toast.info(tenantErrorMessage(list.failure.value))
    void list.reload()
  })

  function update(next: TenantFilters) {
    filters.value = normalizeFilters(next)
  }

  // 套餐下拉：进入页面读一次套餐目录；读取失败退回固定对照，不阻塞页面。
  const planOptions = shallowRef(FALLBACK_PLAN_OPTIONS)
  const plansController = new AbortController()
  void subscriptionApi
    .plans(plansController.signal)
    .then((plans) => {
      if (plansController.signal.aborted || !plans.length) return
      planOptions.value = plans.map((plan) => ({ value: plan.code, label: plan.name }))
      // URL 带来的套餐编码不在目录里：丢弃（后端会以 INVALID_QUERY 拒绝）。
      const code = filters.value.planCode
      if (code && !plans.some((plan) => plan.code === code))
        update({ ...filters.value, planCode: null })
    })
    .catch(() => {})
  onScopeDispose(() => plansController.abort())

  /** 每个租户最近一次单行刷新的序号：迟到的旧结果据此丢弃。 */
  const rowRefreshes = new Map<string, number>()
  /**
   * 单行刷新：按租户 ID 取回这一行并原位替换，不套用当前筛选（刚被冻结的行即使不再符合筛选也留在原位）。
   * 该行不在已加载列表里时什么都不做；刷新失败不打扰，下一次刷新列表会纠正。
   * 同一个租户接连刷新两次（超限提示后立刻确认成功）时只认最后发出的那一次，先发后到的旧结果丢弃。
   */
  async function refreshRow(tenantId: string) {
    if (!list.items.value.some((item) => item.tenantId === tenantId)) return
    const key = currentKey()
    const customWindow = filters.value.expiry === 'expiring' && filters.value.days !== DEFAULT_DAYS
    const ticket = (rowRefreshes.get(tenantId) ?? 0) + 1
    rowRefreshes.set(tenantId, ticket)
    try {
      const page = await adminTenantsApi.list({ tenantId, limit: 1 })
      // 期间列表已按新的筛选或会话重置，或者这一行又发出了更新的一次刷新：丢弃。
      if (key !== currentKey() || rowRefreshes.get(tenantId) !== ticket) return
      const row = page.items.find((item) => item.tenantId === tenantId)
      if (row) list.items.value = replaceRow(list.items.value, row, customWindow)
    } catch {
      // 忽略：行里的旧值保留。
    }
  }

  return {
    filters,
    list,
    selectedId,
    loaded,
    active,
    errorText,
    planOptions,
    update,
    refreshRow,
    clear: () => update({ ...EMPTY_FILTERS }),
  }
}
