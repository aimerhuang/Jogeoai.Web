<script setup lang="ts">
import { computed } from 'vue'
import { Button } from '@/components/ui/button'
import { useUserStore } from '@/stores/user'
import {
  MODE_CHIP_LABELS,
  MODE_HINTS,
  groupModelCards,
  selectAllAvailable,
  selectedCount,
  toModelCards,
  toggleAppDeep,
  toggleChip,
} from '../../monitoringCards'
import {
  clearMatrix,
  noSelectableModels,
  type AnswerMode,
  type MonitoringFrequency,
  type MonitoringMatrix,
} from '../../monitoringMatrix'
import InfoHint from './InfoHint.vue'
import ModelCard from './ModelCard.vue'

/**
 * 「① 选择监测的模型」：模型卡片按「国内大模型」「国外大模型」分两组网格，已选 N 项、全选可用 / 全部关闭。草稿受控（v-model）；
 * 新勾选的官方接口项使用监测设置的频率（frequency）；手机 App 的「开启深度思考」也经由 v-model 改草稿（随之重新预估）。全部模型不可用且已保存配置没有已选项时
 * （按 baseline 判断，草稿中取消最后一个不可用项不会让卡片消失）显示空态。
 */
const props = defineProps<{
  modelValue: MonitoringMatrix
  /** 已保存配置构成的矩阵（空态按它判断）。 */
  baseline: MonitoringMatrix
  /** 监测设置当前的频率（新勾选项使用）。 */
  frequency: MonitoringFrequency
  readonly: boolean
  /** 每次检测的基础积分（预估的 unitPrice），显示在手机 App 与网页端行；未知为 null。 */
  unitPrice?: number | null
}>()
const emit = defineEmits<{ 'update:modelValue': [value: MonitoringMatrix] }>()

const user = useUserStore()
const cards = computed(() => toModelCards(props.modelValue))
const sections = computed(() => groupModelCards(cards.value))
const count = computed(() => selectedCount(props.modelValue))
const emptyState = computed(() => noSelectableModels(props.baseline))
const canSelectMore = computed(() =>
  cards.value.some((card) =>
    card.lines.some((line) =>
      line.chips.some((chip) => chip.available && chip.selectable && !chip.enabled),
    ),
  ),
)
const modeHints = (['fast', 'deep'] as AnswerMode[]).map(
  (mode) => `${MODE_CHIP_LABELS[mode]}：${MODE_HINTS[mode]}`,
)

function update(next: MonitoringMatrix) {
  if (!props.readonly) emit('update:modelValue', next)
}
function toggle(rowKey: string, mode: AnswerMode, enabled: boolean) {
  update(toggleChip(props.modelValue, rowKey, mode, enabled, props.frequency))
}
function toggleDeep(rowKey: string, enabled: boolean) {
  update(toggleAppDeep(props.modelValue, rowKey, enabled))
}
</script>

<template>
  <section
    class="space-y-3 rounded-xl border bg-card px-5 py-4"
    aria-labelledby="model-cards-title"
  >
    <header class="flex flex-wrap items-center gap-2">
      <div class="flex min-w-48 flex-1 items-center gap-1">
        <h2 id="model-cards-title" class="text-base font-semibold">① 选择监测的模型</h2>
        <InfoHint label="回答模式说明" :text="modeHints" />
      </div>
      <span class="text-xs text-muted-foreground tabular-nums" aria-live="polite">
        已选 {{ count }} 项
      </span>
      <template v-if="!readonly && !emptyState">
        <Button
          variant="outline"
          size="sm"
          :disabled="!canSelectMore"
          @click="update(selectAllAvailable(modelValue, frequency))"
        >
          全选可用
        </Button>
        <Button
          variant="outline"
          size="sm"
          :disabled="count === 0"
          @click="update(clearMatrix(modelValue))"
        >
          全部关闭
        </Button>
      </template>
    </header>

    <p
      v-if="emptyState"
      role="status"
      class="rounded-lg border border-dashed bg-muted/30 px-4 py-5 text-sm"
    >
      当前环境未接入可用模型，暂时无法配置监控。
      <RouterLink
        v-if="user.userInfo?.isSystemAdmin && !user.adminView"
        to="/admin/models"
        class="font-medium text-primary hover:underline"
        >前往模型配置</RouterLink
      >
      <template v-else>请联系管理员。</template>
    </p>
    <div v-else class="space-y-4">
      <div
        v-for="section in sections"
        :key="section.group"
        class="space-y-2"
        role="group"
        :aria-labelledby="`model-cards-${section.group}`"
      >
        <h3 :id="`model-cards-${section.group}`" class="text-sm font-medium text-muted-foreground">
          {{ section.label }}
        </h3>
        <div class="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-5">
          <ModelCard
            v-for="card in section.cards"
            :key="card.engine"
            :card="card"
            :readonly="readonly"
            :unit-price="unitPrice ?? null"
            @toggle="toggle"
            @toggle-deep="toggleDeep"
          />
        </div>
      </div>
    </div>
  </section>
</template>
