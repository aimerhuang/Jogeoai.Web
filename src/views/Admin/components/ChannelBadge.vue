<script setup lang="ts">
import { tagClass } from '@/components/common/tag'
import { routeChannelLabel } from '@/views/Admin/ModelConfig/routes'

/** 后台的采集渠道标记（App / 网页端，任务监控另有 API）；客户页面不显示渠道。 */
defineProps<{ channel: string }>()
</script>

<template>
  <span :class="tagClass()">{{ routeChannelLabel(channel) }}</span>
</template>
