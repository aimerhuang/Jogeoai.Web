import { computed, reactive } from 'vue'
import { useRoute } from 'vue-router'

/**
 * 页面级 Tab 的计数徽标（键为子路由名）。由声明 tabs 的页面写入、卸载时清空；
 * 顶栏与窄屏 Tab 行只读取，数字为 0 或未写入时不显示。
 */
export const pageTabBadges = reactive(new Map<string, number>())

/** 当前路由所在页面的 Tab 列表：取最近一条声明了 meta.tabs 的匹配记录。 */
export function usePageTabs() {
  const route = useRoute()
  return computed(() => {
    const record = [...route.matched].reverse().find((item) => item.meta.tabs?.length)
    return record?.meta.tabs ?? []
  })
}
