import { computed, ref, shallowRef, watch } from 'vue'
import { defineStore } from 'pinia'
import { subscriptionApi, type SubscriptionPlan, type TenantSubscription } from '@/api/subscription'
import { errorMessage } from '@/utils/request'
import { useUserStore } from './user'

/**
 * 当前租户的订阅与套餐目录缓存，供切换器标签、升级页、兑换页与限额提示共用。
 * 随 user.contextKey 失效：切换团队 / 会话时清空并取消在途请求。
 */
export const useSubscriptionStore = defineStore('subscription', () => {
  const user = useUserStore()
  const current = shallowRef<TenantSubscription | null>(null)
  const plans = shallowRef<SubscriptionPlan[]>([])
  const loading = ref(false)
  const error = ref('')
  let generation = 0
  let controller: AbortController | undefined
  let pending: Promise<void> | undefined

  const currentPlan = computed(() => current.value?.plan ?? null)
  const canRedeem = computed(() => {
    const role = user.currentTenant?.role
    return role === 'owner' || role === 'admin'
  })

  function reset() {
    generation++
    controller?.abort()
    pending = undefined
    current.value = null
    plans.value = []
    loading.value = false
    error.value = ''
  }
  watch(() => user.contextKey, reset, { flush: 'sync' })

  /** 并行读取目录与订阅；任一失败整体记为失败并保留旧数据为空。 */
  async function refresh(): Promise<void> {
    controller?.abort()
    const id = ++generation
    if (!user.tenantId) {
      reset()
      return
    }
    controller = new AbortController()
    const signal = controller.signal
    loading.value = true
    error.value = ''
    try {
      const [catalog, subscription] = await Promise.all([
        subscriptionApi.plans(signal),
        subscriptionApi.current(signal),
      ])
      if (id !== generation) return
      plans.value = [...catalog].sort((a, b) => Number(a.sortOrder) - Number(b.sortOrder))
      current.value = subscription
    } catch (failure) {
      if (id === generation && !signal.aborted) error.value = errorMessage(failure)
    } finally {
      if (id === generation) loading.value = false
    }
  }

  /** 已有数据时不重复请求；多个调用方共享同一次在途请求。 */
  function ensure(): Promise<void> {
    if (current.value && plans.value.length) return Promise.resolve()
    if (!pending) {
      // 用 promise 身份而不是 generation 判断：refresh() 自身会递增 generation，
      // 否则失败后 pending 永远不清空，ensure() 再也不会重试。
      const promise = refresh().finally(() => {
        if (pending === promise) pending = undefined
      })
      pending = promise
    }
    return pending
  }

  /** 兑换成功后用响应直接更新订阅，并同步目录中的 isCurrent。 */
  function accept(subscription: TenantSubscription) {
    current.value = subscription
    plans.value = plans.value.map((plan) => ({
      ...plan,
      isCurrent: plan.code === subscription.plan.code,
    }))
  }

  return { current, plans, currentPlan, canRedeem, loading, error, refresh, ensure, accept, reset }
})
