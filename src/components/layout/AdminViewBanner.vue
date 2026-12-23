<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { Eye, Loader2, LogOut, RefreshCw } from 'lucide-vue-next'
import { Button } from '@/components/ui/button'
import { tagClass } from '@/components/common/tag'
import { useUserStore } from '@/stores/user'
import { useAdminViewStore } from '@/stores/adminView'
import { formatRemaining, remainingMs } from '@/utils/adminView'

/**
 * 只读管理员视角横幅：固定在顶栏下方、不可关闭，深色底与琥珀色的冻结横幅区分。
 * 倒计时用浏览器时钟，到 0 只显示「已到期」和「续期」，不自动弹对话框；是否真正到期以服务器的 403 为准。
 */
const user = useUserStore()
const adminView = useAdminViewStore()
const now = ref(Date.now())
const view = computed(() => user.adminView)
// 横幅挂在所有 AppShell 页面上：只在只读视角下走秒，普通标签页不常驻计时器。
let timer: ReturnType<typeof setInterval> | undefined
watch(
  () => view.value !== null,
  (active) => {
    clearInterval(timer)
    timer = undefined
    if (!active) return
    now.value = Date.now()
    timer = setInterval(() => {
      now.value = Date.now()
    }, 1000)
  },
  { immediate: true },
)
onBeforeUnmount(() => clearInterval(timer))
const remaining = computed(() => (view.value ? remainingMs(view.value.expiresAt, now.value) : 0))
const expired = computed(() => remaining.value <= 0)
</script>

<template>
  <div
    v-if="view"
    role="status"
    class="sticky top-14 z-10 flex flex-wrap items-center gap-x-3 gap-y-1.5 border-b bg-foreground px-4 py-2 text-sm text-background lg:px-6"
  >
    <span class="inline-flex shrink-0 items-center gap-1.5 font-medium">
      <Eye class="size-4" aria-hidden="true" />
      只读管理员视角
    </span>
    <span class="min-w-0 truncate" :title="view.tenantName">{{ view.tenantName }}</span>
    <span v-if="view.isSystemTenant" :class="tagClass('neutral')">系统租户</span>
    <span v-if="view.tenantStatus === 'frozen'" :class="tagClass('warn')">该团队已冻结</span>
    <span class="ml-auto inline-flex items-center gap-2">
      <!-- 横幅是 role="status"（礼貌播报）：每秒变化的倒计时不播报，「已到期」照常播报。 -->
      <span v-if="!expired" class="text-xs tabular-nums opacity-80" aria-live="off"
        >剩余 {{ formatRemaining(remaining) }}</span
      >
      <template v-else>
        <span class="text-xs">已到期</span>
        <Button
          variant="secondary"
          size="xs"
          :disabled="adminView.exiting"
          @click="adminView.requireSession()"
        >
          <RefreshCw />
          续期
        </Button>
      </template>
      <Button variant="secondary" size="xs" :disabled="adminView.exiting" @click="adminView.exit()">
        <Loader2 v-if="adminView.exiting" class="animate-spin" />
        <LogOut v-else />
        退出
      </Button>
    </span>
  </div>
</template>
