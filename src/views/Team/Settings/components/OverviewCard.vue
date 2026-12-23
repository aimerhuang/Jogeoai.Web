<script setup lang="ts">
import { computed, type Component } from 'vue'
import { RouterLink } from 'vue-router'
import { ChevronRight } from 'lucide-vue-next'
import type { Tone } from '../logic'

/**
 * 配置概览卡：图标 + 标题 + 主数值 + 可选进度条 / 默认插槽（引擎图标行）+ 脚注。
 * 传 `to` 时整卡为 RouterLink；`disabled` 时为不可点击的占位并提示「即将上线」。
 */
const props = withDefaults(
  defineProps<{
    icon: Component
    title: string
    value: string
    foot?: string
    /** 0–1；为空时不渲染进度条。 */
    ratio?: number | null
    tone?: Tone
    to?: string
    disabled?: boolean
  }>(),
  { foot: '', ratio: null, tone: 'primary', to: undefined, disabled: false },
)

const toneClass: Record<Tone, string> = {
  primary: 'bg-primary',
  amber: 'bg-amber-500',
  rose: 'bg-rose-500',
}
const linked = computed(() => !!props.to && !props.disabled)
const percent = computed(() => Math.round(Math.min(1, Math.max(0, props.ratio ?? 0)) * 100))
</script>

<template>
  <component
    :is="linked ? RouterLink : 'div'"
    :to="linked ? to : undefined"
    class="relative flex flex-col gap-3 rounded-xl border bg-card px-7 py-7 transition-colors"
    :class="
      disabled
        ? 'cursor-not-allowed text-muted-foreground'
        : linked
          ? 'hover:border-primary/40 hover:bg-muted/30'
          : ''
    "
    :title="disabled ? '即将上线' : undefined"
    :aria-disabled="disabled || undefined"
  >
    <div class="flex items-center gap-3">
      <span
        class="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary-soft text-primary"
        aria-hidden="true"
      >
        <component :is="icon" class="size-4" />
      </span>
      <span class="truncate text-sm text-muted-foreground">{{ title }}</span>
      <ChevronRight class="ml-auto size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
    </div>
    <p class="text-xl font-semibold tabular-nums tracking-tight">{{ value }}</p>
    <div
      v-if="ratio !== null"
      class="h-1.5 w-full overflow-hidden rounded-full bg-muted"
      role="progressbar"
      aria-valuemin="0"
      aria-valuemax="100"
      :aria-valuenow="percent"
    >
      <div
        class="h-full rounded-full transition-[width]"
        :class="toneClass[tone]"
        :style="{ width: `${percent}%` }"
      />
    </div>
    <slot />
    <p v-if="foot" class="text-sm text-muted-foreground">{{ foot }}</p>
  </component>
</template>
