<script setup lang="ts">
import { ArrowLeft } from 'lucide-vue-next'
import type { Component } from 'vue'
import { formatNumber } from '@/utils/format'
import { badgeToneClass, SECTION_BADGE_LABELS, type SectionBadge } from './sectionBadge'

defineProps<{
  title: string
  backTo: string
  groups: {
    title: string
    items: {
      name: string
      title: string
      path: string
      icon: Component
      badge?: SectionBadge
      placeholder?: boolean
    }[]
  }[]
  badgeValue?: (badge: SectionBadge) => number | undefined
}>()
</script>

<template>
  <nav class="flex flex-col gap-5" :aria-label="`${title}导航`">
    <button
      type="button"
      class="flex h-10 w-full items-center gap-2 rounded-lg px-3 text-sm font-semibold text-foreground transition-colors hover:bg-muted"
      :title="`返回进入${title}前的页面`"
      @click="$router.push(backTo)"
    >
      <ArrowLeft class="size-[18px] shrink-0 text-muted-foreground" />
      <span class="flex-1 truncate text-left">{{ title }}</span>
    </button>
    <div v-for="group in groups" :key="group.title">
      <p class="mb-1.5 px-3 text-xs text-muted-foreground">{{ group.title }}</p>
      <ul class="space-y-0.5">
        <li v-for="item in group.items" :key="item.name">
          <RouterLink
            :to="item.path"
            class="group flex h-10 items-center gap-3 rounded-lg px-3 text-sm text-foreground/80 transition-colors hover:bg-muted hover:text-foreground"
            active-class="bg-muted font-medium text-foreground"
          >
            <component
              :is="item.icon"
              class="size-[18px] shrink-0 text-muted-foreground group-[.router-link-active]:text-foreground"
            />
            <span class="flex-1 truncate">{{ item.title }}</span>
            <span
              v-if="item.badge && badgeValue?.(item.badge) !== undefined"
              class="inline-flex min-w-5 items-center justify-center rounded-full px-1.5 text-xs font-medium tabular-nums"
              :class="badgeToneClass(item.badge === 'alerts')"
            >
              <span class="sr-only">{{ SECTION_BADGE_LABELS[item.badge] }} </span
              >{{ formatNumber(badgeValue?.(item.badge)) }}
            </span>
            <span v-if="item.placeholder" class="text-xs text-muted-foreground">即将上线</span>
          </RouterLink>
        </li>
      </ul>
    </div>
  </nav>
</template>
