<script setup lang="ts">
withDefaults(defineProps<{ size?: 'sm' | 'md' | 'lg'; showName?: boolean }>(), {
  size: 'md',
  showName: true,
})
const title = import.meta.env.VITE_APP_TITLE || 'Jogeo AI'
</script>

<template>
  <div class="flex items-center gap-2.5">
    <span
      class="inline-flex shrink-0 items-center justify-center rounded-lg bg-primary font-bold text-primary-foreground shadow-sm"
      :class="{
        'size-7 text-sm': size === 'sm',
        'size-9 text-base': size === 'md',
        'size-11 text-base': size === 'lg',
      }"
      aria-hidden="true"
    >
      J
    </span>
    <span
      v-if="showName"
      class="font-semibold tracking-tight text-foreground"
      :class="size === 'sm' ? 'text-base' : 'text-xl'"
    >
      {{ title }}
    </span>
  </div>
</template>
