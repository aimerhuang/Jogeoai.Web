<script setup lang="ts">
import { ADMIN_BACK_TITLE, ADMIN_ENTRY_FALLBACK, adminNavigation } from '@/router/adminNavigation'
import { useAppStore } from '@/stores/app'
import { useSystemAlertsStore } from '@/stores/systemAlerts'
import SectionSidebarNav from './SectionSidebarNav.vue'
import type { SectionBadge } from './sectionBadge'

const app = useAppStore()
const alerts = useSystemAlertsStore()
const badgeValue = (badge: SectionBadge) => (badge === 'alerts' ? alerts.badge : undefined)
</script>

<template>
  <SectionSidebarNav
    :title="ADMIN_BACK_TITLE"
    :back-to="app.sectionEntryFrom.admin || ADMIN_ENTRY_FALLBACK"
    :groups="adminNavigation"
    :badge-value="badgeValue"
  />
</template>
