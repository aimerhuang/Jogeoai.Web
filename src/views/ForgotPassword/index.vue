<script setup lang="ts">
import { computed, onUnmounted, ref, useId, watch } from 'vue'
import { useRouter } from 'vue-router'
import { Loader2, MailCheck } from 'lucide-vue-next'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import BrandLogo from '@/components/common/BrandLogo.vue'
import { authApi } from '@/api/auth'
import {
  RESET_REQUEST_NOTICE,
  describeResetRequestFailure,
  readPrefillEmail,
  resendDelaySeconds,
  secondsUntil,
  submitLabel,
  validateEmail,
} from './logic'

const uid = useId()
const router = useRouter()

// 登录页「忘记密码？」经路由 history state 带来已输入的邮箱（不进地址栏）。
const email = ref(readPrefillEmail(router.options.history.state))
const emailError = ref('')
const alert = ref('')
const sent = ref(false)
const submitting = ref(false)
/** 可以再次申请的时刻（毫秒）；成功后按 resendAfterSeconds，429 时按 Retry-After。 */
const until = ref(0)
const now = ref(Date.now())
const remaining = computed(() => secondsUntil(until.value, now.value))

let alive = true
let clock: ReturnType<typeof setInterval> | undefined
function stopClock() {
  if (clock) clearInterval(clock)
  clock = undefined
}
function startCooldown(seconds: number) {
  now.value = Date.now()
  until.value = now.value + seconds * 1000
  stopClock()
  clock = setInterval(() => {
    now.value = Date.now()
    if (!remaining.value) stopClock()
  }, 1000)
}
onUnmounted(() => {
  alive = false
  stopClock()
})

watch(email, () => {
  if (emailError.value) emailError.value = validateEmail(email.value)
})

async function submit() {
  if (submitting.value || remaining.value) return
  alert.value = ''
  emailError.value = validateEmail(email.value)
  if (emailError.value) {
    document.getElementById(`${uid}-email`)?.focus()
    return
  }
  submitting.value = true
  try {
    const result = await authApi.requestPasswordReset(email.value.trim())
    if (!alive) return
    sent.value = true
    startCooldown(resendDelaySeconds(result.resendAfterSeconds))
  } catch (failure) {
    if (!alive) return
    const result = describeResetRequestFailure(failure)
    if (result.kind === 'email') emailError.value = result.message
    else {
      alert.value = result.message
      if (result.kind === 'wait') startCooldown(result.seconds)
    }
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
      <h1 class="text-xl font-bold tracking-tight">忘记密码</h1>
      <p class="mt-1 text-sm leading-relaxed text-muted-foreground">
        输入注册时使用的邮箱，我们会发送一封重置密码邮件，按邮件里的链接设置新密码。
      </p>

      <form class="mt-6 space-y-4" novalidate @submit.prevent="submit">
        <div
          v-if="alert"
          role="alert"
          class="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-sm text-rose-700"
        >
          {{ alert }}
        </div>
        <div
          v-else-if="sent"
          role="status"
          class="flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-sm leading-relaxed text-emerald-700"
        >
          <MailCheck aria-hidden="true" class="mt-0.5 size-4 shrink-0" />
          <span>{{ RESET_REQUEST_NOTICE }}没有收到时，请先查看垃圾邮件。</span>
        </div>

        <div class="space-y-1.5">
          <Label :for="`${uid}-email`">邮箱</Label>
          <Input
            :id="`${uid}-email`"
            v-model="email"
            type="email"
            autocomplete="email"
            placeholder="you@company.com"
            class="h-10"
            :aria-invalid="Boolean(emailError)"
            :aria-describedby="emailError ? `${uid}-email-error` : undefined"
            @blur="email && (emailError = validateEmail(email))"
          />
          <p v-if="emailError" :id="`${uid}-email-error`" class="text-xs text-rose-700">
            {{ emailError }}
          </p>
        </div>

        <Button
          type="submit"
          class="h-10 w-full rounded-full"
          :disabled="submitting || remaining > 0"
        >
          <Loader2 v-if="submitting" class="animate-spin" />
          <span class="tabular-nums">{{ submitLabel(remaining, sent) }}</span>
        </Button>
      </form>

      <p class="mt-5 text-center text-sm text-muted-foreground">
        想起密码了？
        <RouterLink
          :to="{ name: 'Login' }"
          class="font-medium text-primary underline-offset-4 hover:underline"
        >
          返回登录
        </RouterLink>
      </p>
    </div>
  </main>
</template>
