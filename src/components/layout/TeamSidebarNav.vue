<script setup lang="ts">
import { computed, onMounted } from 'vue'
import SectionSidebarNav from './SectionSidebarNav.vue'
import type { SectionBadge } from './sectionBadge'
import { TEAM_BACK_TITLE, TEAM_ENTRY_FALLBACK, teamNavigation } from '@/router/teamNavigation'
import { useAppStore } from '@/stores/app'
import { useBrandStore } from '@/stores/brand'
import { useSubscriptionStore } from '@/stores/subscription'

const app = useAppStore(),
  brand = useBrandStore(),
  subscription = useSubscriptionStore()
// 成员数来自套餐用量；切换器已在团队变化时加载过，这里保证直接深链进入团队管理也能拿到。
onMounted(() => {
  if (subscription.current || subscription.loading) return
  void subscription.ensure()
})
/** 品牌角标：brandList 只含 active；加载中或失败时不显示，避免把 0 当成真实数量。 */
const brandCount = computed(() =>
  brand.loading || brand.error ? undefined : brand.brandList.length,
)
const memberCount = computed(() => {
  const current = subscription.current?.usage.members.current
  return current === undefined || current === null ? undefined : Number(current)
})
function badgeValue(badge: SectionBadge): number | undefined {
  if (badge === 'brands') return brandCount.value
  if (badge === 'members') return memberCount.value
  return undefined
}
</script>

<template>
  <SectionSidebarNav
    :title="TEAM_BACK_TITLE"
    :back-to="app.teamEntryFrom || TEAM_ENTRY_FALLBACK"
    :groups="teamNavigation"
    :badge-value="badgeValue"
  />
</template>
