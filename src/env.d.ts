/// <reference types="vite/client" />
interface ImportMetaEnv {
  readonly VITE_API_BASE_URL?: string
  readonly VITE_APP_TITLE?: string
  /** 为 'true' 时首页显示公开品牌榜入口（/rankings，后端页面）；默认关闭。 */
  readonly VITE_PUBLIC_RANKINGS_ENABLED?: string
}
