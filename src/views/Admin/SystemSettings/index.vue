<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import { onBeforeRouteLeave } from 'vue-router'
import { CircleCheck, Loader2, RefreshCw, RotateCcw } from 'lucide-vue-next'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Skeleton } from '@/components/ui/skeleton'
import { tagClass } from '@/components/common/tag'
import {
  monitoringRoundTimesApi,
  type MonitoringRoundTimesSettings,
} from '@/api/monitoringRoundTimes'
import { setMonitoringRoundTimes } from '@/composables/useMonitoringRoundTimes'
import { formatAuditTime } from '@/views/Admin/AuditLogs/logic'
import {
  CONFLICT_REFRESHED_MESSAGE,
  CONFLICT_RETRY_MESSAGE,
  EMPTY_ERRORS,
  REASON_MAX,
  ROUNDS,
  buildUpdateRequest,
  changedRounds,
  describeSaveFailure,
  formFromSettings,
  hasErrors,
  impactLines,
  isDefault,
  isDirty,
  ruleLines,
  sameSettings,
  saveSuccessMessage,
  validateForm,
  type RoundTimesForm,
} from './logic'

/**
 * 后台「系统设置」：目前只有「每日监控时刻」一张卡片（迁移 087；每天只有一轮监控，只剩一个时刻）。整页表单照「登录方式」：读取 → 本地校验 → 确认框 → PUT（带 expectedUpdatedAt）。
 * 409 重新读取：别人改过就用新值覆盖表单并提示；值没变（与正在执行的计划冲突）则保留表单，提示稍后重试。
 */
const view = ref<MonitoringRoundTimesSettings | null>(null)
const loading = ref(false)
const loadError = ref('')
const notMigrated = ref('')
const saving = ref(false)
const alert = ref('')
const success = ref('')
const confirmOpen = ref(false)
const form = reactive<RoundTimesForm>({
  mainLocalTime: '',
  reason: '',
})
const errors = reactive({ ...EMPTY_ERRORS })

const rules = ruleLines()
const changes = computed(() => changedRounds(form, view.value))
const dirty = computed(() => isDirty(form, view.value))
const atDefaults = computed(() => !!view.value && isDefault(form, view.value.defaults))
const impacts = impactLines()

let controller: AbortController | undefined
let alive = true
onBeforeUnmount(() => {
  alive = false
  controller?.abort()
  window.removeEventListener('beforeunload', beforeUnload)
})

function apply(next: MonitoringRoundTimesSettings) {
  view.value = next
  Object.assign(form, formFromSettings(next))
  Object.assign(errors, EMPTY_ERRORS)
  setMonitoringRoundTimes(next)
}

/** 读取设置；keepForm 为 true 时只更新 view（409 后值没变时保留管理员的输入）。返回读取结果，失败为 null。 */
async function load(keepForm = false): Promise<MonitoringRoundTimesSettings | null> {
  controller?.abort()
  controller = new AbortController()
  const signal = controller.signal
  loading.value = true
  loadError.value = ''
  try {
    const next = await monitoringRoundTimesApi.getSettings(signal)
    if (!alive || signal.aborted) return null
    notMigrated.value = ''
    if (keepForm) view.value = next
    else apply(next)
    return next
  } catch (failure) {
    if (!alive || signal.aborted) return null
    const result = describeSaveFailure(failure)
    if (result.kind === 'notMigrated') notMigrated.value = result.message
    else loadError.value = result.kind === 'alert' ? result.message : '读取失败，请重试。'
    return null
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
  () => [form.mainLocalTime, form.reason],
  () => {
    const next = validateForm(form)
    for (const key of Object.keys(errors) as (keyof typeof errors)[])
      if (errors[key]) errors[key] = next[key]
  },
)
watch(dirty, (value) => {
  if (value) success.value = ''
})

function restoreDefaults() {
  if (!view.value) return
  Object.assign(form, { ...view.value.defaults, reason: form.reason })
  Object.assign(errors, validateForm(form))
}

/** 「保存」：本地校验通过后打开确认框。 */
function requestSave() {
  if (saving.value || !view.value || !dirty.value) return
  alert.value = success.value = ''
  Object.assign(errors, validateForm(form))
  if (hasErrors(errors)) return
  confirmOpen.value = true
}

async function save() {
  const before = view.value
  if (saving.value || !before) return
  const body = buildUpdateRequest(form, before)
  saving.value = true
  try {
    const result = await monitoringRoundTimesApi.saveSettings(body)
    if (!alive) return
    confirmOpen.value = false
    apply(result.settings)
    success.value = saveSuccessMessage(result)
  } catch (failure) {
    if (!alive) return
    confirmOpen.value = false
    const result = describeSaveFailure(failure)
    if (result.kind === 'conflict') {
      // 先判断别人是否改过：改过 → 新值覆盖表单；没改过（计划冲突）→ 保留输入，稍后重试。
      const next = await load(true)
      if (!alive) return
      if (next && !sameSettings(before, next)) {
        apply(next)
        alert.value = CONFLICT_REFRESHED_MESSAGE
      } else alert.value = CONFLICT_RETRY_MESSAGE
    } else if (result.kind === 'field') errors[result.field] = result.message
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
</script>

<template>
  <div class="mx-auto max-w-4xl space-y-5">
    <div class="flex flex-wrap items-start gap-4">
      <div class="min-w-0">
        <h2 class="text-xl font-semibold tracking-tight">系统设置</h2>
        <p class="mt-1 text-sm text-muted-foreground">
          作用于全平台的设置。保存后本实例立即生效，其他实例最多 30 秒内生效，并写入审计日志。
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
      data-testid="system-settings-not-migrated"
    >
      {{ notMigrated }}
      <Button variant="link" size="sm" :disabled="loading" @click="load()">重试</Button>
    </p>
    <p
      v-else-if="loadError && !view"
      role="alert"
      class="rounded-xl border bg-card px-4 py-3 text-sm"
    >
      读取失败：{{ loadError }}
      <Button variant="link" size="sm" :disabled="loading" @click="load()">重试</Button>
    </p>
    <div v-else-if="!view" class="space-y-3 rounded-xl border bg-card px-5 py-5">
      <Skeleton class="h-6 w-40" />
      <Skeleton class="h-10 w-full" />
      <Skeleton class="h-10 w-full" />
    </div>

    <section
      v-else
      class="rounded-xl border bg-card px-5 py-5"
      aria-labelledby="round-times-title"
      data-testid="round-times-card"
    >
      <div class="flex flex-wrap items-center gap-2">
        <h3 id="round-times-title" class="text-base font-semibold">每日监控时刻</h3>
        <span v-if="isDefault(view, view.defaults)" :class="tagClass()">默认时刻</span>
        <span v-else :class="tagClass()">已改为自定义时刻</span>
        <span
          v-if="view.updatedBy && view.updatedAt"
          class="ml-auto text-xs text-muted-foreground tabular-nums"
          data-testid="round-times-updated"
        >
          {{ view.updatedByName || '已删除用户' }} 修改于
          {{ formatAuditTime(view.updatedAt) }}（北京时间）
        </span>
        <span v-else class="ml-auto text-xs text-muted-foreground">尚未修改过，使用默认时刻</span>
      </div>
      <p class="mt-1 text-sm text-muted-foreground">
        每天只有一轮监控，在这个时刻开始执行（官方接口、国外大模型与国内手机 App
        相同），按各品牌自己的时区解释，作用于所有团队的系统监控计划。
      </p>
      <p v-if="loadError" role="alert" class="mt-2 text-sm text-rose-700">
        重新读取失败：{{ loadError }}
      </p>

      <form class="mt-5 space-y-5" novalidate @submit.prevent="requestSave">
        <div
          v-if="alert"
          role="alert"
          class="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-sm text-rose-700"
          data-testid="round-times-alert"
        >
          {{ alert }}
        </div>
        <div
          v-else-if="success"
          role="status"
          class="flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-sm text-emerald-700"
          data-testid="round-times-success"
        >
          <CircleCheck aria-hidden="true" class="mt-0.5 size-4 shrink-0" />
          <span>{{ success }}</span>
        </div>

        <div class="grid grid-cols-1 gap-4">
          <div v-for="round in ROUNDS" :key="round.key" class="space-y-1.5">
            <Label :for="`round-${round.key}`">{{ round.label }}</Label>
            <Input
              :id="`round-${round.key}`"
              v-model="form[round.key]"
              inputmode="numeric"
              autocomplete="off"
              maxlength="5"
              placeholder="HH:mm"
              required
              class="max-w-40 font-mono tabular-nums"
              :aria-invalid="!!errors[round.key]"
              :aria-describedby="`round-${round.key}-hint`"
            />
            <p v-if="errors[round.key]" role="alert" class="text-xs text-rose-700">
              {{ errors[round.key] }}
            </p>
            <p :id="`round-${round.key}-hint`" class="text-xs text-muted-foreground">
              默认 <span class="font-mono tabular-nums">{{ view.defaults[round.key] }}</span
              >。{{ round.scope }}
            </p>
          </div>
        </div>

        <div class="rounded-lg border px-3.5 py-3">
          <p class="text-sm font-medium">规则</p>
          <ul class="mt-1.5 list-disc space-y-0.5 pl-5 text-xs text-muted-foreground">
            <li v-for="line in rules" :key="line">{{ line }}</li>
          </ul>
        </div>

        <div class="space-y-1.5">
          <Label for="round-reason">
            修改原因 <span class="text-muted-foreground">（可选）</span>
          </Label>
          <Input
            id="round-reason"
            v-model="form.reason"
            :maxlength="REASON_MAX + 20"
            placeholder="写入审计日志，例如：错开模型高峰"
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
          <Button
            type="button"
            variant="outline"
            :disabled="saving || loading || atDefaults"
            @click="restoreDefaults"
          >
            <RotateCcw />
            恢复默认时刻
          </Button>
          <span v-if="!dirty" class="text-xs text-muted-foreground">没有修改</span>
        </div>
      </form>
    </section>

    <Dialog :open="confirmOpen" @update:open="(value) => !saving && (confirmOpen = value)">
      <DialogContent class="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>保存每日监控时刻？</DialogTitle>
          <DialogDescription>每日监控时刻将改为新值：</DialogDescription>
        </DialogHeader>
        <ul class="space-y-1 text-sm" data-testid="round-times-confirm-changes">
          <li v-for="change in changes" :key="change.key" class="flex items-center gap-2">
            <span class="w-24 text-muted-foreground">{{ change.label }}</span>
            <span class="font-mono tabular-nums">{{ change.from }}</span>
            <span aria-hidden="true">→</span>
            <span class="sr-only">改为</span>
            <span class="font-mono font-medium tabular-nums">{{ change.to }}</span>
          </li>
        </ul>
        <ul class="list-disc space-y-1 pl-5 text-xs text-muted-foreground">
          <li v-for="line in impacts" :key="line">{{ line }}</li>
        </ul>
        <DialogFooter>
          <Button variant="outline" :disabled="saving" @click="confirmOpen = false">取消</Button>
          <Button :disabled="saving" @click="save">
            <Loader2 v-if="saving" class="animate-spin" />
            确认保存
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  </div>
</template>
