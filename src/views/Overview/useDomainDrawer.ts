import { ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { DOMAIN_QUERY_KEY, queryDomain, setDomainQuery } from './domainDetail'

/**
 * 域名详情抽屉的开关与 URL 同步（首页榜单与引用来源页「域名」Tab 共用）：
 * - 打开或切换域名时把 `domain=<host>` 写进当前路由 query（replace，不新增历史），关闭时移除；
 * - 带 domain query 进入页面（分享链接）时，等榜单 summary 就绪后自动打开一次。
 * 页面离开（路由已指向别处）后不再改写 query。
 */
export function useDomainDrawer(deps: { ready: () => boolean }) {
  const route = useRoute(),
    router = useRouter()
  const routeName = route.name
  const open = ref(false)
  const domain = ref('')
  let pending = queryDomain(route.query)

  function sync(value: string) {
    if (route.name !== routeName) return
    // 按原始值比较：大小写或格式不规范的 domain 也会被改写为规范值（关闭时被移除）。
    const current = route.query[DOMAIN_QUERY_KEY]
    if (value ? current === value : current === undefined) return
    void router.replace({ query: setDomainQuery(route.query, value) })
  }
  function show(value: string) {
    if (!value) return
    domain.value = value
    open.value = true
    sync(value)
  }
  function close() {
    open.value = false
    sync('')
  }
  function setOpen(value: boolean) {
    if (value) show(domain.value)
    else close()
  }

  watch(
    deps.ready,
    (ready) => {
      if (!ready || !pending) return
      const value = pending
      pending = ''
      show(value)
    },
    { immediate: true },
  )

  return { open, domain, show, close, setOpen }
}
