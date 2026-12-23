<script setup lang="ts">
import { useRoute, useRouter } from 'vue-router'
import { WifiOff } from 'lucide-vue-next'
import { Button } from '@/components/ui/button'
import BrandLogo from '@/components/common/BrandLogo.vue'
import { safeRedirect } from '@/utils/format'
const router = useRouter(),
  route = useRoute()
function retry() {
  void router.replace(safeRedirect(route.query.redirect))
}
</script>

<template>
  <main class="flex min-h-screen flex-col items-center justify-center bg-background px-6">
    <BrandLogo class="mb-10" />
    <div class="w-full max-w-sm rounded-xl border bg-card p-8 text-center shadow-sm">
      <span
        class="mb-4 inline-flex size-12 items-center justify-center rounded-full bg-amber-50 text-amber-700"
      >
        <WifiOff class="size-6" />
      </span>
      <h1 class="text-base font-semibold">暂时无法连接服务</h1>
      <p class="mt-2 text-sm text-muted-foreground">
        恢复会话时遇到网络或服务故障。请检查网络后重试，不会丢失你的登录状态。
      </p>
      <Button class="mt-6 w-full" size="lg" @click="retry">重试</Button>
    </div>
  </main>
</template>
