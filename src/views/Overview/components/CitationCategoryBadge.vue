<script setup lang="ts">
import { computed } from 'vue'
import type { Schema } from '@/types'
import { TAG_BASE } from '@/components/common/tag'
import { websiteCategory } from '@/utils/citationDomains'

const props = defineProps<{
  category: Schema<'CitationWebsiteCategory'>
  basis?: string
  compact?: boolean
}>()
const entry = computed(() => websiteCategory(props.category))
</script>

<template>
  <span
    :class="TAG_BASE"
    class="border"
    :style="{
      color: entry.color,
      borderColor: `${entry.color}55`,
      backgroundColor: `${entry.color}0f`,
    }"
    :title="basis ? `${entry.label} · ${basis}` : entry.label"
  >
    {{ compact ? entry.short : entry.label }}
  </span>
</template>
