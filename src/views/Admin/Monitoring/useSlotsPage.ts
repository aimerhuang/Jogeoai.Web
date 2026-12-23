import { computed, ref, shallowRef, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { toast } from 'vue-sonner'
import {
  adminMonitoringApi,
  type AdminMonitoringOverdueSchedule,
  type AdminMonitoringSlotItem,
  type AdminMonitoringSlotSummary,
} from '@/api/adminMonitoring'
import { useCursorList } from '@/composables/useCursorList'
import { useUserStore } from '@/stores/user'
import {
  buildOverdueQuery,
  buildSlotsQuery,
  EMPTY_SLOT_FILTERS,
  hasSlotFilters,
  monitoringErrorCode,
  monitoringErrorMessage,
  normalizeSlotFilters,
  PAGE_SIZE,
  reasonOptions,
  slotFiltersFromQuery,
  slotFiltersKey,
  slotFiltersToQuery,
  slotSummaryKey,
  systemFromQuery,
  type SlotFilters,
} from './logic'

/**
 * 计划时隙页签（只读）：筛选同步到 URL（保留 system 开关），游标分页，不自动刷新。
 * 当天汇总随每一页返回，只受日期与系统租户开关影响：换其他筛选时保留上一份汇总（原因选项不消失），
 * 换日期或开关时清空。逾期计划抽屉打开时才请求。
 */
export function useSlotsPage() {
  const user = useUserStore()
  const route = useRoute()
  const router = useRouter()
  const filters = ref<SlotFilters>(slotFiltersFromQuery(route.query))
  const includeSystem = computed(() => systemFromQuery(route.query))
  const loadedKey = ref('')
  const currentKey = () =>
    `${user.contextKey}:${slotFiltersKey(filters.value, includeSystem.value)}`
  const summaryKey = () =>
    `${user.contextKey}:${slotSummaryKey(filters.value, includeSystem.value)}`

  /** 当天汇总与它对应的键（日期 + 开关）。 */
  const summary = shallowRef<AdminMonitoringSlotSummary | null>(null)
  /** 后端回显的日期（默认今天时由此得知是哪一天）。 */
  const date = ref('')
  let summaryFor = ''

  watch(
    () => route.query,
    (query) => {
      if (route.name !== 'AdminMonitoringSlots') return
      const next = slotFiltersFromQuery(query)
      if (slotFiltersKey(next, false) !== slotFiltersKey(filters.value, false)) filters.value = next
    },
  )
  watch(
    filters,
    (value) => {
      const query = {
        ...slotFiltersToQuery(value),
        ...(includeSystem.value ? { system: '1' } : {}),
      }
      const current = {
        ...slotFiltersToQuery(slotFiltersFromQuery(route.query)),
        ...(includeSystem.value ? { system: '1' } : {}),
      }
      if (JSON.stringify(query) !== JSON.stringify(current)) void router.replace({ query })
    },
    { deep: true },
  )
  watch(summaryKey, (key) => {
    if (key === summaryFor) return
    summary.value = null
    date.value = ''
    summaryFor = ''
  })

  const list = useCursorList<AdminMonitoringSlotItem>(
    () => (user.userInfo?.userId ? currentKey() : ''),
    async (params, signal) => {
      const key = currentKey()
      const sKey = summaryKey()
      const page = await adminMonitoringApi.scheduleSlots(
        {
          ...buildSlotsQuery(filters.value, includeSystem.value),
          cursor: params.cursor,
          limit: PAGE_SIZE,
        },
        signal,
      )
      if (sKey === summaryKey()) {
        summary.value = page.summary
        date.value = page.date
        summaryFor = sKey
      }
      if (key === currentKey()) loadedKey.value = key
      return { items: page.items, nextCursor: page.nextCursor }
    },
  )

  const loaded = computed(
    () => !!user.userInfo?.userId && loadedKey.value === currentKey() && !list.error.value,
  )
  const active = computed(() => hasSlotFilters(filters.value))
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
  const reasons = computed(() => reasonOptions(summary.value?.skipReasons, filters.value.skipCode))

  function update(next: SlotFilters) {
    filters.value = normalizeSlotFilters(next)
  }

  // 逾期计划抽屉：打开时按系统租户开关请求，关闭后不再请求。
  const overdueOpen = ref(false)
  const overdue = useCursorList<AdminMonitoringOverdueSchedule>(
    () =>
      overdueOpen.value && user.userInfo?.userId
        ? `${user.contextKey}:overdue:${includeSystem.value}`
        : '',
    (params, signal) =>
      adminMonitoringApi.overdueSchedules(
        { ...buildOverdueQuery(includeSystem.value), cursor: params.cursor, limit: PAGE_SIZE },
        signal,
      ),
  )

  return {
    filters,
    list,
    loaded,
    active,
    errorText,
    includeSystem,
    summary,
    date,
    reasons,
    update,
    /** 清空日期以外的筛选。 */
    clear: () => update({ ...EMPTY_SLOT_FILTERS, date: filters.value.date }),
    overdueOpen,
    overdue,
  }
}
