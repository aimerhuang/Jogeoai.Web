<script setup lang="ts">
import { computed } from 'vue'
/** SVG 圆环进度：ratio 0–1。 */
const props = withDefaults(defineProps<{ ratio: number; size?: number; stroke?: number }>(), {
  size: 40,
  stroke: 5,
})
const radius = computed(() => (props.size - props.stroke) / 2)
const circumference = computed(() => 2 * Math.PI * radius.value)
const offset = computed(
  () => circumference.value * (1 - Math.min(1, Math.max(0, props.ratio || 0))),
)
</script>

<template>
  <svg
    :width="size"
    :height="size"
    :viewBox="`0 0 ${size} ${size}`"
    class="shrink-0 -rotate-90"
    role="img"
    :aria-label="`已用 ${Math.round((ratio || 0) * 100)}%`"
  >
    <circle
      :cx="size / 2"
      :cy="size / 2"
      :r="radius"
      fill="none"
      class="stroke-muted"
      :stroke-width="stroke"
    />
    <circle
      :cx="size / 2"
      :cy="size / 2"
      :r="radius"
      fill="none"
      class="stroke-primary transition-[stroke-dashoffset] duration-500"
      :stroke-width="stroke"
      stroke-linecap="round"
      :stroke-dasharray="circumference"
      :stroke-dashoffset="offset"
    />
  </svg>
</template>
