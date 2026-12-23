<script setup lang="ts">
import { ArrowLeft, CircleCheck, Loader2, Ticket } from 'lucide-vue-next'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { formatDate } from '@/utils/format'
import { roleLabel } from '@/utils/role'
import CreditRing from '@/components/common/CreditRing.vue'
import { formatCredits } from './logic'
import { useRedeemPage } from './useRedeemPage'

const page = useRedeemPage()
const { store, current, progress, targetPlan, canRedeem, code, submitting, error, result } = page
</script>

<template>
  <div class="mx-auto max-w-3xl space-y-5">
    <div class="flex flex-wrap items-center gap-3">
      <Button variant="ghost" size="sm" @click="page.back">
        <ArrowLeft />
        返回升级套餐
      </Button>
    </div>

    <!-- 当前订阅摘要 -->
    <section class="rounded-xl border bg-card px-5 py-4">
      <h2 class="text-base font-semibold">当前套餐</h2>
      <div v-if="current && progress" class="mt-3 flex flex-wrap items-center gap-x-8 gap-y-3">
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
            <dt class="text-xs text-muted-foreground">套餐</dt>
            <dd class="font-medium">{{ current.plan.name }}</dd>
          </div>
          <div>
            <dt class="text-xs text-muted-foreground">到期时间</dt>
            <dd class="font-medium tabular-nums">
              {{ current.expiresAt ? formatDate(current.expiresAt) : '不限' }}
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
      <p v-else-if="store.loading" class="mt-3 text-sm text-muted-foreground">正在读取订阅…</p>
      <p v-else-if="store.error" class="mt-3 text-sm text-rose-700" role="alert">
        {{ store.error }}
      </p>
    </section>

    <!-- 成功结果 -->
    <section
      v-if="result"
      class="rounded-xl border border-emerald-200 bg-emerald-50/60 px-5 py-4"
      role="status"
    >
      <div class="flex items-start gap-3">
        <CircleCheck class="mt-0.5 size-5 shrink-0 text-emerald-700" />
        <div class="space-y-1 text-sm">
          <p class="font-semibold text-emerald-800">
            {{ result.extended ? '续期成功' : '升级成功' }}
          </p>
          <p>
            套餐：<span class="font-medium">{{ result.planName }}</span>
            <span class="mx-2 text-muted-foreground">·</span>
            到期时间：<span class="font-medium tabular-nums">{{
              result.expiresAt ? formatDate(result.expiresAt) : '不限'
            }}</span>
          </p>
          <p v-if="result.grantedCredits > 0" class="tabular-nums">
            本次发放额度：<span class="font-medium">{{
              formatCredits(result.grantedCredits)
            }}</span>
            积分
          </p>
          <p v-else class="text-muted-foreground">同套餐续期：到期时间顺延，不重复发放额度。</p>
          <p v-if="page.availableCredits.value !== null" class="tabular-nums">
            当前可用积分：<span class="font-medium">{{
              formatCredits(page.availableCredits.value)
            }}</span>
          </p>
        </div>
      </div>
      <div class="mt-3 flex gap-2">
        <Button size="sm" @click="page.back">查看套餐</Button>
        <Button size="sm" variant="outline" @click="page.reset">继续兑换</Button>
      </div>
    </section>

    <!-- 输入 -->
    <section class="rounded-xl border bg-card px-5 py-4">
      <div class="flex items-center gap-2">
        <Ticket class="size-4 text-primary" />
        <h2 class="text-base font-semibold">卡密兑换</h2>
      </div>
      <p v-if="targetPlan" class="mt-1 text-sm text-muted-foreground">
        目标套餐：<span class="font-medium text-foreground">{{ targetPlan.name }}</span
        >。请输入对应套餐的卡密；卡密套餐高于当前套餐时立即切换，相同套餐则顺延到期时间。
      </p>
      <p v-else class="mt-1 text-sm text-muted-foreground">
        卡密套餐高于当前套餐时立即切换并发放当月额度；相同套餐则顺延到期时间；不支持降级。
      </p>

      <div
        v-if="!canRedeem"
        class="mt-4 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800"
        role="status"
      >
        仅团队所有者或管理员可兑换卡密；你在当前团队的角色是「{{ roleLabel(page.role.value) }}」。
      </div>

      <form class="mt-4 space-y-3" autocomplete="off" @submit.prevent="page.submit">
        <div class="space-y-1.5">
          <Label for="redeem-code">卡密</Label>
          <Input
            id="redeem-code"
            :model-value="code"
            class="h-10 font-mono text-base tracking-wider uppercase"
            placeholder="JG-XXXX-XXXX-XXXX-XXXX"
            spellcheck="false"
            autocapitalize="characters"
            autocomplete="off"
            maxlength="32"
            :disabled="!canRedeem || submitting"
            :aria-invalid="!!error"
            @update:model-value="page.onInput"
          />
          <p class="text-xs text-muted-foreground">
            大小写、空格与连字符不敏感，可不含 JG- 前缀。
            <span v-if="code && page.complete.value" class="font-mono tabular-nums"
              >将提交：{{ page.normalized.value }}</span
            >
          </p>
          <p v-if="error" class="text-sm text-rose-700" role="alert">{{ error }}</p>
        </div>
        <Button type="submit" :disabled="!canRedeem || submitting || !code">
          <Loader2 v-if="submitting" class="animate-spin" />
          立即兑换
        </Button>
      </form>
    </section>
  </div>
</template>
