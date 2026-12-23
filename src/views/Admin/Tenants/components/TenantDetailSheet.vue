<script setup lang="ts">
import { computed } from 'vue'
import { Copy, Eye, MoreHorizontal, RefreshCw, Snowflake, Sun, UserPlus } from 'lucide-vue-next'
import { toast } from 'vue-sonner'
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { tagClass } from '@/components/common/tag'
import type { AdminTenantDetail, TenantRole } from '@/api/adminTenants'
import { copyText } from '@/utils/answer'
import {
  count,
  formatTime,
  memberStatusLabel,
  roleLabel,
  statusLabel as userStatusLabel,
  statusTone as userStatusTone,
} from '@/views/Admin/Users/logic'
import {
  formatCredits,
  freezeActorText,
  ledgerTypeLabel,
  memberUserLink,
  monitoringState,
  PLAN_FEATURES,
  planChangeText,
  ROLE_OPTIONS,
  siteStatusLabel,
  statusLabel,
  statusTone,
  subscriptionEventLabel,
  subscriptionSourceLabel,
  tenantSitesLink,
  usageExceeded,
  usageText,
  type ActionKind,
} from '../logic'

const EVENT_LIMIT = 10
const props = defineProps<{
  open: boolean
  detail: AdminTenantDetail | null
  loading: boolean
  error: string
  busy: boolean
  blocker: (kind: ActionKind) => string | null
}>()
const emit = defineEmits<{
  close: []
  reload: []
  action: [kind: ActionKind, userId?: string, role?: TenantRole]
  /** 「只读查看」：由页面打开原因对话框，不带品牌。 */
  view: []
}>()

const statusKind = computed<ActionKind>(() =>
  props.detail?.tenant.status === 'frozen' ? 'unfreeze' : 'freeze',
)
/** 被预判拦下的操作及原因（去重后在按钮下方列出）。 */
const blocked = computed(() => {
  if (!props.detail) return []
  const reasons = [statusKind.value, 'add' as const]
    .map((kind) => props.blocker(kind))
    .filter((reason): reason is string => !!reason)
  return [...new Set(reasons)]
})
const subscription = computed(() => props.detail?.subscription?.subscription ?? null)
const events = computed(() => props.detail?.subscription?.events.slice(0, EVENT_LIMIT) ?? [])
const memberTotal = computed(() => count(props.detail?.members.total))
const brandTotal = computed(() => count(props.detail?.brands.total))
const sitesLink = computed(() =>
  props.detail ? tenantSitesLink(props.detail.tenant.tenantId) : null,
)
/** 套餐名称：优先用这个租户生效套餐的目录名。 */
const planName = (code: string) =>
  subscription.value?.plan.code === code ? subscription.value.plan.name : undefined
const usages = computed(() => {
  const usage = subscription.value?.usage
  return usage
    ? [
        { key: 'brands', label: '品牌', value: usage.brands },
        { key: 'prompts', label: '监控提问', value: usage.prompts },
        { key: 'members', label: '成员', value: usage.members },
      ]
    : []
})

async function copy(label: string, value: string) {
  try {
    await copyText(value)
    toast.success(`已复制${label}`)
  } catch {
    toast.error('复制失败，请手动选择文本')
  }
}
</script>

<template>
  <Sheet :open="open" @update:open="(value) => !value && emit('close')">
    <SheetContent class="w-full gap-0 overflow-y-auto data-[side=right]:sm:max-w-3xl">
      <template v-if="detail">
        <SheetHeader>
          <SheetTitle class="flex flex-wrap items-center gap-2 pr-8">
            <span class="break-all">{{ detail.tenant.name }}</span>
            <span :class="tagClass(statusTone(detail.tenant.status))">
              {{ statusLabel(detail.tenant.status) }}
            </span>
            <span v-if="detail.tenant.isSystem" :class="tagClass()">系统租户</span>
          </SheetTitle>
          <SheetDescription class="flex items-center gap-2">
            套餐、积分、成员与旗下品牌；时间均为北京时间。
            <Button
              variant="ghost"
              size="icon"
              class="size-6"
              aria-label="刷新详情"
              :disabled="loading"
              @click="emit('reload')"
            >
              <RefreshCw class="size-3.5" :class="{ 'animate-spin': loading }" />
            </Button>
          </SheetDescription>
        </SheetHeader>

        <div class="space-y-6 px-4 pb-6">
          <p v-if="error" class="text-sm text-rose-700" role="alert">刷新失败：{{ error }}</p>

          <section aria-label="操作" class="space-y-2">
            <h3 class="text-sm font-medium">操作</h3>
            <div class="flex flex-wrap gap-2">
              <Button
                size="sm"
                :variant="statusKind === 'freeze' ? 'destructive' : 'default'"
                :disabled="busy || !!blocker(statusKind)"
                @click="emit('action', statusKind)"
              >
                <Snowflake v-if="statusKind === 'freeze'" />
                <Sun v-else />
                {{ statusKind === 'freeze' ? '冻结团队' : '恢复团队' }}
              </Button>
              <Button
                size="sm"
                variant="outline"
                :disabled="busy || !!blocker('add')"
                @click="emit('action', 'add')"
              >
                <UserPlus />
                加入成员
              </Button>
              <!-- 跨租户只读视角：不受冻结、系统租户等拦截影响，在新标签页以 viewer 口径查看。 -->
              <Button size="sm" variant="outline" @click="emit('view')">
                <Eye />
                只读查看
              </Button>
            </div>
            <ul v-if="blocked.length" class="space-y-0.5 text-xs text-muted-foreground">
              <li v-for="reason in blocked" :key="reason">{{ reason }}</li>
            </ul>
          </section>

          <section v-if="detail.tenant.status === 'frozen'" aria-label="冻结信息" class="space-y-2">
            <h3 class="text-sm font-medium">冻结信息</h3>
            <dl
              v-if="detail.tenant.freeze"
              class="grid grid-cols-[7rem_1fr] gap-x-3 gap-y-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2.5 text-sm"
            >
              <dt class="text-amber-800">冻结时间</dt>
              <dd class="tabular-nums">{{ formatTime(detail.tenant.freeze.frozenAt) }}</dd>
              <dt class="text-amber-800">原因</dt>
              <dd class="break-words whitespace-pre-wrap">
                {{ detail.tenant.freeze.reason || '—' }}
              </dd>
              <dt class="text-amber-800">操作人</dt>
              <dd class="break-all">{{ freezeActorText(detail.tenant.freeze) }}</dd>
            </dl>
            <p v-else class="text-sm text-muted-foreground">没有找到本次冻结的审计记录。</p>
          </section>

          <section aria-label="基础信息" class="space-y-2">
            <h3 class="text-sm font-medium">基础信息</h3>
            <dl class="grid grid-cols-[7rem_1fr] gap-x-3 gap-y-2 text-sm">
              <dt class="text-muted-foreground">租户 ID</dt>
              <dd class="flex items-center gap-1 font-mono text-xs break-all">
                {{ detail.tenant.tenantId }}
                <Button
                  variant="ghost"
                  size="icon"
                  class="size-6"
                  aria-label="复制租户 ID"
                  @click="copy('租户 ID', detail.tenant.tenantId)"
                >
                  <Copy class="size-3.5" />
                </Button>
              </dd>
              <dt class="text-muted-foreground">创建时间</dt>
              <dd class="tabular-nums">{{ formatTime(detail.tenant.createdAt) }}</dd>
              <dt class="text-muted-foreground">最近更新</dt>
              <dd class="tabular-nums">{{ formatTime(detail.tenant.updatedAt) }}</dd>
            </dl>
          </section>

          <section aria-label="订阅与配额" class="space-y-2">
            <h3 class="text-sm font-medium">订阅与配额</h3>
            <p v-if="!subscription" class="text-sm text-muted-foreground">没有订阅记录。</p>
            <template v-else>
              <dl
                class="grid grid-cols-[7rem_1fr] gap-x-3 gap-y-2 rounded-lg border px-3 py-2.5 text-sm"
              >
                <dt class="text-muted-foreground">生效套餐</dt>
                <dd class="flex flex-wrap items-center gap-1.5">
                  {{ subscription.plan.name }}
                  <span class="font-mono text-xs text-muted-foreground">
                    {{ subscription.plan.code }}
                  </span>
                </dd>
                <dt class="text-muted-foreground">订阅来源</dt>
                <dd>{{ subscriptionSourceLabel(subscription.source) }}</dd>
                <dt class="text-muted-foreground">生效时间</dt>
                <dd class="tabular-nums">{{ formatTime(subscription.startedAt) }}</dd>
                <dt class="text-muted-foreground">到期时间</dt>
                <dd class="tabular-nums">
                  {{ subscription.expiresAt ? formatTime(subscription.expiresAt) : '无到期时间' }}
                </dd>
                <dt class="text-muted-foreground">当前周期</dt>
                <dd v-if="subscription.period" class="tabular-nums">
                  第 {{ count(subscription.period.index) }} 期：{{
                    formatTime(subscription.period.startedAt)
                  }}
                  至 {{ formatTime(subscription.period.endsAt) }}
                  <div class="text-xs text-muted-foreground">
                    额度 {{ formatCredits(subscription.period.quota) }}，已消耗
                    {{ formatCredits(subscription.period.used) }}
                  </div>
                </dd>
                <dd v-else class="text-muted-foreground">无周期</dd>
                <template v-for="item in usages" :key="item.key">
                  <dt class="text-muted-foreground">{{ item.label }}</dt>
                  <dd
                    class="tabular-nums"
                    :class="usageExceeded(item.value) && 'font-medium text-amber-700'"
                  >
                    {{ usageText(item.value) }}
                    <span v-if="usageExceeded(item.value)" class="text-xs">（已超过上限）</span>
                  </dd>
                </template>
                <template v-if="subscription.usage.competitors.length">
                  <dt class="text-muted-foreground">竞品（每品牌）</dt>
                  <dd class="space-y-0.5">
                    <div
                      v-for="item in subscription.usage.competitors"
                      :key="item.siteId"
                      class="flex flex-wrap gap-x-2 tabular-nums"
                      :class="usageExceeded(item) && 'font-medium text-amber-700'"
                    >
                      <span class="break-all">{{ item.brandName }}</span>
                      <span>{{ usageText(item) }}</span>
                    </div>
                  </dd>
                </template>
              </dl>
              <h4 class="pt-1 text-xs font-medium text-muted-foreground">
                最近的订阅事件（最多 {{ EVENT_LIMIT }} 条）
              </h4>
              <p v-if="!events.length" class="text-sm text-muted-foreground">没有订阅事件。</p>
              <div v-else class="overflow-x-auto rounded-lg border">
                <table class="w-full text-sm">
                  <thead class="bg-muted/40 text-xs text-muted-foreground">
                    <tr>
                      <th scope="col" class="px-3 py-2 text-left font-medium">时间</th>
                      <th scope="col" class="px-3 py-2 text-left font-medium">类型</th>
                      <th scope="col" class="px-3 py-2 text-left font-medium">套餐变化</th>
                      <th scope="col" class="px-3 py-2 text-right font-medium">积分</th>
                    </tr>
                  </thead>
                  <tbody class="divide-y">
                    <tr v-for="item in events" :key="item.eventId" class="align-top">
                      <td class="px-3 py-2 whitespace-nowrap tabular-nums">
                        {{ formatTime(item.createdAt) }}
                      </td>
                      <td class="px-3 py-2 whitespace-nowrap">
                        {{ subscriptionEventLabel(item.type) }}
                      </td>
                      <td class="px-3 py-2">{{ planChangeText(item, planName) }}</td>
                      <td class="px-3 py-2 text-right whitespace-nowrap tabular-nums">
                        <div v-if="item.creditsGranted != null">
                          发放 {{ formatCredits(item.creditsGranted) }}
                        </div>
                        <div v-if="item.creditsExpired != null">
                          清零 {{ formatCredits(item.creditsExpired) }}
                        </div>
                        <span
                          v-if="item.creditsGranted == null && item.creditsExpired == null"
                          class="text-muted-foreground"
                        >
                          —
                        </span>
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </template>
          </section>

          <section aria-label="积分" class="space-y-2">
            <h3 class="text-sm font-medium">积分</h3>
            <dl class="grid grid-cols-2 gap-2 text-sm sm:grid-cols-4">
              <div
                v-for="item in [
                  { label: '可用', value: detail.credits.available },
                  { label: '预占', value: detail.credits.reserved },
                  { label: '累计入账', value: detail.credits.lifetimeGranted },
                  { label: '累计结算', value: detail.credits.lifetimeCaptured },
                ]"
                :key="item.label"
                class="rounded-lg border px-3 py-2"
              >
                <dt class="text-xs text-muted-foreground">{{ item.label }}</dt>
                <dd class="mt-0.5 text-base font-medium tabular-nums">
                  {{ formatCredits(item.value) }}
                </dd>
              </div>
            </dl>
            <h4 class="pt-1 text-xs font-medium text-muted-foreground">最近 10 条账本记录</h4>
            <p v-if="!detail.credits.recentEntries.length" class="text-sm text-muted-foreground">
              没有账本记录。
            </p>
            <div v-else class="overflow-x-auto rounded-lg border">
              <table class="w-full text-sm">
                <thead class="bg-muted/40 text-xs text-muted-foreground">
                  <tr>
                    <th scope="col" class="px-3 py-2 text-left font-medium">时间</th>
                    <th scope="col" class="px-3 py-2 text-left font-medium">类型</th>
                    <th scope="col" class="px-3 py-2 text-right font-medium">数额</th>
                    <th scope="col" class="px-3 py-2 text-right font-medium">记账后余额</th>
                    <th scope="col" class="px-3 py-2 text-left font-medium">原因</th>
                  </tr>
                </thead>
                <tbody class="divide-y">
                  <tr v-for="item in detail.credits.recentEntries" :key="item.id" class="align-top">
                    <td class="px-3 py-2 whitespace-nowrap tabular-nums">
                      {{ formatTime(item.createdAt) }}
                    </td>
                    <td class="px-3 py-2 whitespace-nowrap">
                      {{ ledgerTypeLabel(item.entryType) }}
                    </td>
                    <td class="px-3 py-2 text-right tabular-nums">
                      {{ formatCredits(item.amount) }}
                    </td>
                    <td class="px-3 py-2 text-right tabular-nums">
                      {{ formatCredits(item.balanceAfter) }}
                    </td>
                    <td class="px-3 py-2 break-words">
                      <span v-if="item.reason">{{ item.reason }}</span>
                      <span v-else class="text-muted-foreground">—</span>
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </section>

          <section aria-label="成员" class="space-y-2">
            <h3 class="text-sm font-medium">
              成员
              <span class="text-muted-foreground tabular-nums">（共 {{ memberTotal }} 位）</span>
            </h3>
            <p
              v-if="memberTotal > detail.members.items.length"
              class="text-xs text-muted-foreground"
            >
              只列出前 {{ detail.members.items.length }} 位。
            </p>
            <p v-if="!detail.members.items.length" class="text-sm text-muted-foreground">
              没有成员。
            </p>
            <div v-else class="overflow-x-auto rounded-lg border">
              <table class="w-full min-w-[620px] text-sm">
                <thead class="bg-muted/40 text-xs text-muted-foreground">
                  <tr>
                    <th scope="col" class="px-3 py-2 text-left font-medium">邮箱 / 显示名</th>
                    <th scope="col" class="px-3 py-2 text-left font-medium">角色</th>
                    <th scope="col" class="px-3 py-2 text-left font-medium">成员状态</th>
                    <th scope="col" class="px-3 py-2 text-left font-medium">加入时间</th>
                    <th scope="col" class="px-3 py-2 text-right font-medium">
                      <span class="sr-only">操作</span>
                    </th>
                  </tr>
                </thead>
                <tbody class="divide-y">
                  <tr v-for="item in detail.members.items" :key="item.userId" class="align-top">
                    <td class="px-3 py-2">
                      <div class="flex flex-wrap items-center gap-1.5">
                        <RouterLink
                          :to="memberUserLink(item)"
                          class="break-all hover:underline focus-visible:underline focus-visible:outline-none"
                          :title="`在用户管理中查看：${item.email}`"
                        >
                          {{ item.email }}
                        </RouterLink>
                        <span
                          v-if="item.userStatus !== 'active'"
                          :class="tagClass(userStatusTone(item.userStatus))"
                        >
                          账号{{ userStatusLabel(item.userStatus) }}
                        </span>
                      </div>
                      <div class="text-xs break-all text-muted-foreground">
                        {{ item.displayName || '—' }}
                      </div>
                    </td>
                    <td class="px-3 py-2 whitespace-nowrap">{{ roleLabel(item.role) }}</td>
                    <td class="px-3 py-2">
                      <span :class="tagClass(item.status === 'active' ? 'neutral' : 'warn')">
                        {{ memberStatusLabel(item.status) }}
                      </span>
                    </td>
                    <td class="px-3 py-2 whitespace-nowrap tabular-nums">
                      {{ formatTime(item.joinedAt) }}
                    </td>
                    <td class="px-3 py-2 text-right">
                      <DropdownMenu>
                        <DropdownMenuTrigger as-child>
                          <Button
                            variant="ghost"
                            size="icon"
                            class="size-7"
                            :disabled="busy || !!blocker('role')"
                            :aria-label="`成员操作：${item.email}`"
                          >
                            <MoreHorizontal />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end" class="w-40">
                          <DropdownMenuLabel class="text-xs text-muted-foreground">
                            改角色
                          </DropdownMenuLabel>
                          <DropdownMenuItem
                            v-for="option in ROLE_OPTIONS"
                            :key="option.value"
                            :disabled="option.value === item.role"
                            @select="emit('action', 'role', item.userId, option.value)"
                          >
                            {{ option.label }}
                            <span
                              v-if="option.value === item.role"
                              class="ml-auto text-xs text-muted-foreground"
                            >
                              当前
                            </span>
                          </DropdownMenuItem>
                          <DropdownMenuSeparator />
                          <DropdownMenuItem
                            v-if="item.status !== 'active'"
                            @select="emit('action', 'restore', item.userId)"
                          >
                            {{ item.status === 'invited' ? '改为正常' : '恢复成员' }}
                          </DropdownMenuItem>
                          <DropdownMenuItem
                            v-if="item.status !== 'suspended'"
                            variant="destructive"
                            @select="emit('action', 'suspend', item.userId)"
                          >
                            停用成员
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </section>

          <section aria-label="旗下品牌" class="space-y-2">
            <div class="flex flex-wrap items-center gap-2">
              <h3 class="text-sm font-medium">
                旗下品牌
                <span class="text-muted-foreground tabular-nums">（共 {{ brandTotal }} 个）</span>
              </h3>
              <RouterLink
                v-if="sitesLink"
                :to="sitesLink"
                class="ml-auto text-xs text-primary hover:underline focus-visible:underline focus-visible:outline-none"
              >
                在品牌目录中查看
              </RouterLink>
            </div>
            <p v-if="brandTotal > detail.brands.items.length" class="text-xs text-muted-foreground">
              只列出前 {{ detail.brands.items.length }} 个。
            </p>
            <p v-if="!detail.brands.items.length" class="text-sm text-muted-foreground">
              没有品牌。
            </p>
            <div v-else class="overflow-x-auto rounded-lg border">
              <table class="w-full min-w-[560px] text-sm">
                <thead class="bg-muted/40 text-xs text-muted-foreground">
                  <tr>
                    <th scope="col" class="px-3 py-2 text-left font-medium">品牌 / 主域名</th>
                    <th scope="col" class="px-3 py-2 text-right font-medium">活跃提问</th>
                    <th scope="col" class="px-3 py-2 text-right font-medium">启用目标</th>
                    <th scope="col" class="px-3 py-2 text-left font-medium">每日监控</th>
                  </tr>
                </thead>
                <tbody class="divide-y">
                  <tr v-for="item in detail.brands.items" :key="item.siteId" class="align-top">
                    <td class="px-3 py-2">
                      <div class="flex flex-wrap items-center gap-1.5">
                        <span class="break-all">{{ item.name }}</span>
                        <span v-if="item.status !== 'active'" :class="tagClass()">
                          {{ siteStatusLabel(item.status) }}
                        </span>
                      </div>
                      <div class="text-xs break-all text-muted-foreground">
                        {{ item.host || '—' }}
                      </div>
                    </td>
                    <td class="px-3 py-2 text-right tabular-nums">
                      {{ count(item.activePrompts) }}
                    </td>
                    <td class="px-3 py-2 text-right tabular-nums">
                      {{ count(item.enabledTargets) }}
                    </td>
                    <td class="px-3 py-2">
                      <span :class="tagClass(monitoringState(item.monitoringState).tone)">
                        {{ monitoringState(item.monitoringState).label }}
                      </span>
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </section>

          <section aria-label="特性" class="space-y-2">
            <h3 class="text-sm font-medium">特性</h3>
            <dl
              class="grid grid-cols-[11rem_1fr] gap-x-3 gap-y-2 rounded-lg border px-3 py-2.5 text-sm"
            >
              <template v-if="detail.features.planFeatures">
                <template v-for="item in PLAN_FEATURES" :key="item.key">
                  <dt class="text-muted-foreground">{{ item.label }}</dt>
                  <dd>
                    <span v-if="detail.features.planFeatures[item.key]" :class="tagClass('good')">
                      开
                    </span>
                    <span v-else :class="tagClass()">关</span>
                  </dd>
                </template>
              </template>
              <template v-else>
                <dt class="text-muted-foreground">套餐功能</dt>
                <dd class="text-muted-foreground">没有订阅记录，无套餐功能标记</dd>
              </template>
              <dt class="text-muted-foreground">App 渠道</dt>
              <dd>
                <span v-if="detail.features.appChannelOpen" :class="tagClass('good')">已开放</span>
                <span v-else :class="tagClass()">未开放</span>
              </dd>
              <dt class="text-muted-foreground">首页免费体检内部租户</dt>
              <dd>{{ detail.features.isFreeCheckTenant ? '是' : '否' }}</dd>
              <dt class="text-muted-foreground">有效 MCP 令牌</dt>
              <dd class="tabular-nums">{{ count(detail.features.activeMcpTokenCount) }} 个</dd>
            </dl>
          </section>
        </div>
      </template>

      <template v-else>
        <SheetHeader>
          <SheetTitle>租户详情</SheetTitle>
          <SheetDescription>套餐、积分、成员与旗下品牌</SheetDescription>
        </SheetHeader>
        <div class="space-y-3 px-4 pb-6">
          <template v-if="error">
            <p class="text-sm text-rose-700" role="alert">加载失败：{{ error }}</p>
            <Button variant="outline" size="sm" @click="emit('reload')">重试</Button>
          </template>
          <template v-else>
            <Skeleton class="h-9 w-full" />
            <Skeleton class="h-24 w-full" />
            <Skeleton class="h-40 w-full" />
          </template>
        </div>
      </template>
    </SheetContent>
  </Sheet>
</template>
