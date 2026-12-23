<script setup lang="ts">
import { computed } from 'vue'
import { AlertTriangle, Coins, Loader2, Zap } from 'lucide-vue-next'
import { blockerText, formatCredits, instantCollectionEstimate } from './logic'
import type { MonitoringEstimate } from './types'

/**
 * 预估积分（一行）：本次新增的每日积分与是否立即采集一轮；余额不足只提示，不阻止创建。
 */
const props = defineProps<{
  estimate: MonitoringEstimate | null
  loading: boolean
  error: string
  selectedCount: number
  targetCount: number
  hasApp: boolean
  /** 平台范围含网页端（网页端检测另计）。 */
  hasWeb?: boolean
  /** 前端校验得到的阻止原因（额度、空平台、清单问题等）。 */
  localBlockers: string[]
  /** 超出套餐提问额度的条数；大于 0 时给出「升级套餐」入口（PRD R4.5）。 */
  quotaOver?: number
}>()
const instant = computed(() => instantCollectionEstimate(props.estimate))
/** 不计入本预估的渠道：手机 App、网页端各自另计。 */
const separateNote = computed(() =>
  props.hasApp && props.hasWeb
    ? '（App 与网页端另计）'
    : props.hasApp
      ? '（App 另计）'
      : props.hasWeb
        ? '（网页端另计）'
        : '',
)
</script>

<template>
  <div class="space-y-1.5 text-sm" aria-live="polite">
    <div class="flex flex-wrap items-center gap-x-3 gap-y-1">
      <Loader2
        v-if="loading"
        class="size-4 animate-spin text-muted-foreground"
        aria-label="正在计算"
      />
      <template v-if="estimate">
        <span>
          <Coins class="mr-1 inline size-4 align-[-3px] text-amber-500" aria-label="预估积分" />
          {{ selectedCount }} 条 × {{ targetCount }} 平台<template
            v-if="Number(estimate.sampleCount) > 1"
          >
            × 采样 {{ estimate.sampleCount }}</template
          >，每日约
          <strong class="tabular-nums">{{ formatCredits(estimate.addedCreditsPerRound) }}</strong>
          积分
          <span v-if="separateNote" class="text-muted-foreground">{{ separateNote }}</span>
        </span>
        <span
          v-if="instant && instant.checks > 0"
          class="flex items-center gap-1 text-muted-foreground"
        >
          <Zap class="size-3.5 text-primary" aria-hidden="true" />
          {{ instant.shortfall > 0 ? '余额不足，首轮顺延到下次计划采集' : '创建后立即采集一轮' }}
        </span>
      </template>
      <span v-else-if="error" class="text-destructive">{{ error }}</span>
    </div>
    <p
      v-if="estimate && Number(estimate.shortfall) > 0"
      class="flex items-center gap-1.5 text-amber-700"
    >
      <AlertTriangle class="size-4 shrink-0" aria-hidden="true" />
      余额不足以支付下一轮监测（差 {{ formatCredits(estimate.shortfall) }} 积分），仍可创建。
      <RouterLink :to="{ name: 'Subscription' }" class="font-medium underline">充值</RouterLink>
    </p>
    <ul
      v-if="localBlockers.length || estimate?.blockers.length"
      class="space-y-0.5 text-destructive"
    >
      <li v-for="text in localBlockers" :key="text">{{ text }}</li>
      <li v-for="code in estimate?.blockers ?? []" :key="code">{{ blockerText(code) }}</li>
      <li v-if="quotaOver || estimate?.blockers.includes('PLAN_LIMIT_EXCEEDED')">
        <RouterLink :to="{ name: 'Subscription' }" class="font-medium underline"
          >升级套餐</RouterLink
        >
      </li>
    </ul>
  </div>
</template>
