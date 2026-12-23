import { computed, ref, watch } from 'vue'
import { toast } from 'vue-sonner'
import { useRoute, useRouter } from 'vue-router'
import { adminUsersApi, type AdminUser, type AdminUserDetail } from '@/api/adminUsers'
import { useCursorList } from '@/composables/useCursorList'
import { useUserStore } from '@/stores/user'
import {
  buildQuery,
  EMPTY_FILTERS,
  filtersFromQuery,
  filtersKey,
  filtersToQuery,
  hasFilters,
  normalizeFilters,
  PAGE_SIZE,
  patchRow,
  selectedFromQuery,
  userErrorCode,
  userErrorMessage,
  type UserFilters,
} from './logic'

/**
 * 后台用户列表：筛选与打开的抽屉（`?user=`）同步到 URL，游标分页「加载更多」。
 * 筛选或会话变化即重置列表，迟到响应由 useCursorList 丢弃。
 */
export function useUsersPage() {
  const user = useUserStore()
  const route = useRoute()
  const router = useRouter()
  const filters = ref<UserFilters>(filtersFromQuery(route.query))
  /** 打开详情的用户；GUID 时写入 URL，夹具的非 GUID 账号只保留在内存里。 */
  const selectedId = ref<string | null>(selectedFromQuery(route.query))
  const loadedKey = ref('')
  const currentKey = () => `${user.contextKey}:${filtersKey(filters.value)}`

  function syncUrl() {
    const query: Record<string, string> = { ...filtersToQuery(filters.value) }
    const selected = selectedFromQuery({ user: selectedId.value })
    if (selected) query.user = selected
    const current: Record<string, string> = { ...filtersToQuery(filtersFromQuery(route.query)) }
    const currentSelected = selectedFromQuery(route.query)
    if (currentSelected) current.user = currentSelected
    if (JSON.stringify(query) !== JSON.stringify(current)) void router.replace({ query })
  }
  watch([filters, selectedId], syncUrl, { deep: true })

  const list = useCursorList<AdminUser>(
    () => (user.userInfo?.userId ? currentKey() : ''),
    async (params, signal) => {
      const key = currentKey()
      const page = await adminUsersApi.list(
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
  const errorText = computed(() => (list.failure.value ? userErrorMessage(list.failure.value) : ''))
  const errorCode = computed(() => userErrorCode(list.failure.value))

  watch(errorCode, (code) => {
    if (code !== 'INVALID_CURSOR') return
    toast.info(userErrorMessage(list.failure.value))
    void list.reload()
  })

  function update(next: UserFilters) {
    filters.value = normalizeFilters(next)
  }
  /** 详情刷新后同步对应的列表行。 */
  function syncRow(detail: AdminUserDetail) {
    if (list.items.value.some((item) => item.userId === detail.userId))
      list.items.value = patchRow(list.items.value, detail)
  }

  return {
    filters,
    list,
    selectedId,
    loaded,
    active,
    errorText,
    update,
    syncRow,
    myUserId: computed(() => user.userInfo?.userId ?? null),
    clear: () => update({ ...EMPTY_FILTERS }),
  }
}
