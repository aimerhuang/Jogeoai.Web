<script setup lang="ts">
import { computed } from 'vue'
import { ArrowUp, Check, Minus } from 'lucide-vue-next'
import { Button } from '@/components/ui/button'
import type { SubscriptionPlan } from '@/api/subscription'
import EngineIcons from './EngineIcons.vue'
import {
  FEATURE_ROWS,
  formatCredits,
  limitRows,
  limitTone,
  priceView,
  type ButtonState,
} from '../logic'

const props = defineProps<{
  plan: SubscriptionPlan
  state: ButtonState
  /** 采集目标目录中的引擎代码；null 时按完整名单显示大模型。 */
  engines?: readonly string[] | null
}>()
const emit = defineEmits<{ upgrade: [plan: SubscriptionPlan] }>()

const isCurrent = computed(() => props.state.kind === 'current')
const price = computed(() => priceView(props.plan))
const tone = computed(() => limitTone(props.plan, isCurrent.value))
/** 无每月额度、只有一次性赠送的套餐（体验版）显示赠送积分。 */
const oneTimeCredits = computed(
  () => !(Number(props.plan.monthlyCredits) > 0) && Number(props.plan.signupCredits) > 0,
)
/** 套餐页只做权益对比：卡片显示套餐上限，不显示当前用量。 */
const rows = computed(() => limitRows(props.plan))
const features = computed(() => [
  {
    key: 'dailyMonitoring',
    label: `大模型日级监控频次（支持最高 ${props.plan.dailyMonitoringLimit} 次/天）`,
    enabled: Number(props.plan.dailyMonitoringLimit) > 0,
  },
  ...FEATURE_ROWS.map((row) => ({ ...row, enabled: props.plan.features[row.key] })),
])
</script>

<template>
  <article
    class="flex w-[280px] shrink-0 snap-start flex-col rounded-xl border bg-card p-5"
    :class="plan.recommended && 'border-primary/60 bg-primary/[0.03] ring-1 ring-primary/40'"
    :aria-current="isCurrent ? 'true' : undefined"
  >
    <header class="min-h-[72px]">
      <div class="flex items-center gap-2">
        <h3 class="text-base font-semibold">{{ plan.name }}</h3>
        <span
          v-if="plan.recommended"
          class="rounded-sm bg-primary px-2 py-0.5 text-xs font-medium leading-4 text-primary-foreground"
          >推荐</span
        >
        <span
          v-else-if="isCurrent"
          class="rounded-sm border px-2 py-0.5 text-xs font-medium leading-4 text-muted-foreground"
          >当前</span
        >
      </div>
      <p class="mt-1 line-clamp-2 text-xs text-muted-foreground">{{ plan.tagline }}</p>
    </header>

    <div class="mt-3">
      <p class="flex items-baseline gap-1">
        <span
          class="font-semibold tabular-nums"
          :class="plan.pricing?.monthlyPrice == null ? 'text-xl text-muted-foreground' : 'text-figure'"
          >{{ price.amount }}</span
        >
        <span v-if="price.unit" class="text-sm text-muted-foreground">{{ price.unit }}</span>
      </p>
    </div>

    <Button
      class="mt-4 w-full"
      :variant="isCurrent ? 'secondary' : plan.recommended ? 'default' : 'outline'"
      :disabled="state.disabled"
      :aria-disabled="state.disabled"
      @click="emit('upgrade', plan)"
    >
      {{ state.label }}
    </Button>

    <div class="mt-5 border-t pt-4">
      <EngineIcons
        :plan="plan"
        :daily-limit="plan.dailyMonitoringLimit"
        :engines="engines"
      />
    </div>

    <dl class="mt-4 space-y-2 border-t pt-4 text-sm">
      <div v-for="row in rows" :key="row.key" class="flex items-center justify-between gap-2">
        <dt class="text-muted-foreground">{{ row.label }}</dt>
        <dd class="font-medium tabular-nums">
          <span
            class="flex items-center gap-1"
            :class="tone.tone === 'bad' ? 'text-rose-700' : 'text-emerald-700'"
          >
            <ArrowUp v-if="tone.arrow" class="size-3.5" aria-hidden="true" />
            <span>{{ row.text }}</span>
          </span>
        </dd>
      </div>
      <div class="flex items-center justify-between gap-2">
        <dt class="text-muted-foreground">{{ oneTimeCredits ? '赠送积分' : '每月积分额度' }}</dt>
        <dd v-if="oneTimeCredits" class="font-medium tabular-nums">
          {{ formatCredits(plan.signupCredits) }}（一次性）
        </dd>
        <dd v-else class="font-medium tabular-nums">
          {{ Number(plan.monthlyCredits) > 0 ? formatCredits(plan.monthlyCredits) : '—' }}
        </dd>
      </div>
    </dl>

    <ul class="mt-4 space-y-2 border-t pt-4 text-sm">
      <li
        v-for="feature in features"
        :key="feature.key"
        class="flex items-center gap-2"
        :class="!feature.enabled && 'text-muted-foreground/70'"
      >
        <Check v-if="feature.enabled" class="size-4 shrink-0 text-primary" aria-hidden="true" />
        <Minus v-else class="size-4 shrink-0 text-muted-foreground/50" aria-hidden="true" />
        <span>{{ feature.label }}</span>
        <span v-if="!feature.enabled" class="sr-only">（不支持）</span>
      </li>
    </ul>
  </article>
</template>
