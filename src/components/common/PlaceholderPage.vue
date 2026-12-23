<script setup lang="ts">
import { useRoute } from 'vue-router'
import { Construction } from 'lucide-vue-next'
const route = useRoute()
</script>

<template>
  <section
    class="flex min-h-[60vh] flex-col items-center justify-center rounded-xl border border-dashed bg-card px-6 py-16 text-center"
  >
    <span
      class="mb-4 inline-flex size-12 items-center justify-center rounded-full bg-primary-soft text-primary"
    >
      <Construction class="size-6" />
    </span>
    <h2 class="text-base font-semibold">{{ route.meta.title || '页面' }}</h2>
    <p class="mt-2 max-w-md text-sm text-muted-foreground">
      该页面将在后续阶段上线。当前仅提供导航入口，不展示任何数据。
    </p>
  </section>
</template>
