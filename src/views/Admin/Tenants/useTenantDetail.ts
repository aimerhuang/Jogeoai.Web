import { computed, onScopeDispose, ref, shallowRef, watch, type Ref } from 'vue'
import { toast } from 'vue-sonner'
import {
  adminTenantsApi,
  type AdminTenantDetail,
  type MemberTarget,
  type TenantRole,
} from '@/api/adminTenants'
import { useUserStore } from '@/stores/user'
import { PLAN_LIMIT_CODE } from '@/utils/planLimit'
import { validateReason } from '@/views/Admin/Users/logic'
import {
  actionBlocker,
  actionSpec,
  canExceedMemberLimit,
  exceedDecision,
  isRole,
  memberText,
  memberToast,
  overLimitText,
  parseMemberTarget,
  REFRESH_ON_ERROR,
  statusToast,
  tenantErrorCode,
  tenantErrorMessage,
  type ActionKind,
  type ConfirmInput,
  type PendingAction,
} from './logic'

/**
 * 租户详情抽屉：按 tenantId 读取详情（切换租户时丢弃迟到响应），执行写操作。
 * 每个写操作先进入确认框（pending），确认后调用接口；成功或因数据已变化失败时重新读取详情并通知列表同步该行。
 * 详情的键只有会话与 tenantId，不读列表筛选。
 */
export function useTenantDetail(
  tenantId: Ref<string | null>,
  onChanged: (tenantId: string) => void,
  onMissing: () => void,
) {
  const session = useUserStore()
  const detail = shallowRef<AdminTenantDetail | null>(null)
  const loading = ref(false)
  const failure = shallowRef<unknown>()
  let generation = 0
  let controller: AbortController | undefined
  const pending = ref<PendingAction | null>(null)
  const busy = ref(false)
  const actionError = ref('')
  const reasonError = ref('')
  const targetError = ref('')
  /** 成员超限的二次确认：后端返回 PLAN_LIMIT_EXCEEDED 之后的超限说明；null 表示还没有触发。 */
  const overLimit = ref<string | null>(null)

  /** keep = true 时保留旧数据（操作后的刷新），否则先清空（换租户）。 */
  async function load(keep = false) {
    controller?.abort()
    const id = ++generation
    if (!keep) detail.value = null
    failure.value = undefined
    loading.value = false
    const target = tenantId.value
    if (!target) return
    controller = new AbortController()
    const signal = controller.signal
    loading.value = true
    try {
      const result = await adminTenantsApi.detail(target, signal)
      if (id !== generation) return
      detail.value = result
    } catch (reason) {
      if (id !== generation || signal.aborted) return
      failure.value = reason
      if (tenantErrorCode(reason) === 'TENANT_NOT_FOUND') {
        toast.error(tenantErrorMessage(reason))
        onMissing()
      }
    } finally {
      if (id === generation) loading.value = false
    }
  }
  function resetAction() {
    pending.value = null
    overLimit.value = null
  }
  watch(
    [tenantId, () => session.contextKey],
    () => {
      resetAction()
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
      ? actionSpec(pending.value, detail.value, session.tenantId)
      : null,
  )
  const blocker = (kind: ActionKind) => (detail.value ? actionBlocker(kind, detail.value) : null)
  /** 超限说明里的套餐名称：优先用详情里这个租户的生效套餐名称。 */
  const planName = (code: string) => {
    const plan = detail.value?.subscription?.subscription.plan
    return plan?.code === code ? plan.name : undefined
  }

  function open(kind: ActionKind, userId?: string, role?: TenantRole) {
    if (!detail.value || busy.value || blocker(kind)) return
    actionError.value = ''
    reasonError.value = ''
    targetError.value = ''
    overLimit.value = null
    pending.value = { kind, userId, role }
  }
  function close() {
    if (busy.value) return
    resetAction()
  }

  interface Submission {
    reason: string
    allowExceed: boolean
    target?: MemberTarget
    role?: TenantRole
    /** 提示里的成员称呼。 */
    who: string
  }
  async function run(action: PendingAction, id: string, input: Submission): Promise<string> {
    switch (action.kind) {
      case 'freeze':
      case 'unfreeze': {
        const status = action.kind === 'freeze' ? 'frozen' : 'active'
        const result = await adminTenantsApi.setStatus(id, status, input.reason)
        return statusToast(status, result.changed)
      }
      case 'role':
        return memberToast(
          'role',
          input.who,
          await adminTenantsApi.updateMember(
            id,
            action.userId!,
            { role: action.role! },
            input.reason,
          ),
        )
      case 'suspend':
        return memberToast(
          'suspend',
          input.who,
          await adminTenantsApi.updateMember(
            id,
            action.userId!,
            { status: 'suspended' },
            input.reason,
          ),
        )
      case 'restore':
        return memberToast(
          'restore',
          input.who,
          await adminTenantsApi.updateMember(
            id,
            action.userId!,
            { status: 'active' },
            input.reason,
            input.allowExceed,
          ),
        )
      case 'add':
        return memberToast(
          'add',
          input.who,
          await adminTenantsApi.addMember(
            id,
            input.target!,
            input.role!,
            input.reason,
            input.allowExceed,
          ),
        )
    }
  }

  async function confirm(input: ConfirmInput) {
    const action = pending.value
    const current = detail.value
    if (!action || !current || !spec.value || busy.value) return
    // 本地校验全部通过才发请求：原因、加入成员的目标与角色、超限勾选。
    const checked = validateReason(input.reason, true)
    reasonError.value = checked.error ?? ''
    const parsed = action.kind === 'add' ? parseMemberTarget(input.target) : {}
    targetError.value = parsed.error ?? ''
    const exceed = exceedDecision(action.kind, overLimit.value, input.allowExceed === true)
    actionError.value = exceed.error ?? ''
    if (action.kind === 'add' && !isRole(input.role)) actionError.value = '请选择成员角色'
    if (action.kind === 'role' && (!action.userId || !isRole(action.role))) return
    if ((action.kind === 'suspend' || action.kind === 'restore') && !action.userId) return
    if (reasonError.value || targetError.value || actionError.value) return

    busy.value = true
    const id = current.tenant.tenantId
    const refresh = () => {
      if (tenantId.value === id) void load(true)
      onChanged(id)
    }
    try {
      const message = await run(action, id, {
        reason: checked.value,
        allowExceed: exceed.allow,
        target: parsed.target,
        role: input.role,
        who:
          action.kind === 'add' ? (input.target ?? '').trim() : memberText(current, action.userId),
      })
      toast.success(message)
      resetAction()
      refresh()
    } catch (reason) {
      const code = tenantErrorCode(reason)
      if (code === 'TENANT_NOT_FOUND') {
        resetAction()
        toast.error(tenantErrorMessage(reason))
        onMissing()
      } else if (code === PLAN_LIMIT_CODE && canExceedMemberLimit(action.kind)) {
        // 弹窗不关闭、保留已填内容：显示超限说明和必须勾选的确认。
        overLimit.value = overLimitText(reason, planName)
        refresh()
      } else {
        actionError.value = tenantErrorMessage(reason)
        if (code && REFRESH_ON_ERROR.has(code)) refresh()
      }
    } finally {
      busy.value = false
    }
  }

  return {
    detail,
    loading,
    failure,
    errorText: computed(() => (failure.value ? tenantErrorMessage(failure.value) : '')),
    reload: () => load(true),
    pending,
    spec,
    busy,
    actionError,
    reasonError,
    targetError,
    overLimit,
    blocker,
    open,
    close,
    confirm,
  }
}
