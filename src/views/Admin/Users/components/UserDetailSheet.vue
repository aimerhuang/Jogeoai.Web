<script setup lang="ts">
import { computed } from 'vue'
import {
  Ban,
  CheckCircle2,
  Copy,
  KeyRound,
  LockOpen,
  LogOut,
  RefreshCw,
  ShieldCheck,
  ShieldOff,
} from 'lucide-vue-next'
import { toast } from 'vue-sonner'
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { tagClass } from '@/components/common/tag'
import type { AdminUserDetail } from '@/api/adminUsers'
import { copyText } from '@/utils/answer'
import {
  count,
  formatTime,
  isSelf,
  loginMethodLabels,
  memberStatusLabel,
  resetStatus,
  roleLabel,
  statusLabel,
  statusTone,
  tenantStatusLabel,
  type ActionKind,
} from '../logic'

const props = defineProps<{
  open: boolean
  detail: AdminUserDetail | null
  loading: boolean
  error: string
  myUserId: string | null
  busy: boolean
  blocker: (kind: ActionKind) => string | null
}>()
const emit = defineEmits<{
  close: []
  reload: []
  action: [kind: ActionKind, sessionId?: string]
}>()

const self = computed(() => !!props.detail && isSelf(props.detail.userId, props.myUserId))
const statusKind = computed<ActionKind>(() =>
  props.detail?.status === 'disabled' ? 'enable' : 'disable',
)
const adminKind = computed<ActionKind>(() =>
  props.detail?.isSystemAdmin ? 'revokeAdmin' : 'grant',
)
const sessionTotal = computed(() => count(props.detail?.activeSessionCount))
const loginMethods = computed(() => loginMethodLabels(props.detail?.loginMethods))
/** 被预判拦下的操作及原因（去重后在按钮下方列出）。 */
const blocked = computed(() => {
  if (!props.detail) return []
  const reasons = [statusKind.value, adminKind.value, 'reset' as const]
    .map((kind) => props.blocker(kind))
    .filter((reason): reason is string => !!reason)
  return [...new Set(reasons)]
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
    <SheetContent class="w-full gap-0 overflow-y-auto data-[side=right]:sm:max-w-2xl">
      <template v-if="detail">
        <SheetHeader>
          <SheetTitle class="flex flex-wrap items-center gap-2 pr-8">
            <span class="break-all">{{ detail.displayName?.trim() || detail.email }}</span>
            <span :class="tagClass(statusTone(detail.status))">
              {{ statusLabel(detail.status) }}
            </span>
            <span v-if="detail.isSystemAdmin" :class="tagClass('primary')">系统管理员</span>
            <span v-if="detail.loginThrottle.isLocked" :class="tagClass('bad')">登录锁定中</span>
            <span v-if="self" :class="tagClass('primary')">我</span>
          </SheetTitle>
          <SheetDescription class="flex items-center gap-2 break-all">
            {{ detail.email }}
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
                :variant="statusKind === 'disable' ? 'destructive' : 'default'"
                :disabled="busy || !!blocker(statusKind)"
                @click="emit('action', statusKind)"
              >
                <Ban v-if="statusKind === 'disable'" />
                <CheckCircle2 v-else />
                {{ statusKind === 'disable' ? '禁用账号' : '启用账号' }}
              </Button>
              <Button
                size="sm"
                variant="outline"
                :disabled="busy || !sessionTotal"
                @click="emit('action', 'revokeAll')"
              >
                <LogOut />
                踢下线全部会话
              </Button>
              <Button
                size="sm"
                variant="outline"
                :disabled="busy"
                @click="emit('action', 'unlock')"
              >
                <LockOpen />
                解除登录锁定
              </Button>
              <Button
                size="sm"
                variant="outline"
                :disabled="busy || !!blocker('reset')"
                @click="emit('action', 'reset')"
              >
                <KeyRound />
                发送重置密码邮件
              </Button>
              <Button
                size="sm"
                variant="outline"
                :disabled="busy || !!blocker(adminKind)"
                @click="emit('action', adminKind)"
              >
                <ShieldOff v-if="adminKind === 'revokeAdmin'" />
                <ShieldCheck v-else />
                {{ adminKind === 'revokeAdmin' ? '撤销系统管理员' : '授予系统管理员' }}
              </Button>
            </div>
            <ul v-if="blocked.length" class="space-y-0.5 text-xs text-muted-foreground">
              <li v-for="reason in blocked" :key="reason">{{ reason }}</li>
            </ul>
          </section>

          <dl class="grid grid-cols-[7rem_1fr] gap-x-3 gap-y-2 text-sm">
            <dt class="text-muted-foreground">用户 ID</dt>
            <dd class="flex items-center gap-1 font-mono text-xs break-all">
              {{ detail.userId }}
              <Button
                variant="ghost"
                size="icon"
                class="size-6"
                aria-label="复制用户 ID"
                @click="copy('用户 ID', detail.userId)"
              >
                <Copy class="size-3.5" />
              </Button>
            </dd>
            <dt class="text-muted-foreground">显示名</dt>
            <dd class="break-all">{{ detail.displayName || '—' }}</dd>
            <dt class="text-muted-foreground">登录方式</dt>
            <dd>
              <span v-if="loginMethods?.length" class="flex flex-wrap gap-1">
                <span v-for="label in loginMethods" :key="label" :class="tagClass()">
                  {{ label }}
                </span>
              </span>
              <span v-else-if="loginMethods">无</span>
              <span v-else class="text-muted-foreground">—</span>
            </dd>
            <template v-if="detail.google">
              <dt class="text-muted-foreground">谷歌账号</dt>
              <dd class="break-all">{{ detail.google.email || '—' }}</dd>
              <dt class="text-muted-foreground">谷歌绑定时间</dt>
              <dd class="tabular-nums">{{ formatTime(detail.google.linkedAt) }}</dd>
              <dt class="text-muted-foreground">最近谷歌登录</dt>
              <dd class="tabular-nums">
                {{ detail.google.lastLoginAt ? formatTime(detail.google.lastLoginAt) : '从未' }}
              </dd>
            </template>
            <dt class="text-muted-foreground">邮箱验证</dt>
            <dd class="tabular-nums">
              {{ detail.emailVerifiedAt ? formatTime(detail.emailVerifiedAt) : '未验证' }}
            </dd>
            <dt class="text-muted-foreground">注册时间</dt>
            <dd class="tabular-nums">{{ formatTime(detail.createdAt) }}</dd>
            <dt class="text-muted-foreground">最近更新</dt>
            <dd class="tabular-nums">{{ formatTime(detail.updatedAt) }}</dd>
            <dt class="text-muted-foreground">有效 MCP 令牌</dt>
            <dd class="tabular-nums">{{ count(detail.activeMcpTokenCount) }} 个</dd>
          </dl>
          <p class="-mt-3 text-xs text-muted-foreground">时间均为北京时间。</p>

          <section aria-label="登录频控" class="space-y-2">
            <h3 class="text-sm font-medium">登录频控</h3>
            <dl
              class="grid grid-cols-[7rem_1fr] gap-x-3 gap-y-2 rounded-lg border px-3 py-2.5 text-sm"
            >
              <dt class="text-muted-foreground">连续失败</dt>
              <dd class="tabular-nums">{{ count(detail.loginThrottle.consecutiveFailures) }} 次</dd>
              <dt class="text-muted-foreground">锁定状态</dt>
              <dd>
                <span v-if="detail.loginThrottle.isLocked" :class="tagClass('bad')">锁定中</span>
                <span v-else :class="tagClass()">未锁定</span>
              </dd>
              <dt class="text-muted-foreground">锁定截止</dt>
              <dd class="tabular-nums">
                {{ formatTime(detail.loginThrottle.lockedUntil) }}
                <span
                  v-if="detail.loginThrottle.lockedUntil && !detail.loginThrottle.isLocked"
                  class="text-muted-foreground"
                >
                  （已过期）
                </span>
              </dd>
            </dl>
          </section>

          <section aria-label="有效会话" class="space-y-2">
            <h3 class="text-sm font-medium">
              有效会话
              <span class="text-muted-foreground tabular-nums">（共 {{ sessionTotal }} 个）</span>
            </h3>
            <p v-if="sessionTotal > detail.sessions.length" class="text-xs text-muted-foreground">
              只列出最近活跃的 {{ detail.sessions.length }} 个；「踢下线全部会话」会吊销全部
              {{ sessionTotal }} 个。
            </p>
            <p v-if="!detail.sessions.length" class="text-sm text-muted-foreground">
              没有有效会话。
            </p>
            <div v-else class="overflow-x-auto rounded-lg border">
              <table class="w-full min-w-[520px] table-fixed text-sm">
                <colgroup>
                  <col class="w-[16.5rem]" />
                  <col />
                  <col class="w-20" />
                </colgroup>
                <thead class="bg-muted/40 text-xs text-muted-foreground">
                  <tr>
                    <th scope="col" class="px-3 py-2 text-left font-medium">登录 / 活跃 / 过期</th>
                    <th scope="col" class="px-3 py-2 text-left font-medium">IP / 客户端</th>
                    <th scope="col" class="px-3 py-2 text-right font-medium">
                      <span class="sr-only">操作</span>
                    </th>
                  </tr>
                </thead>
                <tbody class="divide-y">
                  <tr v-for="item in detail.sessions" :key="item.sessionId" class="align-top">
                    <td class="px-3 py-2 tabular-nums whitespace-nowrap">
                      <div class="flex items-center gap-1.5">
                        {{ formatTime(item.createdAt) }}
                        <span v-if="item.isCurrent" :class="tagClass('primary')">当前会话</span>
                      </div>
                      <div class="text-xs text-muted-foreground">
                        最近活跃 {{ item.lastSeenAt ? formatTime(item.lastSeenAt) : '—' }}
                      </div>
                      <div class="text-xs text-muted-foreground">
                        过期 {{ formatTime(item.expiresAt) }}
                      </div>
                    </td>
                    <td class="px-3 py-2">
                      <div class="font-mono text-xs tabular-nums">{{ item.createdIp || '—' }}</div>
                      <div
                        class="line-clamp-2 text-xs break-all text-muted-foreground"
                        :title="item.userAgent ?? ''"
                      >
                        {{ item.userAgent || '—' }}
                      </div>
                    </td>
                    <td class="px-3 py-2 text-right">
                      <Button
                        size="sm"
                        variant="ghost"
                        :disabled="busy"
                        :aria-label="`踢下线该会话（${formatTime(item.createdAt)} 登录）`"
                        @click="emit('action', 'revokeSession', item.sessionId)"
                      >
                        踢下线
                      </Button>
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </section>

          <section aria-label="成员关系" class="space-y-2">
            <h3 class="text-sm font-medium">
              成员关系
              <span class="text-muted-foreground tabular-nums">
                （{{ detail.memberships.length }} 个）
              </span>
            </h3>
            <p v-if="!detail.memberships.length" class="text-sm text-muted-foreground">
              不属于任何团队。
            </p>
            <div v-else class="overflow-x-auto rounded-lg border">
              <table class="w-full text-sm">
                <thead class="bg-muted/40 text-xs text-muted-foreground">
                  <tr>
                    <th scope="col" class="px-3 py-2 text-left font-medium">团队</th>
                    <th scope="col" class="px-3 py-2 text-left font-medium">角色</th>
                    <th scope="col" class="px-3 py-2 text-left font-medium">成员状态</th>
                    <th scope="col" class="px-3 py-2 text-left font-medium">团队状态</th>
                    <th scope="col" class="px-3 py-2 text-left font-medium">加入时间</th>
                  </tr>
                </thead>
                <tbody class="divide-y">
                  <tr
                    v-for="item in detail.memberships"
                    :key="item.tenantId"
                    :class="item.tenantDeleted && 'text-muted-foreground'"
                  >
                    <td class="px-3 py-2">
                      <div class="break-all">{{ item.tenantName }}</div>
                      <div class="font-mono text-xs text-muted-foreground">{{ item.tenantId }}</div>
                    </td>
                    <td class="px-3 py-2">{{ roleLabel(item.role) }}</td>
                    <td class="px-3 py-2">
                      <span :class="tagClass(item.memberStatus === 'active' ? 'neutral' : 'warn')">
                        {{ memberStatusLabel(item.memberStatus) }}
                      </span>
                    </td>
                    <td class="px-3 py-2">
                      <span
                        :class="
                          tagClass(
                            item.tenantDeleted
                              ? 'bad'
                              : item.tenantStatus === 'active'
                                ? 'neutral'
                                : 'warn',
                          )
                        "
                      >
                        {{ tenantStatusLabel(item.tenantStatus, item.tenantDeleted) }}
                      </span>
                    </td>
                    <td class="px-3 py-2 tabular-nums whitespace-nowrap">
                      {{ formatTime(item.joinedAt) }}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </section>

          <section aria-label="最近一次重置请求" class="space-y-2">
            <h3 class="text-sm font-medium">最近一次重置密码请求</h3>
            <p v-if="!detail.passwordReset" class="text-sm text-muted-foreground">
              没有已发出的重置请求。
            </p>
            <dl
              v-else
              class="grid grid-cols-[7rem_1fr] gap-x-3 gap-y-2 rounded-lg border px-3 py-2.5 text-sm"
            >
              <dt class="text-muted-foreground">状态</dt>
              <dd>
                <span :class="tagClass(resetStatus(detail.passwordReset.status).tone)">
                  {{ resetStatus(detail.passwordReset.status).label }}
                </span>
              </dd>
              <dt class="text-muted-foreground">发起时间</dt>
              <dd class="tabular-nums">{{ formatTime(detail.passwordReset.requestedAt) }}</dd>
              <dt class="text-muted-foreground">链接过期</dt>
              <dd class="tabular-nums">{{ formatTime(detail.passwordReset.expiresAt) }}</dd>
            </dl>
          </section>
        </div>
      </template>

      <template v-else>
        <SheetHeader>
          <SheetTitle>用户详情</SheetTitle>
          <SheetDescription>账号、会话、成员关系与重置请求</SheetDescription>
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
