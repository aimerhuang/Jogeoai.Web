<script setup lang="ts">
import { useRoute } from 'vue-router'
import SidebarNav from './SidebarNav.vue'
import AdminSidebarNav from './AdminSidebarNav.vue'
import TeamSidebarNav from './TeamSidebarNav.vue'
import TenantBrandSwitcher from './TenantBrandSwitcher.vue'
import UserCard from './UserCard.vue'
defineProps<{ enabledCount?: number }>()
const emit = defineEmits<{ changeTenant: [tenantId: string] }>()
// 团队管理及其子路由（meta.sidebar 由父路由声明并合并）整体替换为二级侧栏；切换器与用户卡保持不变。
const route = useRoute()
</script>

<template>
  <div class="flex h-full flex-col bg-card">
    <div class="px-3 pt-4 pb-2">
      <TenantBrandSwitcher @change-tenant="emit('changeTenant', $event)" />
    </div>
    <div class="flex-1 overflow-y-auto px-3 py-3">
      <TeamSidebarNav v-if="route.meta.sidebar === 'team'" />
      <AdminSidebarNav v-else-if="route.meta.sidebar === 'admin'" />
      <SidebarNav v-else :enabled-count="enabledCount" />
    </div>
    <div class="border-t px-3 py-3">
      <UserCard @change-tenant="emit('changeTenant', $event)" />
    </div>
  </div>
</template>
