<script setup lang="ts">
import { computed } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { Eye } from 'lucide-vue-next'
import { Button } from '@/components/ui/button'
import BrandLogo from '@/components/common/BrandLogo.vue'
/**
 * 只读视角交接地址的落地页。正常情况下交接守卫已把片段收进 sessionStorage 并转到概览；
 * 能停在这里，说明链接无效（片段缺失、损坏，或不是当前登录的管理员创建的会话），
 * 或片段里的会话已过期（守卫带 `?expired=1`，没有写入任何只读状态）。
 */
const route = useRoute()
const router = useRouter()
const expired = computed(() => route.query.expired === '1')
function back() {
  void router.replace({ name: 'AdminTenants' })
}
</script>

<template>
  <main class="flex min-h-screen flex-col items-center justify-center bg-background px-6">
    <BrandLogo class="mb-10" />
    <div class="w-full max-w-sm rounded-xl border bg-card p-8 text-center shadow-sm">
      <span
        class="mb-4 inline-flex size-12 items-center justify-center rounded-full bg-muted text-muted-foreground"
      >
        <Eye class="size-6" />
      </span>
      <template v-if="expired">
        <h1 class="text-base font-semibold">只读视角链接已失效</h1>
        <p class="mt-2 text-sm text-muted-foreground">
          这个只读视角链接已失效，请回到后台重新进入。
        </p>
      </template>
      <template v-else>
        <h1 class="text-base font-semibold">只读查看链接无效</h1>
        <p class="mt-2 text-sm text-muted-foreground">
          链接不完整、已被使用过，或不是当前登录的管理员发起的。请回到后台，从租户详情或品牌目录重新进入。
        </p>
      </template>
      <Button class="mt-6 w-full" size="lg" @click="back">回到后台</Button>
    </div>
  </main>
</template>
