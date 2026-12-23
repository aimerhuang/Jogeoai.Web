<script setup lang="ts">
import { APP_TAG } from './tag'
</script>
<template>
  <span :class="APP_TAG.className" :title="APP_TAG.title">{{ APP_TAG.label }}</span>
</template>
