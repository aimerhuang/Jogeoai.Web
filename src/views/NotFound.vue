<script setup lang="ts">
import { Button } from '@/components/ui/button'
</script>

<template>
  <section class="flex min-h-[60vh] flex-col items-center justify-center text-center">
    <p class="text-4xl font-bold tabular-nums text-primary/30">404</p>
    <h2 class="mt-4 text-base font-semibold">页面不存在</h2>
    <p class="mt-2 text-sm text-muted-foreground">你访问的地址不存在或已被移动。</p>
    <Button as-child class="mt-6" size="lg">
      <RouterLink to="/overview">返回概览</RouterLink>
    </Button>
  </section>
</template>
