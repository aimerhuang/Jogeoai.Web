<script setup lang="ts">
import { CircleDollarSign, Menu } from 'lucide-vue-next'
import { useRoute } from 'vue-router'
import { Button } from '@/components/ui/button'
import PageTabs from './PageTabs.vue'
const route = useRoute()
const emit = defineEmits<{ openMenu: [] }>()
</script>

<template>
  <!-- 顶栏只放页面标题、页面级 Tab 和可用入口；页面说明（route.meta.description）不在这里展示。 -->
  <header
    class="sticky top-0 z-20 flex h-14 items-center gap-4 border-b bg-card/95 px-4 backdrop-blur lg:px-6"
  >
    <Button
      variant="ghost"
      size="icon"
      class="lg:hidden"
      aria-label="打开菜单"
      @click="emit('openMenu')"
    >
      <Menu />
    </Button>
    <h1 class="min-w-0 shrink-0 truncate text-base font-semibold">{{ route.meta.title }}</h1>
    <!-- 页面级 Tab（父路由 meta.tabs）：宽屏放在标题右侧，窄屏由页面自己在顶部渲染一行。 -->
    <PageTabs class="ml-2 hidden md:flex" />
    <div class="ml-auto flex items-center gap-1">
      <Button variant="ghost" size="icon" as-child aria-label="计量中心">
        <RouterLink to="/team/metering" title="计量中心"><CircleDollarSign /></RouterLink>
      </Button>
    </div>
  </header>
</template>
