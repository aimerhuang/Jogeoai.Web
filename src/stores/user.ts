import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import { authApi } from '@/api/auth'
import type { User, LoginRequest, RegisterRequest } from '@/types'
import { ApiError } from '@/utils/request'
import { preferences } from '@/utils/storage'
import {
  clearAdminViewState,
  readAdminViewState,
  writeAdminViewState,
  type AdminViewState,
} from '@/utils/adminView'

type Membership = User['memberships'][number]

export const useUserStore = defineStore('user', () => {
  const userInfo = ref<User | null>(null)
  /** 管理员自己选中的团队（X-Tenant-Id 的来源）。只读视角下也不变，不会被别人的租户覆盖。 */
  const ownTenantId = ref('')
  /**
   * 系统管理员的跨租户只读视角（只在本标签页的 sessionStorage）。为空时是普通标签页。
   * 一个页面生命周期内进入靠交接守卫、退出靠整页跳转，见 design.md 第 2、4 节。
   */
  const adminView = ref<AdminViewState | null>(readAdminViewState())
  const initialized = ref(false)
  const sessionRevision = ref(0)
  let restoring: Promise<void> | undefined
  const memberships = computed(
    () => userInfo.value?.memberships.filter((item) => item.status === 'active') ?? [],
  )
  /** 页面使用的当前团队：只读视角下是目标租户，否则是自己选中的团队。 */
  const tenantId = computed(() => adminView.value?.tenantId ?? ownTenantId.value)
  /**
   * 只读视角下是合成的 viewer 成员关系：只要只读状态存在就不为空，与 /auth/me 是否返回、管理员是不是该租户成员无关。
   * 多处写的是「不是 viewer 就可写」，值为空会被当成可写，所以这一条是安全前提。
   */
  const currentTenant = computed<Membership | undefined>(() => {
    const view = adminView.value
    if (view)
      return {
        tenantId: view.tenantId,
        tenantName: view.tenantName,
        role: 'viewer',
        status: 'active',
        tenantStatus: view.tenantStatus,
      }
    return memberships.value.find((item) => item.tenantId === ownTenantId.value)
  })
  const contextKey = computed(() => {
    const prefix = `${sessionRevision.value}:${userInfo.value?.userId ?? ''}`
    return adminView.value
      ? `${prefix}:view:${adminView.value.tenantId}`
      : `${prefix}:${ownTenantId.value}`
  })
  const isAdminView = computed(() => adminView.value !== null)

  /** 只读状态是否属于这个用户：必须是系统管理员本人创建的会话。 */
  function adminViewBelongsTo(user: User | null) {
    const view = adminView.value
    return !!view && !!user && user.isSystemAdmin === true && user.userId === view.adminUserId
  }
  function acceptUser(user: User) {
    userInfo.value = user
    const saved = preferences.get(`tenant:${user.userId}`)
    ownTenantId.value =
      memberships.value.find((item) => item.tenantId === saved)?.tenantId ??
      memberships.value[0]?.tenantId ??
      ''
    if (adminView.value && !adminViewBelongsTo(user)) clearAdminView()
    initialized.value = true
    sessionRevision.value++
  }
  function reset() {
    sessionRevision.value++
    userInfo.value = null
    ownTenantId.value = ''
    clearAdminView()
    initialized.value = true
    restoring = undefined
  }
  function selectTenant(id: string) {
    if (adminView.value) throw new Error('只读视角下不能切换团队。')
    if (!memberships.value.some((item) => item.tenantId === id)) throw new Error('无法访问该团队。')
    ownTenantId.value = id
    preferences.set(`tenant:${userInfo.value!.userId}`, id)
  }
  /**
   * 交接守卫写入只读状态。通常发生在读会话之前，核对留给随后的 acceptUser；会话已经读过时（同一页面再次走到交接地址）
   * 当场核对，通过后让页面按新上下文重建，不通过则不进入。返回是否进入。
   */
  function enterAdminView(state: AdminViewState) {
    adminView.value = state
    if (userInfo.value) {
      if (!adminViewBelongsTo(userInfo.value)) {
        clearAdminView()
        return false
      }
      writeAdminViewState(state)
      sessionRevision.value++
      return true
    }
    writeAdminViewState(state)
    return true
  }
  /** 续期：用新会话更新状态，并让页面按 contextKey 重建、重新请求。 */
  function updateAdminView(patch: Partial<AdminViewState>) {
    if (!adminView.value) return
    adminView.value = { ...adminView.value, ...patch }
    writeAdminViewState(adminView.value)
    sessionRevision.value++
  }
  /** 只读视角下切换品牌：只改本标签页状态里的 siteId，不写 localStorage，不重建上下文。 */
  function setAdminViewSite(siteId: string) {
    if (!adminView.value || adminView.value.siteId === siteId) return
    adminView.value = { ...adminView.value, siteId }
    writeAdminViewState(adminView.value)
  }
  function clearAdminView() {
    adminView.value = null
    clearAdminViewState()
  }
  async function ensureSession(refresh = false) {
    if (initialized.value && !refresh) return
    if (restoring) return restoring
    const revision = sessionRevision.value
    restoring = (async () => {
      try {
        const user = await authApi.me()
        if (revision === sessionRevision.value) acceptUser(user)
      } catch (error) {
        if (revision !== sessionRevision.value) return
        if (error instanceof ApiError && error.status === 401) {
          if (userInfo.value || !initialized.value) reset()
        } else throw error // 网络故障保留未知状态，允许重试，不冒充未登录。
      }
    })()
    try {
      await restoring
    } finally {
      restoring = undefined
    }
  }
  /**
   * 业务接口返回 401 时先向 /auth/me 确认会话是否真的失效：仅当会话确已失效才清空并返回 true；
   * 会话仍有效（个别接口误报 401）或确认请求本身失败（网络故障）时保留登录状态，返回 false。
   */
  let confirming: Promise<boolean> | undefined
  function confirmSessionLost() {
    if (!userInfo.value) {
      reset()
      return Promise.resolve(true)
    }
    if (confirming) return confirming
    const revision = sessionRevision.value
    confirming = (async () => {
      try {
        await authApi.me()
        return false
      } catch (error) {
        if (revision !== sessionRevision.value) return false
        if (error instanceof ApiError && error.status === 401) {
          reset()
          return true
        }
        return false
      } finally {
        confirming = undefined
      }
    })()
    return confirming
  }
  async function login(body: LoginRequest) {
    acceptUser((await authApi.login(body)).user)
  }
  async function register(body: RegisterRequest) {
    acceptUser((await authApi.register(body)).user)
  }
  function renameCurrentTenant(name: string) {
    if (adminView.value) return
    const membership = userInfo.value?.memberships.find(
      (item) => item.tenantId === ownTenantId.value,
    )
    if (membership) membership.tenantName = name
  }
  /**
   * 请求层收到 403 TENANT_FROZEN 时调用：把该团队原位标记为已冻结。只改 tenantStatus 一个字段，不递增 sessionRevision，
   * 所以 contextKey 不变、页面不重建，用户正在填写的内容保留。
   */
  function markTenantFrozen(id: string) {
    const membership = userInfo.value?.memberships.find((item) => item.tenantId === id)
    if (membership) membership.tenantStatus = 'frozen'
  }
  /**
   * 重新读取各团队的冻结状态（冻结横幅的「重新检查」），返回当前团队是否仍冻结；读取失败时抛出，由调用方提示原因。
   * 用户和可用团队集合都没变时只把 tenantStatus 原位写回，不重建页面；集合变了（被移出团队等）才走完整的 acceptUser。
   * 旧后端不返回 tenantStatus：字段缺省按 active 处理。
   */
  async function refreshTenantStatuses() {
    const stillFrozen = () => currentTenant.value?.tenantStatus === 'frozen'
    const usable = (user: User) =>
      user.memberships
        .filter((item) => item.status === 'active')
        .map((item) => item.tenantId)
        .sort()
        .join('\n')
    const revision = sessionRevision.value
    const latest = await authApi.me()
    const current = userInfo.value
    // 等待期间会话已经换了（重新登录、退出）：不用这次的结果覆盖。
    if (revision !== sessionRevision.value || !current) return stillFrozen()
    if (latest.userId !== current.userId || usable(latest) !== usable(current)) acceptUser(latest)
    else
      for (const membership of current.memberships) {
        const fresh = latest.memberships.find((item) => item.tenantId === membership.tenantId)
        if (fresh) membership.tenantStatus = fresh.tenantStatus ?? 'active'
      }
    return stillFrozen()
  }
  /**
   * 重新读取本人的登录方式（hasPassword、谷歌绑定），例如解绑谷歌账号之后。用户和可用团队都没变时只原位改这两个字段，
   * 不递增 sessionRevision，账号与安全页不重建、提示保留；变了才走完整的 acceptUser。
   */
  async function refreshAccount() {
    const revision = sessionRevision.value
    const latest = await authApi.me()
    const current = userInfo.value
    if (revision !== sessionRevision.value || !current) return
    const usable = (user: User) =>
      user.memberships
        .filter((item) => item.status === 'active')
        .map((item) => item.tenantId)
        .sort()
        .join('\n')
    if (latest.userId !== current.userId || usable(latest) !== usable(current)) acceptUser(latest)
    else {
      current.hasPassword = latest.hasPassword
      current.google = latest.google ?? null
    }
  }
  async function logout() {
    try {
      await authApi.logout()
    } catch (error) {
      if (!(error instanceof ApiError && error.status === 401)) throw error
    }
    reset()
  }
  return {
    userInfo,
    ownTenantId,
    tenantId,
    adminView,
    isAdminView,
    initialized,
    memberships,
    currentTenant,
    contextKey,
    sessionRevision,
    ensureSession,
    confirmSessionLost,
    selectTenant,
    login,
    register,
    renameCurrentTenant,
    markTenantFrozen,
    refreshTenantStatuses,
    refreshAccount,
    logout,
    reset,
    enterAdminView,
    updateAdminView,
    setAdminViewSite,
    clearAdminView,
  }
})
