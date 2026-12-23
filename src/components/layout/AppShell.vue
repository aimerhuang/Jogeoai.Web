<script setup lang="ts">
import { ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { Sheet, SheetContent, SheetTitle } from '@/components/ui/sheet'
import { TooltipProvider } from '@/components/ui/tooltip'
import AppSidebar from './AppSidebar.vue'
import AppTopbar from './AppTopbar.vue'
import TenantFrozenBanner from './TenantFrozenBanner.vue'
import AdminViewBanner from './AdminViewBanner.vue'
import AdminViewSessionDialog from './AdminViewSessionDialog.vue'
import { useBrandStore } from '@/stores/brand'
import { useOnboardingStore } from '@/stores/onboarding'
import { useUserStore } from '@/stores/user'
import { usePromptBadge } from '@/composables/usePromptBadge'

const user = useUserStore(),
  brand = useBrandStore(),
  onboarding = useOnboardingStore()
const route = useRoute(),
  router = useRouter()
const menuOpen = ref(false)
// 角标只在壳层请求一次，桌面侧边栏与窄屏抽屉共用同一份数据。
const { enabledCount } = usePromptBadge()

// 团队/会话上下文变化时重新加载品牌列表；store 内部会取消旧请求并清空旧数据。
watch(
  () => user.contextKey,
  () => {
    void brand.loadBrandList()
  },
  { immediate: true },
)
watch(
  () => route.fullPath,
  () => {
    menuOpen.value = false
  },
)

async function changeTenant(id: string) {
  // 只读管理员视角下不能切换团队（切换器与用户卡也不提供入口）。
  if (user.adminView || id === user.tenantId) return
  menuOpen.value = false
  user.selectTenant(id)
  try {
    await onboarding.load()
    if (onboarding.required) await router.replace('/onboarding')
  } catch {
    await router.replace({ name: 'SessionUnavailable', query: { redirect: route.fullPath } })
  }
}
</script>

<template>
  <TooltipProvider :delay-duration="200">
    <div class="flex min-h-screen bg-background">
      <aside class="fixed inset-y-0 left-0 z-30 hidden w-[260px] border-r lg:block">
        <AppSidebar :enabled-count="enabledCount" @change-tenant="changeTenant" />
      </aside>
      <Sheet v-model:open="menuOpen">
        <SheetContent side="left" class="w-[280px] p-0" :show-close-button="false">
          <SheetTitle class="sr-only">导航</SheetTitle>
          <AppSidebar :enabled-count="enabledCount" @change-tenant="changeTenant" />
        </SheetContent>
      </Sheet>
      <div class="flex min-w-0 flex-1 flex-col lg:pl-[260px]">
        <AppTopbar @open-menu="menuOpen = true" />
        <!-- 跨租户只读管理员视角：不可关闭的横幅（含目标团队的冻结提示）与「续期 / 退出」对话框；普通标签页不渲染。 -->
        <AdminViewBanner />
        <AdminViewSessionDialog />
        <!-- 当前团队被冻结时的只读提示；后台页面与只读视角不显示（组件内判断）。 -->
        <TenantFrozenBanner />
        <main class="flex-1 px-4 py-5 lg:px-6">
          <!-- 与旧 MainLayout 一致：团队/品牌切换时强制重建页面，避免旧上下文数据残留。 -->
          <RouterView v-slot="{ Component }">
            <component
              :is="Component"
              :key="`${user.contextKey}:${route.meta.requiresBrand ? brand.currentBrandId : ''}`"
            />
          </RouterView>
        </main>
      </div>
    </div>
  </TooltipProvider>
</template>
