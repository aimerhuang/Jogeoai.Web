<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import { onBeforeRouteLeave } from 'vue-router'
import { CircleCheck, Loader2, RefreshCw, TriangleAlert } from 'lucide-vue-next'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { Skeleton } from '@/components/ui/skeleton'
import { tagClass } from '@/components/common/tag'
import { adminAuthProvidersApi, type GoogleLoginAdmin } from '@/api/adminAuthProviders'
import { formatAuditTime } from '@/views/Admin/AuditLogs/logic'
import {
  CLIENT_ID_MAX,
  CLIENT_SECRET_MAX,
  EMPTY_ERRORS,
  GOOGLE_CALLBACK_PATH,
  REASON_MAX,
  REDIRECT_URI_MAX,
  buildUpdateRequest,
  currentSiteRedirectUri,
  describeSaveFailure,
  formFromView,
  isDirty,
  redirectOriginMismatch,
  sourceLabel,
  sourceTone,
  validateForm,
  validateRedirectUri,
  type GoogleLoginForm,
} from './logic'

const view = ref<GoogleLoginAdmin | null>(null)
const loading = ref(false)
const loadError = ref('')
const notMigrated = ref('')
const saving = ref(false)
const alert = ref('')
const success = ref('')
const form = reactive<GoogleLoginForm>({
  enabled: false,
  clientId: '',
  clientSecret: '',
  clearSecret: false,
  redirectUri: '',
  reason: '',
})
const errors = reactive({ ...EMPTY_ERRORS })

const origin = typeof window === 'undefined' ? '' : window.location.origin
const expectedPath = computed(() => view.value?.expectedCallbackPath || GOOGLE_CALLBACK_PATH)
const dirty = computed(() => isDirty(form, view.value))
/** 用于对照的回调地址：表单里填了就看表单，否则看当前生效值（可能来自配置文件）。 */
const comparedRedirect = computed(
  () => form.redirectUri.trim() || view.value?.effective.redirectUri || '',
)
const mismatch = computed(() => !!origin && redirectOriginMismatch(comparedRedirect.value, origin))
const savedHint = computed(() => view.value?.saved?.credentialHint ?? null)
const problems = computed(() => view.value?.effective.problems ?? [])

let controller: AbortController | undefined
let alive = true
onBeforeUnmount(() => {
  alive = false
  controller?.abort()
  window.removeEventListener('beforeunload', beforeUnload)
})

function apply(next: GoogleLoginAdmin) {
  view.value = next
  Object.assign(form, formFromView(next))
  Object.assign(errors, EMPTY_ERRORS)
}

async function load() {
  controller?.abort()
  controller = new AbortController()
  const signal = controller.signal
  loading.value = true
  loadError.value = ''
  try {
    const next = await adminAuthProvidersApi.getGoogle(signal)
    if (!alive || signal.aborted) return
    notMigrated.value = ''
    apply(next)
  } catch (failure) {
    if (!alive || signal.aborted) return
    const result = describeSaveFailure(failure)
    if (result.kind === 'notMigrated') notMigrated.value = result.message
    else loadError.value = result.message
  } finally {
    if (alive && !signal.aborted) loading.value = false
  }
}
void load()

function reload() {
  if (dirty.value && !window.confirm('有未保存的修改，重新读取会丢弃它们，确定吗？')) return
  alert.value = success.value = ''
  void load()
}

// 已显示错误的字段随输入重新校验；有修改时收起上一次的成功提示。
watch(
  () => [form.clientId, form.clientSecret, form.redirectUri, form.reason, form.clearSecret],
  () => {
    const next = validateForm(form, expectedPath.value)
    for (const key of Object.keys(errors) as (keyof typeof errors)[])
      if (errors[key]) errors[key] = next[key]
  },
)
watch(dirty, (value) => {
  if (value) success.value = ''
})

function fillCurrentSite() {
  form.redirectUri = currentSiteRedirectUri(origin, expectedPath.value)
  errors.redirectUri = validateRedirectUri(form.redirectUri, expectedPath.value)
}
function toggleClearSecret() {
  form.clearSecret = !form.clearSecret
  if (form.clearSecret) form.clientSecret = ''
}

async function save() {
  if (saving.value || !view.value) return
  alert.value = success.value = ''
  Object.assign(errors, validateForm(form, expectedPath.value))
  if (Object.values(errors).some(Boolean)) return
  const body = buildUpdateRequest(form)
  saving.value = true
  try {
    const next = await adminAuthProvidersApi.saveGoogle(body)
    if (!alive) return
    apply(next)
    success.value = next.effective.usable
      ? '已保存。本实例立即生效，其他实例最多 30 秒内生效。'
      : '已保存，但谷歌登录目前仍不可用，请按下方「生效状态」补齐缺少的配置。'
  } catch (failure) {
    if (!alive) return
    const result = describeSaveFailure(failure, body)
    if (result.kind === 'field') errors[result.field] = result.message
    else if (result.kind === 'notMigrated') notMigrated.value = result.message
    else alert.value = result.message
  } finally {
    if (alive) saving.value = false
  }
}

onBeforeRouteLeave(() => {
  if (dirty.value && !window.confirm('有未保存的修改，确定离开吗？')) return false
  return true
})
function beforeUnload(event: BeforeUnloadEvent) {
  if (!dirty.value) return
  event.preventDefault()
  event.returnValue = ''
}
onMounted(() => window.addEventListener('beforeunload', beforeUnload))

const effectiveRows = computed(() => {
  const effective = view.value?.effective
  if (!effective) return []
  return [
    {
      label: '开关',
      value: effective.enabled ? '已打开' : '已关闭',
      source: effective.enabledSource,
    },
    {
      label: '客户端 ID',
      value: effective.clientIdConfigured ? '已配置' : '未配置',
      source: effective.clientIdSource,
    },
    {
      label: '客户端密钥',
      value: effective.credentialConfigured ? '已配置' : '未配置',
      source: effective.credentialSource,
    },
    {
      label: '回调地址',
      value: effective.redirectUri || '未配置',
      source: effective.redirectUriSource,
    },
  ]
})
</script>

<template>
  <div class="mx-auto max-w-4xl space-y-5">
    <div class="flex flex-wrap items-start gap-4">
      <div class="min-w-0">
        <h2 class="text-xl font-semibold tracking-tight">登录方式</h2>
        <p class="mt-1 text-sm text-muted-foreground">
          配置第三方登录。后台没有保存的项沿用配置文件
          <code>Auth:Google:*</code>；保存后本实例立即生效，其他实例最多 30
          秒内生效，并写入审计日志（不含密钥）。
        </p>
      </div>
      <Button
        class="ml-auto"
        variant="ghost"
        size="icon"
        aria-label="重新读取"
        :disabled="loading || saving"
        @click="reload"
      >
        <RefreshCw :class="{ 'animate-spin': loading }" />
      </Button>
    </div>

    <p
      v-if="notMigrated"
      role="alert"
      class="rounded-xl border bg-card px-4 py-3 text-sm"
      data-testid="login-providers-not-migrated"
    >
      {{ notMigrated }}
      <Button variant="link" size="sm" :disabled="loading" @click="load">重试</Button>
    </p>
    <p
      v-else-if="loadError && !view"
      role="alert"
      class="rounded-xl border bg-card px-4 py-3 text-sm"
    >
      读取失败：{{ loadError }}
      <Button variant="link" size="sm" :disabled="loading" @click="load">重试</Button>
    </p>
    <div v-else-if="!view" class="space-y-3 rounded-xl border bg-card px-5 py-5">
      <Skeleton class="h-6 w-40" />
      <Skeleton class="h-10 w-full" />
      <Skeleton class="h-10 w-full" />
    </div>

    <template v-else>
      <section class="rounded-xl border bg-card px-5 py-5" aria-labelledby="google-login-title">
        <div class="flex flex-wrap items-center gap-2">
          <h3 id="google-login-title" class="text-base font-semibold">谷歌登录</h3>
          <span v-if="view.effective.usable" :class="tagClass('good')">可用</span>
          <span v-else :class="tagClass('warn')">不可用</span>
          <span v-if="view.saved" class="ml-auto text-xs text-muted-foreground tabular-nums">
            后台保存于 {{ formatAuditTime(view.saved.updatedAt) }}（北京时间）
          </span>
          <span v-else class="ml-auto text-xs text-muted-foreground"
            >后台尚未保存，全部沿用配置文件</span
          >
        </div>
        <p v-if="loadError" role="alert" class="mt-2 text-sm text-rose-700">
          重新读取失败：{{ loadError }}
        </p>

        <form class="mt-5 space-y-5" novalidate @submit.prevent="save">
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

          <div class="flex items-center gap-3">
            <Switch id="google-enabled" v-model="form.enabled" />
            <Label for="google-enabled">启用谷歌登录</Label>
          </div>
          <p class="-mt-3 text-xs text-muted-foreground">
            打开后，客户端
            ID、密钥和回调地址都有效时，登录页和注册页才显示「使用谷歌账号登录」。关闭后已有的绑定保留，但不能再用谷歌登录。
          </p>

          <div class="space-y-1.5">
            <Label for="google-client-id">客户端 ID</Label>
            <Input
              id="google-client-id"
              v-model="form.clientId"
              autocomplete="off"
              spellcheck="false"
              :maxlength="CLIENT_ID_MAX + 20"
              placeholder="xxxxxxxx.apps.googleusercontent.com"
              class="font-mono"
              :aria-invalid="!!errors.clientId"
            />
            <p v-if="errors.clientId" role="alert" class="text-xs text-rose-700">
              {{ errors.clientId }}
            </p>
            <p v-else class="text-xs text-muted-foreground">留空表示沿用配置文件的值。</p>
          </div>

          <div class="space-y-1.5">
            <div class="flex flex-wrap items-center gap-2">
              <Label for="google-client-secret">客户端密钥</Label>
              <span v-if="savedHint" :class="tagClass()" data-testid="credential-hint">
                已保存 {{ savedHint }}
              </span>
              <span v-else :class="tagClass()">后台未保存</span>
            </div>
            <div class="flex flex-wrap gap-2">
              <Input
                id="google-client-secret"
                v-model="form.clientSecret"
                type="password"
                autocomplete="new-password"
                spellcheck="false"
                :maxlength="CLIENT_SECRET_MAX + 20"
                :disabled="form.clearSecret"
                :placeholder="form.clearSecret ? '保存后清除后台保存的密钥' : '留空表示不修改'"
                class="min-w-0 flex-1 font-mono"
                :aria-invalid="!!errors.clientSecret"
              />
              <Button
                v-if="savedHint || form.clearSecret"
                type="button"
                variant="outline"
                :aria-pressed="form.clearSecret"
                @click="toggleClearSecret"
              >
                {{ form.clearSecret ? '撤销清除' : '清除密钥' }}
              </Button>
            </div>
            <p v-if="errors.clientSecret" role="alert" class="text-xs text-rose-700">
              {{ errors.clientSecret }}
            </p>
            <p v-else-if="form.clearSecret" class="text-xs text-amber-800">
              保存后清除后台保存的密钥，改为沿用配置文件的值（配置文件也没有时谷歌登录不可用）。
            </p>
            <p v-else class="text-xs text-muted-foreground">
              密钥只写不读：页面只显示末 4 位。留空保存不会修改已保存的密钥。
            </p>
          </div>

          <div class="space-y-1.5">
            <Label for="google-redirect-uri">回调地址</Label>
            <div class="flex flex-wrap gap-2">
              <Input
                id="google-redirect-uri"
                v-model="form.redirectUri"
                type="url"
                autocomplete="off"
                spellcheck="false"
                :maxlength="REDIRECT_URI_MAX + 20"
                :placeholder="currentSiteRedirectUri('https://你的站点', expectedPath)"
                class="min-w-0 flex-1 font-mono"
                :aria-invalid="!!errors.redirectUri"
                @blur="errors.redirectUri = validateRedirectUri(form.redirectUri, expectedPath)"
              />
              <Button type="button" variant="outline" :disabled="!origin" @click="fillCurrentSite">
                填入当前站点
              </Button>
            </div>
            <p v-if="errors.redirectUri" role="alert" class="text-xs text-rose-700">
              {{ errors.redirectUri }}
            </p>
            <ul class="space-y-0.5 text-xs text-muted-foreground">
              <li>
                路径必须是 <code class="font-mono">{{ expectedPath }}</code
                >；除 localhost / 127.0.0.1 外必须是 https。留空表示沿用配置文件的值。
              </li>
              <li>这个地址要先在谷歌控制台（Google Cloud Console）的 OAuth 客户端里登记。</li>
              <li>
                域名必须与用户访问的站点一致，否则授权回来时会提示「谷歌登录已过期」。一次只能有一个回调地址生效。
              </li>
              <li>
                当前站点：<span class="font-mono text-foreground" data-testid="current-origin">{{
                  origin || '—'
                }}</span>
              </li>
            </ul>
            <p
              v-if="mismatch"
              role="status"
              class="flex items-start gap-1.5 text-xs text-amber-800"
              data-testid="redirect-mismatch"
            >
              <TriangleAlert aria-hidden="true" class="mt-0.5 size-3.5 shrink-0" />
              回调地址的站点与当前站点不同：从当前站点发起的谷歌登录会失败。只有用户实际访问的是回调地址所在的站点时才这样填写。
            </p>
          </div>

          <div class="space-y-1.5">
            <Label for="google-reason">
              修改原因 <span class="text-muted-foreground">（可选）</span>
            </Label>
            <Input
              id="google-reason"
              v-model="form.reason"
              :maxlength="REASON_MAX + 20"
              placeholder="写入审计日志，例如：测试域名切换"
              :aria-invalid="!!errors.reason"
            />
            <p v-if="errors.reason" role="alert" class="text-xs text-rose-700">
              {{ errors.reason }}
            </p>
          </div>

          <div class="flex flex-wrap items-center gap-3">
            <Button type="submit" :disabled="saving || loading || !dirty">
              <Loader2 v-if="saving" class="animate-spin" />
              保存
            </Button>
            <span v-if="!dirty" class="text-xs text-muted-foreground">没有修改</span>
          </div>
        </form>
      </section>

      <section class="rounded-xl border bg-card px-5 py-5" aria-labelledby="google-effective-title">
        <h3 id="google-effective-title" class="text-base font-semibold">生效状态</h3>
        <p class="mt-1 text-sm text-muted-foreground">
          后台保存的值优先，没有保存的项沿用配置文件。以下是保存后实际使用的值。
        </p>
        <dl
          class="mt-4 grid grid-cols-1 gap-x-4 gap-y-2 text-sm sm:grid-cols-[7rem_1fr]"
          data-testid="effective-rows"
        >
          <template v-for="row in effectiveRows" :key="row.label">
            <dt class="text-muted-foreground">{{ row.label }}</dt>
            <dd class="flex min-w-0 flex-wrap items-center gap-2">
              <span class="break-all" :class="row.label === '回调地址' && 'font-mono text-xs'">
                {{ row.value }}
              </span>
              <span :class="tagClass(sourceTone(row.source))">{{ sourceLabel(row.source) }}</span>
            </dd>
          </template>
        </dl>
        <div v-if="problems.length" class="mt-4 rounded-lg border px-3.5 py-3">
          <p class="text-sm font-medium">谷歌登录目前不可用：</p>
          <ul class="mt-1.5 list-disc space-y-0.5 pl-5 text-sm text-muted-foreground">
            <li v-for="problem in problems" :key="problem.code">
              {{ problem.message }}
            </li>
          </ul>
        </div>
        <p v-else class="mt-4 flex items-center gap-1.5 text-sm text-emerald-700">
          <CircleCheck aria-hidden="true" class="size-4" />
          配置完整，登录页显示「使用谷歌账号登录」。
        </p>
      </section>
    </template>
  </div>
</template>
