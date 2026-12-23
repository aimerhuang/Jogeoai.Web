<script setup lang="ts">
import { computed } from 'vue'
import { Check, Globe, Smartphone } from 'lucide-vue-next'
import AppChannelBadge from '@/components/common/AppChannelBadge.vue'
import WebChannelBadge from '@/components/common/WebChannelBadge.vue'
import ModelMark from '@/components/common/ModelMark.vue'
import { MODE_ICON_CLASS, MODE_ICONS } from '../../components/answerModeIcons'
import {
  APP_DEEP_HINT,
  APP_DEEP_LABEL,
  APP_DEEP_UNAVAILABLE_HINT,
  MODE_HINTS,
  SOURCE_HINTS,
  baseCreditsLabel,
  extraCreditsLabel,
  type AppDeepOption,
  type ModeChip,
  type ModelCard,
} from '../../monitoringCards'
import { frequencyLabel, type AnswerMode } from '../../monitoringMatrix'
import InfoHint from './InfoHint.vue'

/**
 * 一个模型的卡片：图标 + 名称，国内大模型按采集方式（官方接口 / 手机 App / 网页端）分行，每行是该渠道支持的回答模式开关；
 * 国外大模型只有一行，行名展示为「手机 App」（App 采集，带 App 标记与说明），其下是「快速 / 深度」开关。
 * 手机 App 行：行名下是「启用」开关按钮（与国外大模型的模式开关同样式），目录为该平台提供深度思考时
 * 旁边再加「开启深度思考」开关（+N 积分；App 未启用时禁用，取消 App 一并取消），其下为「基础 X 积分/次」（单价来自预估，未知时不显示）。
 * 网页端行与手机 App 行同一模板（「按平台启用」）：「网页」标签、说明、「启用」开关（地球图标）与「基础 X 积分/次」，没有深度思考。
 * 同一卡片里有可用渠道时，不可用且未选中的渠道（如已关闭的官方接口）不显示。
 * 频率统一由「② 监测设置」决定（只有目录声明固定频率的行才在行名后标注）。
 * 开关是 role="switch" 的按钮（可读名称如「豆包 官方接口 深度」），选中带勾选图标，不只靠颜色区分；
 * 不可用但已选中的开关显示警示并允许取消；整张卡片不可用时置灰并显示原因。
 */
const props = defineProps<{
  card: ModelCard
  readonly: boolean
  /** 每次检测的基础积分（预估的 unitPrice）；未知为 null，不显示「基础 X 积分/次」。 */
  unitPrice?: number | null
}>()
const emit = defineEmits<{
  toggle: [rowKey: string, mode: AnswerMode, enabled: boolean]
  toggleDeep: [rowKey: string, enabled: boolean]
}>()
const baseLabel = computed(() => baseCreditsLabel(props.unitPrice))
const CHIP_BASE =
  'inline-flex h-7 items-center gap-1 rounded-lg border px-2 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50'

function toggleDeep(rowKey: string, deep: AppDeepOption) {
  if (props.readonly || !deep.selectable) return
  emit('toggleDeep', rowKey, !deep.enabled)
}
/** 开关按钮的状态色：已选但不可用为警示色，已选为主色，不可切换置灰。 */
function switchClass(enabled: boolean, selectable: boolean, warn: boolean): string {
  if (enabled && warn) return 'border-amber-300 bg-amber-50 text-amber-800'
  if (enabled) return 'border-primary bg-primary-soft text-primary'
  if (!selectable) return 'border-border bg-muted/40 text-muted-foreground opacity-50'
  return props.readonly
    ? 'border-border bg-background text-muted-foreground'
    : 'border-border bg-background text-foreground hover:bg-muted'
}
const chipClass = (chip: ModeChip) => switchClass(chip.enabled, chip.selectable, !chip.available)
const deepClass = (deep: AppDeepOption) =>
  switchClass(deep.enabled, deep.selectable, deep.unavailable)
function toggle(rowKey: string, chip: ModeChip) {
  if (props.readonly || !chip.selectable) return
  emit('toggle', rowKey, chip.mode, !chip.enabled)
}
</script>

<template>
  <article
    class="flex min-w-0 flex-col rounded-xl border px-3 py-3"
    :class="card.available ? 'bg-card' : 'bg-muted/30'"
    :aria-label="card.label"
  >
    <header class="flex min-w-0 items-center gap-2 border-b pb-2">
      <ModelMark
        :engine="card.engine"
        size="lg"
        :class="card.available ? '' : 'opacity-50 grayscale'"
      />
      <h3
        class="min-w-0 truncate text-sm font-medium"
        :class="card.available ? '' : 'text-muted-foreground'"
        :title="card.label"
      >
        {{ card.label }}
      </h3>
    </header>

    <div v-for="line in card.lines" :key="line.rowKey" class="space-y-1.5 pt-2">
      <!-- 手机 App / 网页端（按平台启用）：行名下是「启用」开关（App 另有「深度思考」，与国外大模型一致），其下为基础积分 -->
      <template v-if="line.source === 'app' || line.source === 'web'">
        <p
          v-if="line.label || line.fixedFrequency"
          class="flex flex-wrap items-center gap-x-1 text-xs text-muted-foreground"
        >
          <template v-if="line.label">
            <span class="font-medium whitespace-nowrap text-foreground/80">{{ line.label }}</span>
            <WebChannelBadge v-if="line.source === 'web'" />
            <AppChannelBadge v-else />
            <InfoHint :label="`${line.label}说明`" :text="SOURCE_HINTS[line.source]" />
          </template>
          <span v-if="line.fixedFrequency"
            >{{ line.label ? '· ' : '' }}固定 {{ frequencyLabel(line.fixedFrequency) }}</span
          >
        </p>
        <div class="flex flex-wrap items-center gap-1.5">
          <button
            v-for="chip in line.chips"
            :key="chip.mode"
            type="button"
            role="switch"
            :aria-checked="chip.enabled"
            :aria-label="chip.ariaLabel"
            :aria-disabled="readonly || !chip.selectable"
            :tabindex="readonly || !chip.selectable ? -1 : 0"
            :class="[
              CHIP_BASE,
              chipClass(chip),
              readonly || !chip.selectable ? 'cursor-default' : '',
            ]"
            @click="toggle(line.rowKey, chip)"
          >
            <Check v-if="chip.enabled" class="size-3.5" aria-hidden="true" />
            <Globe v-else-if="line.source === 'web'" class="size-3.5" aria-hidden="true" />
            <Smartphone v-else class="size-3.5" aria-hidden="true" />
            {{ chip.label }}
          </button>
        </div>
        <div v-if="line.deep" class="flex flex-wrap items-center gap-x-1 gap-y-1">
          <button
            type="button"
            role="switch"
            :aria-checked="line.deep.enabled"
            :aria-label="line.deep.ariaLabel"
            :aria-disabled="readonly || !line.deep.selectable"
            :tabindex="readonly || !line.deep.selectable ? -1 : 0"
            :class="[
              CHIP_BASE,
              deepClass(line.deep),
              readonly || !line.deep.selectable ? 'cursor-default' : '',
            ]"
            @click="toggleDeep(line.rowKey, line.deep)"
          >
            <Check v-if="line.deep.enabled" class="size-3.5" aria-hidden="true" />
            <component
              :is="MODE_ICONS.deep"
              v-else
              class="size-3.5"
              :class="line.deep.selectable ? MODE_ICON_CLASS.deep : ''"
              aria-hidden="true"
            />
            {{ APP_DEEP_LABEL }}
          </button>
          <InfoHint :label="`${APP_DEEP_LABEL}说明`" :text="APP_DEEP_HINT" />
          <span
            v-if="line.deep.offered && extraCreditsLabel(line.deep.extraCredits)"
            class="ml-auto shrink-0 text-xs text-muted-foreground tabular-nums"
            >{{ extraCreditsLabel(line.deep.extraCredits) }}</span
          >
          <span
            v-else-if="!line.deep.offered && !line.deep.enabled"
            class="ml-auto shrink-0 text-xs text-muted-foreground"
            >暂不可用</span
          >
        </div>
        <p v-if="baseLabel" class="text-xs text-muted-foreground tabular-nums">{{ baseLabel }}</p>
        <p v-if="line.deep?.unavailable" class="text-xs text-amber-700">
          {{ APP_DEEP_UNAVAILABLE_HINT }}
        </p>
        <p
          v-if="line.chips.some((chip) => chip.enabled && !chip.available)"
          class="text-xs text-amber-700"
        >
          该模型当前不可用，不会采集
        </p>
      </template>
      <template v-else>
        <p
          v-if="line.label || line.fixedFrequency"
          class="flex flex-wrap items-center gap-x-1 text-xs text-muted-foreground"
        >
          <template v-if="line.label">
            <span class="font-medium whitespace-nowrap text-foreground/80">{{ line.label }}</span>
            <AppChannelBadge v-if="line.displaySource === 'app'" />
            <InfoHint :label="`${line.label}说明`" :text="SOURCE_HINTS[line.displaySource]" />
          </template>
          <span v-if="line.fixedFrequency"
            >{{ line.label ? '· ' : '' }}固定 {{ frequencyLabel(line.fixedFrequency) }}</span
          >
        </p>
        <div class="flex flex-wrap gap-1.5">
          <button
            v-for="chip in line.chips"
            :key="chip.mode"
            type="button"
            role="switch"
            :aria-checked="chip.enabled"
            :aria-label="chip.ariaLabel"
            :aria-disabled="readonly || !chip.selectable"
            :tabindex="readonly || !chip.selectable ? -1 : 0"
            :title="MODE_HINTS[chip.mode]"
            :class="[
              CHIP_BASE,
              chipClass(chip),
              readonly || !chip.selectable ? 'cursor-default' : '',
            ]"
            @click="toggle(line.rowKey, chip)"
          >
            <Check v-if="chip.enabled" class="size-3.5" aria-hidden="true" />
            <component
              :is="MODE_ICONS[chip.mode]"
              v-else
              class="size-3.5"
              :class="chip.selectable ? MODE_ICON_CLASS[chip.mode] : ''"
              aria-hidden="true"
            />
            {{ chip.label }}
          </button>
        </div>
        <p
          v-if="line.chips.some((chip) => chip.enabled && !chip.available)"
          class="text-xs text-amber-700"
        >
          该模型当前不可用，不会采集
        </p>
      </template>
    </div>

    <p v-if="!card.available" class="mt-auto pt-2 text-xs text-muted-foreground">
      {{ card.unavailableReason ?? '暂不可用' }}
    </p>
  </article>
</template>
