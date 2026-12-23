import { computed, ref, watch } from 'vue'
import { toast } from 'vue-sonner'
import { useRoute, useRouter } from 'vue-router'
import { adminSitesApi, type AdminSite } from '@/api/adminSites'
import { useCursorList } from '@/composables/useCursorList'
import { useUserStore } from '@/stores/user'
import { PAGE_SIZE } from '@/views/Admin/Users/logic'
import {
  buildQuery,
  EMPTY_FILTERS,
  filtersFromQuery,
  filtersKey,
  filtersToQuery,
  hasFilters,
  normalizeFilters,
  siteErrorCode,
  siteErrorMessage,
  tenantFilterLabel,
  type SiteFilters,
} from './logic'

/**
 * 后台品牌目录（只读）：筛选同步到 URL，游标分页「加载更多」。
 * 筛选或会话变化即重置列表，迟到响应由 useCursorList 丢弃。
 */
export function useSitesPage() {
  const user = useUserStore()
  const route = useRoute()
  const router = useRouter()
  const filters = ref<SiteFilters>(filtersFromQuery(route.query))
  const loadedKey = ref('')
  const currentKey = () => `${user.contextKey}:${filtersKey(filters.value)}`

  watch(
    filters,
    (value) => {
      const query = filtersToQuery(value)
      const current = filtersToQuery(filtersFromQuery(route.query))
      if (JSON.stringify(query) !== JSON.stringify(current)) void router.replace({ query })
    },
    { deep: true },
  )

  const list = useCursorList<AdminSite>(
    () => (user.userInfo?.userId ? currentKey() : ''),
    async (params, signal) => {
      const key = currentKey()
      const page = await adminSitesApi.list(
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
  const errorText = computed(() => (list.failure.value ? siteErrorMessage(list.failure.value) : ''))
  const errorCode = computed(() => siteErrorCode(list.failure.value))

  watch(errorCode, (code) => {
    if (code !== 'INVALID_CURSOR') return
    toast.info(siteErrorMessage(list.failure.value))
    void list.reload()
  })

  function update(next: SiteFilters) {
    filters.value = normalizeFilters(next)
  }

  // 租户条件的名称：从已加载的行里记下来，列表重新加载（暂时没有行）时不退回显示 ID。
  const remembered = ref<{ tenantId: string; name: string } | null>(null)
  function remember(row: Pick<AdminSite, 'tenantId' | 'tenantName'> | undefined) {
    if (row?.tenantName) remembered.value = { tenantId: row.tenantId, name: row.tenantName }
  }
  watch([() => filters.value.tenantId, list.items], ([tenantId, items]) => {
    if (tenantId) remember(items.find((row) => row.tenantId === tenantId))
  })
  const tenantLabel = computed(() =>
    filters.value.tenantId
      ? tenantFilterLabel(filters.value.tenantId, list.items.value, remembered.value)
      : null,
  )

  /** 行内「只看该租户的品牌」。 */
  function filterByTenant(row: AdminSite) {
    remember(row)
    update({ ...filters.value, tenantId: row.tenantId })
  }

  return {
    filters,
    list,
    loaded,
    active,
    errorText,
    tenantLabel,
    update,
    filterByTenant,
    clearTenant: () => update({ ...filters.value, tenantId: null }),
    clear: () => update({ ...EMPTY_FILTERS }),
  }
}
