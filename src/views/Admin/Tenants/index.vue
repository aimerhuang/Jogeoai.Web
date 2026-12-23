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
import { useUserStore } from '@/stores/user'
import { QUERY_MAX } from '@/views/Admin/Users/logic'
import TenantActionDialog from './components/TenantActionDialog.vue'
import TenantDetailSheet from './components/TenantDetailSheet.vue'
import TenantsTable from './components/TenantsTable.vue'
import AdminViewEnterDialog from '@/components/adminView/AdminViewEnterDialog.vue'
import type { AdminViewTarget } from '@/composables/useAdminViewEntry'
import {
  DAYS_MAX,
  DAYS_MIN,
  EXPIRY_OPTIONS,
  parseDays,
  STATUS_OPTIONS,
  validateMemberEmail,
  type AppFilter,
  type ExpiryFilter,
  type TenantStatus,
} from './logic'
import { useTenantDetail } from './useTenantDetail'
import { useTenantsPage } from './useTenantsPage'

const ALL = '__all__'
const page = useTenantsPage()
const { filters, list, selectedId } = page
const session = useUserStore()
const detail = useTenantDetail(
  selectedId,
  (tenantId) => {
    void page.refreshRow(tenantId)
    // 改的是自己所在的团队：同步会话里的冻结状态，租户侧横幅和团队切换器随之更新，页面不重置。
    if (session.memberships.some((item) => item.tenantId === tenantId))
      void session.refreshTenantStatuses().catch(() => {})
  },
  () => {
    selectedId.value = null
    void list.reload()
  },
)

// 跨租户只读视角：从租户详情进入，不带品牌（冻结的团队、系统租户同样可以查看）。
const viewTarget = ref<AdminViewTarget | null>(null)
function openView() {
  const tenant = detail.detail.value?.tenant
  if (tenant) viewTarget.value = { tenantId: tenant.tenantId, tenantName: tenant.name }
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
    page.update({ ...filters.value, status: value === ALL ? null : (value as TenantStatus) }),
})
const planModel = computed({
  get: () => filters.value.planCode ?? ALL,
  set: (value: string) => page.update({ ...filters.value, planCode: value === ALL ? null : value }),
})
// URL 带来的套餐编码在目录读到之前也要能在下拉里显示。
const planOptions = computed(() => {
  const options = page.planOptions.value
  const code = filters.value.planCode
  return code && !options.some((item) => item.value === code)
    ? [...options, { value: code, label: code }]
    : options
})
const expiryModel = computed({
  get: () => filters.value.expiry ?? ALL,
  set: (value: string) =>
    page.update({ ...filters.value, expiry: value === ALL ? null : (value as ExpiryFilter) }),
})
const appModel = computed({
  get: () => filters.value.app ?? ALL,
  set: (value: string) =>
    page.update({ ...filters.value, app: value === ALL ? null : (value as AppFilter) }),
})

// 即将到期的天数：失焦或回车时生效；不是 1–90 的整数时提示，不发请求。
// type="number" 的输入框可能给出数字，也可能给出空串。
const days = ref<string | number>(filters.value.days)
const daysError = ref('')
function applyDays() {
  const value = parseDays(days.value)
  daysError.value = value === null ? `天数需为 ${DAYS_MIN}–${DAYS_MAX} 的整数` : ''
  if (value !== null && value !== filters.value.days) page.update({ ...filters.value, days: value })
}
watch([() => filters.value.days, () => filters.value.expiry], ([value]) => {
  days.value = value
  daysError.value = ''
})

// 成员邮箱：回车或点「查找」时才校验并生效；格式不合法只提示，不发请求。
const member = ref(filters.value.memberEmail)
const memberError = ref('')
function applyMember() {
  const checked = validateMemberEmail(member.value)
  memberError.value = checked.error ?? ''
  if (!checked.error && checked.value !== filters.value.memberEmail)
    page.update({ ...filters.value, memberEmail: checked.value })
}
function clearMember() {
  member.value = ''
  applyMember()
}
watch(
  () => filters.value.memberEmail,
  (value) => {
    if (member.value.trim() !== value) member.value = value
    memberError.value = ''
  },
)

/** 清空全部条件，包括还没有生效的成员邮箱草稿和它的提示。 */
function clearAll() {
  member.value = ''
  memberError.value = ''
  page.clear()
}
</script>

<template>
  <div class="mx-auto max-w-[1600px] space-y-5">
    <div class="flex flex-wrap items-start gap-4">
      <div class="min-w-0">
        <h2 class="text-xl font-semibold tracking-tight">租户管理</h2>
        <p class="mt-1 text-sm text-muted-foreground">
          按创建时间倒序列出全部租户；时间一律为北京时间。点击行查看套餐、积分、成员和旗下品牌，并冻结
          / 恢复团队或调整成员，每个操作都会写入审计日志。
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

    <section class="flex flex-wrap items-start gap-2 rounded-xl border bg-card px-4 py-3">
      <div class="relative w-72">
        <Search
          class="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground"
          aria-hidden="true"
        />
        <Input
          v-model="search"
          class="pr-8 pl-8"
          placeholder="搜索租户名称，或粘贴完整的租户 ID"
          aria-label="搜索租户名称或租户 ID"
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
        <SelectTrigger class="w-32" aria-label="租户状态"><SelectValue /></SelectTrigger>
        <SelectContent>
          <SelectItem :value="ALL">全部状态</SelectItem>
          <SelectItem v-for="item in STATUS_OPTIONS" :key="item.value" :value="item.value">
            {{ item.label }}
          </SelectItem>
        </SelectContent>
      </Select>
      <Select v-model="planModel">
        <SelectTrigger class="w-36" aria-label="套餐"><SelectValue /></SelectTrigger>
        <SelectContent>
          <SelectItem :value="ALL">全部套餐</SelectItem>
          <SelectItem v-for="item in planOptions" :key="item.value" :value="item.value">
            {{ item.label }}
          </SelectItem>
        </SelectContent>
      </Select>
      <Select v-model="expiryModel">
        <SelectTrigger class="w-36" aria-label="到期状态"><SelectValue /></SelectTrigger>
        <SelectContent>
          <SelectItem :value="ALL">全部到期状态</SelectItem>
          <SelectItem v-for="item in EXPIRY_OPTIONS" :key="item.value" :value="item.value">
            {{ item.label }}
          </SelectItem>
        </SelectContent>
      </Select>
      <div v-if="filters.expiry === 'expiring'" class="space-y-1">
        <label class="flex items-center gap-1.5 text-sm text-muted-foreground">
          <Input
            v-model="days"
            class="w-16 tabular-nums"
            type="number"
            inputmode="numeric"
            :min="DAYS_MIN"
            :max="DAYS_MAX"
            step="1"
            aria-label="即将到期的天数"
            :aria-invalid="!!daysError"
            @change="applyDays"
            @keydown.enter="applyDays"
          />
          天内到期
        </label>
        <p v-if="daysError" class="text-xs text-rose-700" role="alert">{{ daysError }}</p>
      </div>
      <Select v-model="appModel">
        <SelectTrigger class="w-36" aria-label="App 渠道"><SelectValue /></SelectTrigger>
        <SelectContent>
          <SelectItem :value="ALL">全部 App 渠道</SelectItem>
          <SelectItem value="yes">已开放</SelectItem>
          <SelectItem value="no">未开放</SelectItem>
        </SelectContent>
      </Select>
      <div class="space-y-1">
        <form class="flex items-center gap-2" novalidate @submit.prevent="applyMember">
          <div class="relative w-60">
            <Input
              v-model="member"
              class="pr-8"
              placeholder="成员邮箱（精确匹配）"
              aria-label="成员邮箱"
              autocomplete="off"
              maxlength="320"
              :aria-invalid="!!memberError"
            />
            <button
              v-if="member"
              type="button"
              class="absolute top-1/2 right-2 -translate-y-1/2 rounded-sm text-muted-foreground hover:text-foreground"
              aria-label="清除成员邮箱"
              @click="clearMember"
            >
              <X class="size-4" />
            </button>
          </div>
          <Button type="submit" variant="outline" size="sm">查找</Button>
        </form>
        <p v-if="memberError" class="text-xs text-rose-700" role="alert">{{ memberError }}</p>
      </div>
      <Button v-if="page.active.value" variant="ghost" size="sm" @click="clearAll">
        清空筛选
      </Button>
    </section>

    <TenantsTable
      :items="list.items.value"
      :loading="list.loading.value"
      :loaded="page.loaded.value"
      :error="page.errorText.value"
      :has-more="!!list.nextCursor.value"
      :filtered="page.active.value"
      :selected-id="selectedId"
      @open="selectedId = $event.tenantId"
      @load-more="list.loadMore"
      @reload="list.reload"
      @clear="clearAll"
    />
    <TenantDetailSheet
      :open="!!selectedId"
      :detail="detail.detail.value"
      :loading="detail.loading.value"
      :error="detail.errorText.value"
      :busy="detail.busy.value"
      :blocker="detail.blocker"
      @close="selectedId = null"
      @reload="detail.reload"
      @action="detail.open"
      @view="openView"
    />
    <AdminViewEnterDialog :target="viewTarget" @close="viewTarget = null" />
    <TenantActionDialog
      :action="detail.pending.value"
      :spec="detail.spec.value"
      :busy="detail.busy.value"
      :error="detail.actionError.value"
      :reason-error="detail.reasonError.value"
      :target-error="detail.targetError.value"
      :over-limit="detail.overLimit.value"
      @close="detail.close"
      @confirm="detail.confirm"
    />
  </div>
</template>
