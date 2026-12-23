<script setup lang="ts">
import { computed, nextTick, ref, watch, type Component } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { Earth, Library } from 'lucide-vue-next'
import { brandChangedSinceLastPage } from '@/composables/brandScope'
import { usePageScope } from '@/composables/usePageScope'
import { useUserStore } from '@/stores/user'
import { canWriteContent } from '../Content/shared'
import OwnedDomainsPanel from './components/OwnedDomainsPanel.vue'
import SourceListPanel from './components/SourceListPanel.vue'
import {
  dropBrandScopedIds,
  filtersFromQuery,
  pageQuery,
  sameQuery,
  tabFromQuery,
  type SourceTab,
} from './logic'

// 信源管理：顶部栏标题与说明由 AppShell 按路由 meta 渲染；本页从带图标的标签页开始。
// 标签页写进 ?tab=list|domains（list 为默认不写），信源清单的筛选由 SourceListPanel 写进 URL。
const ROUTE_NAME = 'Sources'
const route = useRoute(),
  router = useRouter()
const user = useUserStore()
const scope = usePageScope()
// 换品牌后整页重建；在这里统一判定一次（第二次调用会返回 false），交给清单丢弃原品牌的引用平台。
const switched = brandChangedSinceLastPage(scope.siteId)

const canWrite = computed(() => canWriteContent(user.currentTenant?.role))

const tab = ref<SourceTab>(tabFromQuery(route.query))
// 原品牌的引用平台立即从 URL 去掉（停在「自有域名」时清单还没挂载）；清单只在本次首次挂载时按 switched 丢弃，
// 之后来回切换标签页不再丢弃新品牌下选的平台。
if (switched && route.query.engine != null)
  void router.replace({
    query: pageQuery(tab.value, dropBrandScopedIds(filtersFromQuery(route.query))),
  })
const listSwitched = ref(switched)
watch(tab, () => {
  listSwitched.value = false
})
watch(
  () => route.query.tab,
  () => {
    if (route.name !== ROUTE_NAME) return
    const next = tabFromQuery(route.query)
    if (next !== tab.value) tab.value = next
  },
)
function selectTab(value: SourceTab) {
  if (value === tab.value) return
  tab.value = value
  const query = pageQuery(value, filtersFromQuery(route.query))
  if (!sameQuery(query, route.query)) void router.replace({ query })
}

const TABS: { value: SourceTab; label: string; icon: Component }[] = [
  { value: 'list', label: '信源清单', icon: Library },
  { value: 'domains', label: '自有域名', icon: Earth },
]
// 页签键盘操作：左右方向键切换并聚焦相邻页签（只有当前页签在 Tab 顺序中）。
function focusSiblingTab(event: KeyboardEvent, step: number) {
  const index = TABS.findIndex((item) => item.value === tab.value)
  const next = TABS[(index + step + TABS.length) % TABS.length]!
  selectTab(next.value)
  const list = (event.currentTarget as HTMLElement).parentElement
  void nextTick(() => list?.querySelector<HTMLElement>(`#sources-tab-${next.value}`)?.focus())
}
</script>

<template>
  <div class="mx-auto flex max-w-[1400px] flex-col gap-4">
    <p
      v-if="!scope.siteId"
      class="rounded-xl border border-dashed bg-card px-4 py-10 text-center text-sm text-muted-foreground"
    >
      请先在左侧选择一个品牌。
    </p>

    <template v-else>
      <div class="flex items-center gap-6 border-b" role="tablist" aria-label="信源管理页签">
        <button
          v-for="item in TABS"
          :id="`sources-tab-${item.value}`"
          :key="item.value"
          type="button"
          role="tab"
          :aria-selected="tab === item.value"
          :aria-controls="tab === item.value ? `sources-panel-${item.value}` : undefined"
          :tabindex="tab === item.value ? 0 : -1"
          :class="[
            '-mb-px inline-flex h-10 items-center gap-1.5 border-b-2 text-sm whitespace-nowrap transition-colors',
            tab === item.value
              ? 'border-primary font-medium text-primary'
              : 'border-transparent text-muted-foreground hover:text-foreground',
          ]"
          @click="selectTab(item.value)"
          @keydown.left.prevent="focusSiblingTab($event, -1)"
          @keydown.right.prevent="focusSiblingTab($event, 1)"
        >
          <component :is="item.icon" class="size-4" aria-hidden="true" />
          {{ item.label }}
        </button>
      </div>

      <div :id="`sources-panel-${tab}`" role="tabpanel" :aria-labelledby="`sources-tab-${tab}`">
        <SourceListPanel
          v-if="tab === 'list'"
          :site-id="scope.siteId"
          :context-key="scope.contextKey"
          :can-write="canWrite"
          :switched="listSwitched"
        />
        <OwnedDomainsPanel
          v-else
          :site-id="scope.siteId"
          :context-key="scope.contextKey"
          :can-write="canWrite"
        />
      </div>
    </template>
  </div>
</template>
