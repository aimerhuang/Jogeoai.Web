import { computed, ref, watch } from 'vue'
import { withoutLegacyScope } from '@/utils/collectionScope'
import { useRoute, useRouter } from 'vue-router'
import { collectionApi } from '@/api/collection'
import { teamApi } from '@/api/team'
import { useResource } from '@/composables/useResource'
import { useBrandStore } from '@/stores/brand'
import { useUserStore } from '@/stores/user'
import {
  DEFAULT_PAGE_SIZE,
  engineOptions,
  filterRows,
  isLegacyApiError,
  LEGACY_API_MESSAGE,
  paginate,
  presetColumns,
  resolveTimeZone,
  stateFromQuery,
  stateToQuery,
  summaryParams,
  type OverviewState,
  type PageSize,
} from './logic'

/**
 * 团队视图数据流：筛选（同步到路由 query）→ 团队汇总一次请求 → 客户端按品牌过滤、预设选列、分页。
 * 时区取第一个品牌的 timeZone（与后端默认一致），品牌列表仍在加载时暂不请求，避免时区变化触发二次请求。
 */
export function useTeamOverview() {
  const user = useUserStore(),
    brand = useBrandStore()
  const route = useRoute(),
    router = useRouter()

  const state = ref<OverviewState>(stateFromQuery(route.query))
  // 旧链接里的渠道 / 设备参数与 provider:engine 形式的模型值：初始化时改写为规范 query。
  if (
    withoutLegacyScope(route.query, ['collectionScope']) ||
    (route.query.engine ?? '') !== state.value.engine
  )
    void router.replace({ query: stateToQuery(state.value) })
  const page = ref(1)
  const pageSize = ref<PageSize>(DEFAULT_PAGE_SIZE)
  const reloadStamp = ref(0)
  /** 运行中的 API 没有 `/team/summary`（404）。 */
  const legacyApi = ref(false)

  watch(
    state,
    (value) => {
      const query = stateToQuery(value)
      const current = stateToQuery(stateFromQuery(route.query))
      if (JSON.stringify(query) !== JSON.stringify(current)) void router.replace({ query })
    },
    { deep: true },
  )
  watch(
    [() => state.value.range, () => state.value.engine, () => state.value.siteId, pageSize],
    () => {
      page.value = 1
    },
  )

  const timeZone = computed(() => resolveTimeZone(brand.brandList[0]?.timeZone))
  const ready = computed(() => Boolean(user.tenantId) && !brand.loading)

  const summary = useResource(
    () =>
      ready.value
        ? [
            user.contextKey,
            state.value.range,
            state.value.engine,
            state.value.siteId,
            timeZone.value,
            reloadStamp.value,
          ].join('|')
        : '',
    async (signal) => {
      legacyApi.value = false
      try {
        // 每次请求重新取「现在」，刷新或切换筛选时不沿用旧窗口。
        return await teamApi.summary(summaryParams(state.value, new Date(), timeZone.value), signal)
      } catch (failure) {
        if (isLegacyApiError(failure)) {
          legacyApi.value = true
          throw new Error(LEGACY_API_MESSAGE)
        }
        throw failure
      }
    },
  )

  // 采集目录只随团队上下文加载一次；失败只禁用大模型下拉。
  const catalog = useResource(
    () => (user.tenantId ? user.contextKey : ''),
    (signal) => collectionApi.catalog(signal),
  )
  const engines = computed(() => engineOptions([
    ...(catalog.data.value ?? []),
    ...(summary.data.value?.brands ?? []).flatMap(row => row.observedPlatforms ?? []),
  ]))

  // 品牌下拉优先用品牌 store（只含 active 品牌）；store 为空时退回汇总返回的品牌行。
  const brands = computed(() => {
    const list = brand.brandList.length
      ? brand.brandList.map((item) => ({ value: item.siteId, label: item.name }))
      : (summary.data.value?.brands ?? []).map((item) => ({ value: item.siteId, label: item.name }))
    return list
  })

  const rows = computed(() => filterRows(summary.data.value?.brands ?? [], state.value.siteId))
  const columns = computed(() => presetColumns(state.value.preset))
  const paged = computed(() => paginate(rows.value, page.value, pageSize.value))
  const totalBrands = computed(() =>
    summary.data.value ? Number(summary.data.value.totals.brands) : null,
  )

  function reload() {
    reloadStamp.value++
  }

  return {
    state,
    page,
    pageSize,
    timeZone,
    summary,
    legacyApi,
    catalog,
    engines,
    brands,
    rows,
    columns,
    paged,
    totalBrands,
    reload,
  }
}
