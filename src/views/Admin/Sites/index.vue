<script setup lang="ts">
import { computed, onScopeDispose, ref, watch } from 'vue'
import { RefreshCw, Search, X } from 'lucide-vue-next'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { tagClass } from '@/components/common/tag'
import { QUERY_MAX } from '@/views/Admin/Users/logic'
import SitesTable from './components/SitesTable.vue'
import AdminViewEnterDialog from '@/components/adminView/AdminViewEnterDialog.vue'
import type { AdminViewTarget } from '@/composables/useAdminViewEntry'
import type { AdminSite } from '@/api/adminSites'
import { STATUS_OPTIONS, type SiteStatus, type YesNo } from './logic'
import { useSitesPage } from './useSitesPage'

const ALL = '__all__'
const page = useSitesPage()
const { filters, list } = page

// 跨租户只读视角：有效品牌带入口品牌（新标签页落在该品牌），已归档的品牌只带租户。
const viewTarget = ref<AdminViewTarget | null>(null)
function openView(row: AdminSite) {
  const active = row.status === 'active'
  viewTarget.value = {
    tenantId: row.tenantId,
    tenantName: row.tenantName,
    siteId: active ? row.siteId : null,
    siteName: active ? row.name : null,
  }
}

// 搜索框输入 300ms 后生效；回车立即生效。外部清空筛选时同步输入框。
const search = ref(filters.value.q)
let timer: ReturnType<typeof setTimeout> | undefined
function applySearch() {
  clearTimeout(timer)
  if (search.value.trim() !== filters.value.q) page.update({ ...filters.value, q: search.value })
}
watch(search, () => {
  clearTimeout(timer)
  timer = setTimeout(applySearch, 300)
})
watch(
  () => filters.value.q,
  (value) => {
    if (search.value.trim() !== value) search.value = value
  },
)
onScopeDispose(() => clearTimeout(timer))

const statusModel = computed({
  get: () => filters.value.status ?? ALL,
  set: (value: string) =>
    page.update({ ...filters.value, status: value === ALL ? null : (value as SiteStatus) }),
})
const monitoringModel = computed({
  get: () => filters.value.monitoring ?? ALL,
  set: (value: string) =>
    page.update({ ...filters.value, monitoring: value === ALL ? null : (value as YesNo) }),
})
const failureModel = computed({
  get: () => filters.value.failure ?? ALL,
  set: (value: string) =>
    page.update({ ...filters.value, failure: value === ALL ? null : (value as YesNo) }),
})
</script>

<template>
  <div class="mx-auto max-w-[1600px] space-y-5">
    <div class="flex flex-wrap items-start gap-4">
      <div class="min-w-0">
        <h2 class="text-xl font-semibold tracking-tight">品牌目录</h2>
        <p class="mt-1 text-sm text-muted-foreground">
          按品牌创建时间倒序列出全部租户的品牌，只读；时间一律为北京时间。今日检测数按北京时间自然日统计。
          后台不套用模型显示开关和渠道开关，存在被隐藏的模型时，这里的数字会比租户页面大。
        </p>
      </div>
      <Button
        class="ml-auto"
        variant="ghost"
        size="icon"
        aria-label="刷新"
        :disabled="list.loading.value"
        @click="list.reload"
      >
        <RefreshCw :class="{ 'animate-spin': list.loading.value }" />
      </Button>
    </div>

    <section class="flex flex-wrap items-center gap-2 rounded-xl border bg-card px-4 py-3">
      <div class="relative w-72">
        <Search
          class="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground"
          aria-hidden="true"
        />
        <Input
          v-model="search"
          class="pr-8 pl-8"
          placeholder="搜索品牌名或主域名"
          aria-label="搜索品牌名或主域名"
          :maxlength="QUERY_MAX"
          @keydown.enter="applySearch"
        />
        <button
          v-if="search"
          type="button"
          class="absolute top-1/2 right-2 -translate-y-1/2 rounded-sm text-muted-foreground hover:text-foreground"
          aria-label="清除搜索"
          @click="search = ''"
        >
          <X class="size-4" />
        </button>
      </div>
      <span
        v-if="page.tenantLabel.value"
        :class="tagClass('primary', 'h-8 max-w-72 gap-1 px-2.5')"
        :title="`租户 ID：${filters.tenantId}`"
      >
        <span class="shrink-0">租户：</span>
        <span class="min-w-0 truncate">{{ page.tenantLabel.value }}</span>
        <button
          type="button"
          class="shrink-0 rounded-sm hover:bg-primary/10"
          :aria-label="`移除筛选：租户 ${page.tenantLabel.value}`"
          @click="page.clearTenant"
        >
          <X class="size-3.5" />
        </button>
      </span>
      <Select v-model="statusModel">
        <SelectTrigger class="w-36" aria-label="品牌状态"><SelectValue /></SelectTrigger>
        <SelectContent>
          <SelectItem :value="ALL">全部品牌状态</SelectItem>
          <SelectItem v-for="item in STATUS_OPTIONS" :key="item.value" :value="item.value">
            {{ item.label }}
          </SelectItem>
        </SelectContent>
      </Select>
      <Select v-model="monitoringModel">
        <SelectTrigger class="w-44" aria-label="每日监控"><SelectValue /></SelectTrigger>
        <SelectContent>
          <SelectItem :value="ALL">全部监控状态</SelectItem>
          <SelectItem value="yes">已开启</SelectItem>
          <SelectItem value="no">未开启（已暂停或未建立）</SelectItem>
        </SelectContent>
      </Select>
      <Select v-model="failureModel">
        <SelectTrigger class="w-40" aria-label="近 24 小时"><SelectValue /></SelectTrigger>
        <SelectContent>
          <SelectItem :value="ALL">近 24 小时：全部</SelectItem>
          <SelectItem value="yes">近 24 小时有失败</SelectItem>
          <SelectItem value="no">近 24 小时无失败</SelectItem>
        </SelectContent>
      </Select>
      <Button v-if="page.active.value" variant="ghost" size="sm" @click="page.clear">
        清空筛选
      </Button>
    </section>

    <SitesTable
      :items="list.items.value"
      :loading="list.loading.value"
      :loaded="page.loaded.value"
      :error="page.errorText.value"
      :has-more="!!list.nextCursor.value"
      :filtered="page.active.value"
      :tenant-id="filters.tenantId"
      @tenant="page.filterByTenant"
      @view="openView"
      @load-more="list.loadMore"
      @reload="list.reload"
      @clear="page.clear"
    />
    <AdminViewEnterDialog :target="viewTarget" @close="viewTarget = null" />
  </div>
</template>
