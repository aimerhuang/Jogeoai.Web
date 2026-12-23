import { computed } from 'vue'
import { teamApi } from '@/api/team'
import { useResource } from '@/composables/useResource'
import { useSubscriptionStore } from '@/stores/subscription'
import { useUserStore } from '@/stores/user'
import { ApiError } from '@/utils/request'
import {
  brandCard,
  memberCard,
  meteringCard,
  monitoringCard,
  promptGroupCard,
  subscriptionStartedText,
  teamInitial,
} from './logic'

export const SUMMARY_OUTDATED_MESSAGE = '后端版本过旧，暂无法读取团队汇总，请升级 API 后重试。'

/**
 * 团队设置页数据：订阅 store（套餐、用量、起始时间）+ `GET /team/summary` 默认范围的合计与启用引擎。
 * 汇总按 user.contextKey 失效；切换团队时 AppShell 会重建页面，订阅 store 自行重置。
 */
export function useTeamSettings() {
  const user = useUserStore()
  const subscription = useSubscriptionStore()
  void subscription.ensure()

  const summary = useResource(
    () => user.contextKey,
    async (signal) => {
      try {
        return await teamApi.summary({}, signal)
      } catch (failure) {
        // 旧版 API 尚无 /team/summary：按版本过旧提示，而不是通用的「资源不存在」。
        if (failure instanceof ApiError && failure.status === 404)
          throw new Error(SUMMARY_OUTDATED_MESSAGE)
        throw failure
      }
    },
  )

  const current = computed(() => subscription.current)
  const teamName = computed(() => user.currentTenant?.tenantName ?? '')
  const initial = computed(() => teamInitial(teamName.value))
  const planName = computed(() => current.value?.plan.name ?? '')
  const startedText = computed(() => subscriptionStartedText(current.value))
  /** 首屏加载：任一数据源在途且尚无数据。 */
  const loading = computed(
    () =>
      (subscription.loading && !current.value) || (summary.loading.value && !summary.data.value),
  )
  const error = computed(() => subscription.error || summary.error.value)
  const cards = computed(() => ({
    brands: brandCard(current.value?.usage, summary.data.value?.totals),
    monitoring: monitoringCard(summary.data.value, current.value?.plan),
    promptGroups: promptGroupCard(summary.data.value?.totals),
    members: memberCard(current.value?.usage),
    metering: meteringCard(current.value),
  }))

  function reload() {
    if (subscription.error || !current.value) void subscription.refresh()
    void summary.reload()
  }

  return {
    teamName,
    initial,
    planName,
    startedText,
    loading,
    error,
    summaryLoaded: computed(() => !!summary.data.value),
    cards,
    reload,
  }
}
