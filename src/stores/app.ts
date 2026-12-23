import { defineStore } from 'pinia'
import { computed, reactive, ref } from 'vue'
import { preferences } from '@/utils/storage'
export const useAppStore = defineStore('app', () => {
  const sidebarCollapsed = ref(preferences.get('sidebar-collapsed') === 'true')
  const mobileMenuOpen = ref(false)
  const sectionEntryFrom = reactive<Record<'team' | 'admin', string | null>>({
    team: null,
    admin: null,
  })
  const teamEntryFrom = computed(() => sectionEntryFrom.team)
  function setSectionEntryFrom(section: 'team' | 'admin', path: string | null) {
    sectionEntryFrom[section] = path
  }
  function toggleSidebar() {
    sidebarCollapsed.value = !sidebarCollapsed.value
    preferences.set('sidebar-collapsed', String(sidebarCollapsed.value))
  }
  return {
    sidebarCollapsed,
    mobileMenuOpen,
    toggleSidebar,
    teamEntryFrom,
    sectionEntryFrom,
    setSectionEntryFrom,
  }
})
