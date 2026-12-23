<script setup lang="ts">
import { computed, onUnmounted, reactive, ref, useId, watch } from 'vue'
import { CircleCheck, Link2Off, Loader2 } from 'lucide-vue-next'
import { Button } from '@/components/ui/button'
import BrandLogo from '@/components/common/BrandLogo.vue'
import { authApi } from '@/api/auth'
import { useUserStore } from '@/stores/user'
import PasswordField from './PasswordField.vue'
import {
  PASSWORD_RULE,
  describeResetFailure,
  validateConfirmPassword,
  validateNewPassword,
} from './logic'
import { clearResetToken, resetToken } from './token'

const uid = useId()
const user = useUserStore()

const form = reactive({ password: '', confirm: '' })
const errors = reactive({ password: '', confirm: '' })
const alert = ref('')
const submitting = ref(false)
/** 令牌被后端拒绝（不存在、过期、已用或已作废）；与「地址里没有令牌」分开提示。 */
const rejected = ref(false)
/** 新密码已设置：停在本页显示「去登录」，不自动跳转。 */
const done = ref(false)
const state = computed(() =>
  resetToken.value ? 'form' : done.value ? 'done' : rejected.value ? 'rejected' : 'missing',
)

let alive = true
// 页面打开期间粘贴了新链接：换成新令牌，清空旧输入与提示。
watch(resetToken, (value) => {
  if (!value) return
  rejected.value = done.value = false
  form.password = form.confirm = ''
  errors.password = errors.confirm = alert.value = ''
})
onUnmounted(() => {
  alive = false
  clearResetToken()
})

function checkPassword() {
  errors.password = validateNewPassword(form.password)
  if (form.confirm) checkConfirm()
  return !errors.password
}
function checkConfirm() {
  errors.confirm = validateConfirmPassword(form.password, form.confirm)
  return !errors.confirm
}
watch(
  () => form.password,
  () => {
    if (errors.password || errors.confirm) checkPassword()
  },
)
watch(
  () => form.confirm,
  () => {
    if (errors.confirm) checkConfirm()
  },
)

async function submit() {
  if (submitting.value) return
  alert.value = ''
  const valid = [checkPassword(), checkConfirm()].every(Boolean)
  const token = resetToken.value
  if (!valid || !token) return
  submitting.value = true
  try {
    await authApi.confirmPasswordReset({ token, newPassword: form.password })
    if (!alive) return
    form.password = form.confirm = ''
    clearResetToken()
    done.value = true
    // 本浏览器若登录着这个账号，它的会话刚被吊销：先刷新会话状态，免得「去登录」按旧状态把人送回工作空间。
    if (user.initialized) await user.ensureSession(true).catch(() => undefined)
  } catch (failure) {
    if (!alive) return
    const result = describeResetFailure(failure)
    if (result.kind === 'token') {
      form.password = form.confirm = ''
      rejected.value = true
      clearResetToken()
    } else if (result.kind === 'password') errors.password = result.message
    else alert.value = result.message
  } finally {
    if (alive) submitting.value = false
  }
}
</script>

<template>
  <main class="flex min-h-screen flex-col items-center justify-center bg-background px-6 py-10">
    <RouterLink to="/" aria-label="返回 Jogeo AI 首页" class="mb-10">
      <BrandLogo />
    </RouterLink>

    <div class="w-full max-w-sm rounded-xl border bg-card p-8 shadow-sm">
      <template v-if="state === 'form'">
        <h1 class="text-xl font-bold tracking-tight">设置新密码</h1>
        <p class="mt-1 text-sm leading-relaxed text-muted-foreground">
          设置成功后，这个账号在所有设备上的登录都会退出，需要用新密码重新登录。
        </p>

        <form class="mt-6 space-y-4" novalidate @submit.prevent="submit">
          <div
            v-if="alert"
            role="alert"
            class="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-sm text-rose-700"
          >
            {{ alert }}
          </div>

          <PasswordField
            :id="`${uid}-password`"
            v-model="form.password"
            label="新密码"
            placeholder="设置新的登录密码"
            :error="errors.password"
            :hint="PASSWORD_RULE"
            @blur="checkPassword"
          />
          <PasswordField
            :id="`${uid}-confirm`"
            v-model="form.confirm"
            label="确认新密码"
            placeholder="再次输入新密码"
            :error="errors.confirm"
            @blur="form.confirm && checkConfirm()"
          />

          <Button type="submit" class="h-10 w-full rounded-full" :disabled="submitting">
            <Loader2 v-if="submitting" class="animate-spin" />
            更新密码
          </Button>
        </form>
      </template>

      <div v-else-if="state === 'done'" class="text-center" role="status">
        <span
          class="mb-4 inline-flex size-12 items-center justify-center rounded-full bg-emerald-50 text-emerald-700"
        >
          <CircleCheck aria-hidden="true" class="size-6" />
        </span>
        <h1 class="text-base font-semibold">密码已更新</h1>
        <p class="mt-2 text-sm leading-relaxed text-muted-foreground">
          这个账号在所有设备上的登录都已退出，请使用新密码重新登录。
        </p>
        <Button as-child class="mt-6 w-full" size="lg">
          <RouterLink :to="{ name: 'Login' }">去登录</RouterLink>
        </Button>
      </div>

      <div v-else class="text-center" role="alert">
        <span
          class="mb-4 inline-flex size-12 items-center justify-center rounded-full bg-amber-50 text-amber-700"
        >
          <Link2Off aria-hidden="true" class="size-6" />
        </span>
        <h1 class="text-base font-semibold">
          {{ state === 'rejected' ? '链接无效或已过期' : '链接无效' }}
        </h1>
        <p class="mt-2 text-sm leading-relaxed text-muted-foreground">
          <template v-if="state === 'rejected'">
            重置链接只能使用一次，发送后 30 分钟内有效。请重新申请重置密码邮件。
          </template>
          <template v-else>
            没有读到重置凭证。请从邮件中重新打开完整的重置链接；如果仍然无效，请重新申请重置密码邮件。
          </template>
        </p>
        <Button as-child class="mt-6 w-full" size="lg">
          <RouterLink :to="{ name: 'ForgotPassword' }">重新申请</RouterLink>
        </Button>
        <Button as-child class="mt-3 w-full" size="lg" variant="outline">
          <RouterLink :to="{ name: 'Login' }">返回登录</RouterLink>
        </Button>
      </div>
    </div>
  </main>
</template>
