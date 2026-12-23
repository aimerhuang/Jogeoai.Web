import { computed, onScopeDispose, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { toast } from 'vue-sonner'
import { brandApi } from '@/api/brand'
import { useUserStore } from '@/stores/user'
import { useBrandStore } from '@/stores/brand'
import { useSubscriptionStore } from '@/stores/subscription'
import { usePlanLimit } from '@/composables/usePlanLimit'
import { errorMessage } from '@/utils/request'
import {
  brandCreateBody,
  brandDraftError,
  createBrandRequestIdentity,
  emptyBrandDraft,
} from '@/utils/brandCreation'
import { brandLimit } from '@/views/Team/Brands/logic'
import type { Brand } from '@/types'

export function useBrandCreate() {
  const user = useUserStore(),
    brands = useBrandStore(),
    subscription = useSubscriptionStore()
  const router = useRouter(),
    planLimit = usePlanLimit()
  const draft = ref(emptyBrandDraft()),
    busy = ref(false),
    error = ref('')
  const created = ref<Brand | null>(null)
  const canEdit = computed(() =>
    ['owner', 'admin', 'member'].includes(user.currentTenant?.role ?? ''),
  )
  const limit = computed(() => brandLimit(subscription.current?.usage))
  const valid = computed(() => !brandDraftError(draft.value))
  const attemptedBody = ref('')
  const canReplay = computed(
    () => valid.value && attemptedBody.value === JSON.stringify(brandCreateBody(draft.value)),
  )
  let identity = createBrandRequestIdentity(),
    generation = 0,
    disposed = false
  let controller: AbortController | undefined
  const current = (id: number, context: string) =>
    !disposed && generation === id && user.contextKey === context
  void subscription.ensure()
  watch(
    () => user.contextKey,
    () => {
      generation++
      controller?.abort()
      identity = createBrandRequestIdentity()
      draft.value = emptyBrandDraft()
      created.value = null
      attemptedBody.value = ''
      busy.value = false
      error.value = ''
    },
    { flush: 'sync' },
  )
  async function submit() {
    if (
      busy.value ||
      !canEdit.value ||
      !valid.value ||
      (limit.value.reached && !created.value && !canReplay.value)
    )
      return
    const id = generation,
      context = user.contextKey
    busy.value = true
    error.value = ''
    controller = new AbortController()
    try {
      if (!created.value) {
        const body = brandCreateBody(draft.value)
        attemptedBody.value = JSON.stringify(body)
        const result = await brandApi.create(
          { ...body, creationRequestId: identity(body) },
          controller.signal,
        )
        if (!current(id, context)) return
        // 先记录已成功提交，再刷新。刷新/导航失败绝不能再次创建。
        created.value = result
        brands.addBrand(result)
      }
      const result = created.value
      await Promise.allSettled([brands.loadBrandList(), subscription.refresh()])
      if (!current(id, context)) return
      brands.addBrand(result)
      if (brands.error || subscription.error)
        toast.warning('品牌已创建，部分列表或用量刷新失败，请稍后刷新。')
      else toast.success('品牌已创建')
      await router.replace({ name: 'TeamBrandDetail', params: { siteId: result.siteId } })
    } catch (failure) {
      if (!current(id, context) || controller.signal.aborted) return
      error.value = created.value
        ? '品牌已创建，但页面跳转失败。请点击「查看已创建品牌」重试。'
        : (planLimit.message(failure) ?? errorMessage(failure))
      if (!created.value) planLimit.notify(failure)
    } finally {
      if (current(id, context)) busy.value = false
    }
  }
  onScopeDispose(() => {
    disposed = true
    generation++
    controller?.abort()
  })
  return {
    user,
    subscription,
    draft,
    busy,
    error,
    created,
    canEdit,
    limit,
    valid,
    canReplay,
    submit,
  }
}
