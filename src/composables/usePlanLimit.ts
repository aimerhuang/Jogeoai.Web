import { useRouter } from 'vue-router'
import { useSubscriptionStore } from '@/stores/subscription'
import { planLimitMessage, showPlanLimit } from '@/utils/planLimit'

/**
 * 业务入口的限额提示：命中 PLAN_LIMIT_EXCEEDED 时弹「当前套餐「X」最多 N 个Y（已有 M）」（量词随限制项）+「升级套餐」，
 * 并在订阅缓存上刷新用量；返回 true 表示已处理，调用方跳过原有错误提示。
 */
export function usePlanLimit() {
  const router = useRouter()
  const subscription = useSubscriptionStore()
  const lookup = (code: string) => subscription.plans.find((plan) => plan.code === code)?.name
  const navigate = (path: string) => {
    void router.push(path)
  }
  return {
    /** 弹 toast；已处理返回 true。 */
    notify: (error: unknown) => {
      const handled = showPlanLimit(error, { lookup, navigate })
      if (handled && subscription.current) void subscription.refresh()
      return handled
    },
    /** 只取文案（内联错误区使用）；非限额错误返回 null。 */
    message: (error: unknown) => planLimitMessage(error, lookup),
  }
}
