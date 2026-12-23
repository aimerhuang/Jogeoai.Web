<script setup lang="ts">
import { ChevronDown, ChevronRight, RefreshCw, Ticket } from 'lucide-vue-next'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { formatDate } from '@/utils/format'
import CreditRing from '@/components/common/CreditRing.vue'
import PlanCard from './components/PlanCard.vue'
import PlanComparisonTable from './components/PlanComparisonTable.vue'
import ReferralCard from './components/ReferralCard.vue'
import { formatCredits } from './logic'
import { useSubscriptionPage } from './useSubscriptionPage'

const page = useSubscriptionPage()
const { store, current, currentCode, cards, allPlans, progress, expanded, referralVisible } = page
const bindScroller = (el: unknown) => {
  page.scroller.value = el instanceof HTMLElement ? el : null
}
</script>

<template>
  <div class="mx-auto max-w-[1400px] space-y-5">
    <div class="flex flex-wrap items-center gap-4">
      <div class="ml-auto flex items-center gap-2">
        <Button
          variant="ghost"
          size="icon"
          aria-label="刷新"
          :disabled="store.loading"
          @click="page.reload"
        >
          <RefreshCw :class="{ 'animate-spin': store.loading }" />
        </Button>
        <Button
          variant="outline"
          :disabled="!store.canRedeem"
          :title="store.canRedeem ? '' : '仅团队所有者或管理员可兑换卡密'"
          @click="page.redeem"
        >
          <Ticket />
          卡密兑换
        </Button>
      </div>
    </div>

    <div
      v-if="store.error"
      class="flex items-center justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700"
      role="alert"
    >
      <span>{{ store.error }}</span>
      <Button variant="outline" size="sm" @click="page.reload">重试</Button>
    </div>

    <!-- 当前套餐摘要：体验版也在此显示一次性赠送积分的已用 / 额度。 -->
    <section class="rounded-xl border bg-card px-5 py-4">
      <div v-if="store.loading && !current" class="flex items-center gap-4">
        <Skeleton class="size-10 rounded-full" />
        <Skeleton class="h-10 w-72" />
      </div>
      <div v-else-if="current && progress" class="flex flex-wrap items-center gap-x-8 gap-y-3">
        <div class="flex items-center gap-3">
          <CreditRing :ratio="progress.ratio" />
          <div>
            <p class="text-xs text-muted-foreground">
              {{ progress.oneTime ? '一次性赠送积分' : '本周期积分额度' }}
            </p>
            <p class="text-base font-semibold tabular-nums">
              {{ formatCredits(progress.used) }}
              <span class="text-sm font-normal text-muted-foreground"
                >/ {{ formatCredits(progress.quota) }}</span
              >
            </p>
          </div>
        </div>
        <dl class="flex flex-wrap gap-x-8 gap-y-2 text-sm">
          <div>
            <dt class="text-xs text-muted-foreground">当前套餐</dt>
            <dd class="font-medium">{{ current.plan.name }}</dd>
          </div>
          <div>
            <dt class="text-xs text-muted-foreground">到期时间</dt>
            <dd class="font-medium tabular-nums">
              {{ current.expiresAt ? formatDate(current.expiresAt) : '不限' }}
            </dd>
          </div>
          <div v-if="current.period">
            <dt class="text-xs text-muted-foreground">本周期</dt>
            <dd class="font-medium tabular-nums">
              {{ formatDate(current.period.startedAt) }} – {{ formatDate(current.period.endsAt) }}
            </dd>
          </div>
          <div>
            <dt class="text-xs text-muted-foreground">可用积分</dt>
            <dd class="font-medium tabular-nums">
              {{ formatCredits(current.usage.availableCredits) }}
            </dd>
          </div>
        </dl>
      </div>
      <p v-else class="text-sm text-muted-foreground">订阅信息暂不可用。</p>
    </section>

    <!-- 邀请好友：owner / admin 显示（依赖后端迁移 082）。 -->
    <ReferralCard :visible="referralVisible" />

    <!-- 套餐卡片（体验版 / 基础版 / 专业版）：横向滚动 + 圆形箭头 -->
    <section class="relative">
      <div
        :ref="bindScroller"
        class="flex snap-x gap-4 overflow-x-auto pb-2 pr-12 [scrollbar-width:thin]"
        aria-label="套餐列表"
      >
        <template v-if="store.loading && !cards.length">
          <Skeleton v-for="n in 3" :key="n" class="h-[520px] w-[280px] shrink-0 rounded-xl" />
        </template>
        <PlanCard
          v-for="plan in cards"
          v-else
          :key="plan.code"
          :plan="plan"
          :state="page.state(plan)"
          :engines="page.catalogEngines.value"
          @upgrade="page.upgrade"
        />
        <p
          v-if="!store.loading && !cards.length && !store.error"
          class="rounded-xl border border-dashed px-6 py-10 text-sm text-muted-foreground"
        >
          暂无可选套餐。
        </p>
      </div>
      <button
        v-if="cards.length"
        type="button"
        class="absolute top-1/2 right-0 inline-flex size-10 -translate-y-1/2 items-center justify-center rounded-full border bg-card text-muted-foreground shadow-sm hover:text-foreground"
        aria-label="向右滚动"
        @click="page.scrollBy(1)"
      >
        <ChevronRight class="size-5" />
      </button>
    </section>

    <section class="space-y-3">
      <button
        type="button"
        class="inline-flex items-center gap-1 text-sm font-medium text-primary hover:underline"
        :aria-expanded="expanded"
        @click="expanded = !expanded"
      >
        {{ expanded ? '收起全部套餐' : '查看全部套餐' }}
        <ChevronDown class="size-4 transition-transform" :class="expanded && 'rotate-180'" />
      </button>
      <PlanComparisonTable v-if="expanded" :plans="allPlans" :current-code="currentCode" />
    </section>

    <p class="text-xs text-muted-foreground">
      需要更多积分、品牌或成员时，请选择更高套餐并前往企业完成升级（平台内不支持直接加购或充值）
    </p>
  </div>
</template>
