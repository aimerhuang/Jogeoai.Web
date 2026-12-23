import { computed, onScopeDispose, ref, shallowRef, watch, type Ref } from 'vue'
import { toast } from 'vue-sonner'
import { adminUsersApi, type AdminUserDetail } from '@/api/adminUsers'
import { useUserStore } from '@/stores/user'
import {
  actionBlocker,
  actionSpec,
  REFRESH_ON_ERROR,
  resetToast,
  revokeToast,
  statusToast,
  systemAdminToast,
  unlockToast,
  userErrorCode,
  userErrorMessage,
  validateReason,
  type ActionKind,
  type PendingAction,
} from './logic'

/**
 * 用户详情抽屉：按 userId 读取详情（切换用户时丢弃迟到响应），执行写操作。
 * 每个写操作先进入确认框（pending），确认后调用接口；成功或因数据已变化失败时重新读取详情并通知列表同步。
 */
export function useUserDetail(
  userId: Ref<string | null>,
  onLoaded: (detail: AdminUserDetail) => void,
  onMissing: () => void,
) {
  const session = useUserStore()
  const detail = shallowRef<AdminUserDetail | null>(null)
  const loading = ref(false)
  const failure = shallowRef<unknown>()
  let generation = 0
  let controller: AbortController | undefined
  const pending = ref<PendingAction | null>(null)
  const busy = ref(false)
  const actionError = ref('')
  const reasonError = ref('')

  /** keep = true 时保留旧数据（操作后的刷新），否则先清空（换用户）。 */
  async function load(keep = false) {
    controller?.abort()
    const id = ++generation
    if (!keep) detail.value = null
    failure.value = undefined
    loading.value = false
    const target = userId.value
    if (!target) return
    controller = new AbortController()
    const signal = controller.signal
    loading.value = true
    try {
      const result = await adminUsersApi.detail(target, signal)
      if (id !== generation) return
      detail.value = result
      onLoaded(result)
    } catch (reason) {
      if (id !== generation || signal.aborted) return
      failure.value = reason
      if (userErrorCode(reason) === 'USER_NOT_FOUND') {
        toast.error(userErrorMessage(reason))
        onMissing()
      }
    } finally {
      if (id === generation) loading.value = false
    }
  }
  watch(
    [userId, () => session.contextKey],
    () => {
      pending.value = null
      void load()
    },
    { immediate: true },
  )
  onScopeDispose(() => {
    generation++
    controller?.abort()
  })

  // ---------- 写操作 ----------

  const spec = computed(() =>
    pending.value && detail.value
      ? actionSpec(pending.value, detail.value, session.userInfo?.userId)
      : null,
  )
  const blocker = (kind: ActionKind) =>
    detail.value ? actionBlocker(kind, detail.value, session.userInfo?.userId) : null

  function open(kind: ActionKind, sessionId?: string) {
    if (!detail.value || busy.value || blocker(kind)) return
    actionError.value = ''
    reasonError.value = ''
    pending.value = { kind, sessionId }
  }
  function close() {
    if (busy.value) return
    pending.value = null
  }

  async function run(action: PendingAction, target: string, reason: string): Promise<string> {
    switch (action.kind) {
      case 'disable':
      case 'enable': {
        const status = action.kind === 'disable' ? 'disabled' : 'active'
        return statusToast(status, await adminUsersApi.setStatus(target, status, reason))
      }
      case 'revokeAll':
      case 'revokeSession': {
        const result = await adminUsersApi.revokeSessions(
          target,
          action.kind === 'revokeSession' ? (action.sessionId ?? null) : null,
          reason || undefined,
        )
        return revokeToast(result.revokedSessionCount)
      }
      case 'unlock':
        return unlockToast((await adminUsersApi.unlockLogin(target, reason || undefined)).changed)
      case 'reset':
        return resetToast(
          (await adminUsersApi.sendPasswordReset(target, reason || undefined)).expiresAt,
        )
      case 'grant':
      case 'revokeAdmin': {
        const value = action.kind === 'grant'
        const result = await adminUsersApi.setSystemAdmin(target, value, reason)
        return systemAdminToast(value, result.changed)
      }
    }
  }

  async function confirm(rawReason: string) {
    const action = pending.value
    const current = detail.value
    if (!action || !current || !spec.value || busy.value) return
    const checked = validateReason(rawReason, spec.value.reasonRequired)
    reasonError.value = checked.error ?? ''
    if (checked.error) return
    actionError.value = ''
    busy.value = true
    const target = current.userId
    try {
      const message = await run(action, target, checked.value)
      toast.success(message)
      pending.value = null
      if (userId.value === target) void load(true)
    } catch (reason) {
      const code = userErrorCode(reason)
      actionError.value = userErrorMessage(reason)
      if (code === 'USER_NOT_FOUND') {
        pending.value = null
        toast.error(actionError.value)
        onMissing()
      } else if (code === 'SESSION_NOT_FOUND') {
        pending.value = null
        toast.error(actionError.value)
        if (userId.value === target) void load(true)
      } else if (code && REFRESH_ON_ERROR.has(code) && userId.value === target) void load(true)
    } finally {
      busy.value = false
    }
  }

  return {
    detail,
    loading,
    failure,
    errorText: computed(() => (failure.value ? userErrorMessage(failure.value) : '')),
    reload: () => load(true),
    pending,
    spec,
    busy,
    actionError,
    reasonError,
    blocker,
    open,
    close,
    confirm,
  }
}
