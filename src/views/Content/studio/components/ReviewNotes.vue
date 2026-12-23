<script setup lang="ts">
/** 左栏「发布前核对」：写作模型认为资料不足以确认的内容。系统不核对事实，由作者逐条确认。 */
defineProps<{ notes: readonly string[] }>()
</script>

<template>
  <section v-if="notes.length" aria-label="发布前核对">
    <header class="flex items-center justify-between gap-3 px-4 pt-3">
      <h2 class="text-sm font-semibold">发布前核对</h2>
      <p class="text-xs text-muted-foreground tabular-nums">{{ notes.length }} 条</p>
    </header>
    <p class="px-4 pt-1 text-xs text-muted-foreground">以下内容资料不足以确认，请核对后再发布。</p>
    <ul class="list-disc space-y-1.5 py-3 pr-4 pl-8 text-sm leading-5 marker:text-muted-foreground">
      <li v-for="(note, index) in notes" :key="index" class="break-words">{{ note }}</li>
    </ul>
  </section>
</template>
