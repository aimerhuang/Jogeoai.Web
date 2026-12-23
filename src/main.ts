import { createApp } from 'vue'
import { createPinia } from 'pinia'
import './style.css'
import App from './App.vue'
import router from './router'
import { installGuards } from './router/guards'
import { configureApiContext } from './utils/request'
import { useUserStore } from './stores/user'
import { useAdminViewStore } from './stores/adminView'

const app = createApp(App)
const pinia = createPinia()
app.use(pinia)
const user = useUserStore(pinia)
const adminView = useAdminViewStore(pinia)
configureApiContext({
  // 两个头各管一处：X-Tenant-Id 只取管理员自己的团队，只读视角的目标租户只进 X-Admin-View-Tenant-Id。
  tenantId: () => user.ownTenantId,
  adminViewTenantId: () => user.adminView?.tenantId ?? '',
  key: () => user.contextKey,
  // 只读视角到期：弹「续期 / 退出」。身份被撤销、租户被删除、视图会话表被回滚：弹只能「退出」的对话框。
  adminViewSessionRequired: () => adminView.requireSession(),
  adminViewUnavailable: (_tenantId, code) => adminView.markUnavailable(code),
  // 单个接口的 401 不等于会话失效：先经 /auth/me 确认，确已失效才回到登录页，避免操作中途被误踢出。
  unauthorized: (failure, request) => {
    void user.confirmSessionLost().then((lost) => {
      if (!lost) {
        console.warn(
          `[auth] ${request.method} ${request.url} 返回 401（${failure.code}），但当前会话仍有效，未退出登录。`,
        )
        return
      }
      if (router.currentRoute.value.meta.requiresAuth) {
        void router.replace({
          name: 'Login',
          query: { redirect: router.currentRoute.value.fullPath },
        })
      }
    })
  },
  // 任何请求返回 403 TENANT_FROZEN：把发出请求时所在的团队标记为已冻结，壳层横幅随之出现；页面不重置。
  tenantFrozen: (tenantId) => user.markTenantFrozen(tenantId),
})
installGuards(router, pinia)
app.use(router)
// 预渲染的首页（dist/home.html）自带正文：等首个导航与路由组件就绪后再挂载替换，避免出现空白闪烁。
const container = document.getElementById('app')
if (container?.childElementCount) {
  void router
    .isReady()
    .catch(() => undefined)
    .then(() => app.mount(container))
} else {
  app.mount('#app')
}
