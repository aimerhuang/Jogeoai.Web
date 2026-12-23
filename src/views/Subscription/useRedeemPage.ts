import { computed, onMounted, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { subscriptionApi } from '@/api/subscription'
import { creditsChanged } from '@/composables/creditBalance'
import { useSubscriptionStore } from '@/stores/subscription'
import { useUserStore } from '@/stores/user'
import { ApiError } from '@/utils/request'
import {
  isCodeComplete,
  normalizeCode,
  periodProgress,
  redeemErrorMessage,
  redeemOutcome,
  type RedeemOutcome,
} from './logic'

/**
 * 卡密兑换页。卡密只存在于输入框与一次请求体中：不写浏览器存储、不打日志、成功后立即清空。
 */
export function useRedeemPage() {
  const store = useSubscriptionStore()
  const user = useUserStore()
  const route = useRoute()
  const router = useRouter()
  const code = ref('')
  const submitting = ref(false)
  const error = ref('')
  const result = ref<RedeemOutcome | null>(null)
  /** 兑换后再查一次积分账户；失败不影响结果展示。 */
  const availableCredits = ref<number | null>(null)
  /** 403 CONTENT_FORBIDDEN 后锁定输入，与角色判断一致。 */
  const forbidden = ref(false)

  onMounted(() => {
    void store.ensure()
  })

  const current = computed(() => store.current)
  const progress = computed(() => periodProgress(store.current))
  const targetCode = computed(() => (typeof route.query.plan === 'string' ? route.query.plan : ''))
  const targetPlan = computed(
    () => store.plans.find((plan) => plan.code === targetCode.value) ?? null,
  )
  const role = computed(() => user.currentTenant?.role ?? '')
  const canRedeem = computed(() => store.canRedeem && !forbidden.value)
  const normalized = computed(() => normalizeCode(code.value))
  const complete = computed(() => isCodeComplete(code.value))

  function onInput(value: string | number) {
    // 输入即大写、去空白；保留连字符便于肉眼核对，提交时统一规范化。
    code.value = String(value)
      .toUpperCase()
      .replace(/[^A-Z0-9-]/g, '')
    error.value = ''
  }

  async function submit() {
    if (submitting.value || !canRedeem.value) return
    if (!complete.value) {
      error.value = '卡密格式不正确，应为 JG-XXXX-XXXX-XXXX-XXXX（可不含 JG- 前缀）。'
      return
    }
    submitting.value = true
    error.value = ''
    result.value = null
    const before = store.current
    try {
      const after = await subscriptionApi.redeem({ code: normalized.value })
      store.accept(after)
      result.value = redeemOutcome(before, after)
      code.value = ''
      // 可用积分直接取兑换响应里的账户余额，与上方「当前套餐」摘要同源；背景刷新订阅用量。
      const value = Number(after.usage?.availableCredits)
      availableCredits.value = Number.isFinite(value) ? value : null
      void store.refresh()
    } catch (failure) {
      if (failure instanceof ApiError && failure.code === 'CONTENT_FORBIDDEN')
        forbidden.value = true
      error.value = redeemErrorMessage(failure)
    } finally {
      creditsChanged()
      submitting.value = false
    }
  }

  function back() {
    void router.push({ name: 'Subscription' })
  }
  function reset() {
    result.value = null
    error.value = ''
  }

  return {
    store,
    current,
    progress,
    targetPlan,
    role,
    canRedeem,
    code,
    normalized,
    complete,
    submitting,
    error,
    result,
    availableCredits,
    onInput,
    submit,
    back,
    reset,
  }
}
