import { onMounted, onUnmounted, readonly, ref } from 'vue'
import { authApi } from '@/api/auth'
import { isGoogleEnabled } from '@/utils/googleLogin'

export type GoogleProviderState = 'loading' | 'enabled' | 'disabled' | 'unknown'

/**
 * 谷歌登录是否可用（GET /auth/providers，免登录）。状态在模块内共享：同一页面里再次打开登录弹窗或切换登录 / 注册时先显示上一次的结果，
 * 挂载后照常重新读取（后台改了开关，最多 30 秒后在这里生效）。读取失败记为 unknown：登录表单据此隐藏按钮，账号与安全页仍提供绑定入口。
 */
const state = ref<GoogleProviderState>('loading')

export function useGoogleProvider() {
  let alive = true
  onMounted(() => {
    authApi.providers().then(
      (providers) => {
        if (alive) state.value = isGoogleEnabled(providers) ? 'enabled' : 'disabled'
      },
      () => {
        if (alive) state.value = 'unknown'
      },
    )
  })
  onUnmounted(() => {
    alive = false
  })
  return readonly(state)
}

/** 仅供测试与 SSR 渲染：直接设定共享状态。 */
export function setGoogleProviderState(value: GoogleProviderState) {
  state.value = value
}
