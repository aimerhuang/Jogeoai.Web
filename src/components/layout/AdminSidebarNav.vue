<script setup lang="ts">
import { ADMIN_BACK_TITLE, ADMIN_ENTRY_FALLBACK, adminNavigation } from '@/router/adminNavigation'
import { useAppStore } from '@/stores/app'
import SectionSidebarNav from './SectionSidebarNav.vue'

const app = useAppStore()
</script>

<template>
  <SectionSidebarNav
    :title="ADMIN_BACK_TITLE"
    :back-to="app.sectionEntryFrom.admin || ADMIN_ENTRY_FALLBACK"
    :groups="adminNavigation"
  />
</template>
