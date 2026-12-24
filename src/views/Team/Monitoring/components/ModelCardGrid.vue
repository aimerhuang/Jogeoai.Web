<script setup lang="ts">
import { computed } from 'vue'
import { Button } from '@/components/ui/button'
import { useUserStore } from '@/stores/user'
import { groupModelCards } from '../../monitoringCards'
import {
  clearMatrix,
  matrixSummary,
  noSelectableModels,
  rowSelectable,
  selectAllAvailable,
  setPlatformEnabled,
  type MonitoringFrequency,
  type MonitoringMatrix,
} from '../../monitoringMatrix'
import ModelCard from './ModelCard.vue'

/**
 * 「① 选择监测的模型」：每个平台一张卡片，按「国内大模型」「国外大模型」分两组网格，已选 N 个平台、全选可用 / 全部关闭。
 * 草稿受控（v-model）；新启用的平台使用监测设置的频率（frequency）。全部平台不可用且已保存配置没有已启用的平台时
 * （按 baseline 判断，草稿中取消最后一个不可用平台不会让卡片消失）显示空态。
 */
const props = defineProps<{
  modelValue: MonitoringMatrix
  /** 已保存配置构成的平台行（空态按它判断）。 */
  baseline: MonitoringMatrix
  /** 监测设置当前的频率（新启用的平台使用）。 */
  frequency: MonitoringFrequency
  readonly: boolean
}>()
const emit = defineEmits<{ 'update:modelValue': [value: MonitoringMatrix] }>()

const user = useUserStore()
const sections = computed(() => groupModelCards(props.modelValue))
const count = computed(() => matrixSummary(props.modelValue).enabledCount)
const emptyState = computed(() => noSelectableModels(props.baseline))
const canSelectMore = computed(() =>
  props.modelValue.some((row) => rowSelectable(row) && !row.enabled),
)

function update(next: MonitoringMatrix) {
  if (!props.readonly) emit('update:modelValue', next)
}
function toggle(platformKey: string, enabled: boolean) {
  update(setPlatformEnabled(props.modelValue, platformKey, enabled, props.frequency))
}
</script>

<template>
  <section
    class="space-y-3 rounded-xl border bg-card px-5 py-4"
    aria-labelledby="model-cards-title"
  >
    <header class="flex flex-wrap items-center gap-2">
      <h2 id="model-cards-title" class="min-w-48 flex-1 text-base font-semibold">
        ① 选择监测的模型
      </h2>
      <span class="text-xs text-muted-foreground tabular-nums" aria-live="polite">
        已选 {{ count }} 个平台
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
            :key="card.platformKey"
            :card="card"
            :readonly="readonly"
            @toggle="toggle"
          />
        </div>
      </div>
    </div>
  </section>
</template>
