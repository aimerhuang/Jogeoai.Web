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
import UserActionDialog from './components/UserActionDialog.vue'
import UserDetailSheet from './components/UserDetailSheet.vue'
import UsersTable from './components/UsersTable.vue'
import { QUERY_MAX, STATUS_OPTIONS, type AdminFilter, type UserStatus } from './logic'
import { useUserDetail } from './useUserDetail'
import { useUsersPage } from './useUsersPage'

const ALL = '__all__'
const page = useUsersPage()
const { filters, list, selectedId } = page
const detail = useUserDetail(
  selectedId,
  (value) => page.syncRow(value),
  () => {
    selectedId.value = null
    void list.reload()
  },
)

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
    page.update({ ...filters.value, status: value === ALL ? null : (value as UserStatus) }),
})
const adminModel = computed({
  get: () => filters.value.admin ?? ALL,
  set: (value: string) =>
    page.update({ ...filters.value, admin: value === ALL ? null : (value as AdminFilter) }),
})
</script>

<template>
  <div class="mx-auto max-w-[1400px] space-y-5">
    <div class="flex flex-wrap items-start gap-4">
      <div class="min-w-0">
        <h2 class="text-xl font-semibold tracking-tight">用户管理</h2>
        <p class="mt-1 text-sm text-muted-foreground">
          按注册时间倒序列出全部账号；时间一律为北京时间。点击行查看详情并处置账号，每个操作都会写入审计日志。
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
          placeholder="搜索邮箱或显示名"
          aria-label="搜索邮箱或显示名"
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
      <Select v-model="statusModel">
        <SelectTrigger class="w-32" aria-label="账号状态"><SelectValue /></SelectTrigger>
        <SelectContent>
          <SelectItem :value="ALL">全部状态</SelectItem>
          <SelectItem v-for="item in STATUS_OPTIONS" :key="item.value" :value="item.value">
            {{ item.label }}
          </SelectItem>
        </SelectContent>
      </Select>
      <Select v-model="adminModel">
        <SelectTrigger class="w-40" aria-label="系统管理员"><SelectValue /></SelectTrigger>
        <SelectContent>
          <SelectItem :value="ALL">全部身份</SelectItem>
          <SelectItem value="yes">仅系统管理员</SelectItem>
          <SelectItem value="no">非系统管理员</SelectItem>
        </SelectContent>
      </Select>
      <Button v-if="page.active.value" variant="ghost" size="sm" @click="page.clear">
        清空筛选
      </Button>
    </section>

    <UsersTable
      :items="list.items.value"
      :loading="list.loading.value"
      :loaded="page.loaded.value"
      :error="page.errorText.value"
      :has-more="!!list.nextCursor.value"
      :filtered="page.active.value"
      :selected-id="selectedId"
      :my-user-id="page.myUserId.value"
      @open="selectedId = $event.userId"
      @load-more="list.loadMore"
      @reload="list.reload"
      @clear="page.clear"
    />
    <UserDetailSheet
      :open="!!selectedId"
      :detail="detail.detail.value"
      :loading="detail.loading.value"
      :error="detail.errorText.value"
      :my-user-id="page.myUserId.value"
      :busy="detail.busy.value"
      :blocker="detail.blocker"
      @close="selectedId = null"
      @reload="detail.reload"
      @action="detail.open"
    />
    <UserActionDialog
      :spec="detail.spec.value"
      :busy="detail.busy.value"
      :error="detail.actionError.value"
      :reason-error="detail.reasonError.value"
      @close="detail.close"
      @confirm="detail.confirm"
    />
  </div>
</template>
