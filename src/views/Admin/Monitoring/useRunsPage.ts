import { computed, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { toast } from 'vue-sonner'
import { adminMonitoringApi, type AdminMonitoringRunItem } from '@/api/adminMonitoring'
import { useCursorList } from '@/composables/useCursorList'
import { useUserStore } from '@/stores/user'
import {
  buildRunsQuery,
  EMPTY_RUN_FILTERS,
  hasRunFilters,
  monitoringErrorCode,
  monitoringErrorMessage,
  normalizeRunFilters,
  PAGE_SIZE,
  runFiltersFromQuery,
  runFiltersKey,
  runFiltersToQuery,
  systemFromQuery,
  type RunFilters,
} from './logic'

/**
 * 轮次页签（只读）：筛选同步到 URL（保留 system 开关），游标分页「加载更多」，不自动刷新。
 * 筛选、系统租户开关或会话变化即重置列表，迟到响应由 useCursorList 丢弃。
 */
export function useRunsPage() {
  const user = useUserStore()
  const route = useRoute()
  const router = useRouter()
  const filters = ref<RunFilters>(runFiltersFromQuery(route.query))
  const includeSystem = computed(() => systemFromQuery(route.query))
  const loadedKey = ref('')
  const currentKey = () => `${user.contextKey}:${runFiltersKey(filters.value, includeSystem.value)}`

  // 外部改 URL（例如从任务大盘点 Provider 跳过来、浏览器后退）时同步筛选。
  watch(
    () => route.query,
    (query) => {
      if (route.name !== 'AdminMonitoringRuns') return
      const next = runFiltersFromQuery(query)
      if (runFiltersKey(next, false) !== runFiltersKey(filters.value, false)) filters.value = next
    },
  )
  watch(
    filters,
    (value) => {
      const query = { ...runFiltersToQuery(value), ...(includeSystem.value ? { system: '1' } : {}) }
      const current = {
        ...runFiltersToQuery(runFiltersFromQuery(route.query)),
        ...(includeSystem.value ? { system: '1' } : {}),
      }
      if (JSON.stringify(query) !== JSON.stringify(current)) void router.replace({ query })
    },
    { deep: true },
  )

  const list = useCursorList<AdminMonitoringRunItem>(
    () => (user.userInfo?.userId ? currentKey() : ''),
    async (params, signal) => {
      const key = currentKey()
      const page = await adminMonitoringApi.runs(
        {
          ...buildRunsQuery(filters.value, includeSystem.value, Date.now()),
          cursor: params.cursor,
          limit: PAGE_SIZE,
        },
        signal,
      )
      if (key === currentKey()) loadedKey.value = key
      return page
    },
  )

  const loaded = computed(
    () => !!user.userInfo?.userId && loadedKey.value === currentKey() && !list.error.value,
  )
  const active = computed(() => hasRunFilters(filters.value))
  const errorText = computed(() =>
    list.failure.value ? monitoringErrorMessage(list.failure.value) : '',
  )
  watch(
    () => monitoringErrorCode(list.failure.value),
    (code) => {
      if (code !== 'INVALID_CURSOR') return
      toast.info(monitoringErrorMessage(list.failure.value))
      void list.reload()
    },
  )

  function update(next: RunFilters) {
    filters.value = normalizeRunFilters(next)
  }

  return {
    filters,
    list,
    loaded,
    active,
    errorText,
    includeSystem,
    update,
    clear: () => update({ ...EMPTY_RUN_FILTERS }),
  }
}
