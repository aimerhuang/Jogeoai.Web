<script setup lang="ts">
import { computed } from 'vue'
import ModelMark from '@/components/common/ModelMark.vue'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import type { ScopeTarget } from '../create/types'

/** 提问监测的平台头像，每个平台一个；暂不可用的置灰并在说明里注明。 */
const props = withDefaults(defineProps<{ platforms: readonly ScopeTarget[]; max?: number }>(), {
  max: 3,
})
const visible = computed(() => props.platforms.slice(0, props.max))
const rest = computed(() => props.platforms.length - visible.value.length)
const title = computed(() =>
  props.platforms
    .map(({ displayName, available }) => (available ? displayName : `${displayName}（暂不可用）`))
    .join('、'),
)
</script>

<template>
  <Tooltip v-if="platforms.length">
    <TooltipTrigger as-child>
      <span class="inline-flex items-center -space-x-1.5" :aria-label="`监测平台：${title}`">
        <ModelMark
          v-for="item in visible"
          :key="item.platformKey"
          :engine="item.platformKey"
          class="ring-2 ring-card"
          :class="item.available ? '' : 'opacity-50 grayscale'"
        />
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
