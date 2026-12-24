<script setup lang="ts">
import { computed } from 'vue'
import { Checkbox } from '@/components/ui/checkbox'
import ModelMark from '@/components/common/ModelMark.vue'
import { PLATFORM_UNAVAILABLE_TEXT } from '@/views/Team/monitoringCards'
import { groupScopeTargets, selectScopeTarget } from './logic'
import type { ScopeTarget } from './types'

/**
 * 选择 AI 平台范围：品牌已启用的平台按「国内大模型」「国外大模型」两组列出，每个平台一项；至少选 1 个。
 * 暂不可用的平台可以选择或取消，恢复后自动采集。
 * emptyNotice：未选任何平台时代替「请至少选择一个 AI 平台」的提示（编辑提问时，已选平台全部在全系统停用的
 * 「自定义（当前无可用平台）」范围不要求重新选择）。
 */
const props = withDefaults(
  defineProps<{
    targets: readonly ScopeTarget[]
    error?: string
    hint?: string
    emptyNotice?: string
  }>(),
  {
    error: '',
    hint: '本次新增的所有问题只在所选平台上监测；创建后可在「编辑提问」里单独修改。',
    emptyNotice: '',
  },
)
const selected = defineModel<string[]>({ required: true })

const sections = computed(() => groupScopeTargets(props.targets))
const allChecked = computed(
  () =>
    props.targets.length > 0 &&
    props.targets.every((target) => selected.value.includes(target.platformKey)),
)

function toggle(key: string, value: boolean | 'indeterminate') {
  selected.value =
    value === true
      ? selectScopeTarget(selected.value, key)
      : selected.value.filter((item) => item !== key)
}
function toggleAll(value: boolean | 'indeterminate') {
  selected.value = value === true ? props.targets.map((target) => target.platformKey) : []
}
</script>

<template>
  <div class="space-y-3">
    <p
      v-if="error"
      class="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700"
      role="alert"
    >
      {{ error }}
    </p>
    <p
      v-else-if="!targets.length"
      class="rounded-lg border border-dashed p-4 text-sm text-muted-foreground"
    >
      品牌还没有启用可用于每日监控的 AI 平台，请先在「团队管理 → 品牌」中配置监控目标。
    </p>
    <template v-else>
      <label class="flex items-center gap-2 text-sm">
        <Checkbox :model-value="allChecked" @update:model-value="toggleAll" />
        全部平台（已选 {{ selected.length }}/{{ targets.length }}）
      </label>
      <div
        v-for="section in sections"
        :key="section.group"
        class="space-y-2"
        role="group"
        :aria-label="section.label"
      >
        <p class="text-xs font-medium text-muted-foreground">{{ section.label }}</p>
        <div class="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
          <label
            v-for="target in section.targets"
            :key="target.platformKey"
            class="flex cursor-pointer items-center gap-2.5 rounded-lg border px-3 py-2.5 text-sm"
            :class="
              selected.includes(target.platformKey)
                ? 'border-primary/50 bg-primary-soft/60'
                : 'hover:bg-muted/40'
            "
          >
            <Checkbox
              :model-value="selected.includes(target.platformKey)"
              :aria-label="target.displayName"
              @update:model-value="toggle(target.platformKey, $event)"
            />
            <ModelMark :engine="target.platformKey" size="sm" />
            <span class="min-w-0 flex-1">
              <span class="block truncate">{{ target.displayName }}</span>
              <span v-if="!target.available" class="block text-xs text-amber-700">
                {{ PLATFORM_UNAVAILABLE_TEXT }}
              </span>
            </span>
          </label>
        </div>
      </div>
      <p v-if="!selected.length && emptyNotice" class="text-sm text-amber-700">{{ emptyNotice }}</p>
      <p v-else-if="!selected.length" class="text-sm text-destructive">请至少选择一个 AI 平台</p>
      <p v-if="hint" class="text-xs text-muted-foreground">{{ hint }}</p>
    </template>
  </div>
</template>
