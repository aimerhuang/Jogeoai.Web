import { computed, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import { useRouter } from 'vue-router'
import { collectionApi } from '@/api/collection'
import { useSubscriptionStore } from '@/stores/subscription'
import { useUserStore } from '@/stores/user'
import type { SubscriptionPlan } from '@/api/subscription'
import { buttonState, periodProgress, planOrder } from './logic'

/** 升级套餐页：进入时总是重新读取目录与订阅（用量随业务操作变化）。 */
export function useSubscriptionPage() {
  const store = useSubscriptionStore()
  const user = useUserStore()
  const router = useRouter()
  const expanded = ref(false)
  const scroller = ref<HTMLElement | null>(null)
  /**
   * 采集目标目录中的引擎代码，用于套餐卡片的引擎图标（后台在全系统停用的模型不再显示）。
   * 未登录、尚未读取或读取失败时为 null，图标退回固定列表。
   */
  const catalogEngines = shallowRef<string[] | null>(null)
  let catalogController: AbortController | undefined

  async function loadCatalogEngines() {
    catalogController?.abort()
    catalogEngines.value = null
    if (!user.tenantId) return
    const controller = (catalogController = new AbortController())
    try {
      const items = await collectionApi.catalog(controller.signal)
      if (!controller.signal.aborted) catalogEngines.value = items.map((item) => item.engine)
    } catch {
      // 目录读取失败不影响套餐页：保持 null，引擎图标用固定列表。
    }
  }

  onMounted(() => {
    void store.refresh()
    void loadCatalogEngines()
  })
  // 切换团队 / 会话时重新读取（目录随租户开放的渠道变化）。
  watch(() => user.contextKey, () => void loadCatalogEngines())
  onBeforeUnmount(() => catalogController?.abort())

  const current = computed(() => store.current)
  const currentCode = computed(() => store.current?.plan.code ?? null)
  /** 套餐卡片：体验版、基础版、专业版等启用中的套餐；当前订阅的停用套餐也保留。 */
  const cards = computed(() => planOrder(store.plans, currentCode.value))
  /** 对比表与卡片同一组套餐。 */
  const allPlans = cards
  const progress = computed(() => periodProgress(store.current))
  /** 邀请好友卡片：任意套餐的 owner / admin 都显示（2026-12-14 规则修订：奖励不限次数、不限套餐）。 */
  const referralVisible = computed(() => store.canRedeem)
  const state = (plan: SubscriptionPlan) => buttonState(plan, currentCode.value)

  function scrollBy(direction: 1 | -1) {
    scroller.value?.scrollBy({ left: direction * 300, behavior: 'smooth' })
  }
  function upgrade(plan: SubscriptionPlan) {
    void router.push({ name: 'SubscriptionRedeem', query: { plan: plan.code } })
  }
  function redeem() {
    void router.push({ name: 'SubscriptionRedeem' })
  }

  return {
    store,
    catalogEngines,
    current,
    currentCode,
    cards,
    allPlans,
    progress,
    referralVisible,
    state,
    expanded,
    scroller,
    scrollBy,
    upgrade,
    redeem,
    reload: () => store.refresh(),
  }
}
