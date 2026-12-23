<script setup lang="ts">
import { computed, ref, toRef } from 'vue'
import { Copy, Gift, RefreshCw } from 'lucide-vue-next'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { tagClass } from '@/components/common/tag'
import { copyText } from '@/utils/answer'
import { formatDate } from '@/utils/format'
import { referralReasonLabel } from '@/utils/referral'
import { errorMessage } from '@/utils/request'
import { formatCredits } from '../logic'
import { useReferralCard } from '../useReferralCard'

const props = defineProps<{ visible: boolean }>()
const card = useReferralCard(toRef(props, 'visible'))
const { summary, invitations, nextCursor, loading, loadingMore, unavailable, error, moreError, link } =
  card

const copyState = ref<'idle' | 'copied' | 'failed'>('idle')
const copyError = ref('')
async function copyLink() {
  if (!link.value) return
  try {
    await copyText(link.value)
    copyState.value = 'copied'
  } catch (failure) {
    copyState.value = 'failed'
    copyError.value = errorMessage(failure)
  }
}

const statusText = computed(() => {
  const value = summary.value
  if (!value) return ''
  return value.eligible
    ? `每位 ${formatCredits(value.rewardCredits)} 积分`
    : referralReasonLabel(value.ineligibleReason)
})
</script>

<template>
  <section v-if="visible" class="rounded-xl border bg-card px-5 py-4" aria-labelledby="referral-title">
    <div class="flex items-start justify-between gap-3">
      <div class="flex min-w-0 flex-1 items-start gap-3">
        <Gift aria-hidden="true" class="mt-0.5 size-5 shrink-0 text-primary" />
        <div>
          <h2 id="referral-title" class="text-base font-semibold">
            邀请好友注册，每位得
            <span class="tabular-nums">{{
              summary ? formatCredits(summary.rewardCredits) : '—'
            }}</span>
            积分
          </h2>
          <p class="mt-1 text-xs text-muted-foreground">
            好友通过你的链接注册成功后，奖励积分进入本团队余额，邀请人数不设上限。同一网络重复注册的不计入奖励。
          </p>
        </div>
      </div>
      <Button
        variant="ghost"
        size="icon"
        aria-label="刷新邀请信息"
        :disabled="loading"
        @click="card.reload"
      >
        <RefreshCw :class="{ 'animate-spin': loading }" />
      </Button>
    </div>

    <div v-if="loading && !summary" class="mt-4 space-y-2" data-testid="referral-loading">
      <Skeleton class="h-9 w-full max-w-xl" />
      <Skeleton class="h-16 w-full" />
    </div>

    <p
      v-else-if="unavailable"
      class="mt-4 rounded-lg bg-muted px-3 py-2 text-sm text-muted-foreground"
      data-testid="referral-unavailable"
    >
      邀请功能即将上线，暂时无法生成邀请链接。
    </p>

    <div
      v-else-if="error"
      class="mt-4 flex items-center justify-between gap-3 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700"
      role="alert"
    >
      <span>{{ error }}</span>
      <Button variant="outline" size="sm" @click="card.reload">重试</Button>
    </div>

    <template v-else-if="summary">
      <div class="mt-4 flex max-w-xl flex-wrap items-center gap-2">
        <Input
          :model-value="link"
          readonly
          aria-label="邀请链接"
          class="min-w-0 flex-1 rounded-lg font-mono text-xs"
          @focus="($event.target as HTMLInputElement).select()"
        />
        <Button @click="copyLink">
          <Copy />
          {{ copyState === 'copied' ? '已复制' : '复制链接' }}
        </Button>
      </div>
      <p v-if="copyState === 'failed'" class="mt-1 text-xs text-rose-700" role="alert">
        {{ copyError }}
      </p>

      <dl class="mt-4 flex flex-wrap gap-x-8 gap-y-2 text-sm">
        <div>
          <dt class="text-xs text-muted-foreground">奖励状态</dt>
          <dd class="font-medium" data-testid="referral-status">{{ statusText }}</dd>
        </div>
        <div>
          <dt class="text-xs text-muted-foreground">已获奖励</dt>
          <dd class="font-medium tabular-nums">
            {{ summary.rewardedCount }} 次 · {{ formatCredits(summary.rewardedCredits) }} 积分
          </dd>
        </div>
        <div>
          <dt class="text-xs text-muted-foreground">已邀请注册</dt>
          <dd class="font-medium tabular-nums">{{ summary.invitedCount }} 人</dd>
        </div>
      </dl>

      <div class="mt-4">
        <h3 class="text-sm font-medium">邀请记录</h3>
        <p
          v-if="!invitations.length"
          class="mt-2 rounded-lg border border-dashed px-4 py-6 text-center text-sm text-muted-foreground"
          data-testid="referral-empty"
        >
          还没有人通过你的链接注册。
        </p>
        <div v-else class="mt-2 overflow-x-auto">
          <table class="w-full min-w-[560px] text-sm whitespace-nowrap">
            <thead class="text-left text-xs text-muted-foreground">
              <tr class="border-b">
                <th class="py-2 pr-4 font-normal">被邀请人</th>
                <th class="py-2 pr-4 font-normal">注册时间</th>
                <th class="py-2 pr-4 font-normal">奖励</th>
                <th class="py-2 text-right font-normal">积分</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="item in invitations" :key="item.id" class="border-b last:border-0">
                <td class="py-2 pr-4">{{ item.inviteeEmail }}</td>
                <td class="py-2 pr-4 tabular-nums">{{ formatDate(item.registeredAt) }}</td>
                <td class="py-2 pr-4">
                  <span v-if="item.status === 'rewarded'" :class="tagClass('good')">已发放</span>
                  <span v-else :class="tagClass('neutral')" :title="referralReasonLabel(item.reason)">
                    未发放 · {{ referralReasonLabel(item.reason) }}
                  </span>
                </td>
                <td class="py-2 text-right tabular-nums">{{ formatCredits(item.credits) }}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <div v-if="nextCursor || moreError" class="mt-2 flex items-center gap-3">
          <Button
            v-if="nextCursor"
            variant="outline"
            size="sm"
            :disabled="loadingMore"
            @click="card.loadMore"
          >
            {{ loadingMore ? '加载中…' : '加载更多' }}
          </Button>
          <span v-if="moreError" class="text-xs text-rose-700" role="alert">{{ moreError }}</span>
        </div>
      </div>
    </template>
  </section>
</template>
