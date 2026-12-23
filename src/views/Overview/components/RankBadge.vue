<script setup lang="ts">
import { computed } from 'vue'
import type { RankChange } from '../logic'

/** 名次较上期的变化徽标：↑n 绿 / ↓n 红 / — 灰 / 新 主色；change 为 null 时不渲染（契约降级）。 */
const props = defineProps<{ change: RankChange }>()
const badge = computed(() => {
  const change = props.change
  if (change === null) return null
  if (change === 'new')
    return { text: '新', label: '上期未上榜', tone: 'bg-primary-soft text-primary' }
  if (change === 'same')
    return { text: '—', label: '名次与上期持平', tone: 'bg-muted text-muted-foreground' }
  return change.dir === 'up'
    ? {
        text: `↑${change.n}`,
        label: `较上期上升 ${change.n} 名`,
        tone: 'bg-emerald-50 text-emerald-700',
      }
    : { text: `↓${change.n}`, label: `较上期下降 ${change.n} 名`, tone: 'bg-rose-50 text-rose-700' }
})
</script>

<template>
  <span
    v-if="badge"
    class="inline-flex min-w-5 items-center justify-center rounded px-1 py-0.5 text-xs leading-none font-medium tabular-nums"
    :class="badge.tone"
    :title="badge.label"
  >
    <span aria-hidden="true">{{ badge.text }}</span>
    <span class="sr-only">{{ badge.label }}</span>
  </span>
</template>
