<script setup lang="ts">
import { RouterLink } from 'vue-router'
import { ChevronRight, Sparkles } from 'lucide-vue-next'
import type { SubscriptionPlan } from '@/api/subscription'
import { Button } from '@/components/ui/button'
import { formatCredits } from '@/views/Subscription/logic'

/** 升级条：下一档套餐名、解锁引擎数、月积分与当前套餐；CTA 跳 /subscription。最高档由父组件隐藏。 */
defineProps<{ next: SubscriptionPlan; currentName: string; unlock: number }>()
</script>

<template>
  <section
    class="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl border bg-muted/50 px-4 py-3 text-sm"
    aria-label="升级套餐"
  >
    <span class="inline-flex size-7 items-center justify-center rounded-full bg-white text-primary">
      <Sparkles class="size-4" aria-hidden="true" />
    </span>
    <span class="flex items-center gap-2 font-semibold">
      升级至
      <span class="rounded-md border bg-white px-2 py-0.5 text-sm">{{ next.name }}</span>
    </span>
    <span class="text-primary tabular-nums">
      <template v-if="unlock > 0">解锁 {{ unlock }} 个 AI 引擎 · </template>
      积分 {{ formatCredits(next.monthlyCredits) }}/月
    </span>
    <span class="text-muted-foreground">当前 {{ currentName }}</span>
    <Button as-child size="sm" class="ml-auto">
      <RouterLink to="/subscription">
        立即升级
        <ChevronRight class="size-3.5" />
      </RouterLink>
    </Button>
  </section>
</template>
