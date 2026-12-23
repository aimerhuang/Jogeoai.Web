<script setup lang="ts">
import { computed, onBeforeUnmount, reactive, ref, shallowRef } from 'vue'
import { Loader2, Pencil, RefreshCw } from 'lucide-vue-next'
import { toast } from 'vue-sonner'
import { adminPlansApi } from '@/api/adminPlans'
import { subscriptionApi, type SubscriptionPlan } from '@/api/subscription'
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
import { useSubscriptionStore } from '@/stores/subscription'
import { errorMessage } from '@/utils/request'
import { formatCredits, priceView } from '@/views/Subscription/logic'
import {
  configurablePlans,
  EMPTY_PLAN_FORM,
  formFromPlan,
  planUpdate,
  REASON_MAX,
  validatePlanForm,
  type PlanForm,
  type PlanFormErrors,
} from './logic'

/** 后台「套餐配置」：修改付费套餐的月付金额与每月积分额度，套餐页直接读取同一份目录。 */
const subscription = useSubscriptionStore()
const catalog = shallowRef<SubscriptionPlan[]>([])
const plans = computed(() => configurablePlans(catalog.value))
const loading = ref(false)
const loadError = ref('')
let controller: AbortController | undefined

async function load() {
  controller?.abort()
  const { signal } = (controller = new AbortController())
  loading.value = true
  loadError.value = ''
  try {
    const next = await subscriptionApi.plans(signal)
    if (!signal.aborted) catalog.value = next
  } catch (failure) {
    if (!signal.aborted) loadError.value = errorMessage(failure)
  } finally {
    if (!signal.aborted) loading.value = false
  }
}
void load()
onBeforeUnmount(() => controller?.abort())

const target = shallowRef<SubscriptionPlan | null>(null)
const open = ref(false)
const saving = ref(false)
const saveError = ref('')
const form = reactive<PlanForm>({ ...EMPTY_PLAN_FORM })
const submitted = ref(false)
const errors = computed<PlanFormErrors>(() => (submitted.value ? validatePlanForm(form) : {}))
/** 填写合法时的修改预览；不合法时为 null。 */
const pending = computed(() =>
  target.value && !Object.keys(validatePlanForm(form)).length
    ? planUpdate(target.value, form)
    : null,
)
const unchanged = computed(() => !!pending.value && !pending.value.body)

function edit(plan: SubscriptionPlan) {
  target.value = plan
  Object.assign(form, formFromPlan(plan))
  submitted.value = false
  saveError.value = ''
  open.value = true
}

async function save() {
  submitted.value = true
  const plan = target.value
  const body = pending.value?.body
  if (!plan || !body || saving.value) return
  saving.value = true
  saveError.value = ''
  try {
    const updated = await adminPlansApi.update(plan.code, body)
    catalog.value = catalog.value.map((item) =>
      item.code === updated.code ? { ...updated, isCurrent: item.isCurrent } : item,
    )
    open.value = false
    toast.success(`${updated.name}已更新`)
    // 套餐页、兑换页共用的目录缓存同步刷新。
    void subscription.refresh()
  } catch (failure) {
    saveError.value = errorMessage(failure)
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <div class="mx-auto max-w-4xl space-y-5">
    <div class="flex flex-wrap items-start gap-4">
      <div class="min-w-0">
        <h2 class="text-xl font-semibold tracking-tight">套餐配置</h2>
        <p class="mt-1 text-sm text-muted-foreground">
          修改付费套餐的月付金额和每月积分额度，保存后套餐页立即显示新值，并写入审计日志。
        </p>
      </div>
      <Button
        class="ml-auto"
        variant="ghost"
        size="icon"
        aria-label="刷新"
        :disabled="loading || saving"
        @click="load"
      >
        <RefreshCw :class="{ 'animate-spin': loading }" />
      </Button>
    </div>

    <div
      v-if="loadError"
      role="alert"
      class="flex items-center justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700"
    >
      <span>读取套餐失败：{{ loadError }}</span>
      <Button variant="outline" size="sm" :disabled="loading" @click="load">重试</Button>
    </div>

    <div v-if="loading && !catalog.length" class="space-y-2">
      <Skeleton v-for="n in 2" :key="n" class="h-14 w-full rounded-xl" />
    </div>
    <div v-else-if="plans.length" class="overflow-x-auto rounded-xl border bg-card">
      <table class="w-full min-w-[520px] text-sm">
        <thead class="bg-muted/40 text-xs text-muted-foreground">
          <tr>
            <th scope="col" class="px-4 py-3 text-left font-medium">套餐</th>
            <th scope="col" class="px-4 py-3 text-right font-medium">月付金额</th>
            <th scope="col" class="px-4 py-3 text-right font-medium">每月积分额度</th>
            <th scope="col" class="px-4 py-3 text-right font-medium">操作</th>
          </tr>
        </thead>
        <tbody class="divide-y">
          <tr v-for="plan in plans" :key="plan.code">
            <th scope="row" class="px-4 py-3 text-left font-medium">{{ plan.name }}</th>
            <td class="px-4 py-3 text-right tabular-nums">
              {{ priceView(plan).amount }}{{ priceView(plan).unit }}
            </td>
            <td class="px-4 py-3 text-right tabular-nums">
              {{ formatCredits(plan.monthlyCredits) }}
            </td>
            <td class="px-4 py-3 text-right">
              <Button
                variant="outline"
                size="sm"
                :aria-label="`修改${plan.name}`"
                :disabled="loading"
                @click="edit(plan)"
              >
                <Pencil />
                修改
              </Button>
            </td>
          </tr>
        </tbody>
      </table>
    </div>
    <p
      v-else-if="!loadError"
      class="rounded-xl border border-dashed px-6 py-10 text-center text-sm text-muted-foreground"
    >
      没有启用中的付费套餐。
    </p>

    <Dialog :open="open" @update:open="(value) => !saving && (open = value)">
      <DialogContent class="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>修改{{ target?.name }}</DialogTitle>
          <DialogDescription>
            新积分额度对之后开通的团队立即生效；已开通的团队本周期不变，从下个周期起按新额度发放。
          </DialogDescription>
        </DialogHeader>
        <form id="plan-form" class="space-y-4" novalidate @submit.prevent="save">
          <p
            v-if="saveError"
            role="alert"
            class="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-sm text-rose-700"
          >
            {{ saveError }}
          </p>
          <div class="space-y-1.5">
            <Label for="plan-price">月付金额（元）</Label>
            <Input
              id="plan-price"
              v-model="form.price"
              inputmode="decimal"
              autocomplete="off"
              class="tabular-nums"
              :disabled="saving"
              :aria-invalid="!!errors.price"
              aria-describedby="plan-price-hint"
            />
            <p id="plan-price-hint" class="text-xs text-muted-foreground">
              只用于套餐页展示。填 0 显示「免费」，留空显示「价格待定」。
            </p>
            <p v-if="errors.price" role="alert" class="text-xs text-rose-700">{{ errors.price }}</p>
          </div>
          <div class="space-y-1.5">
            <Label for="plan-credits">每月积分额度</Label>
            <Input
              id="plan-credits"
              v-model="form.monthlyCredits"
              inputmode="numeric"
              autocomplete="off"
              class="tabular-nums"
              :disabled="saving"
              :aria-invalid="!!errors.monthlyCredits"
            />
            <p v-if="errors.monthlyCredits" role="alert" class="text-xs text-rose-700">
              {{ errors.monthlyCredits }}
            </p>
          </div>
          <div class="space-y-1.5">
            <Label for="plan-reason">
              修改原因 <span class="text-muted-foreground">（可选，最多 {{ REASON_MAX }} 字）</span>
            </Label>
            <Input
              id="plan-reason"
              v-model="form.reason"
              autocomplete="off"
              :disabled="saving"
              :aria-invalid="!!errors.reason"
            />
            <p v-if="errors.reason" role="alert" class="text-xs text-rose-700">
              {{ errors.reason }}
            </p>
          </div>
          <ul
            v-if="pending?.changes.length"
            class="space-y-1 rounded-lg border px-3.5 py-3 text-sm"
            aria-label="将要保存的修改"
          >
            <li v-for="change in pending.changes" :key="change.label" class="flex gap-2">
              <span class="w-24 shrink-0 text-muted-foreground">{{ change.label }}</span>
              <span class="tabular-nums">{{ change.from }}</span>
              <span aria-hidden="true">→</span>
              <span class="sr-only">改为</span>
              <span class="font-medium tabular-nums">{{ change.to }}</span>
            </li>
          </ul>
        </form>
        <DialogFooter>
          <Button variant="outline" :disabled="saving" @click="open = false">取消</Button>
          <Button type="submit" form="plan-form" :disabled="saving || unchanged">
            <Loader2 v-if="saving" class="animate-spin" />
            保存
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  </div>
</template>
