<script setup lang="ts">
import { computed } from 'vue'
import { RouterLink } from 'vue-router'
import { ArrowRight } from 'lucide-vue-next'
import CreditRing from '@/components/common/CreditRing.vue'
import { formatLimit } from '@/views/Subscription/logic'
import type { QuotaCardView } from '../logic'

/** 配额卡：环形进度 + 「a / b 单位」（不限显示 ∞）；≥100% 红、≥80% 橙，箭头跳到对应管理页。 */
const props = defineProps<{ card: QuotaCardView }>()
// CreditRing 的进度环固定为 stroke-primary；用子选择器按色调覆盖，避免改动公共组件。
const ringClass = computed(() => {
  switch (props.card.tone) {
    case 'full':
      return '[&>circle:last-child]:stroke-rose-500'
    case 'warn':
      return '[&>circle:last-child]:stroke-amber-500'
    default:
      return ''
  }
})
const valueClass = computed(() =>
  props.card.tone === 'full'
    ? 'text-rose-700'
    : props.card.tone === 'warn'
      ? 'text-amber-700'
      : 'text-foreground',
)
</script>

<template>
  <section class="flex flex-col rounded-xl border bg-card px-4 py-3" :aria-label="card.label">
    <div class="flex items-center justify-between gap-2">
      <h3 class="text-sm font-semibold">{{ card.label }}</h3>
      <RouterLink
        :to="card.to"
        class="inline-flex size-6 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
        :aria-label="`前往${card.label}`"
      >
        <ArrowRight class="size-3.5" />
      </RouterLink>
    </div>
    <div class="mt-3 flex items-center gap-3">
      <CreditRing :ratio="card.ratio" :size="36" :stroke="4" :class="ringClass" />
      <p class="text-sm tabular-nums">
        <span class="text-base font-semibold" :class="valueClass">{{ card.current }}</span>
        <span class="text-muted-foreground"> / {{ formatLimit(card.limit) }} {{ card.unit }}</span>
      </p>
    </div>
  </section>
</template>
