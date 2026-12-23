<script setup lang="ts">
import { tagClass } from '@/components/common/tag'
import type { StateTagValue } from '../logic'
defineProps<{ value: StateTagValue }>()
</script>
<template>
  <span :class="tagClass(value.tone)">{{ value.label }}</span>
</template>
