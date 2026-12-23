<script setup lang="ts">
import { computed } from 'vue'
import AppChannelBadge from '@/components/common/AppChannelBadge.vue'
import WebChannelBadge from '@/components/common/WebChannelBadge.vue'
import ModelMark from '@/components/common/ModelMark.vue'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import type { EngineOption } from '../usePromptsPage'

const props = withDefaults(defineProps<{ engines: EngineOption[]; max?: number }>(), { max: 3 })
const visible = computed(() => props.engines.slice(0, props.max))
const rest = computed(() => props.engines.length - visible.value.length)
/** 可见项里有手机 App 或网页端标签时图标之间留空，不再重叠。 */
const visibleApp = computed(() =>
  visible.value.some((item) => item.channel === 'app' || item.channel === 'web'),
)
const title = computed(() =>
  props.engines
    .map((item) =>
      item.channel === 'app'
        ? `${item.label} App`
        : item.channel === 'web'
          ? `${item.label} 网页`
          : item.label,
    )
    .join('、'),
)
</script>

<template>
  <Tooltip v-if="engines.length">
    <TooltipTrigger as-child>
      <span
        class="inline-flex items-center"
        :class="visibleApp ? 'gap-1' : '-space-x-1.5'"
        :aria-label="`监测平台：${title}`"
      >
        <span
          v-for="item in visible"
          :key="item.rowKey || item.engine"
          class="inline-flex items-center gap-0.5"
        >
          <ModelMark :engine="item.engine" class="ring-2 ring-card" />
          <AppChannelBadge v-if="item.channel === 'app'" />
          <WebChannelBadge v-else-if="item.channel === 'web'" />
        </span>
        <span
          v-if="rest > 0"
          class="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-muted px-1 text-xs font-medium text-muted-foreground ring-2 ring-card tabular-nums"
        >
          +{{ rest }}
        </span>
      </span>
    </TooltipTrigger>
    <TooltipContent>{{ title }}</TooltipContent>
  </Tooltip>
  <span v-else class="text-muted-foreground">--</span>
</template>
