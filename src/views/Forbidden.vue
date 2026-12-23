<script setup lang="ts">
import { computed } from 'vue'
import { useRoute } from 'vue-router'
import { ShieldAlert } from 'lucide-vue-next'
import { Button } from '@/components/ui/button'
const route = useRoute()
const from = computed(() => (typeof route.query.from === 'string' ? route.query.from : ''))
</script>

<template>
  <section class="flex min-h-[60vh] flex-col items-center justify-center text-center">
    <span
      class="mb-4 inline-flex size-12 items-center justify-center rounded-full bg-rose-50 text-rose-700"
    >
      <ShieldAlert class="size-6" />
    </span>
    <h2 class="text-base font-semibold">没有访问权限</h2>
    <p class="mt-2 max-w-md text-sm text-muted-foreground">
      该页面仅系统管理员可用。<span v-if="from" class="break-all">（{{ from }}）</span>
    </p>
    <Button as-child class="mt-6" size="lg">
      <RouterLink to="/overview">返回概览</RouterLink>
    </Button>
  </section>
</template>
