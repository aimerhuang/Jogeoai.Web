<script setup lang="ts">
import { useRoute } from 'vue-router'
import { cn } from '@/lib/utils'
import { formatNumber } from '@/utils/format'
import { pageTabBadges, usePageTabs } from './pageTabs'

/** inline：顶栏内（与 56px 顶栏等高，下划线压在顶栏底边上）；block：页面顶部的一行（窄屏）。 */
const props = withDefaults(defineProps<{ variant?: 'inline' | 'block'; class?: string }>(), {
  variant: 'inline',
  class: '',
})
const route = useRoute()
const tabs = usePageTabs()
</script>

<template>
  <nav
    v-if="tabs.length"
    :aria-label="`${route.meta.title ?? '页面'}分区`"
    :class="
      cn(
        'flex min-w-0 items-stretch gap-1 overflow-x-auto [scrollbar-width:none]',
        variant === 'inline' ? 'h-14 self-stretch' : 'h-11 border-b',
        props.class,
      )
    "
  >
    <RouterLink
      v-for="tab in tabs"
      :key="tab.name"
      :to="{ name: tab.name }"
      :aria-current="route.name === tab.name ? 'page' : undefined"
      class="relative flex shrink-0 items-center gap-1.5 px-3 text-sm whitespace-nowrap text-muted-foreground transition-colors after:absolute after:inset-x-3 after:-bottom-px after:h-0.5 after:rounded-full hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
      :class="route.name === tab.name && 'font-medium text-primary after:bg-primary'"
    >
      {{ tab.title }}
      <span
        v-if="pageTabBadges.get(tab.name)"
        class="inline-flex h-4 min-w-4 items-center justify-center rounded-sm bg-muted px-1 text-xs leading-none font-medium text-foreground/80 tabular-nums"
        ><span class="sr-only">，待处理 </span>{{ formatNumber(pageTabBadges.get(tab.name)) }}</span
      >
    </RouterLink>
  </nav>
</template>
