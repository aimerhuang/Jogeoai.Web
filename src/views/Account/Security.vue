<script setup lang="ts">
import { computed, nextTick, onUnmounted, reactive, ref, useId, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { CircleCheck, Loader2 } from 'lucide-vue-next'
import { Button } from '@/components/ui/button'
import { tagClass } from '@/components/common/tag'
import { authApi } from '@/api/auth'
import { useUserStore } from '@/stores/user'
import {
  GOOGLE_NETWORK_HINT,
  googleActionFailure,
  linkResultFromQuery,
  withoutQueryKey,
} from '@/utils/googleLogin'
import { useGoogleProvider } from '@/composables/useAuthProviders'
import PasswordField from '@/views/ResetPassword/PasswordField.vue'
import { PASSWORD_RULE, validateConfirmPassword } from '@/views/ResetPassword/logic'
import { secondsUntil } from '@/views/ForgotPassword/logic'
import {
  PASSWORD_CHANGED_MESSAGE,
  describePasswordChangeFailure,
  validateChangedPassword,
  validateCurrentPassword,
  validatePasswordChange,
} from './logic'
import { UNLINK_REQUIRES_PASSWORD_REASON, googleCardState, hasPassword } from './google'

const uid = useId()
const user = useUserStore()
const route = useRoute()
const router = useRouter()

// ---------- 谷歌账号 ----------
// 旧后端不返回 hasPassword：按「有密码」处理，保持原来的修改密码表单。
const passwordSet = computed(() => hasPassword(user.userInfo))
/** GET /auth/providers：loading / enabled / disabled；读取失败记为 unknown（照常提供绑定按钮，由接口给出结果）。 */
const providerState = useGoogleProvider()
const card = computed(() => googleCardState(user.userInfo, providerState.value))
const googleBusy = ref(false)
const confirmingUnlink = ref(false)
const googleResult = ref<{ kind: 'success' | 'error'; message: string } | null>(null)

// 绑定流程从谷歌回来时落在 /account/security?google=linked（或错误码）：显示结果后把 google 从地址栏去掉。
watch(
  () => route.query.google,
  (value) => {
    if (!value) return
    googleResult.value = linkResultFromQuery(route.query)
    void router.replace({ query: withoutQueryKey(route.query, 'google'), hash: route.hash })
  },
  { immediate: true },
)

async function linkGoogle() {
  if (googleBusy.value) return
  googleBusy.value = true
  googleResult.value = null
  try {
    const { authorizationUrl } = await authApi.startGoogleLink()
    if (!alive) return
    // 整页跳转到谷歌授权页；按钮保持加载状态直到页面离开。
    window.location.assign(authorizationUrl)
    return
  } catch (failure) {
    if (!alive) return
    googleResult.value = { kind: 'error', message: googleActionFailure(failure) }
    // 已经绑定（例如在另一个标签页刚绑定）：刷新显示。
    void user.refreshAccount().catch(() => undefined)
  }
  googleBusy.value = false
}

async function unlinkGoogle() {
  if (googleBusy.value || !passwordSet.value) return
  googleBusy.value = true
  googleResult.value = null
  try {
    await authApi.unlinkGoogle()
    if (!alive) return
    googleResult.value = { kind: 'success', message: '已解绑谷歌账号，之后不能再用它登录。' }
  } catch (failure) {
    if (!alive) return
    googleResult.value = { kind: 'error', message: googleActionFailure(failure) }
  } finally {
    if (alive) {
      confirmingUnlink.value = false
      googleBusy.value = false
    }
  }
  // 成功或失败都重新读取本人的登录方式（失败可能是状态已在别处变化）。
  await user.refreshAccount().catch(() => undefined)
}

const form = reactive({ current: '', next: '', confirm: '' })
const errors = reactive({ current: '', next: '', confirm: '' })
const alert = ref('')
const success = ref('')
const submitting = ref(false)
/** 429 锁定结束的时刻（毫秒）；期间不再提交，避免把锁定时间越拖越长。 */
const lockedUntil = ref(0)
const now = ref(Date.now())
const locked = computed(() => secondsUntil(lockedUntil.value, now.value) > 0)

let alive = true
let clock: ReturnType<typeof setInterval> | undefined
function stopClock() {
  if (clock) clearInterval(clock)
  clock = undefined
}
function lockFor(seconds: number) {
  now.value = Date.now()
  lockedUntil.value = now.value + seconds * 1000
  stopClock()
  clock = setInterval(() => {
    now.value = Date.now()
    if (!locked.value) {
      stopClock()
      alert.value = ''
    }
  }, 1000)
}
onUnmounted(() => {
  alive = false
  stopClock()
})

function checkCurrent() {
  errors.current = validateCurrentPassword(form.current)
  return !errors.current
}
function checkNext() {
  errors.next = validateChangedPassword(form.next, form.current)
  if (form.confirm) checkConfirm()
  return !errors.next
}
function checkConfirm() {
  errors.confirm = validateConfirmPassword(form.next, form.confirm)
  return !errors.confirm
}
// 已经显示错误的字段随输入重新校验；有输入时收起上一次的成功提示。
watch(
  () => form.current,
  () => {
    if (errors.current) checkCurrent()
    if (errors.next) checkNext()
  },
)
watch(
  () => form.next,
  () => {
    if (errors.next || errors.confirm) checkNext()
  },
)
watch(
  () => form.confirm,
  () => {
    if (errors.confirm) checkConfirm()
  },
)
watch(
  () => [form.current, form.next, form.confirm],
  (values) => {
    if (values.some(Boolean)) success.value = ''
  },
)

async function submit() {
  if (submitting.value || locked.value) return
  alert.value = success.value = ''
  Object.assign(errors, validatePasswordChange(form))
  if (errors.current || errors.next || errors.confirm) return
  submitting.value = true
  try {
    await authApi.changePassword({ currentPassword: form.current, newPassword: form.next })
    if (!alive) return
    form.current = form.next = form.confirm = ''
    errors.current = errors.next = errors.confirm = ''
    success.value = PASSWORD_CHANGED_MESSAGE
  } catch (failure) {
    if (!alive) return
    const result = describePasswordChangeFailure(failure)
    if (result.kind === 'current') {
      // 先清空并等 form.current 的监听执行完，再写入服务端提示；否则监听会按空值重新校验，把提示改成「请输入当前密码」。
      form.current = ''
      await nextTick()
      if (!alive) return
      errors.current = result.message
    } else if (result.kind === 'next') errors.next = result.message
    else {
      alert.value = result.message
      if (result.kind === 'wait' && result.seconds) lockFor(result.seconds)
    }
  } finally {
    if (alive) submitting.value = false
  }
}
</script>

<template>
  <div class="mx-auto max-w-3xl space-y-5">
    <section class="rounded-xl border bg-card px-5 py-4">
      <h2 class="text-base font-semibold">登录账号</h2>
      <dl class="mt-3 text-sm">
        <dt class="text-xs text-muted-foreground">邮箱</dt>
        <dd class="mt-0.5 font-medium break-all">{{ user.userInfo?.email || '—' }}</dd>
      </dl>
    </section>

    <section class="rounded-xl border bg-card px-5 py-5" aria-labelledby="google-account-title">
      <div class="flex flex-wrap items-center gap-2">
        <h2 id="google-account-title" class="text-base font-semibold">谷歌账号</h2>
        <span v-if="card.linked" :class="tagClass('good')">已绑定</span>
        <span v-else :class="tagClass()">未绑定</span>
      </div>
      <p class="mt-1 text-sm leading-relaxed text-muted-foreground">
        绑定后可以在登录页用谷歌账号登录。谷歌邮箱可以与登录邮箱不同。
      </p>

      <div
        v-if="googleResult"
        :role="googleResult.kind === 'error' ? 'alert' : 'status'"
        class="mt-4 flex items-start gap-2 rounded-xl border px-3.5 py-2.5 text-sm"
        :class="
          googleResult.kind === 'error'
            ? 'border-rose-200 bg-rose-50 text-rose-700'
            : 'border-emerald-200 bg-emerald-50 text-emerald-700'
        "
        data-testid="google-result"
      >
        <CircleCheck
          v-if="googleResult.kind === 'success'"
          aria-hidden="true"
          class="mt-0.5 size-4 shrink-0"
        />
        <span>{{ googleResult.message }}</span>
      </div>

      <div v-if="card.linked" class="mt-4 space-y-3" data-testid="google-linked">
        <dl class="text-sm">
          <dt class="text-xs text-muted-foreground">已绑定的谷歌邮箱</dt>
          <dd class="mt-0.5 font-medium break-all">{{ card.email || '—' }}</dd>
        </dl>
        <div v-if="confirmingUnlink" class="space-y-2 rounded-lg border px-3.5 py-3">
          <p class="text-sm">解绑后不能再用这个谷歌账号登录，确定解绑吗？</p>
          <div class="flex gap-2">
            <Button size="sm" variant="destructive" :disabled="googleBusy" @click="unlinkGoogle">
              <Loader2 v-if="googleBusy" class="animate-spin" />
              确定解绑
            </Button>
            <Button
              size="sm"
              variant="outline"
              :disabled="googleBusy"
              @click="confirmingUnlink = false"
            >
              取消
            </Button>
          </div>
        </div>
        <div v-else class="space-y-1.5">
          <Button
            variant="outline"
            :disabled="googleBusy || !card.canUnlink"
            :aria-describedby="card.canUnlink ? undefined : `${uid}-unlink-reason`"
            @click="confirmingUnlink = true"
          >
            解绑
          </Button>
          <p
            v-if="!card.canUnlink"
            :id="`${uid}-unlink-reason`"
            class="text-xs text-muted-foreground"
          >
            {{ UNLINK_REQUIRES_PASSWORD_REASON }}
          </p>
        </div>
      </div>

      <div v-else class="mt-4 space-y-1.5" data-testid="google-unlinked">
        <template v-if="card.canLink">
          <Button :disabled="googleBusy" @click="linkGoogle">
            <Loader2 v-if="googleBusy" class="animate-spin" />
            绑定谷歌账号
          </Button>
          <p class="text-xs text-muted-foreground">
            将跳转到谷歌授权页，完成后回到本页。{{ GOOGLE_NETWORK_HINT }}。
          </p>
        </template>
        <p v-else-if="providerState === 'loading'" class="text-sm text-muted-foreground">
          正在读取谷歌登录状态…
        </p>
        <p v-else class="text-sm text-muted-foreground">谷歌登录暂未开放，暂时不能绑定。</p>
      </div>
    </section>

    <section
      v-if="!passwordSet"
      class="rounded-xl border bg-card px-5 py-5"
      aria-labelledby="password-set-title"
      data-testid="password-set"
    >
      <h2 id="password-set-title" class="text-base font-semibold">设置密码</h2>
      <p class="mt-1 text-sm leading-relaxed text-muted-foreground">
        你的账号是用谷歌账号注册的，还没有设置密码。设置密码后，也可以用邮箱和密码登录；解绑谷歌账号前也需要先设置密码。
      </p>
      <p class="mt-1 text-sm leading-relaxed text-muted-foreground">
        我们会向登录邮箱发送一封设置密码的邮件，按邮件里的链接设置即可。
      </p>
      <Button as-child class="mt-4">
        <RouterLink :to="{ name: 'ForgotPassword', state: { email: user.userInfo?.email ?? '' } }">
          通过邮件设置密码
        </RouterLink>
      </Button>
    </section>

    <section
      v-else
      class="rounded-xl border bg-card px-5 py-5"
      aria-labelledby="password-change-title"
    >
      <h2 id="password-change-title" class="text-base font-semibold">修改密码</h2>
      <p class="mt-1 text-sm leading-relaxed text-muted-foreground">
        修改后当前设备保持登录，其他设备上的登录会全部退出。
      </p>

      <form class="mt-5 max-w-sm space-y-4" novalidate @submit.prevent="submit">
        <div
          v-if="alert"
          role="alert"
          class="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-sm text-rose-700"
        >
          {{ alert }}
        </div>
        <div
          v-else-if="success"
          role="status"
          class="flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-sm text-emerald-700"
        >
          <CircleCheck aria-hidden="true" class="mt-0.5 size-4 shrink-0" />
          <span>{{ success }}</span>
        </div>

        <PasswordField
          :id="`${uid}-current`"
          v-model="form.current"
          label="当前密码"
          placeholder="输入当前的登录密码"
          autocomplete="current-password"
          :error="errors.current"
          @blur="form.current && checkCurrent()"
        />
        <PasswordField
          :id="`${uid}-next`"
          v-model="form.next"
          label="新密码"
          placeholder="设置新的登录密码"
          :error="errors.next"
          :hint="PASSWORD_RULE"
          @blur="form.next && checkNext()"
        />
        <PasswordField
          :id="`${uid}-confirm`"
          v-model="form.confirm"
          label="确认新密码"
          placeholder="再次输入新密码"
          :error="errors.confirm"
          @blur="form.confirm && checkConfirm()"
        />

        <div class="flex flex-wrap items-center gap-x-4 gap-y-2">
          <Button type="submit" :disabled="submitting || locked">
            <Loader2 v-if="submitting" class="animate-spin" />
            修改密码
          </Button>
          <RouterLink
            :to="{ name: 'ForgotPassword', state: { email: user.userInfo?.email ?? '' } }"
            class="text-sm text-muted-foreground underline-offset-4 transition-colors hover:text-foreground hover:underline"
          >
            忘记当前密码？
          </RouterLink>
        </div>
      </form>
    </section>
  </div>
</template>
