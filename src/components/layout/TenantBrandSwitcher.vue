<script setup lang="ts">
import { computed, watch } from 'vue'
import { useRouter } from 'vue-router'
import { Check, ChevronsUpDown, Plus, Settings } from 'lucide-vue-next'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { tagClass } from '@/components/common/tag'
import { useBrandStore } from '@/stores/brand'
import { useSubscriptionStore } from '@/stores/subscription'
import { useUserStore } from '@/stores/user'
import { avatarInitial } from '@/utils/role'
import { SUBSCRIPTION_PATH } from '@/utils/planLimit'

const emit = defineEmits<{ changeTenant: [tenantId: string] }>()
const user = useUserStore(),
  brand = useBrandStore(),
  subscription = useSubscriptionStore(),
  router = useRouter()
// 套餐标签随团队变化刷新；store 在 contextKey 变化时已清空，这里只负责再次加载。
watch(
  () => user.contextKey,
  () => {
    if (user.tenantId) void subscription.ensure()
  },
  { immediate: true },
)
const planLabel = computed(
  () =>
    subscription.currentPlan?.name ??
    (subscription.loading ? '加载中…' : subscription.error ? '套餐' : '—'),
)
function openSubscription() {
  void router.push(SUBSCRIPTION_PATH)
}
const tenantName = computed(() => user.currentTenant?.tenantName || '未命名团队')
const brandName = computed(
  () => brand.currentBrand?.name || (brand.loading ? '加载中…' : '未选择品牌'),
)
</script>

<template>
  <!-- 触发器是 button，齿轮链接不能嵌在里面：用绝对定位覆盖在预留位置上，保持「齿轮 → 展开箭头」的视觉顺序。 -->
  <div class="relative">
    <DropdownMenu>
      <DropdownMenuTrigger as-child>
        <button
          type="button"
          class="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left transition-colors hover:bg-muted"
        >
          <span
            class="inline-flex size-9 shrink-0 items-center justify-center rounded-full bg-foreground text-sm font-semibold text-background"
          >
            {{ avatarInitial(tenantName) }}
          </span>
          <span class="min-w-0 flex-1">
            <span class="flex items-center gap-1.5">
              <span class="truncate text-sm font-semibold">{{ tenantName }}</span>
              <!-- 只读管理员视角：团队是目标租户，不能切换。 -->
              <span v-if="user.adminView" :class="['shrink-0', tagClass('neutral')]">只读视角</span>
            </span>
            <span class="flex items-center gap-1.5 text-xs text-muted-foreground">
              <span class="truncate">{{ brandName }}</span>
              <!-- 触发器本身是 button，这里用 span 承担跳转并阻止下拉打开（避免嵌套交互元素）。 -->
              <span
                role="link"
                tabindex="0"
                class="shrink-0 rounded border border-primary/30 bg-primary-soft/60 px-1 text-xs leading-4 text-primary hover:bg-primary-soft"
                title="查看套餐与积分"
                @pointerdown.stop
                @click.stop.prevent="openSubscription"
                @keydown.enter.stop.prevent="openSubscription"
                >{{ planLabel }}</span
              >
            </span>
          </span>
          <span class="size-4 shrink-0" aria-hidden="true" />
          <ChevronsUpDown class="size-4 shrink-0 text-muted-foreground" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" class="w-64">
        <!-- 只读管理员视角下不列管理员自己的团队：只能看目标租户的品牌。 -->
        <template v-if="!user.adminView">
          <DropdownMenuLabel class="text-xs text-muted-foreground">团队</DropdownMenuLabel>
          <DropdownMenuItem
            v-for="membership in user.memberships"
            :key="membership.tenantId"
            @select="emit('changeTenant', membership.tenantId)"
          >
            <span class="flex-1 truncate">{{ membership.tenantName }}</span>
            <!-- 被冻结的团队照常可以切换和查看，只是不能修改。 -->
            <span v-if="membership.tenantStatus === 'frozen'" :class="tagClass('warn')"
              >已冻结</span
            >
            <Check v-if="membership.tenantId === user.tenantId" class="size-4 text-primary" />
          </DropdownMenuItem>
          <DropdownMenuSeparator />
        </template>
        <DropdownMenuLabel class="text-xs text-muted-foreground">品牌</DropdownMenuLabel>
        <DropdownMenuItem v-if="brand.loading" disabled>加载品牌…</DropdownMenuItem>
        <DropdownMenuItem v-else-if="brand.error" disabled class="text-rose-700">{{
          brand.error
        }}</DropdownMenuItem>
        <template v-else>
          <DropdownMenuItem
            v-for="item in brand.brandList"
            :key="item.siteId"
            @select="brand.setCurrentBrand(item.siteId)"
          >
            <span class="flex-1 truncate">{{ item.name }}</span>
            <Check v-if="item.siteId === brand.currentBrandId" class="size-4 text-primary" />
          </DropdownMenuItem>
          <DropdownMenuItem v-if="!brand.brandList.length" disabled>暂无品牌</DropdownMenuItem>
        </template>
        <template v-if="!user.adminView">
          <DropdownMenuSeparator />
          <DropdownMenuItem as-child>
            <RouterLink to="/onboarding"><Plus class="size-4" />新建品牌</RouterLink>
          </DropdownMenuItem>
        </template>
      </DropdownMenuContent>
    </DropdownMenu>
    <RouterLink
      to="/team/settings"
      class="absolute top-1/2 right-[2.125rem] inline-flex size-4 -translate-y-1/2 items-center justify-center rounded text-muted-foreground transition-colors hover:text-foreground"
      aria-label="团队设置"
      title="团队设置"
    >
      <Settings class="size-4" />
    </RouterLink>
  </div>
</template>
