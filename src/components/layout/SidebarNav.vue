<script setup lang="ts">
import { computed } from 'vue'
import { visibleNavigation } from '@/router/navigation'
import { useSystemAlertsStore } from '@/stores/systemAlerts'
import { useUserStore } from '@/stores/user'
import { formatNumber } from '@/utils/format'
import { badgeToneClass, SECTION_BADGE_LABELS } from './sectionBadge'
/** 启用提问数由 AppShell 统一请求后传入；undefined 表示未加载或加载失败，不显示角标。 */
defineProps<{ enabledCount?: number }>()
const user = useUserStore()
const alerts = useSystemAlertsStore()
// 只读管理员视角：放行清单以外的入口（「优化」组、后台管理）不显示。
const navigation = computed(() =>
  visibleNavigation(user.userInfo?.isSystemAdmin === true, user.adminView !== null),
)
</script>

<template>
  <nav class="flex flex-col gap-5" aria-label="主导航">
    <div v-for="group in navigation" :key="group.title">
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
              v-if="item.badge === 'enabledPrompts' && enabledCount !== undefined"
              class="inline-flex min-w-5 items-center justify-center rounded-full bg-primary-soft px-1.5 text-xs font-medium tabular-nums text-primary"
            >
              <span class="sr-only">已启用提问 </span>{{ enabledCount }}
            </span>
            <span
              v-if="item.badge === 'systemAlerts' && alerts.badge !== undefined"
              class="inline-flex min-w-5 items-center justify-center rounded-full px-1.5 text-xs font-medium tabular-nums"
              :class="badgeToneClass(true)"
            >
              <span class="sr-only">{{ SECTION_BADGE_LABELS.alerts }} </span
              >{{ formatNumber(alerts.badge) }}
            </span>
            <span v-if="item.disabled" class="text-xs text-muted-foreground">即将上线</span>
          </RouterLink>
        </li>
      </ul>
    </div>
  </nav>
</template>
