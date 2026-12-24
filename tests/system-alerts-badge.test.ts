import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { createSSRApp } from 'vue'
import { renderToString } from 'vue/server-renderer'
import { createMemoryHistory, createRouter } from 'vue-router'
import AdminSidebarNav from '@/components/layout/AdminSidebarNav.vue'
import SidebarNav from '@/components/layout/SidebarNav.vue'
import { authApi } from '@/api/auth'
import { systemAlertsApi } from '@/api/systemAlerts'
import { routes } from '@/router/routes'
import { ALERT_BADGE_POLL_MS, useSystemAlertsStore } from '@/stores/systemAlerts'
import { useUserStore } from '@/stores/user'
import { ApiError } from '@/utils/request'
import type { User } from '@/types'
import { deferred, storageFixture, userFixture } from './fixtures'

vi.mock('@/api/auth', () => ({ authApi: { me: vi.fn(), login: vi.fn(), logout: vi.fn() } }))
vi.mock('@/api/systemAlerts', () => ({ systemAlertsApi: { summary: vi.fn() } }))

const admin = { ...userFixture, isSystemAdmin: true } as User
const summary = vi.mocked(systemAlertsApi.summary)
let visibility: 'visible' | 'hidden'
let onVisibility: () => void
let pinia: ReturnType<typeof createPinia>
const settle = () => vi.advanceTimersByTimeAsync(0)
function setVisibility(value: 'visible' | 'hidden') {
  visibility = value
  onVisibility()
}

beforeEach(() => {
  vi.resetAllMocks()
  vi.useFakeTimers()
  visibility = 'visible'
  onVisibility = () => {}
  vi.stubGlobal('localStorage', storageFixture())
  vi.stubGlobal('sessionStorage', storageFixture())
  vi.stubGlobal('document', {
    get visibilityState() {
      return visibility
    },
    addEventListener: (_type: string, handler: () => void) => {
      onVisibility = handler
    },
  })
  pinia = createPinia()
  setActivePinia(pinia)
  summary.mockResolvedValue({ openCount: 3, openErrorCount: 2 })
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

async function signIn(user: User) {
  vi.mocked(authApi.me).mockResolvedValue(user)
  await useUserStore().ensureSession(true)
}

describe('系统告警角标', () => {
  it('普通用户、未登录和只读视角都不请求', async () => {
    const alerts = useSystemAlertsStore()
    await settle()
    await signIn(userFixture)
    await vi.advanceTimersByTimeAsync(ALERT_BADGE_POLL_MS * 2)
    await alerts.refresh()
    expect(summary).not.toHaveBeenCalled()

    await signIn(admin)
    await settle()
    expect(alerts.badge).toBe(3)
    const calls = summary.mock.calls.length
    useUserStore().adminView = { tenantId: 't', adminUserId: admin.userId } as never
    await settle()
    expect(alerts.badge).toBeUndefined()
    await vi.advanceTimersByTimeAsync(ALERT_BADGE_POLL_MS * 2)
    expect(summary).toHaveBeenCalledTimes(calls)
  })

  it('多处使用只有一条轮询，60 秒一次；处理后立即刷新并重新计时', async () => {
    await signIn(admin)
    const alerts = useSystemAlertsStore()
    expect(useSystemAlertsStore()).toBe(alerts)
    await settle()
    expect(summary).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(ALERT_BADGE_POLL_MS)
    expect(summary).toHaveBeenCalledTimes(2)
    summary.mockResolvedValue({ openCount: 0, openErrorCount: 0 })
    await alerts.refresh()
    expect(summary).toHaveBeenCalledTimes(3)
    expect(alerts.openCount).toBe(0)
    expect(alerts.badge).toBeUndefined()
    await vi.advanceTimersByTimeAsync(ALERT_BADGE_POLL_MS - 1)
    expect(summary).toHaveBeenCalledTimes(3)
    await vi.advanceTimersByTimeAsync(1)
    expect(summary).toHaveBeenCalledTimes(4)
  })

  it('页面隐藏时暂停，重新可见立即请求', async () => {
    await signIn(admin)
    useSystemAlertsStore()
    await settle()
    setVisibility('hidden')
    await vi.advanceTimersByTimeAsync(ALERT_BADGE_POLL_MS * 3)
    expect(summary).toHaveBeenCalledTimes(1)
    setVisibility('visible')
    await settle()
    expect(summary).toHaveBeenCalledTimes(2)
    await vi.advanceTimersByTimeAsync(ALERT_BADGE_POLL_MS)
    expect(summary).toHaveBeenCalledTimes(3)
  })

  it('失败时不显示角标，下一轮再试；403 停止', async () => {
    await signIn(admin)
    const alerts = useSystemAlertsStore()
    await settle()
    summary.mockRejectedValueOnce(new ApiError('未迁移', 503, 'SYSTEM_ALERT_SCHEMA_NOT_MIGRATED'))
    await vi.advanceTimersByTimeAsync(ALERT_BADGE_POLL_MS)
    expect(alerts.badge).toBeUndefined()
    await vi.advanceTimersByTimeAsync(ALERT_BADGE_POLL_MS)
    expect(alerts.badge).toBe(3)
    summary.mockRejectedValue(new ApiError('无权限', 403, 'ADMIN_REQUIRED'))
    await vi.advanceTimersByTimeAsync(ALERT_BADGE_POLL_MS)
    const calls = summary.mock.calls.length
    await vi.advanceTimersByTimeAsync(ALERT_BADGE_POLL_MS * 3)
    setVisibility('visible')
    await settle()
    expect(summary).toHaveBeenCalledTimes(calls)
  })

  it('退出登录即停止并清零，在途请求取消且迟到结果丢弃；换管理员账号重新请求', async () => {
    await signIn(admin)
    const alerts = useSystemAlertsStore()
    await settle()
    const late = deferred<{ openCount: number; openErrorCount: number }>()
    summary.mockReturnValueOnce(late.promise)
    const pending = alerts.refresh()
    const signal = summary.mock.calls.at(-1)![0]!
    useUserStore().reset()
    await settle()
    expect(signal.aborted).toBe(true)
    expect(alerts.badge).toBeUndefined()
    late.resolve({ openCount: 9, openErrorCount: 9 })
    await pending
    expect(alerts.openCount).toBeUndefined()
    const calls = summary.mock.calls.length
    await vi.advanceTimersByTimeAsync(ALERT_BADGE_POLL_MS * 2)
    expect(summary).toHaveBeenCalledTimes(calls)
    await signIn({ ...admin, userId: 'user-b' })
    await settle()
    expect(summary).toHaveBeenCalledTimes(calls + 1)
    expect(alerts.badge).toBe(3)
  })

  it('后台侧栏与主导航显示同一个数字，带读屏文字；为 0 时不显示', async () => {
    await signIn(admin)
    const alerts = useSystemAlertsStore()
    await settle()
    vi.useRealTimers()
    const render = async (component: typeof SidebarNav | typeof AdminSidebarNav) => {
      const router = createRouter({ history: createMemoryHistory(), routes })
      return renderToString(createSSRApp(component).use(pinia).use(router))
    }
    for (const component of [SidebarNav, AdminSidebarNav]) {
      alerts.openCount = 3
      expect(await render(component)).toMatch(/未处理告警 ?<\/span>3/)
      alerts.openCount = 0
      expect(await render(component)).not.toContain('未处理告警')
    }
    await alerts.refresh()
    useUserStore().reset()
  })
})
