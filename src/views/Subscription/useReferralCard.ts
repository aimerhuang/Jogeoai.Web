import { computed, onBeforeUnmount, ref, shallowRef, watch, type Ref } from 'vue'
import {
  referralsApi,
  type ReferralInvitation,
  type ReferralSummary,
} from '@/api/referrals'
import { useUserStore } from '@/stores/user'
import { ApiError, errorMessage } from '@/utils/request'
import { buildInviteLink } from '@/utils/referral'

export const REFERRAL_SCHEMA_NOT_MIGRATED = 'REFERRAL_SCHEMA_NOT_MIGRATED'
const PAGE_SIZE = 10

/**
 * 「邀请好友」卡片状态（依赖后端迁移 082）。只在 `visible` 为真（体验版 + owner / admin）时请求；
 * 切换团队 / 会话（user.contextKey）时清空旧数据、取消在途请求，迟到的响应按代次丢弃。
 * 未加载、加载中、未开放（503）、失败、空记录分别展示。
 */
export function useReferralCard(visible: Ref<boolean>, origin = () => window.location.origin) {
  const user = useUserStore()
  const summary = shallowRef<ReferralSummary | null>(null)
  const invitations = shallowRef<ReferralInvitation[]>([])
  const nextCursor = ref<string | null>(null)
  const loading = ref(false)
  const loadingMore = ref(false)
  const unavailable = ref(false)
  const error = ref('')
  const moreError = ref('')
  let controller: AbortController | undefined
  let generation = 0

  function reset() {
    controller?.abort()
    controller = undefined
    generation++
    summary.value = null
    invitations.value = []
    nextCursor.value = null
    loading.value = false
    loadingMore.value = false
    unavailable.value = false
    error.value = ''
    moreError.value = ''
  }

  async function load() {
    reset()
    if (!visible.value || !user.tenantId) return
    const current = generation
    const active = (controller = new AbortController())
    loading.value = true
    try {
      const [nextSummary, page] = await Promise.all([
        referralsApi.summary(active.signal),
        referralsApi.invitations({ limit: PAGE_SIZE }, active.signal),
      ])
      if (current !== generation) return
      summary.value = nextSummary
      invitations.value = page.items
      nextCursor.value = page.nextCursor
    } catch (failure) {
      if (current !== generation || active.signal.aborted) return
      if (failure instanceof ApiError && failure.code === REFERRAL_SCHEMA_NOT_MIGRATED) unavailable.value = true
      else error.value = errorMessage(failure)
    } finally {
      if (current === generation) loading.value = false
    }
  }

  async function loadMore() {
    if (!nextCursor.value || loadingMore.value || !controller) return
    const current = generation
    const active = controller
    loadingMore.value = true
    moreError.value = ''
    try {
      const page = await referralsApi.invitations(
        { cursor: nextCursor.value, limit: PAGE_SIZE },
        active.signal,
      )
      if (current !== generation) return
      invitations.value = [...invitations.value, ...page.items]
      nextCursor.value = page.nextCursor
    } catch (failure) {
      if (current === generation && !active.signal.aborted) moreError.value = errorMessage(failure)
    } finally {
      if (current === generation) loadingMore.value = false
    }
  }

  watch([visible, () => user.contextKey], () => void load(), { immediate: true })
  onBeforeUnmount(reset)

  const link = computed(() => (summary.value ? buildInviteLink(origin(), summary.value.code) : ''))

  return {
    summary,
    invitations,
    nextCursor,
    loading,
    loadingMore,
    unavailable,
    error,
    moreError,
    link,
    reload: load,
    loadMore,
  }
}
