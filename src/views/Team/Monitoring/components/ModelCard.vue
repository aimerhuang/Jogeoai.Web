<script setup lang="ts">
import { computed } from 'vue'
import { Check } from 'lucide-vue-next'
import ModelMark from '@/components/common/ModelMark.vue'
import { PLATFORM_UNAVAILABLE_TEXT, type ModelCard } from '../../monitoringCards'

/**
 * 一个平台的卡片：图标 + 名称、一个「启用」开关与一行积分；频率统一由「② 监测设置」决定。
 * 开关是 role="switch" 的按钮（可读名称如「豆包 启用」），选中带勾选图标，不只靠颜色区分。
 * 平台暂不可用时显示原因：已启用的保持已选并以警示色显示，可以取消、保存前可以恢复；未启用的不能启用。
 */
const props = defineProps<{
  card: ModelCard
  readonly: boolean
}>()
const emit = defineEmits<{ toggle: [platformKey: string, enabled: boolean] }>()

const inert = computed(() => props.readonly || !props.card.selectable)
/** 未启用且不可用：整张卡片置灰。 */
const dimmed = computed(() => !props.card.available && !props.card.enabled)
const switchClass = computed(() => {
  const { enabled, available, selectable } = props.card
  if (enabled && !available) return 'border-amber-300 bg-amber-50 text-amber-800'
  if (enabled) return 'border-primary bg-primary-soft text-primary'
  if (!selectable) return 'border-border bg-muted/40 text-muted-foreground opacity-50'
  return props.readonly
    ? 'border-border bg-background text-muted-foreground'
    : 'border-border bg-background text-foreground hover:bg-muted'
})
function toggle() {
  if (!inert.value) emit('toggle', props.card.platformKey, !props.card.enabled)
}
</script>

<template>
  <article
    class="flex min-w-0 flex-col gap-2 rounded-xl border px-3 py-3"
    :class="dimmed ? 'bg-muted/30' : 'bg-card'"
    :aria-label="card.label"
  >
    <header class="flex min-w-0 items-center gap-2">
      <ModelMark
        :engine="card.platformKey"
        size="lg"
        :class="dimmed ? 'opacity-50 grayscale' : ''"
      />
      <h3
        class="min-w-0 truncate text-sm font-medium"
        :class="dimmed ? 'text-muted-foreground' : ''"
        :title="card.label"
      >
        {{ card.label }}
      </h3>
    </header>
    <div class="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
      <button
        type="button"
        role="switch"
        :aria-checked="card.enabled"
        :aria-label="card.ariaLabel"
        :aria-disabled="inert"
        :tabindex="inert ? -1 : 0"
        class="inline-flex h-7 shrink-0 items-center gap-1 rounded-lg border px-2 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
        :class="[switchClass, inert ? 'cursor-default' : '']"
        @click="toggle"
      >
        <Check v-if="card.enabled" class="size-3.5" aria-hidden="true" />
        启用
      </button>
      <span class="text-xs text-muted-foreground tabular-nums">{{ card.creditsLabel }}</span>
    </div>
    <p
      v-if="!card.available"
      class="text-xs"
      :class="card.enabled ? 'text-amber-700' : 'text-muted-foreground'"
    >
      {{ PLATFORM_UNAVAILABLE_TEXT }}
    </p>
  </article>
</template>
