<script setup lang="ts">
import { WEB_TAG } from './tag'
</script>
<template>
  <span :class="WEB_TAG.className" :title="WEB_TAG.title">{{ WEB_TAG.label }}</span>
</template>
