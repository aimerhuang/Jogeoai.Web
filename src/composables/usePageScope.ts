import { useBrandStore } from '@/stores/brand'
import { useUserStore } from '@/stores/user'

/** 页面实例绑定的团队/品牌上下文，在 setup 时读取一次后不再变化。 */
export interface PageScope {
  /** 页面绑定的品牌 siteId；空串表示当前团队没有可用品牌。 */
  siteId: string
  /** `${user.contextKey}:${siteId}`；无品牌时为空串，作为各请求 key 的前缀时表示不请求。 */
  key: string
  /** 供 useResource 等需要 `() => string` 的调用方使用，返回值恒为 key。 */
  contextKey: () => string
}

/**
 * 固定页面实例的团队/品牌上下文。
 *
 * AppShell 以 `${contextKey}:${currentBrandId}` 作 RouterView 的 key，团队或品牌变化时整页重建，
 * 旧实例的作用域随之销毁并取消在途请求；因此页面内只在 setup 读取一次，不监听 store 的变化。
 * 若页面同时监听 `brand.currentBrandId`，变化的同一同步批次里旧实例会先按新品牌发一轮请求
 * （axios 同步发出，abort 只能取消客户端，服务端已收到），下一帧新实例再发一轮，每个请求都重复。
 * 需要品牌的页面由 AppShell 在品牌列表首次解析后再挂载，不会以空品牌挂载后再重建。
 */
export function usePageScope(): PageScope {
  const user = useUserStore(),
    brand = useBrandStore()
  const siteId = brand.currentBrandId
  const key = siteId ? `${user.contextKey}:${siteId}` : ''
  return { siteId, key, contextKey: () => key }
}
