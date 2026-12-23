<script setup lang="ts">
import { DatabaseZap } from 'lucide-vue-next'
import { NOT_MIGRATED_TEXT } from '../logic'
</script>

<template>
  <div
    class="flex flex-col items-center gap-3 rounded-xl border border-dashed bg-card px-6 py-16 text-center"
    role="alert"
  >
    <DatabaseZap class="size-8 text-muted-foreground" aria-hidden="true" />
    <p class="text-base font-semibold">{{ NOT_MIGRATED_TEXT }}</p>
    <p class="max-w-lg text-sm text-muted-foreground">
      执行迁移 076 并同时发布 API 与 Worker
      后，这里才能维护榜单的品牌、问题集和各期。其他后台功能不受影响。
    </p>
  </div>
</template>
