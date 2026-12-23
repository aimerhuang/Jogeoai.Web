<script setup lang="ts">
import { computed, onMounted, onUnmounted, reactive, ref, useId, watch } from 'vue'
import { useRouter } from 'vue-router'
import { Eye, EyeOff, Info, Loader2 } from 'lucide-vue-next'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { authApi, googleStartUrl } from '@/api/auth'
import { useUserStore } from '@/stores/user'
import { safeRedirect } from '@/utils/format'
import { normalizeInviteCode } from '@/utils/referral'
import { ApiError, errorMessage } from '@/utils/request'
import { GOOGLE_NETWORK_HINT } from '@/utils/googleLogin'
import { useGoogleProvider } from '@/composables/useAuthProviders'

const props = withDefaults(
  defineProps<{
    mode?: 'login' | 'register'
    redirect?: unknown
    /** 邀请链接带来的邀请码（路由查询 `invite`）；只在注册时提交，不合法时忽略。 */
    inviteCode?: unknown
    inDialog?: boolean
    /** 外部带来的错误提示（登录页 authError 映射后的文案）；本表单有自己的错误或已再次提交时不再显示。 */
    notice?: string
  }>(),
  {
    mode: 'login',
    redirect: undefined,
    inviteCode: undefined,
    inDialog: false,
    notice: '',
  },
)

const emit = defineEmits<{
  (e: 'switch-mode', next: 'login' | 'register'): void
  (e: 'success', destination: string): void
  /** 离开表单去往其他页面（如忘记密码）；弹窗据此关闭。 */
  (e: 'navigate'): void
}>()

const uid = useId()
const user = useUserStore()
const router = useRouter()

const isRegister = computed(() => props.mode === 'register')
const loading = ref(false)
const error = ref('')
const showPassword = ref(false)
const form = reactive({ email: '', password: '', emailCode: '', displayName: '' })
const fieldErrors = reactive<Record<string, string>>({})
const sendingCode = ref(false)
const lastSentEmail = ref('')
const codeNotice = ref('')
const now = ref(Date.now())
const cooldowns = reactive<Record<string, number>>({})
const emailKey = computed(() => form.email.trim().toLowerCase())
const remaining = computed(() =>
  Math.max(0, Math.ceil(((cooldowns[emailKey.value] ?? 0) - now.value) / 1000)),
)

const inviteCode = computed(() => normalizeInviteCode(props.inviteCode))
const resolvedRedirect = computed(() => safeRedirect(props.redirect))
const redirectNotice = computed(() => {
  if (typeof props.redirect !== 'string' || !props.redirect) return ''
  const target = resolvedRedirect.value
  if (target.startsWith('/check/')) {
    return `完成${isRegister.value ? '注册' : '登录'}后，将自动为你解锁刚才的体检简报全文与引用链接。`
  }
  if (target !== '/overview') {
    return `${isRegister.value ? '注册' : '登录'}后将带你回到刚才访问的页面。`
  }
  return ''
})

const emailMismatchNotice = computed(
  () =>
    isRegister.value &&
    Boolean(lastSentEmail.value) &&
    Boolean(form.emailCode.trim()) &&
    emailKey.value !== lastSentEmail.value,
)

// 谷歌登录按钮：GET /auth/providers 明确返回 google.enabled 时才显示；读取失败（旧后端、网络）一律隐藏，不提示。
const googleProvider = useGoogleProvider()
const googleEnabled = computed(() => googleProvider.value === 'enabled')
const googleLeaving = ref(false)
const noticeDismissed = ref(false)
const shownNotice = computed(() => (noticeDismissed.value ? '' : props.notice))
watch(
  () => props.notice,
  () => {
    noticeDismissed.value = false
  },
)
function startGoogle() {
  if (googleLeaving.value) return
  googleLeaving.value = true
  noticeDismissed.value = true
  // 整页跳转：后端写浏览器绑定 Cookie 后 302 到谷歌授权页，完成后再 302 回站内落点（或 /login?authError=代码）。
  window.location.assign(googleStartUrl(props.redirect, props.inviteCode))
}
// 从谷歌页面「返回」时浏览器可能从缓存恢复本页：恢复按钮可用。
function onPageShow(event: PageTransitionEvent) {
  if (event.persisted) googleLeaving.value = false
}

let clock: ReturnType<typeof setInterval> | undefined
let alive = true
onMounted(() => {
  clock = setInterval(() => {
    now.value = Date.now()
  }, 1000)
  window.addEventListener('pageshow', onPageShow)
})
onUnmounted(() => {
  alive = false
  if (clock) clearInterval(clock)
  window.removeEventListener('pageshow', onPageShow)
})

watch(emailKey, (next) => {
  if (fieldErrors.email) validateEmail()
  if (lastSentEmail.value && next !== lastSentEmail.value) {
    codeNotice.value = ''
  } else if (lastSentEmail.value && next === lastSentEmail.value && !codeNotice.value) {
    codeNotice.value = `验证码已发送至 ${lastSentEmail.value}，10 分钟内有效。若未收到，请查看垃圾邮件。`
  }
})

watch(isRegister, () => {
  error.value = ''
  clearFieldErrors()
  if (!isRegister.value) codeNotice.value = ''
  else if (lastSentEmail.value && emailKey.value === lastSentEmail.value) {
    codeNotice.value = `验证码已发送至 ${lastSentEmail.value}，10 分钟内有效。若未收到，请查看垃圾邮件。`
  }
})

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
function clearFieldErrors() {
  for (const key of Object.keys(fieldErrors)) delete fieldErrors[key]
}
function validateEmail(): boolean {
  const value = form.email.trim()
  if (!value) fieldErrors.email = '请输入邮箱'
  else if (!EMAIL_PATTERN.test(value)) fieldErrors.email = '请输入有效的邮箱地址'
  else {
    delete fieldErrors.email
    return true
  }
  return false
}
function validatePassword(): boolean {
  const length = form.password.length
  if (!length) fieldErrors.password = '请输入密码'
  else if (isRegister.value && (length < 8 || length > 128))
    fieldErrors.password = '密码长度为 8–128 个字符'
  else if (!isRegister.value && length > 256) fieldErrors.password = '密码不能超过 256 个字符'
  else {
    delete fieldErrors.password
    return true
  }
  return false
}
function validateCode(): boolean {
  if (!isRegister.value) return true
  if (!/^\d{6}$/.test(form.emailCode)) {
    fieldErrors.emailCode = '请输入邮件中的 6 位验证码'
    return false
  }
  delete fieldErrors.emailCode
  return true
}
function validateAll(): boolean {
  const results = [validateEmail(), validatePassword(), validateCode()]
  return results.every(Boolean)
}

// 忘记密码：转到申请重置邮件页，已输入的邮箱经 history state 带过去（不进地址栏）。在登录弹窗里同样关闭弹窗。
function forgotPassword() {
  const email = form.email.trim()
  emit('navigate')
  void router.push({ name: 'ForgotPassword', state: email ? { email } : {} })
}

function onPasswordUpdate(val: string | number) {
  form.password = String(val)
  if (fieldErrors.password) validatePassword()
}

function onCodeUpdate(val: string | number) {
  form.emailCode = String(val)
  if (fieldErrors.emailCode) validateCode()
}

async function sendCode() {
  if (sendingCode.value || loading.value || remaining.value) return
  if (!validateEmail()) {
    document.getElementById(`${uid}-email`)?.focus()
    return
  }
  const email = emailKey.value
  sendingCode.value = true
  error.value = ''
  codeNotice.value = ''
  try {
    const result = await authApi.sendRegistrationCode(email)
    if (!alive) return
    cooldowns[email] = Date.now() + Number(result.resendAfterSeconds) * 1000
    now.value = Date.now()
    lastSentEmail.value = email
    if (email === emailKey.value && isRegister.value) {
      codeNotice.value = `验证码已发送至 ${email}，10 分钟内有效。若未收到，请查看垃圾邮件。`
    }
  } catch (failure) {
    if (alive && email === emailKey.value && isRegister.value) error.value = errorMessage(failure)
  } finally {
    if (alive) sendingCode.value = false
  }
}

function applyFieldErrors(failure: unknown) {
  if (!(failure instanceof ApiError)) return
  for (const [key, messages] of Object.entries(failure.fields)) {
    const name = key.charAt(0).toLowerCase() + key.slice(1)
    if (name in form && messages[0]) fieldErrors[name] = messages[0]
  }
}

async function submit() {
  if (loading.value) return
  error.value = ''
  noticeDismissed.value = true
  if (!validateAll()) return
  loading.value = true
  try {
    const body = { email: form.email.trim(), password: form.password }
    if (isRegister.value) {
      const displayName = form.displayName.trim()
      await user.register({
        ...body,
        emailCode: form.emailCode,
        ...(displayName ? { displayName } : {}),
        ...(inviteCode.value ? { inviteCode: inviteCode.value } : {}),
      })
    } else await user.login(body)
    form.password = ''
    const destination = resolvedRedirect.value
    emit('success', destination)
    await router.replace(destination)
  } catch (failure) {
    applyFieldErrors(failure)
    error.value = errorMessage(failure)
  } finally {
    loading.value = false
  }
}
</script>

<template>
  <div>
    <h2
      :class="
        inDialog ? 'text-xl font-semibold tracking-tight' : 'text-xl font-bold tracking-tight'
      "
    >
      {{ isRegister ? '创建账号' : '登录 Jogeo AI' }}
    </h2>
    <p class="mt-1 text-sm text-muted-foreground">
      {{
        isRegister ? '使用邮箱验证码完成注册，进入工作空间。' : '使用邮箱和密码登录你的工作空间。'
      }}
    </p>

    <div
      v-if="redirectNotice"
      class="mt-4 flex items-start gap-2 rounded-xl bg-primary-soft px-3.5 py-2.5 text-xs leading-relaxed text-primary"
      role="status"
    >
      <Info aria-hidden="true" class="mt-0.5 size-4 shrink-0" />
      <span>{{ redirectNotice }}</span>
    </div>

    <div
      v-if="isRegister && inviteCode"
      class="mt-4 flex items-start gap-2 rounded-xl bg-primary-soft px-3.5 py-2.5 text-xs leading-relaxed text-primary"
      role="status"
      data-testid="invite-notice"
    >
      <Info aria-hidden="true" class="mt-0.5 size-4 shrink-0" />
      <span>你正在通过好友的邀请链接注册（邀请码 {{ inviteCode }}）。</span>
    </div>

    <form class="mt-6 space-y-4" novalidate @submit.prevent="submit">
      <div
        v-if="error || shownNotice"
        role="alert"
        class="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-sm text-rose-700"
        :data-testid="error ? undefined : 'auth-notice'"
      >
        {{ error || shownNotice }}
      </div>
      <div
        v-else-if="codeNotice"
        role="status"
        class="rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-sm text-emerald-700"
      >
        {{ codeNotice }}
      </div>

      <div class="space-y-1.5">
        <Label :for="`${uid}-email`">邮箱</Label>
        <Input
          :id="`${uid}-email`"
          v-model="form.email"
          type="email"
          autocomplete="email"
          placeholder="you@company.com"
          class="h-10"
          :aria-invalid="Boolean(fieldErrors.email)"
          :aria-describedby="fieldErrors.email ? `${uid}-email-error` : undefined"
          @blur="validateEmail"
        />
        <p v-if="fieldErrors.email" :id="`${uid}-email-error`" class="text-xs text-rose-700">
          {{ fieldErrors.email }}
        </p>
      </div>

      <div v-if="isRegister" class="space-y-1.5">
        <Label :for="`${uid}-emailCode`">邮箱验证码</Label>
        <div class="flex gap-2">
          <Input
            :id="`${uid}-emailCode`"
            :model-value="form.emailCode"
            inputmode="numeric"
            maxlength="6"
            autocomplete="one-time-code"
            placeholder="6 位数字"
            class="h-10 flex-1"
            :aria-invalid="Boolean(fieldErrors.emailCode)"
            :aria-describedby="fieldErrors.emailCode ? `${uid}-emailCode-error` : undefined"
            @update:model-value="onCodeUpdate"
            @blur="validateCode"
          />
          <Button
            type="button"
            variant="outline"
            class="h-10 min-w-28"
            :disabled="sendingCode || loading || remaining > 0"
            @click="sendCode"
          >
            <Loader2 v-if="sendingCode" class="animate-spin" />
            <span v-else-if="remaining > 0" class="tabular-nums">{{ remaining }} 秒后重发</span>
            <span v-else>发送验证码</span>
          </Button>
        </div>
        <p
          v-if="fieldErrors.emailCode"
          :id="`${uid}-emailCode-error`"
          class="text-xs text-rose-700"
        >
          {{ fieldErrors.emailCode }}
        </p>
        <p v-else-if="emailMismatchNotice" class="text-xs text-amber-700">
          当前邮箱与之前发码的邮箱（{{ lastSentEmail }}）不同，请确认或重新发送验证码。
        </p>
      </div>

      <div class="space-y-1.5">
        <div class="flex items-center justify-between gap-2">
          <Label :for="`${uid}-password`">密码</Label>
          <button
            v-if="!isRegister"
            type="button"
            class="text-xs text-muted-foreground underline-offset-4 transition-colors hover:text-foreground hover:underline"
            @click="forgotPassword"
          >
            忘记密码？
          </button>
        </div>
        <div class="relative">
          <Input
            :id="`${uid}-password`"
            :model-value="form.password"
            :type="showPassword ? 'text' : 'password'"
            :autocomplete="isRegister ? 'new-password' : 'current-password'"
            :placeholder="isRegister ? '设置登录密码' : '请输入密码'"
            class="h-10 pr-10"
            :aria-invalid="Boolean(fieldErrors.password)"
            :aria-describedby="fieldErrors.password ? `${uid}-password-error` : undefined"
            @update:model-value="onPasswordUpdate"
            @blur="validatePassword"
          />
          <button
            type="button"
            class="absolute inset-y-0 right-0 flex w-10 items-center justify-center rounded-r-lg text-muted-foreground transition-colors hover:text-foreground focus-visible:text-foreground focus-visible:outline-none"
            :aria-label="showPassword ? '隐藏密码' : '显示密码'"
            :aria-pressed="showPassword"
            :title="showPassword ? '隐藏密码' : '显示密码'"
            @mousedown.prevent
            @click="showPassword = !showPassword"
          >
            <EyeOff v-if="showPassword" class="size-4" />
            <Eye v-else class="size-4" />
          </button>
        </div>
        <p v-if="fieldErrors.password" :id="`${uid}-password-error`" class="text-xs text-rose-700">
          {{ fieldErrors.password }}
        </p>
        <p v-else-if="isRegister" class="text-xs text-muted-foreground">密码长度为 8–128 个字符</p>
      </div>

      <div v-if="isRegister" class="space-y-1.5">
        <Label :for="`${uid}-displayName`">
          显示名 <span class="text-muted-foreground">（可选）</span>
        </Label>
        <Input
          :id="`${uid}-displayName`"
          v-model="form.displayName"
          autocomplete="nickname"
          placeholder="团队里如何称呼你"
          class="h-10"
          :aria-invalid="Boolean(fieldErrors.displayName)"
          :aria-describedby="fieldErrors.displayName ? `${uid}-displayName-error` : undefined"
        />
        <p
          v-if="fieldErrors.displayName"
          :id="`${uid}-displayName-error`"
          class="text-xs text-rose-700"
        >
          {{ fieldErrors.displayName }}
        </p>
      </div>

      <Button type="submit" class="h-10 w-full rounded-full" :disabled="loading">
        <Loader2 v-if="loading" class="animate-spin" />
        {{ isRegister ? '注册并进入' : '登录' }}
      </Button>
    </form>

    <div v-if="googleEnabled" class="mt-5" data-testid="google-login">
      <div class="flex items-center gap-3 text-xs text-muted-foreground" aria-hidden="true">
        <span class="h-px flex-1 bg-border" />
        或
        <span class="h-px flex-1 bg-border" />
      </div>
      <Button
        type="button"
        variant="outline"
        class="mt-4 h-10 w-full rounded-full"
        :disabled="loading || googleLeaving"
        :aria-describedby="`${uid}-google-hint`"
        @click="startGoogle"
      >
        <Loader2 v-if="googleLeaving" class="animate-spin" />
        {{ isRegister ? '使用谷歌账号注册' : '使用谷歌账号登录' }}
      </Button>
      <p :id="`${uid}-google-hint`" class="mt-1.5 text-center text-xs text-muted-foreground">
        {{ GOOGLE_NETWORK_HINT }}
      </p>
    </div>

    <p class="mt-5 text-center text-sm text-muted-foreground">
      <template v-if="isRegister">
        已有账号？
        <button
          type="button"
          class="font-medium text-primary underline-offset-4 hover:underline"
          @click="emit('switch-mode', 'login')"
        >
          去登录
        </button>
      </template>
      <template v-else>
        还没有账号？
        <button
          type="button"
          class="font-medium text-primary underline-offset-4 hover:underline"
          @click="emit('switch-mode', 'register')"
        >
          免费注册
        </button>
      </template>
    </p>
  </div>
</template>
