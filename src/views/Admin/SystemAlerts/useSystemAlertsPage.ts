import { computed, ref, shallowRef, watch } from 'vue'
import { toast } from 'vue-sonner'
import { useRoute, useRouter } from 'vue-router'
import { systemAlertsApi, type SystemAlert, type SystemAlertStatus } from '@/api/systemAlerts'
import { useCursorList } from '@/composables/useCursorList'
import { useSystemAlertsStore } from '@/stores/systemAlerts'
import { useUserStore } from '@/stores/user'
import {
  alertErrorCode,
  alertErrorMessage,
  applyUpdate,
  buildQuery,
  DEFAULT_FILTERS,
  filtersFromQuery,
  filtersKey,
  filtersToQuery,
  hasFilters,
  needsReload,
  PAGE_SIZE,
  type AlertFilters,
} from './logic'

/** 后台系统告警页：筛选（与 URL 同步）+ 游标分页 + 处理。筛选或会话变化即重置列表，迟到响应由 useCursorList 丢弃。 */
export function useSystemAlertsPage() {
  const user = useUserStore()
  const badge = useSystemAlertsStore()
  const route = useRoute()
  const router = useRouter()
  const filters = ref<AlertFilters>(filtersFromQuery(route.query))
  const selected = shallowRef<SystemAlert | null>(null)
  /** 最近一次成功加载的列表 key；与当前 key 相同才算「已加载」，用于区分未加载与空列表。 */
  const loadedKey = ref('')
  const currentKey = () => `${user.contextKey}:${filtersKey(filters.value)}`

  watch(filters, (value) => {
    const query = filtersToQuery(value)
    const current = filtersToQuery(filtersFromQuery(route.query))
    if (JSON.stringify(query) !== JSON.stringify(current)) void router.replace({ query })
  })

  const list = useCursorList<SystemAlert>(
    () => (user.userInfo?.userId ? currentKey() : ''),
    async (params, signal) => {
      const key = currentKey()
      const page = await systemAlertsApi.list(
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
    list.failure.value ? alertErrorMessage(list.failure.value) : '',
  )

  // 游标失效：从第一页重新加载一次。
  watch(list.failure, (failure) => {
    if (alertErrorCode(failure) !== 'INVALID_CURSOR') return
    toast.info(alertErrorMessage(failure))
    void list.reload()
  })

  function update(patch: Partial<AlertFilters>) {
    filters.value = { ...filters.value, ...patch }
  }
  /** 手动刷新：列表与角标一起更新。 */
  function refresh() {
    void list.reload()
    void badge.refresh()
  }

  const saving = ref(false)
  const saveError = ref('')
  function open(row: SystemAlert | null) {
    selected.value = row
    saveError.value = ''
  }
  /** 标记已处理或重新打开：原位更新列表与抽屉，并立即刷新角标。 */
  async function setStatus(row: SystemAlert, status: SystemAlertStatus, note = '') {
    if (saving.value) return
    saving.value = true
    saveError.value = ''
    try {
      const updated = await systemAlertsApi.setStatus(row.id, status, note.trim())
      const before = list.items.value
      list.items.value = applyUpdate(before, updated, filters.value)
      // 已加载的行都处理完、后面还有：接着取，避免显示成空列表。
      const emptied = before.length > 0 && !list.items.value.length && !!list.nextCursor.value
      if (emptied || needsReload(before, updated, filters.value)) void list.reload()
      if (selected.value?.id === updated.id) selected.value = updated
      toast.success(status === 'resolved' ? '已标记为已处理' : '已重新打开')
      void badge.refresh()
    } catch (failure) {
      // 抽屉已关闭或换了一条时，错误改用提示显示，不挂到别的告警上。
      if (selected.value?.id === row.id) saveError.value = alertErrorMessage(failure)
      else toast.error(alertErrorMessage(failure))
    } finally {
      saving.value = false
    }
  }

  return {
    filters,
    list,
    selected,
    loaded,
    active,
    errorText,
    saving,
    saveError,
    open,
    update,
    clear: () => update(DEFAULT_FILTERS),
    refresh,
    setStatus,
  }
}
