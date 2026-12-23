<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { ArrowLeftRight, Check, ChevronUp, LogOut, ShieldCheck } from 'lucide-vue-next'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { creditsApi } from '@/api/credits'
import { creditsRevision } from '@/composables/creditBalance'
import { useUserStore } from '@/stores/user'
import { useAdminViewStore } from '@/stores/adminView'
import { avatarInitial } from '@/utils/role'
import { errorMessage } from '@/utils/request'
import { formatCredits } from '@/views/Subscription/logic'

const emit = defineEmits<{ changeTenant: [tenantId: string] }>()
const user = useUserStore(),
  adminView = useAdminViewStore(),
  router = useRouter()
function exitAdminView() {
  void adminView.exit()
}
const displayName = computed(() => user.userInfo?.displayName || user.userInfo?.email || '账户')
const accountLabel = computed(() => user.userInfo?.email || displayName.value)
const initial = computed(() => avatarInitial(user.userInfo?.displayName, user.userInfo?.email))
// viewer 无权读取积分余额（GET /credits 返回 403），不展示余额行。
const canViewCredits = computed(
  () => !!user.currentTenant && user.currentTenant.role.toLowerCase() !== 'viewer',
)
const availableCredits = ref<number | string | null>(null)
let creditsRequest: AbortController | undefined
async function loadCredits() {
  creditsRequest?.abort()
  if (!canViewCredits.value) {
    availableCredits.value = null
    return
  }
  const controller = new AbortController()
  creditsRequest = controller
  try {
    const account = await creditsApi.account(controller.signal)
    if (!controller.signal.aborted) availableCredits.value = account.availableCredits
  } catch {
    // 余额只是附加信息，失败时保留上次结果，不打扰用户。
  }
}
watch(
  () => user.contextKey,
  () => {
    availableCredits.value = null
    void loadCredits()
  },
  { immediate: true },
)
watch(creditsRevision, () => void loadCredits())
onBeforeUnmount(() => creditsRequest?.abort())
const creditsLabel = computed(() =>
  availableCredits.value === null ? '' : `剩余 ${formatCredits(availableCredits.value)} 积分`,
)
const loggingOut = ref(false),
  logoutError = ref('')
async function logout() {
  if (loggingOut.value) return
  loggingOut.value = true
  logoutError.value = ''
  try {
    await user.logout()
    await router.replace('/login')
  } catch (error) {
    logoutError.value = errorMessage(error)
  } finally {
    loggingOut.value = false
  }
}
</script>

<template>
  <DropdownMenu @update:open="(open: boolean) => open && loadCredits()">
    <DropdownMenuTrigger as-child>
      <button
        type="button"
        class="flex w-full items-center gap-3 rounded-lg px-2 py-2 text-left transition-colors hover:bg-muted"
      >
        <span
          class="inline-flex size-9 shrink-0 items-center justify-center rounded-full bg-primary-soft text-sm font-semibold text-primary"
        >
          {{ initial }}
        </span>
        <span class="min-w-0 flex-1">
          <span class="block truncate text-sm font-semibold" :title="accountLabel">{{
            accountLabel
          }}</span>
          <span v-if="canViewCredits" class="block text-xs text-muted-foreground tabular-nums">{{
            creditsLabel || '剩余积分加载中…'
          }}</span>
        </span>
        <ChevronUp class="size-4 shrink-0 text-muted-foreground" />
      </button>
    </DropdownMenuTrigger>
    <DropdownMenuContent align="start" side="top" class="w-56">
      <DropdownMenuLabel>
        <span class="block truncate text-sm font-medium">{{ displayName }}</span>
        <span class="block truncate text-xs font-normal text-muted-foreground">{{
          user.userInfo?.email
        }}</span>
      </DropdownMenuLabel>
      <DropdownMenuSeparator />
      <!-- 只读管理员视角：不能切换团队；「退出登录」换成「退出只读视角」（退出登录会让管理员所有标签页一起掉线）。 -->
      <DropdownMenuItem v-if="user.adminView" :disabled="adminView.exiting" @select="exitAdminView">
        <LogOut class="size-4" />
        退出只读视角
      </DropdownMenuItem>
      <template v-else>
        <DropdownMenuSub>
          <DropdownMenuSubTrigger>
            <ArrowLeftRight class="size-4" />
            切换团队
          </DropdownMenuSubTrigger>
          <DropdownMenuSubContent class="w-56">
            <DropdownMenuItem
              v-for="membership in user.memberships"
              :key="membership.tenantId"
              @select="emit('changeTenant', membership.tenantId)"
            >
              <span class="flex-1 truncate">{{ membership.tenantName }}</span>
              <Check v-if="membership.tenantId === user.tenantId" class="size-4 text-primary" />
            </DropdownMenuItem>
            <DropdownMenuItem v-if="!user.memberships.length" disabled
              >暂无可用团队</DropdownMenuItem
            >
          </DropdownMenuSubContent>
        </DropdownMenuSub>
        <!-- 账号与安全（修改密码）只在普通标签页提供：只读视角不能改管理员自己的账号，路由守卫也会把它转回概览。 -->
        <DropdownMenuItem @select="router.push({ name: 'AccountSecurity' })">
          <ShieldCheck class="size-4" />
          账号与安全
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem v-if="logoutError" disabled class="text-rose-700">{{
          logoutError
        }}</DropdownMenuItem>
        <DropdownMenuItem :disabled="loggingOut" @select="logout">
          <LogOut class="size-4" />
          退出登录
        </DropdownMenuItem>
      </template>
    </DropdownMenuContent>
  </DropdownMenu>
</template>
