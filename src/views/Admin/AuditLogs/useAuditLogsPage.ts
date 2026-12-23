import { computed, ref, shallowRef, watch } from 'vue'
import { toast } from 'vue-sonner'
import { useRoute, useRouter } from 'vue-router'
import { auditLogsApi, type AuditLog } from '@/api/auditLogs'
import { useCursorList } from '@/composables/useCursorList'
import { useUserStore } from '@/stores/user'
import { formatRangeLabel, rangeDates } from '@/views/Insights/logic'
import {
  AUDIT_TIME_ZONE,
  auditErrorCode,
  auditErrorMessage,
  buildQuery,
  DEFAULT_AUDIT_PRESET,
  EMPTY_FILTERS,
  filterTags,
  filtersFromQuery,
  filtersKey,
  filtersToQuery,
  hasFilters,
  normalizeFilters,
  PAGE_SIZE,
  removeFilter,
  withActor,
  withTenant,
  type AuditFilters,
  type FilterTagKey,
} from './logic'

/** 后台审计日志页：筛选（与 URL 同步）+ 游标分页。筛选或会话变化即重置列表，迟到响应由 useCursorList 丢弃。 */
export function useAuditLogsPage() {
  const user = useUserStore()
  const route = useRoute()
  const router = useRouter()
  const filters = ref<AuditFilters>(filtersFromQuery(route.query))
  const selected = shallowRef<AuditLog | null>(null)
  /** 最近一次成功加载的列表 key；与当前 key 相同才算「已加载」，用于区分未加载与空列表。 */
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

  const list = useCursorList<AuditLog>(
    () => (user.userInfo?.userId ? currentKey() : ''),
    async (params, signal) => {
      const key = currentKey()
      const page = await auditLogsApi.list(
        {
          ...buildQuery(filters.value, user.userInfo?.userId),
          cursor: params.cursor,
          limit: PAGE_SIZE,
        },
        signal,
      )
      // 迟到响应已被 useCursorList 丢弃；这里只在 key 仍一致时标记已加载。
      if (key === currentKey()) loadedKey.value = key
      return page
    },
  )

  const loaded = computed(
    () => !!user.userInfo?.userId && loadedKey.value === currentKey() && !list.error.value,
  )
  const active = computed(() => hasFilters(filters.value))
  const errorText = computed(() =>
    list.failure.value ? auditErrorMessage(list.failure.value) : '',
  )
  const errorCode = computed(() => auditErrorCode(list.failure.value))
  const rangeLabel = computed(() => {
    const range = filters.value.range
    if (!range) return ''
    const { from, to } = rangeDates(range, AUDIT_TIME_ZONE)
    return formatRangeLabel(from, to, Number(from.slice(0, 4)))
  })
  const tags = computed(() => filterTags(filters.value, list.items.value, rangeLabel.value))

  // 游标失效：后端 400 INVALID_CURSOR 时从第一页重新加载一次（提示文案由 errorText 给出）。
  watch(errorCode, (code) => {
    if (code !== 'INVALID_CURSOR') return
    toast.info(auditErrorMessage(list.failure.value))
    void list.reload()
  })

  function update(next: AuditFilters) {
    filters.value = normalizeFilters(next)
  }
  const userId = () => user.userInfo?.userId

  return {
    filters,
    list,
    selected,
    loaded,
    active,
    errorText,
    errorCode,
    tags,
    rangeLabel,
    update,
    clear: () => update({ ...EMPTY_FILTERS }),
    removeTag: (key: FilterTagKey) => update(removeFilter(filters.value, key)),
    filterByActor: (row: AuditLog) => update(withActor(filters.value, row.actor, userId())),
    filterByTenant: (row: AuditLog) => update(withTenant(filters.value, row)),
    defaultRange: () => ({ preset: DEFAULT_AUDIT_PRESET }),
  }
}
